import express from 'express';
import { createServer, getServerPort, redis, reddit, context } from '@devvit/web/server';
import {
  buildSpoilerFreeShareCard,
  computeMedalTier,
  generateDailyPuzzle,
  getPrevUtcDateKey,
  getUtcDateKey,
  simulateTrajectory,
  type LaunchAttemptSummary,
  type MedalTier,
} from '../../shared/orbitEngine.js';

const app = express();
app.use(express.json());

export interface LeaderboardEntry {
  username: string;
  launches: number;
  medal: MedalTier;
  flightTime: number;
  deltaV: number;
  streak: number;
}

const MEDAL_RANK: Record<MedalTier, number> = {
  Gold: 1,
  Silver: 2,
  Bronze: 3,
};

async function handleGetDaily(req: express.Request, res: express.Response) {
  try {
    const requestedDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getUtcDateKey();

    const todayKey = getUtcDateKey();
    const puzzle = generateDailyPuzzle(requestedDate);
    const user = await reddit.getCurrentUser().catch(() => null);
    const username = user?.username || 'redditor';

    const streakKey = `orbitdraft:streak:${username}`;
    const lastSolvedKey = `orbitdraft:last_solved:${username}`;
    const solvedKey = `orbitdraft:solved:${requestedDate}:${username}`;
    const lbKey = `orbitdraft:leaderboard:${requestedDate}`;

    const [streakRaw, lastSolved, solvedRaw, lbRaw] = await Promise.all([
      redis.get(streakKey),
      redis.get(lastSolvedKey),
      redis.get(solvedKey),
      redis.get(lbKey),
    ]);

    const prevDay = getPrevUtcDateKey(todayKey, 1);
    let streak = parseInt(streakRaw || '0', 10) || 0;
    if (lastSolved && lastSolved !== todayKey && lastSolved !== prevDay) {
      streak = 0;
    }

    const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];

    res.json({
      mode: 'devvit',
      username,
      dateKey: requestedDate,
      todayKey,
      puzzle,
      streak,
      todayResult: solvedRaw ? JSON.parse(solvedRaw) : null,
      leaderboard: leaderboard.slice(0, 10),
    });
  } catch (err) {
    console.error('GET /api/daily error:', err);
    res.status(500).json({ error: 'Failed to load OrbitDraft daily state' });
  }
}

app.get('/api/daily', handleGetDaily);
app.get('/api/state', handleGetDaily);

app.post('/api/submit', async (req, res) => {
  try {
    const {
      dateKey: bodyDateKey,
      angleDeg,
      deltaV,
      launches,
      attempts,
    } = req.body as {
      dateKey?: string;
      angleDeg: number;
      deltaV: number;
      launches: number;
      attempts?: LaunchAttemptSummary[];
    };

    const todayKey = getUtcDateKey();
    const dateKey =
      typeof bodyDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bodyDateKey)
        ? bodyDateKey
        : todayKey;

    const puzzle = generateDailyPuzzle(dateKey);
    const simResult = simulateTrajectory(puzzle, { angleDeg, deltaV });

    if (simResult.status !== 'docked' || !simResult.allBeaconsCaptured) {
      res.status(400).json({
        error: 'Submitted trajectory did not capture all sequential beacons and dock',
        status: simResult.status,
      });
      return;
    }

    const user = await reddit.getCurrentUser().catch(() => null);
    const username = user?.username || 'redditor';

    const streakKey = `orbitdraft:streak:${username}`;
    const lastSolvedKey = `orbitdraft:last_solved:${username}`;
    const solvedKey = `orbitdraft:solved:${dateKey}:${username}`;
    const lbKey = `orbitdraft:leaderboard:${dateKey}`;

    const [alreadySolved, lastSolved, streakRaw, lbRaw] = await Promise.all([
      redis.get(solvedKey),
      redis.get(lastSolvedKey),
      redis.get(streakKey),
      redis.get(lbKey),
    ]);

    let streak = parseInt(streakRaw || '0', 10) || 0;
    if (!alreadySolved && dateKey === todayKey) {
      const prevDay = getPrevUtcDateKey(dateKey, 1);
      streak = lastSolved === prevDay ? streak + 1 : 1;
      await Promise.all([
        redis.set(streakKey, String(streak)),
        redis.set(lastSolvedKey, dateKey),
      ]);
    }

    const safeLaunches = Math.max(1, Math.floor(Number(launches) || 1));
    const medal = computeMedalTier(safeLaunches);
    const resultRecord = {
      launches: safeLaunches,
      medal,
      angleDeg: simResult.params.angleDeg,
      deltaV: simResult.params.deltaV,
      flightTime: simResult.flightTime,
      streak,
      solvedAt: new Date().toISOString(),
    };

    if (!alreadySolved) {
      await redis.set(solvedKey, JSON.stringify(resultRecord));
    }

    const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
    const entry: LeaderboardEntry = {
      username,
      launches: safeLaunches,
      medal,
      flightTime: simResult.flightTime,
      deltaV: simResult.params.deltaV,
      streak,
    };

    const existingIdx = leaderboard.findIndex((e) => e.username === username);
    if (existingIdx >= 0) {
      const current = leaderboard[existingIdx];
      if (
        entry.launches < current.launches ||
        (entry.launches === current.launches && entry.flightTime < current.flightTime)
      ) {
        leaderboard[existingIdx] = entry;
      }
    } else {
      leaderboard.push(entry);
    }

    leaderboard.sort(
      (a, b) =>
        MEDAL_RANK[a.medal] - MEDAL_RANK[b.medal] ||
        a.launches - b.launches ||
        a.flightTime - b.flightTime
    );

    await redis.set(lbKey, JSON.stringify(leaderboard.slice(0, 50)));

    if (context.subredditName && username !== 'redditor') {
      await reddit
        .setUserFlair({
          subredditName: context.subredditName,
          username,
          text: `${streak}d OrbitDraft · ${medal}`,
        })
        .catch(() => {});
    }

    const safeAttempts: LaunchAttemptSummary[] =
      Array.isArray(attempts) && attempts.length > 0
        ? attempts
        : [
            {
              attemptNumber: safeLaunches,
              angleDeg: simResult.params.angleDeg,
              deltaV: simResult.params.deltaV,
              status: 'docked',
              beaconsCaptured: puzzle.beacons.length,
              totalBeacons: puzzle.beacons.length,
              flightTime: simResult.flightTime,
            },
          ];

    const shareCard = buildSpoilerFreeShareCard({
      puzzle,
      launchCount: safeLaunches,
      attempts: safeAttempts,
      finalResult: simResult,
      streak,
    });

    res.json({
      ok: true,
      streak,
      medal,
      shareCard,
      leaderboard: leaderboard.slice(0, 10),
    });
  } catch (err) {
    console.error('POST /api/submit error:', err);
    res.status(500).json({ error: 'Failed to submit OrbitDraft trajectory' });
  }
});

app.post('/api/share-comment', async (req, res) => {
  try {
    const { shareCard } = req.body as { shareCard?: string };
    if (!shareCard || !context.postId) {
      res.status(400).json({ error: 'Missing shareCard or postId' });
      return;
    }
    await reddit.submitComment({
      id: context.postId,
      text: shareCard,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/share-comment error:', err);
    res.status(500).json({ error: 'Failed to post Reddit comment' });
  }
});

async function createOrbitDraftPost() {
  const dateKey = getUtcDateKey();
  const daily = generateDailyPuzzle(dateKey);
  return reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: `OrbitDraft #${daily.puzzleNumber} — ${daily.sectorName} (${dateKey})`,
    entry: 'default',
  });
}

app.post('/internal/on-app-install', async (_req, res) => {
  try {
    const post = await createOrbitDraftPost();
    res.json({ status: 'ok', postId: post.id, url: post.url });
  } catch (err) {
    console.error('POST /internal/on-app-install error:', err);
    res.status(500).json({ error: 'Failed to create OrbitDraft post on install' });
  }
});

app.post('/internal/menu/post-create', async (_req, res) => {
  try {
    const post = await createOrbitDraftPost();
    const shortId = post.id.replace(/^t3_/, '');
    res.json({
      navigateTo: post.url || `https://reddit.com/r/${context.subredditName}/comments/${shortId}`,
    });
  } catch (err) {
    console.error('POST /internal/menu/post-create error:', err);
    res.status(400).json({ status: 'error', message: 'Failed to create post' });
  }
});

const server = createServer(app);
server.on('error', (err) => console.error(`Server error: ${err.stack}`));
server.listen(getServerPort());
