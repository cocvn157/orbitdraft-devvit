import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  Compass,
  Copy,
  Eye,
  HelpCircle,
  Minus,
  Orbit,
  Play,
  Plus,
  RotateCcw,
  Send,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MAX_ANGLE_DEG,
  MAX_DELTA_V,
  MIN_ANGLE_DEG,
  MIN_DELTA_V,
  buildSpoilerFreeShareCard,
  computeMedalTier,
  formatFlightTime,
  generateDailyPuzzle,
  generatePracticePuzzle,
  getPrevUtcDateKey,
  getRecentUtcDateKeys,
  getUtcDateKey,
  previewTrajectory,
  simulateTrajectory,
  type LaunchAttemptSummary,
  type LaunchParams,
  type MedalTier,
  type OrbitPuzzle,
  type SimulationResult,
} from '../shared/orbitEngine';
import { OrbitCanvas } from './components/OrbitCanvas';
import { playTone } from './utils/sound';

interface LeaderboardRow {
  username: string;
  launches: number;
  medal: MedalTier;
  flightTime: number;
  deltaV: number;
  streak: number;
}

interface StoredSolveRecord {
  launches: number;
  medal: MedalTier;
  angleDeg: number;
  deltaV: number;
  flightTime: number;
  attempts: LaunchAttemptSummary[];
  solvedAt: string;
}

const STORAGE_STREAK = 'orbitdraft_streak_v1';
const STORAGE_LAST_SOLVED = 'orbitdraft_last_solved_v1';
const STORAGE_SOLVED_PREFIX = 'orbitdraft_solved_v1_';
const STORAGE_ATTEMPTS_PREFIX = 'orbitdraft_attempts_v1_';

function readLocalStreak(todayKey: string): number {
  try {
    const raw = localStorage.getItem(STORAGE_STREAK);
    const last = localStorage.getItem(STORAGE_LAST_SOLVED);
    const prev = getPrevUtcDateKey(todayKey, 1);
    let streak = parseInt(raw || '0', 10) || 0;
    if (last && last !== todayKey && last !== prev) {
      streak = 0;
    }
    return streak;
  } catch {
    return 0;
  }
}

function readLocalSolve(dateKey: string): StoredSolveRecord | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_SOLVED_PREFIX}${dateKey}`);
    return raw ? (JSON.parse(raw) as StoredSolveRecord) : null;
  } catch {
    return null;
  }
}

function readLocalAttempts(dateKey: string): LaunchAttemptSummary[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_ATTEMPTS_PREFIX}${dateKey}`);
    return raw ? (JSON.parse(raw) as LaunchAttemptSummary[]) : [];
  } catch {
    return [];
  }
}

function saveLocalAttempts(dateKey: string, attempts: LaunchAttemptSummary[]): void {
  try {
    localStorage.setItem(`${STORAGE_ATTEMPTS_PREFIX}${dateKey}`, JSON.stringify(attempts));
  } catch {
    // Ignore storage quota errors
  }
}

function recordLocalSolve(
  dateKey: string,
  todayKey: string,
  record: StoredSolveRecord
): number {
  try {
    const solvedKey = `${STORAGE_SOLVED_PREFIX}${dateKey}`;
    const already = localStorage.getItem(solvedKey);
    const currentStreak = readLocalStreak(todayKey);
    const last = localStorage.getItem(STORAGE_LAST_SOLVED);
    const prev = getPrevUtcDateKey(todayKey, 1);

    let nextStreak = currentStreak;
    if (!already && dateKey === todayKey) {
      nextStreak = last === prev ? currentStreak + 1 : 1;
      localStorage.setItem(STORAGE_STREAK, String(nextStreak));
      localStorage.setItem(STORAGE_LAST_SOLVED, dateKey);
    }
    if (!already) {
      localStorage.setItem(solvedKey, JSON.stringify(record));
    }
    return nextStreak;
  } catch {
    return 1;
  }
}

function formatStatusText(result: SimulationResult | null, isFlying: boolean): string {
  if (isFlying) return 'Telemetry active';
  if (!result) return 'Ready for launch burn';
  if (result.status === 'docked') return 'Orbit dock lock confirmed';
  if (result.status === 'crashed') {
    return `Roche limit breach near ${result.crashedPlanetName ?? 'body'}`;
  }
  if (result.status === 'out_of_bounds') return 'Probe drifted outside sector boundary';
  return 'Burn duration expired before dock capture';
}

export function App() {
  const todayKey = useMemo(() => getUtcDateKey(), []);
  const recentDates = useMemo(() => getRecentUtcDateKeys(7, todayKey), [todayKey]);

  const [mode, setMode] = useState<'daily' | 'practice'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [practiceIndex, setPracticeIndex] = useState<number>(1);

  const puzzle: OrbitPuzzle = useMemo(() => {
    if (mode === 'practice') {
      return generatePracticePuzzle(practiceIndex);
    }
    return generateDailyPuzzle(selectedDate);
  }, [mode, selectedDate, practiceIndex]);

  const [params, setParams] = useState<LaunchParams>({ angleDeg: -12, deltaV: 172 });
  const [attempts, setAttempts] = useState<LaunchAttemptSummary[]>(() =>
    readLocalAttempts(todayKey)
  );
  const [priorTrails, setPriorTrails] = useState<SimulationResult[]>([]);
  const [activeFlight, setActiveFlight] = useState<SimulationResult | null>(null);
  const [animIndex, setAnimIndex] = useState<number>(0);
  const [isFlying, setIsFlying] = useState<boolean>(false);
  const [solvedRecord, setSolvedRecord] = useState<StoredSolveRecord | null>(() =>
    readLocalSolve(todayKey)
  );
  const [showGhost, setShowGhost] = useState<boolean>(false);

  const [streak, setStreak] = useState<number>(() => readLocalStreak(todayKey));
  const [username, setUsername] = useState<string>('redditor');
  const [isDevvitConnected, setIsDevvitConnected] = useState<boolean>(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [commentPosted, setCommentPosted] = useState<boolean>(false);
  const [modal, setModal] = useState<'none' | 'help' | 'archive' | 'leaderboard'>('none');

  const animFrameRef = useRef<number | null>(null);
  const playedBeaconsRef = useRef<Set<string>>(new Set());

  // Sync with Devvit /api/daily when hosted in Reddit (guarded to prevent 404 console errors on static Pages)
  useEffect(() => {
    if (mode !== 'daily' || typeof window === 'undefined') return;
    const host = window.location.hostname;
    const devvitHint =
      host.endsWith('devvit.net') || window.location.search.includes('devvit=1');
    if (!devvitHint) return;

    let cancelled = false;
    fetch(`/api/daily?date=${encodeURIComponent(selectedDate)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || cancelled) return;
        if (data.mode === 'devvit') {
          setIsDevvitConnected(true);
          if (data.username) setUsername(data.username);
          if (typeof data.streak === 'number') setStreak(data.streak);
          if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
          if (data.todayResult) {
            const rec: StoredSolveRecord = {
              launches: data.todayResult.launches,
              medal: data.todayResult.medal,
              angleDeg: data.todayResult.angleDeg,
              deltaV: data.todayResult.deltaV,
              flightTime: data.todayResult.flightTime,
              attempts: readLocalAttempts(selectedDate),
              solvedAt: data.todayResult.solvedAt,
            };
            setSolvedRecord(rec);
            const sim = simulateTrajectory(puzzle, {
              angleDeg: rec.angleDeg,
              deltaV: rec.deltaV,
            });
            setActiveFlight(sim);
            setAnimIndex(sim.points.length - 1);
            setParams({ angleDeg: rec.angleDeg, deltaV: rec.deltaV });
          }
        }
      })
      .catch(() => {
        // Static GitHub Pages or local Vite mode works offline via localStorage
      });
    return () => {
      cancelled = true;
    };
  }, [mode, selectedDate, puzzle]);

  // Reset board cleanly when switching date or practice puzzle
  const loadPuzzleState = useCallback(
    (targetMode: 'daily' | 'practice', dateKey: string) => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      setIsFlying(false);
      setCopied(false);
      setCommentPosted(false);
      setShowGhost(false);
      setPriorTrails([]);

      if (targetMode === 'daily') {
        const storedSolve = readLocalSolve(dateKey);
        const storedAttempts = readLocalAttempts(dateKey);
        setSolvedRecord(storedSolve);
        setAttempts(storedAttempts);
        if (storedSolve) {
          const targetPuzzle = generateDailyPuzzle(dateKey);
          const sim = simulateTrajectory(targetPuzzle, {
            angleDeg: storedSolve.angleDeg,
            deltaV: storedSolve.deltaV,
          });
          setParams({ angleDeg: storedSolve.angleDeg, deltaV: storedSolve.deltaV });
          setActiveFlight(sim);
          setAnimIndex(sim.points.length - 1);
        } else {
          setActiveFlight(null);
          setAnimIndex(0);
          setParams({ angleDeg: -10, deltaV: 172 });
        }
      } else {
        setSolvedRecord(null);
        setAttempts([]);
        setActiveFlight(null);
        setAnimIndex(0);
        setParams({ angleDeg: -10, deltaV: 172 });
      }
    },
    []
  );

  const previewPoints = useMemo(() => {
    if (solvedRecord) return [];
    return previewTrajectory(puzzle, params);
  }, [puzzle, params, solvedRecord]);

  const ghostSimulation = useMemo(() => {
    return simulateTrajectory(puzzle, {
      angleDeg: puzzle.optimal.angleDeg,
      deltaV: puzzle.optimal.deltaV,
    });
  }, [puzzle]);

  const finishFlight = useCallback(
    (result: SimulationResult) => {
      setIsFlying(false);
      if (result.status === 'docked' && result.allBeaconsCaptured) {
        playTone('dock', soundEnabled);
        const nextAttempts: LaunchAttemptSummary[] = [
          ...attempts,
          {
            attemptNumber: attempts.length + 1,
            angleDeg: result.params.angleDeg,
            deltaV: result.params.deltaV,
            status: result.status,
            beaconsCaptured: result.capturedBeacons.length,
            totalBeacons: puzzle.beacons.length,
            flightTime: result.flightTime,
          },
        ];
        setAttempts(nextAttempts);

        const launches = nextAttempts.length;
        const medal = computeMedalTier(launches);
        const rec: StoredSolveRecord = {
          launches,
          medal,
          angleDeg: result.params.angleDeg,
          deltaV: result.params.deltaV,
          flightTime: result.flightTime,
          attempts: nextAttempts,
          solvedAt: new Date().toISOString(),
        };
        setSolvedRecord(rec);

        if (mode === 'daily') {
          saveLocalAttempts(selectedDate, nextAttempts);
          const updatedStreak = recordLocalSolve(selectedDate, todayKey, rec);
          setStreak(updatedStreak);

          if (isDevvitConnected) {
            fetch('/api/submit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                dateKey: selectedDate,
                angleDeg: result.params.angleDeg,
                deltaV: result.params.deltaV,
                launches,
                attempts: nextAttempts,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((payload) => {
                if (!payload) return;
                if (typeof payload.streak === 'number') setStreak(payload.streak);
                if (Array.isArray(payload.leaderboard)) setLeaderboard(payload.leaderboard);
              })
              .catch(() => {});
          }
        }
      } else {
        playTone('crash', soundEnabled);
        const nextAttempts: LaunchAttemptSummary[] = [
          ...attempts,
          {
            attemptNumber: attempts.length + 1,
            angleDeg: result.params.angleDeg,
            deltaV: result.params.deltaV,
            status: result.status,
            beaconsCaptured: result.capturedBeacons.length,
            totalBeacons: puzzle.beacons.length,
            flightTime: result.flightTime,
          },
        ];
        setAttempts(nextAttempts);
        setPriorTrails((prev) => [...prev.slice(-4), result]);
        if (mode === 'daily') {
          saveLocalAttempts(selectedDate, nextAttempts);
        }
      }
    },
    [attempts, isDevvitConnected, mode, puzzle.beacons.length, selectedDate, soundEnabled, todayKey]
  );

  const handleLaunch = useCallback(() => {
    if (isFlying || solvedRecord) return;
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    const result = simulateTrajectory(puzzle, params);
    setActiveFlight(result);
    setAnimIndex(0);
    setIsFlying(true);
    playedBeaconsRef.current = new Set();
    playTone('launch', soundEnabled);

    const total = result.points.length - 1;
    let idx = 0;
    const stepPerFrame = Math.max(2, Math.ceil(total / 95));

    const tick = () => {
      idx = Math.min(total, idx + stepPerFrame);
      setAnimIndex(idx);

      const currentPt = result.points[idx];
      for (const b of result.capturedBeacons) {
        if (b.t <= currentPt.t + 1e-6 && !playedBeaconsRef.current.has(b.id)) {
          playedBeaconsRef.current.add(b.id);
          playTone('beacon', soundEnabled);
        }
      }

      if (idx < total) {
        animFrameRef.current = requestAnimationFrame(tick);
      } else {
        animFrameRef.current = null;
        finishFlight(result);
      }
    };

    animFrameRef.current = requestAnimationFrame(tick);
  }, [finishFlight, isFlying, params, puzzle, solvedRecord, soundEnabled]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  const handleReset = useCallback(() => {
    if (isFlying) return;
    setActiveFlight(null);
    setAnimIndex(0);
    setPriorTrails([]);
    setShowGhost(false);
    if (mode === 'practice') {
      setSolvedRecord(null);
      setAttempts([]);
    }
  }, [isFlying, mode]);

  // Keyboard navigation for desktop players
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modal !== 'none') {
        if (e.key === 'Escape') setModal('none');
        return;
      }
      if (e.target instanceof HTMLInputElement) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setParams((p) => ({
          ...p,
          angleDeg: Math.max(MIN_ANGLE_DEG, Math.round((p.angleDeg - 1) * 10) / 10),
        }));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setParams((p) => ({
          ...p,
          angleDeg: Math.min(MAX_ANGLE_DEG, Math.round((p.angleDeg + 1) * 10) / 10),
        }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setParams((p) => ({
          ...p,
          deltaV: Math.min(MAX_DELTA_V, p.deltaV + 2),
        }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setParams((p) => ({
          ...p,
          deltaV: Math.max(MIN_DELTA_V, p.deltaV - 2),
        }));
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (!isFlying && !solvedRecord) {
          e.preventDefault();
          handleLaunch();
        }
      } else if (e.key.toLowerCase() === 'r') {
        handleReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleLaunch, handleReset, isFlying, modal, solvedRecord]);

  const currentPoint =
    activeFlight && activeFlight.points.length > 0
      ? activeFlight.points[Math.min(animIndex, activeFlight.points.length - 1)]
      : null;

  const capturedCountNow = useMemo(() => {
    if (!activeFlight || !currentPoint) return 0;
    return activeFlight.capturedBeacons.filter((b) => b.t <= currentPoint.t + 1e-6).length;
  }, [activeFlight, currentPoint]);

  const shareCard = useMemo(() => {
    if (!solvedRecord || !activeFlight) return '';
    return buildSpoilerFreeShareCard({
      puzzle,
      launchCount: solvedRecord.launches,
      attempts: solvedRecord.attempts.length > 0 ? solvedRecord.attempts : attempts,
      finalResult: activeFlight,
      streak,
    });
  }, [activeFlight, attempts, puzzle, solvedRecord, streak]);

  const handleCopyShare = () => {
    if (!shareCard) return;
    navigator.clipboard
      .writeText(shareCard)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  };

  const handlePostRedditComment = () => {
    if (!shareCard || !isDevvitConnected) return;
    fetch('/api/share-comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareCard }),
    })
      .then((res) => {
        if (res.ok) setCommentPosted(true);
      })
      .catch(() => {});
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Orbit size={18} strokeWidth={1.5} />
          </div>
          <div className="brand-title-row">
            <h1 className="brand-name">OrbitDraft Daily</h1>
            <span className="brand-meta mono">
              {mode === 'daily'
                ? `#${puzzle.puzzleNumber} · ${puzzle.dateKey}`
                : `Practice #${practiceIndex}`}
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="stat-chip">
            <span>Streak</span>
            <strong className="mono">{streak}d</strong>
          </div>
          <div className="stat-chip">
            <span>Launches</span>
            <strong className="mono">
              {attempts.length}/{puzzle.parLaunches}
            </strong>
          </div>

          <button
            type="button"
            className={`btn ${mode === 'practice' ? 'btn-active' : ''}`}
            onClick={() => {
              if (mode === 'daily') {
                setMode('practice');
                loadPuzzleState('practice', selectedDate);
              } else {
                setMode('daily');
                loadPuzzleState('daily', selectedDate);
              }
            }}
          >
            <Compass size={16} strokeWidth={1.5} />
            <span>{mode === 'practice' ? 'Daily' : 'Practice'}</span>
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => setModal('archive')}
            aria-label="Open daily archive"
          >
            <Calendar size={16} strokeWidth={1.5} />
            <span>Archive</span>
          </button>

          {isDevvitConnected && (
            <button
              type="button"
              className="btn"
              onClick={() => setModal('leaderboard')}
              aria-label="Open leaderboard"
            >
              <Trophy size={16} strokeWidth={1.5} />
              <span>Ranks</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSoundEnabled((s) => !s)}
            aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
          >
            {soundEnabled ? (
              <Volume2 size={16} strokeWidth={1.5} />
            ) : (
              <VolumeX size={16} strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setModal('help')}
            aria-label="How to play"
          >
            <HelpCircle size={16} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <main className="workspace-grid">
        <section className="chart-panel" aria-label="Orbital navigation chart">
          <div className="chart-header">
            <div className="chart-title-group">
              <span className="sector-name">{puzzle.sectorName}</span>
              <span className="brand-meta mono">Par {puzzle.parLaunches}</span>
            </div>

            <div className="beacon-strip">
              {puzzle.beacons.map((b) => {
                const captured =
                  activeFlight && currentPoint
                    ? activeFlight.capturedBeacons.some(
                        (ev) => ev.id === b.id && ev.t <= currentPoint.t + 1e-6
                      )
                    : false;
                const isNext = !captured && b.order === capturedCountNow + 1;
                return (
                  <span
                    key={b.id}
                    className={`beacon-pill mono ${captured ? 'captured' : isNext ? 'next' : ''}`}
                  >
                    {b.label}
                  </span>
                );
              })}
              <span
                className={`beacon-pill mono ${
                  activeFlight?.status === 'docked' && !isFlying ? 'captured' : ''
                }`}
              >
                Dock
              </span>
            </div>
          </div>

          <OrbitCanvas
            puzzle={puzzle}
            params={params}
            previewPoints={previewPoints}
            activeFlight={activeFlight}
            animIndex={animIndex}
            isFlying={isFlying}
            priorTrails={priorTrails}
            ghostPoints={ghostSimulation.points}
            showGhost={showGhost}
            isSolved={Boolean(solvedRecord)}
            onAimChange={(next) => {
              if (!isFlying && !solvedRecord) setParams(next);
            }}
          />

          <div className="chart-footer">
            <div className="legend-row">
              <span className="legend-item">
                <span className="legend-dot" style={{ backgroundColor: '#38bdf8' }} />
                <span>Preview arc (3.2s RK4)</span>
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ backgroundColor: '#e5484d' }} />
                <span>Roche crash limit</span>
              </span>
              {showGhost && (
                <span className="legend-item">
                  <span className="legend-dot" style={{ backgroundColor: '#e5a93c' }} />
                  <span>Ghost optimal reference</span>
                </span>
              )}
            </div>
            <span>Drag chart handle or adjust sliders to aim</span>
          </div>
        </section>

        <aside className="console-stack" aria-label="Launch and telemetry console">
          <section className="panel-card">
            <div className="panel-title-row">
              <h2 className="panel-title">Launch vector</h2>
              {(solvedRecord || mode === 'practice') && (
                <button
                  type="button"
                  className={`btn ${showGhost ? 'btn-active' : ''}`}
                  onClick={() => setShowGhost((g) => !g)}
                >
                  <Eye size={16} strokeWidth={1.5} />
                  <span>Ghost</span>
                </button>
              )}
            </div>

            <div className="control-block">
              <div className="control-label-row">
                <label htmlFor="angle-slider">Azimuth angle</label>
                <span className="control-value mono">
                  {params.angleDeg >= 0 ? `+${params.angleDeg.toFixed(1)}` : params.angleDeg.toFixed(1)} deg
                </span>
              </div>
              <div className="slider-row">
                <button
                  type="button"
                  className="nudge-btn"
                  disabled={isFlying || Boolean(solvedRecord)}
                  aria-label="Decrease angle"
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      angleDeg: Math.max(MIN_ANGLE_DEG, Math.round((p.angleDeg - 0.5) * 10) / 10),
                    }))
                  }
                >
                  <Minus size={14} strokeWidth={1.5} />
                </button>
                <input
                  id="angle-slider"
                  className="instrument-slider"
                  type="range"
                  min={MIN_ANGLE_DEG}
                  max={MAX_ANGLE_DEG}
                  step={0.5}
                  value={params.angleDeg}
                  disabled={isFlying || Boolean(solvedRecord)}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, angleDeg: parseFloat(e.target.value) }))
                  }
                />
                <button
                  type="button"
                  className="nudge-btn"
                  disabled={isFlying || Boolean(solvedRecord)}
                  aria-label="Increase angle"
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      angleDeg: Math.min(MAX_ANGLE_DEG, Math.round((p.angleDeg + 0.5) * 10) / 10),
                    }))
                  }
                >
                  <Plus size={14} strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <div className="control-block">
              <div className="control-label-row">
                <label htmlFor="deltav-slider">Impulse burn</label>
                <span className="control-value mono">{params.deltaV.toFixed(0)} m/s</span>
              </div>
              <div className="slider-row">
                <button
                  type="button"
                  className="nudge-btn"
                  disabled={isFlying || Boolean(solvedRecord)}
                  aria-label="Decrease delta-V"
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      deltaV: Math.max(MIN_DELTA_V, p.deltaV - 1),
                    }))
                  }
                >
                  <Minus size={14} strokeWidth={1.5} />
                </button>
                <input
                  id="deltav-slider"
                  className="instrument-slider"
                  type="range"
                  min={MIN_DELTA_V}
                  max={MAX_DELTA_V}
                  step={1}
                  value={params.deltaV}
                  disabled={isFlying || Boolean(solvedRecord)}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, deltaV: parseFloat(e.target.value) }))
                  }
                />
                <button
                  type="button"
                  className="nudge-btn"
                  disabled={isFlying || Boolean(solvedRecord)}
                  aria-label="Increase delta-V"
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      deltaV: Math.min(MAX_DELTA_V, p.deltaV + 1),
                    }))
                  }
                >
                  <Plus size={14} strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <div className="action-row">
              {solvedRecord && mode === 'practice' ? (
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => {
                    const next = practiceIndex + 1;
                    setPracticeIndex(next);
                    loadPuzzleState('practice', selectedDate);
                  }}
                >
                  <Play size={16} strokeWidth={1.5} />
                  <span>Next practice sector</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isFlying || Boolean(solvedRecord)}
                  onClick={handleLaunch}
                >
                  <Play size={16} strokeWidth={1.5} />
                  <span>{isFlying ? 'In flight' : solvedRecord ? 'Dock locked' : 'Launch burn'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn"
                style={{ height: 40 }}
                disabled={isFlying}
                onClick={handleReset}
                aria-label="Clear flight trails"
              >
                <RotateCcw size={16} strokeWidth={1.5} />
              </button>
            </div>
          </section>

          <section className="panel-card">
            <div className="panel-title-row">
              <h2 className="panel-title">Telemetry</h2>
              <span className="brand-meta mono">RK4 dt 0.025s</span>
            </div>

            <div
              className={`status-banner ${
                !isFlying && activeFlight?.status === 'docked'
                  ? 'docked'
                  : !isFlying && activeFlight?.status === 'crashed'
                    ? 'crashed'
                    : ''
              }`}
            >
              <span>{formatStatusText(activeFlight, isFlying)}</span>
              {solvedRecord && (
                <span className="mono" style={{ fontWeight: 600 }}>
                  {solvedRecord.medal}
                </span>
              )}
            </div>

            <div className="telemetry-grid">
              <div className="metric-box">
                <span className="metric-label">Flight time</span>
                <span className="metric-val mono">
                  {currentPoint ? formatFlightTime(currentPoint.t) : '0.00s'}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Velocity</span>
                <span className="metric-val mono">
                  {currentPoint ? `${currentPoint.speed.toFixed(1)} m/s` : `${params.deltaV.toFixed(0)} m/s`}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Beacons</span>
                <span className="metric-val mono">
                  {capturedCountNow}/{puzzle.beacons.length}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Ghost ref</span>
                <span className="metric-val mono">
                  {solvedRecord || showGhost
                    ? `${puzzle.optimal.deltaV} m/s · ${formatFlightTime(puzzle.optimal.flightTime)}`
                    : 'Locked'}
                </span>
              </div>
            </div>
          </section>

          {solvedRecord ? (
            <section className="panel-card">
              <div className="panel-title-row">
                <h2 className="panel-title">Mission report</h2>
                <span className="beacon-pill captured mono">
                  <Award size={14} strokeWidth={1.5} />
                  {solvedRecord.medal} · {solvedRecord.launches}/{puzzle.parLaunches}
                </span>
              </div>

              <pre className="share-box mono">{shareCard}</pre>

              <div className="action-row">
                <button type="button" className="btn btn-accent" onClick={handleCopyShare}>
                  {copied ? (
                    <Check size={16} strokeWidth={1.5} />
                  ) : (
                    <Copy size={16} strokeWidth={1.5} />
                  )}
                  <span>{copied ? 'Copied summary' : 'Copy share card'}</span>
                </button>

                {isDevvitConnected && (
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 40 }}
                    disabled={commentPosted}
                    onClick={handlePostRedditComment}
                  >
                    <Send size={16} strokeWidth={1.5} />
                    <span>{commentPosted ? 'Posted' : 'Comment'}</span>
                  </button>
                )}
              </div>
            </section>
          ) : (
            <section className="panel-card">
              <div className="panel-title-row">
                <h2 className="panel-title">Flight log</h2>
                <span className="brand-meta mono">
                  {attempts.length} {attempts.length === 1 ? 'burn' : 'burns'}
                </span>
              </div>

              {attempts.length === 0 ? (
                <div className="status-banner">
                  <span>Graze beacons in order, then enter Dock</span>
                </div>
              ) : (
                <div className="attempt-list">
                  {[...attempts].reverse().map((a) => (
                    <div
                      key={a.attemptNumber}
                      className={`attempt-row mono ${a.status === 'docked' ? 'win' : ''}`}
                    >
                      <span>#{a.attemptNumber}</span>
                      <span>
                        {a.angleDeg >= 0 ? `+${a.angleDeg}` : a.angleDeg} deg · {a.deltaV} m/s
                      </span>
                      <span>
                        {a.beaconsCaptured}/{a.totalBeacons} · {formatFlightTime(a.flightTime)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </aside>
      </main>

      {modal === 'help' && (
        <div className="modal-backdrop" onClick={() => setModal('none')}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Flight manual</h2>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setModal('none')}
                aria-label="Close help"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              Plot a single impulse burn from the launch pad. Gravity wells curve your path using
              4th-order Runge-Kutta orbital integration.
            </p>
            <div className="table-list">
              <div className="table-row">
                <span className="mono">1</span>
                <span>Graze relay beacons in numerical order</span>
                <span className="mono" style={{ color: 'var(--accent)' }}>
                  B1 to B2
                </span>
                <span />
              </div>
              <div className="table-row">
                <span className="mono">2</span>
                <span>Avoid planetary Roche crash rings</span>
                <span className="mono" style={{ color: 'var(--negative)' }}>
                  Red ring
                </span>
                <span />
              </div>
              <div className="table-row">
                <span className="mono">3</span>
                <span>Enter target Dock within 3 launches for Par</span>
                <span className="mono" style={{ color: 'var(--positive)' }}>
                  Gold 1-2 · Silver 3
                </span>
                <span />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', color: 'var(--text-muted)' }}>
              <span>
                <span className="keycap mono">Left/Right</span> Azimuth
              </span>
              <span>
                <span className="keycap mono">Up/Down</span> Impulse
              </span>
              <span>
                <span className="keycap mono">Enter</span> Launch
              </span>
              <span>
                <span className="keycap mono">R</span> Clear trails
              </span>
            </div>
          </div>
        </div>
      )}

      {modal === 'archive' && (
        <div className="modal-backdrop" onClick={() => setModal('none')}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Daily archive</h2>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setModal('none')}
                aria-label="Close archive"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <div className="archive-grid">
              {recentDates.map((d) => {
                const solve = readLocalSolve(d);
                const isActive = mode === 'daily' && selectedDate === d;
                return (
                  <button
                    key={d}
                    type="button"
                    className={`archive-item mono ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setMode('daily');
                      setSelectedDate(d);
                      loadPuzzleState('daily', d);
                      setModal('none');
                    }}
                  >
                    <span>{d.slice(5)}</span>
                    <span style={{ color: solve ? 'var(--positive)' : 'var(--text-muted)' }}>
                      {solve ? solve.medal : 'Open'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {modal === 'leaderboard' && (
        <div className="modal-backdrop" onClick={() => setModal('none')}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Subreddit flight ranks</h2>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setModal('none')}
                aria-label="Close leaderboard"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            {leaderboard.length === 0 ? (
              <div className="status-banner">
                <span>No trajectories logged yet for {selectedDate}</span>
              </div>
            ) : (
              <div className="table-list">
                {leaderboard.map((row, idx) => (
                  <div key={row.username} className="table-row mono">
                    <span>#{idx + 1}</span>
                    <span style={{ color: row.username === username ? 'var(--accent)' : undefined }}>
                      u/{row.username}
                    </span>
                    <span>
                      {row.medal} ({row.launches})
                    </span>
                    <span>{formatFlightTime(row.flightTime)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
