import { describe, expect, it } from 'vitest';
import {
  FIELD_HEIGHT,
  FIELD_WIDTH,
  MAX_ANGLE_DEG,
  MAX_DELTA_V,
  MIN_ANGLE_DEG,
  MIN_DELTA_V,
  PAR_LAUNCHES,
  PREVIEW_STEPS,
  buildSpoilerFreeShareCard,
  clampLaunchParams,
  computeMedalTier,
  formatFlightTime,
  generateDailyPuzzle,
  generatePracticePuzzle,
  getPrevUtcDateKey,
  getPuzzleNumber,
  getRecentUtcDateKeys,
  getUtcDateKey,
  previewTrajectory,
  simulateRawFlight,
  simulateTrajectory,
  type OrbitPuzzle,
} from '../shared/orbitEngine';

describe('Date utilities & puzzle indexing', () => {
  it('formats UTC date keys deterministically', () => {
    const dt = new Date(Date.UTC(2026, 11, 3, 23, 59, 0));
    expect(getUtcDateKey(dt)).toBe('2026-12-03');
  });

  it('computes previous UTC date keys across month and year boundaries', () => {
    expect(getPrevUtcDateKey('2026-03-01', 1)).toBe('2026-02-28');
    expect(getPrevUtcDateKey('2026-01-01', 1)).toBe('2025-12-31');
    expect(getPrevUtcDateKey('2026-12-03', 3)).toBe('2026-11-30');
  });

  it('returns recent UTC date keys in descending chronological order', () => {
    const keys = getRecentUtcDateKeys(5, '2026-12-03');
    expect(keys).toEqual([
      '2026-12-03',
      '2026-12-02',
      '2026-12-01',
      '2026-11-30',
      '2026-11-29',
    ]);
  });

  it('computes sequential puzzle numbers starting at #1 on 2026-01-01', () => {
    expect(getPuzzleNumber('2026-01-01')).toBe(1);
    expect(getPuzzleNumber('2026-01-02')).toBe(2);
    expect(getPuzzleNumber('2026-12-03')).toBe(337);
  });
});

describe('Parameter clamping & helper formatting', () => {
  it('clamps azimuth angle within [-70, 70]', () => {
    expect(clampLaunchParams({ angleDeg: -120, deltaV: 180 }).angleDeg).toBe(MIN_ANGLE_DEG);
    expect(clampLaunchParams({ angleDeg: 95, deltaV: 180 }).angleDeg).toBe(MAX_ANGLE_DEG);
  });

  it('clamps delta-V within [100, 260]', () => {
    expect(clampLaunchParams({ angleDeg: 0, deltaV: 10 }).deltaV).toBe(MIN_DELTA_V);
    expect(clampLaunchParams({ angleDeg: 0, deltaV: 999 }).deltaV).toBe(MAX_DELTA_V);
  });

  it('rounds launch parameters to 0.1 precision', () => {
    const clamped = clampLaunchParams({ angleDeg: 14.34, deltaV: 175.67 });
    expect(clamped.angleDeg).toBe(14.3);
    expect(clamped.deltaV).toBe(175.7);
  });

  it('computes Gold, Silver, and Bronze medals around 3-launch par', () => {
    expect(PAR_LAUNCHES).toBe(3);
    expect(computeMedalTier(1)).toBe('Gold');
    expect(computeMedalTier(2)).toBe('Gold');
    expect(computeMedalTier(3)).toBe('Silver');
    expect(computeMedalTier(4)).toBe('Bronze');
    expect(computeMedalTier(9)).toBe('Bronze');
  });

  it('formats flight time with two decimals', () => {
    expect(formatFlightTime(4.2)).toBe('4.20s');
    expect(formatFlightTime(10.126)).toBe('10.13s');
  });
});

describe('Daily puzzle generation determinism & solvability', () => {
  const sampleDates = [
    '2026-11-20',
    '2026-11-21',
    '2026-11-22',
    '2026-11-23',
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
    '2026-11-27',
    '2026-11-28',
    '2026-11-29',
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06',
    '2026-12-07',
    '2026-12-08',
    '2026-12-09',
    '2026-12-10',
    '2026-12-11',
    '2026-12-12',
    '2026-12-13',
    '2026-12-14',
  ];

  it('produces identical puzzles for the same UTC date key', () => {
    const a = generateDailyPuzzle('2026-12-03');
    const b = generateDailyPuzzle('2026-12-03');
    expect(a).toEqual(b);
  });

  it('produces distinct puzzles across consecutive dates', () => {
    const a = generateDailyPuzzle('2026-12-03');
    const b = generateDailyPuzzle('2026-12-04');
    expect(a.puzzleNumber).not.toBe(b.puzzleNumber);
    expect(a.planets[0].x !== b.planets[0].x || a.dock.y !== b.dock.y).toBe(true);
  });

  it.each(sampleDates)('guarantees solvability via optimal RK4 burn for %s', (dateKey) => {
    const puzzle = generateDailyPuzzle(dateKey);
    expect(puzzle.planets.length).toBeGreaterThanOrEqual(2);
    expect(puzzle.beacons.length).toBeGreaterThanOrEqual(2);
    expect(puzzle.beacons.length).toBeLessThanOrEqual(3);
    expect(puzzle.dock.x).toBeGreaterThan(puzzle.launchPos.x);
    expect(puzzle.dock.x).toBeLessThan(FIELD_WIDTH);
    expect(puzzle.dock.y).toBeGreaterThan(0);
    expect(puzzle.dock.y).toBeLessThan(FIELD_HEIGHT);

    const sim = simulateTrajectory(puzzle, {
      angleDeg: puzzle.optimal.angleDeg,
      deltaV: puzzle.optimal.deltaV,
    });
    expect(sim.status).toBe('docked');
    expect(sim.allBeaconsCaptured).toBe(true);
    expect(sim.capturedBeacons.map((b) => b.order)).toEqual(puzzle.beacons.map((b) => b.order));
    expect(sim.totalDeflectionDeg).toBeGreaterThanOrEqual(20);
  });

  it('generates deterministic practice puzzles', () => {
    const p1 = generatePracticePuzzle(7);
    const p1Again = generatePracticePuzzle(7);
    const p2 = generatePracticePuzzle(8);
    expect(p1).toEqual(p1Again);
    expect(p1.puzzleNumber).toBe(7);
    expect(p2.puzzleNumber).toBe(8);
    expect(p1.dateKey).not.toBe(p2.dateKey);
  });
});

describe('RK4 orbital physics & collision/boundary rules', () => {
  it('conserves specific orbital energy accurately during slingshot flyby', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const sim = simulateTrajectory(puzzle, {
      angleDeg: puzzle.optimal.angleDeg,
      deltaV: puzzle.optimal.deltaV,
    });
    expect(sim.energyDriftRatio).toBeLessThan(0.01);
  });

  it('curves trajectory significantly when passing near a gravity well', () => {
    const raw = simulateRawFlight(
      { x: 80, y: 280 },
      [
        {
          id: 'p1',
          name: 'TestWell',
          x: 340,
          y: 230,
          mu: 850000,
          radius: 24,
          rocheLimit: 30,
          atmosphereRing: 55,
          kind: 'gas',
        },
      ],
      { angleDeg: 0, deltaV: 165 },
      300
    );
    expect(raw.totalDeflectionDeg).toBeGreaterThan(20);
  });

  it('detects Roche crash limit when aimed directly at a planet', () => {
    const puzzle: OrbitPuzzle = {
      dateKey: '2026-12-03',
      puzzleNumber: 1,
      sectorName: 'Test Sector',
      launchPos: { x: 80, y: 280 },
      planets: [
        {
          id: 'p1',
          name: 'Vesta',
          x: 320,
          y: 280,
          mu: 700000,
          radius: 26,
          rocheLimit: 34,
          atmosphereRing: 60,
          kind: 'gas',
        },
      ],
      beacons: [
        { id: 'b1', label: 'B1', order: 1, x: 500, y: 280, radius: 22 },
      ],
      dock: { x: 740, y: 280, outerRadius: 28, innerRadius: 12 },
      parLaunches: 3,
      optimal: {
        angleDeg: -20,
        deltaV: 180,
        flightTime: 4,
        pathLength: 600,
        totalDeflectionDeg: 35,
      },
    };

    const crashSim = simulateTrajectory(puzzle, { angleDeg: 0, deltaV: 180 });
    expect(crashSim.status).toBe('crashed');
    expect(crashSim.crashedPlanetId).toBe('p1');
    expect(crashSim.crashedPlanetName).toBe('Vesta');
  });

  it('terminates out_of_bounds when launched steeply toward top or bottom edge', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const oob = simulateTrajectory(puzzle, { angleDeg: -68, deltaV: 250 });
    expect(oob.status).toBe('out_of_bounds');
    const last = oob.points[oob.points.length - 1];
    expect(last.y < 0 || last.y > FIELD_HEIGHT || last.x < 0 || last.x > FIELD_WIDTH).toBe(true);
  });

  it('enforces sequential beacon order and prevents docking before capturing B1 then B2', () => {
    const puzzle: OrbitPuzzle = {
      dateKey: '2026-12-03',
      puzzleNumber: 2,
      sectorName: 'Order Check',
      launchPos: { x: 80, y: 280 },
      planets: [
        {
          id: 'p1',
          name: 'Ceres',
          x: 450,
          y: 90,
          mu: 1000,
          radius: 16,
          rocheLimit: 20,
          atmosphereRing: 36,
          kind: 'dwarf',
        },
      ],
      beacons: [
        // B1 is off the horizontal path, B2 and Dock are on y=280
        { id: 'b1', label: 'B1', order: 1, x: 260, y: 120, radius: 20 },
        { id: 'b2', label: 'B2', order: 2, x: 420, y: 280, radius: 24 },
      ],
      dock: { x: 640, y: 280, outerRadius: 28, innerRadius: 12 },
      parLaunches: 3,
      optimal: {
        angleDeg: 0,
        deltaV: 200,
        flightTime: 3,
        pathLength: 560,
        totalDeflectionDeg: 1,
      },
    };

    const sim = simulateTrajectory(puzzle, { angleDeg: 0, deltaV: 220 });
    expect(sim.capturedBeacons.length).toBe(0);
    expect(sim.allBeaconsCaptured).toBe(false);
    expect(sim.status).toBe('out_of_bounds');
  });

  it('captures beacons in ascending order and then docks cleanly', () => {
    const puzzle: OrbitPuzzle = {
      dateKey: '2026-12-03',
      puzzleNumber: 3,
      sectorName: 'Clean Chain',
      launchPos: { x: 80, y: 280 },
      planets: [
        {
          id: 'p1',
          name: 'Ceres',
          x: 450,
          y: 80,
          mu: 500,
          radius: 16,
          rocheLimit: 20,
          atmosphereRing: 36,
          kind: 'dwarf',
        },
      ],
      beacons: [
        { id: 'b1', label: 'B1', order: 1, x: 240, y: 280, radius: 22 },
        { id: 'b2', label: 'B2', order: 2, x: 420, y: 280, radius: 22 },
      ],
      dock: { x: 620, y: 280, outerRadius: 28, innerRadius: 12 },
      parLaunches: 3,
      optimal: {
        angleDeg: 0,
        deltaV: 220,
        flightTime: 2.5,
        pathLength: 540,
        totalDeflectionDeg: 1,
      },
    };

    const sim = simulateTrajectory(puzzle, { angleDeg: 0, deltaV: 220 });
    expect(sim.status).toBe('docked');
    expect(sim.allBeaconsCaptured).toBe(true);
    expect(sim.capturedBeacons.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(sim.capturedBeacons[0].t).toBeLessThan(sim.capturedBeacons[1].t);
  });

  it('truncates previewTrajectory to PREVIEW_STEPS + 1 points', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const preview = previewTrajectory(puzzle, {
      angleDeg: puzzle.optimal.angleDeg,
      deltaV: puzzle.optimal.deltaV,
    });
    expect(preview.length).toBeLessThanOrEqual(PREVIEW_STEPS + 1);
    expect(preview.length).toBeGreaterThan(10);
  });
});

describe('Spoiler-free Reddit share card', () => {
  it('formats complete share summary without leaking launch azimuth angle', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const finalResult = simulateTrajectory(puzzle, {
      angleDeg: puzzle.optimal.angleDeg,
      deltaV: puzzle.optimal.deltaV,
    });

    const card = buildSpoilerFreeShareCard({
      puzzle,
      launchCount: 2,
      attempts: [
        {
          attemptNumber: 1,
          angleDeg: 15,
          deltaV: 150,
          status: 'crashed',
          beaconsCaptured: 1,
          totalBeacons: puzzle.beacons.length,
          flightTime: 2.8,
        },
        {
          attemptNumber: 2,
          angleDeg: puzzle.optimal.angleDeg,
          deltaV: puzzle.optimal.deltaV,
          status: 'docked',
          beaconsCaptured: puzzle.beacons.length,
          totalBeacons: puzzle.beacons.length,
          flightTime: finalResult.flightTime,
        },
      ],
      finalResult,
      streak: 4,
    });

    expect(card).toContain(`OrbitDraft Daily #${puzzle.puzzleNumber} (2026-12-03)`);
    expect(card).toContain('Gold (2/3 Par)');
    expect(card).toContain('Streak: 4d');
    expect(card).toContain('Flight log: ✕ ◎');
    expect(card).toContain('https://cocvn157.github.io/orbitdraft-devvit/');
    expect(card).not.toContain('deg');
  });
});
