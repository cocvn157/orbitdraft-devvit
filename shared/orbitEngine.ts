export const FIELD_WIDTH = 900;
export const FIELD_HEIGHT = 560;
export const PAR_LAUNCHES = 3;
export const DT = 0.025;
export const MAX_STEPS = 560; // 14.0 seconds simulated flight
export const PREVIEW_STEPS = 128; // 3.2 seconds real-time preview arc
export const MIN_ANGLE_DEG = -70;
export const MAX_ANGLE_DEG = 70;
export const MIN_DELTA_V = 100;
export const MAX_DELTA_V = 260;

export type PlanetKind = 'terrestrial' | 'gas' | 'dwarf';
export type MedalTier = 'Gold' | 'Silver' | 'Bronze';
export type SimulationStatus = 'docked' | 'crashed' | 'out_of_bounds' | 'fuel_exhausted';

export interface PlanetBody {
  id: string;
  name: string;
  x: number;
  y: number;
  mu: number;
  radius: number;
  rocheLimit: number;
  atmosphereRing: number;
  kind: PlanetKind;
}

export interface RelayBeacon {
  id: string;
  label: string;
  order: number;
  x: number;
  y: number;
  radius: number;
}

export interface TargetDock {
  x: number;
  y: number;
  outerRadius: number;
  innerRadius: number;
}

export interface LaunchParams {
  angleDeg: number;
  deltaV: number;
}

export interface OptimalReference {
  angleDeg: number;
  deltaV: number;
  flightTime: number;
  pathLength: number;
  totalDeflectionDeg: number;
}

export interface OrbitPuzzle {
  dateKey: string;
  puzzleNumber: number;
  sectorName: string;
  launchPos: { x: number; y: number };
  planets: PlanetBody[];
  beacons: RelayBeacon[];
  dock: TargetDock;
  parLaunches: number;
  optimal: OptimalReference;
}

export interface TrajectoryPoint {
  step: number;
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  kineticEnergy: number;
  potentialEnergy: number;
}

export interface CapturedBeaconEvent {
  id: string;
  order: number;
  t: number;
  x: number;
  y: number;
}

export interface SimulationResult {
  status: SimulationStatus;
  params: LaunchParams;
  points: TrajectoryPoint[];
  previewPoints: TrajectoryPoint[];
  capturedBeacons: CapturedBeaconEvent[];
  allBeaconsCaptured: boolean;
  crashedPlanetId: string | null;
  crashedPlanetName: string | null;
  flightTime: number;
  pathLength: number;
  maxSpeed: number;
  minSpeed: number;
  totalDeflectionDeg: number;
  minPlanetClearance: number;
  energyDriftRatio: number;
}

export interface LaunchAttemptSummary {
  attemptNumber: number;
  angleDeg: number;
  deltaV: number;
  status: SimulationStatus;
  beaconsCaptured: number;
  totalBeacons: number;
  flightTime: number;
}

const SECTOR_PREFIXES = [
  'Kepler',
  'Cygnus',
  'Vela',
  'Lyra',
  'Draco',
  'Altair',
  'Rigel',
  'Cetus',
  'Perseus',
  'Orion',
  'Carina',
  'Taurus',
];

const SECTOR_SUFFIXES = [
  'Drift',
  'Corridor',
  'Periapsis',
  'Transit',
  'Conjunction',
  'Arc',
  'Meridian',
  'Lagrangian',
];

const PLANET_CATALOG = [
  'Vesta',
  'Ceres',
  'Pallas',
  'Juno',
  'Hygiea',
  'Europa',
  'Ganymede',
  'Callisto',
  'Titan',
  'Enceladus',
  'Triton',
  'Oberon',
  'Io',
  'Rhea',
  'Dione',
  'Tethys',
];

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);

export function getUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPrevUtcDateKey(dateKey: string, daysBack = 1): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - daysBack));
  return getUtcDateKey(dt);
}

export function getRecentUtcDateKeys(count = 7, fromDateKey?: string): string[] {
  const base = fromDateKey ?? getUtcDateKey();
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    keys.push(getPrevUtcDateKey(base, i));
  }
  return keys;
}

export function getPuzzleNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const targetMs = Date.UTC(y, m - 1, d);
  const diffDays = Math.floor((targetMs - EPOCH_UTC_MS) / 86400000);
  return Math.max(1, diffDays + 1);
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr: string): () => number {
  let state = hashSeed(seedStr) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clampLaunchParams(params: LaunchParams): LaunchParams {
  return {
    angleDeg: Math.max(MIN_ANGLE_DEG, Math.min(MAX_ANGLE_DEG, Math.round(params.angleDeg * 10) / 10)),
    deltaV: Math.max(MIN_DELTA_V, Math.min(MAX_DELTA_V, Math.round(params.deltaV * 10) / 10)),
  };
}

function computeAcceleration(x: number, y: number, planets: PlanetBody[]): { ax: number; ay: number } {
  let ax = 0;
  let ay = 0;
  for (let i = 0; i < planets.length; i++) {
    const p = planets[i];
    const dx = p.x - x;
    const dy = p.y - y;
    const r2 = dx * dx + dy * dy;
    const safeR2 = r2 < 1e-4 ? 1e-4 : r2;
    const r = Math.sqrt(safeR2);
    const invR3 = p.mu / (safeR2 * r);
    ax += dx * invR3;
    ay += dy * invR3;
  }
  return { ax, ay };
}

function computePotentialEnergy(x: number, y: number, planets: PlanetBody[]): number {
  let pe = 0;
  for (let i = 0; i < planets.length; i++) {
    const p = planets[i];
    const dx = p.x - x;
    const dy = p.y - y;
    const r = Math.max(1e-2, Math.hypot(dx, dy));
    pe -= p.mu / r;
  }
  return pe;
}

function rk4Step(
  x: number,
  y: number,
  vx: number,
  vy: number,
  planets: PlanetBody[],
  dt: number
): { x: number; y: number; vx: number; vy: number } {
  const a1 = computeAcceleration(x, y, planets);
  const k1x = vx;
  const k1y = vy;
  const k1vx = a1.ax;
  const k1vy = a1.ay;

  const x2 = x + 0.5 * dt * k1x;
  const y2 = y + 0.5 * dt * k1y;
  const vx2 = vx + 0.5 * dt * k1vx;
  const vy2 = vy + 0.5 * dt * k1vy;
  const a2 = computeAcceleration(x2, y2, planets);
  const k2x = vx2;
  const k2y = vy2;
  const k2vx = a2.ax;
  const k2vy = a2.ay;

  const x3 = x + 0.5 * dt * k2x;
  const y3 = y + 0.5 * dt * k2y;
  const vx3 = vx + 0.5 * dt * k2vx;
  const vy3 = vy + 0.5 * dt * k2vy;
  const a3 = computeAcceleration(x3, y3, planets);
  const k3x = vx3;
  const k3y = vy3;
  const k3vx = a3.ax;
  const k3vy = a3.ay;

  const x4 = x + dt * k3x;
  const y4 = y + dt * k3y;
  const vx4 = vx + dt * k3vx;
  const vy4 = vy + dt * k3vy;
  const a4 = computeAcceleration(x4, y4, planets);
  const k4x = vx4;
  const k4y = vy4;
  const k4vx = a4.ax;
  const k4vy = a4.ay;

  return {
    x: x + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x),
    y: y + (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y),
    vx: vx + (dt / 6) * (k1vx + 2 * k2vx + 2 * k3vx + k4vx),
    vy: vy + (dt / 6) * (k1vy + 2 * k2vy + 2 * k3vy + k4vy),
  };
}

function wrapAngleDelta(deltaRad: number): number {
  let d = deltaRad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function simulateRawFlight(
  launchPos: { x: number; y: number },
  planets: PlanetBody[],
  rawParams: LaunchParams,
  maxSteps = MAX_STEPS
): {
  points: TrajectoryPoint[];
  crashedPlanet: PlanetBody | null;
  outOfBounds: boolean;
  minClearance: number;
  totalDeflectionDeg: number;
  pathLength: number;
  energyDriftRatio: number;
} {
  const params = clampLaunchParams(rawParams);
  const rad = (params.angleDeg * Math.PI) / 180;
  let x = launchPos.x;
  let y = launchPos.y;
  let vx = Math.cos(rad) * params.deltaV;
  let vy = Math.sin(rad) * params.deltaV;

  const initialSpeed = Math.hypot(vx, vy);
  const initialKe = 0.5 * initialSpeed * initialSpeed;
  const initialPe = computePotentialEnergy(x, y, planets);
  const initialTotalEnergy = initialKe + initialPe;

  const points: TrajectoryPoint[] = [
    {
      step: 0,
      t: 0,
      x,
      y,
      vx,
      vy,
      speed: initialSpeed,
      kineticEnergy: initialKe,
      potentialEnergy: initialPe,
    },
  ];

  let crashedPlanet: PlanetBody | null = null;
  let outOfBounds = false;
  let minClearance = Infinity;
  let pathLength = 0;
  let totalDeflectionRad = 0;
  let prevHeading = Math.atan2(vy, vx);
  let maxEnergyDrift = 0;

  for (let step = 1; step <= maxSteps; step++) {
    const next = rk4Step(x, y, vx, vy, planets, DT);
    pathLength += Math.hypot(next.x - x, next.y - y);
    x = next.x;
    y = next.y;
    vx = next.vx;
    vy = next.vy;

    const heading = Math.atan2(vy, vx);
    totalDeflectionRad += Math.abs(wrapAngleDelta(heading - prevHeading));
    prevHeading = heading;

    const speed = Math.hypot(vx, vy);
    const ke = 0.5 * speed * speed;
    const pe = computePotentialEnergy(x, y, planets);
    const totalEnergy = ke + pe;
    const denom = Math.max(1, Math.abs(initialTotalEnergy));
    const drift = Math.abs(totalEnergy - initialTotalEnergy) / denom;
    if (drift > maxEnergyDrift) maxEnergyDrift = drift;

    points.push({
      step,
      t: Number((step * DT).toFixed(3)),
      x,
      y,
      vx,
      vy,
      speed,
      kineticEnergy: ke,
      potentialEnergy: pe,
    });

    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const dist = Math.hypot(x - p.x, y - p.y);
      const clearance = dist - p.rocheLimit;
      if (clearance < minClearance) minClearance = clearance;
      if (dist <= p.rocheLimit) {
        crashedPlanet = p;
        break;
      }
    }
    if (crashedPlanet) break;

    if (x < 0 || x > FIELD_WIDTH || y < 0 || y > FIELD_HEIGHT) {
      outOfBounds = true;
      break;
    }
  }

  return {
    points,
    crashedPlanet,
    outOfBounds,
    minClearance: Number.isFinite(minClearance) ? minClearance : 0,
    totalDeflectionDeg: (totalDeflectionRad * 180) / Math.PI,
    pathLength,
    energyDriftRatio: maxEnergyDrift,
  };
}

export function simulateTrajectory(
  puzzle: OrbitPuzzle,
  rawParams: LaunchParams,
  maxSteps = MAX_STEPS
): SimulationResult {
  const params = clampLaunchParams(rawParams);
  const rad = (params.angleDeg * Math.PI) / 180;
  let x = puzzle.launchPos.x;
  let y = puzzle.launchPos.y;
  let vx = Math.cos(rad) * params.deltaV;
  let vy = Math.sin(rad) * params.deltaV;

  const initialSpeed = Math.hypot(vx, vy);
  const initialKe = 0.5 * initialSpeed * initialSpeed;
  const initialPe = computePotentialEnergy(x, y, puzzle.planets);
  const initialTotalEnergy = initialKe + initialPe;

  const points: TrajectoryPoint[] = [
    {
      step: 0,
      t: 0,
      x,
      y,
      vx,
      vy,
      speed: initialSpeed,
      kineticEnergy: initialKe,
      potentialEnergy: initialPe,
    },
  ];

  const sortedBeacons = [...puzzle.beacons].sort((a, b) => a.order - b.order);
  const capturedBeacons: CapturedBeaconEvent[] = [];
  let nextBeaconIdx = 0;

  let status: SimulationStatus = 'fuel_exhausted';
  let crashedPlanetId: string | null = null;
  let crashedPlanetName: string | null = null;
  let minPlanetClearance = Infinity;
  let pathLength = 0;
  let maxSpeed = initialSpeed;
  let minSpeed = initialSpeed;
  let totalDeflectionRad = 0;
  let prevHeading = Math.atan2(vy, vx);
  let maxEnergyDrift = 0;

  for (let step = 1; step <= maxSteps; step++) {
    const next = rk4Step(x, y, vx, vy, puzzle.planets, DT);
    pathLength += Math.hypot(next.x - x, next.y - y);
    x = next.x;
    y = next.y;
    vx = next.vx;
    vy = next.vy;

    const heading = Math.atan2(vy, vx);
    totalDeflectionRad += Math.abs(wrapAngleDelta(heading - prevHeading));
    prevHeading = heading;

    const speed = Math.hypot(vx, vy);
    if (speed > maxSpeed) maxSpeed = speed;
    if (speed < minSpeed) minSpeed = speed;

    const ke = 0.5 * speed * speed;
    const pe = computePotentialEnergy(x, y, puzzle.planets);
    const totalEnergy = ke + pe;
    const denom = Math.max(1, Math.abs(initialTotalEnergy));
    const drift = Math.abs(totalEnergy - initialTotalEnergy) / denom;
    if (drift > maxEnergyDrift) maxEnergyDrift = drift;

    const t = Number((step * DT).toFixed(3));
    points.push({
      step,
      t,
      x,
      y,
      vx,
      vy,
      speed,
      kineticEnergy: ke,
      potentialEnergy: pe,
    });

    // Check planet Roche crash limit first
    let crashed = false;
    for (let i = 0; i < puzzle.planets.length; i++) {
      const p = puzzle.planets[i];
      const dist = Math.hypot(x - p.x, y - p.y);
      const clearance = dist - p.rocheLimit;
      if (clearance < minPlanetClearance) minPlanetClearance = clearance;
      if (dist <= p.rocheLimit) {
        status = 'crashed';
        crashedPlanetId = p.id;
        crashedPlanetName = p.name;
        crashed = true;
        break;
      }
    }
    if (crashed) break;

    // Sequential beacon capture
    if (nextBeaconIdx < sortedBeacons.length) {
      const targetBeacon = sortedBeacons[nextBeaconIdx];
      const distToBeacon = Math.hypot(x - targetBeacon.x, y - targetBeacon.y);
      if (distToBeacon <= targetBeacon.radius) {
        capturedBeacons.push({
          id: targetBeacon.id,
          order: targetBeacon.order,
          t,
          x,
          y,
        });
        nextBeaconIdx++;
      }
    }

    // Target dock entry (only succeeds once all beacons are captured in order)
    if (nextBeaconIdx === sortedBeacons.length) {
      const distToDock = Math.hypot(x - puzzle.dock.x, y - puzzle.dock.y);
      if (distToDock <= puzzle.dock.outerRadius) {
        status = 'docked';
        break;
      }
    }

    if (x < 0 || x > FIELD_WIDTH || y < 0 || y > FIELD_HEIGHT) {
      status = 'out_of_bounds';
      break;
    }
  }

  return {
    status,
    params,
    points,
    previewPoints: points.slice(0, Math.min(points.length, PREVIEW_STEPS + 1)),
    capturedBeacons,
    allBeaconsCaptured: nextBeaconIdx === sortedBeacons.length,
    crashedPlanetId,
    crashedPlanetName,
    flightTime: points[points.length - 1].t,
    pathLength,
    maxSpeed,
    minSpeed,
    totalDeflectionDeg: (totalDeflectionRad * 180) / Math.PI,
    minPlanetClearance: Number.isFinite(minPlanetClearance) ? minPlanetClearance : 0,
    energyDriftRatio: maxEnergyDrift,
  };
}

export function previewTrajectory(puzzle: OrbitPuzzle, rawParams: LaunchParams): TrajectoryPoint[] {
  return simulateTrajectory(puzzle, rawParams, PREVIEW_STEPS).points;
}

function buildCandidateSystem(rng: () => number, planetCount: number): {
  launchPos: { x: number; y: number };
  planets: PlanetBody[];
} {
  const launchY = Math.round(145 + rng() * 270);
  const launchPos = { x: 84, y: launchY };
  const kinds: PlanetKind[] = ['gas', 'terrestrial', 'dwarf'];
  const usedNames = new Set<string>();
  const planets: PlanetBody[] = [];

  for (let i = 0; i < planetCount; i++) {
    let placed = false;
    for (let retry = 0; retry < 30 && !placed; retry++) {
      const xMin = i === 0 ? 270 : i === 1 ? 450 : 580;
      const xMax = i === 0 ? 430 : i === 1 ? 620 : 720;
      const px = Math.round(xMin + rng() * (xMax - xMin));
      const py = Math.round(115 + rng() * 330);
      const radius = i === 0 ? Math.round(24 + rng() * 10) : Math.round(18 + rng() * 10);
      const rocheLimit = Math.round(radius * 1.24);
      const atmosphereRing = Math.round(radius * 2.15);
      const mu = Math.round((560000 + rng() * 720000) * (radius / 26));

      const distLaunch = Math.hypot(px - launchPos.x, py - launchPos.y);
      if (distLaunch < rocheLimit + 115) continue;

      let overlaps = false;
      for (const other of planets) {
        if (Math.hypot(px - other.x, py - other.y) < rocheLimit + other.rocheLimit + 115) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      let name = PLANET_CATALOG[Math.floor(rng() * PLANET_CATALOG.length)];
      while (usedNames.has(name)) {
        name = PLANET_CATALOG[Math.floor(rng() * PLANET_CATALOG.length)];
      }
      usedNames.add(name);

      planets.push({
        id: `p${i + 1}`,
        name,
        x: px,
        y: py,
        mu,
        radius,
        rocheLimit,
        atmosphereRing,
        kind: kinds[i % kinds.length],
      });
      placed = true;
    }
  }

  return { launchPos, planets };
}

interface CandidateArc {
  angleDeg: number;
  deltaV: number;
  points: TrajectoryPoint[];
  dockIdx: number;
  totalDeflectionDeg: number;
  pathLength: number;
  score: number;
}

function findSlingshotCandidate(
  launchPos: { x: number; y: number },
  planets: PlanetBody[]
): CandidateArc | null {
  let best: CandidateArc | null = null;

  for (let angleDeg = -58; angleDeg <= 58; angleDeg += 4) {
    for (let deltaV = 120; deltaV <= 235; deltaV += 9) {
      const flight = simulateRawFlight(launchPos, planets, { angleDeg, deltaV }, 420);
      if (flight.crashedPlanet) continue;
      if (flight.minClearance < 9) continue;

      // Scan trajectory points in the right-hand target zone
      let dockIdx = -1;
      for (let idx = 175; idx < flight.points.length; idx++) {
        const pt = flight.points[idx];
        if (pt.x >= 680 && pt.x <= 835 && pt.y >= 75 && pt.y <= FIELD_HEIGHT - 75) {
          // Ensure dock is well clear of all planets
          let safeFromPlanets = true;
          for (const p of planets) {
            if (Math.hypot(pt.x - p.x, pt.y - p.y) < p.rocheLimit + 65) {
              safeFromPlanets = false;
              break;
            }
          }
          if (safeFromPlanets) {
            dockIdx = idx;
            break;
          }
        }
      }
      if (dockIdx < 0) continue;

      // Compute heading deflection up to dockIdx
      let deflectionRad = 0;
      let prevH = Math.atan2(flight.points[0].vy, flight.points[0].vx);
      let segLen = 0;
      for (let i = 1; i <= dockIdx; i++) {
        const pt = flight.points[i];
        segLen += Math.hypot(pt.x - flight.points[i - 1].x, pt.y - flight.points[i - 1].y);
        const h = Math.atan2(pt.vy, pt.vx);
        deflectionRad += Math.abs(wrapAngleDelta(h - prevH));
        prevH = h;
      }
      const deflectionDeg = (deflectionRad * 180) / Math.PI;
      if (deflectionDeg < 26 || deflectionDeg > 175) continue;

      // Favor smooth, interesting gravity bends with good clearance
      const clearanceBonus = Math.min(35, flight.minClearance);
      const score = deflectionDeg * 1.4 + clearanceBonus * 1.1 - Math.abs(angleDeg) * 0.2;
      if (!best || score > best.score) {
        best = {
          angleDeg,
          deltaV,
          points: flight.points,
          dockIdx,
          totalDeflectionDeg: deflectionDeg,
          pathLength: segLen,
          score,
        };
      }
    }
  }

  return best;
}

function buildFallbackPuzzle(dateKey: string, puzzleNumber: number, sectorName: string): OrbitPuzzle {
  const launchPos = { x: 84, y: 290 };
  const planets: PlanetBody[] = [
    {
      id: 'p1',
      name: 'Vesta',
      x: 370,
      y: 235,
      mu: 780000,
      radius: 28,
      rocheLimit: 35,
      atmosphereRing: 60,
      kind: 'gas',
    },
    {
      id: 'p2',
      name: 'Ceres',
      x: 590,
      y: 355,
      mu: 640000,
      radius: 22,
      rocheLimit: 27,
      atmosphereRing: 47,
      kind: 'terrestrial',
    },
  ];

  const candidate = findSlingshotCandidate(launchPos, planets)!;
  const dockPt = candidate.points[candidate.dockIdx];
  const idx1 = Math.floor(candidate.dockIdx * 0.32);
  const idx2 = Math.floor(candidate.dockIdx * 0.66);

  const puzzle: OrbitPuzzle = {
    dateKey,
    puzzleNumber,
    sectorName,
    launchPos,
    planets,
    beacons: [
      {
        id: 'b1',
        label: 'B1',
        order: 1,
        x: Math.round(candidate.points[idx1].x),
        y: Math.round(candidate.points[idx1].y),
        radius: 22,
      },
      {
        id: 'b2',
        label: 'B2',
        order: 2,
        x: Math.round(candidate.points[idx2].x),
        y: Math.round(candidate.points[idx2].y),
        radius: 22,
      },
    ],
    dock: {
      x: Math.round(dockPt.x),
      y: Math.round(dockPt.y),
      outerRadius: 28,
      innerRadius: 12,
    },
    parLaunches: PAR_LAUNCHES,
    optimal: {
      angleDeg: candidate.angleDeg,
      deltaV: candidate.deltaV,
      flightTime: dockPt.t,
      pathLength: Math.round(candidate.pathLength),
      totalDeflectionDeg: Math.round(candidate.totalDeflectionDeg * 10) / 10,
    },
  };
  return puzzle;
}

export function generateDailyPuzzle(dateKey: string = getUtcDateKey()): OrbitPuzzle {
  const puzzleNumber = getPuzzleNumber(dateKey);
  const rng = createRng(`orbitdraft:daily:${dateKey}`);
  const prefix = SECTOR_PREFIXES[Math.floor(rng() * SECTOR_PREFIXES.length)];
  const suffix = SECTOR_SUFFIXES[Math.floor(rng() * SECTOR_SUFFIXES.length)];
  const sectorName = `${prefix} ${suffix}`;

  const beaconCount = puzzleNumber % 3 === 0 ? 3 : 2;
  const planetCount = puzzleNumber % 2 === 0 ? 3 : 2;

  for (let attempt = 0; attempt < 24; attempt++) {
    const attemptRng = createRng(`orbitdraft:daily:${dateKey}:attempt:${attempt}`);
    const system = buildCandidateSystem(attemptRng, planetCount);
    if (system.planets.length < 2) continue;

    const candidate = findSlingshotCandidate(system.launchPos, system.planets);
    if (!candidate) continue;

    const fractions = beaconCount === 3 ? [0.27, 0.54, 0.78] : [0.34, 0.68];
    const beacons: RelayBeacon[] = fractions.map((frac, idx) => {
      const pt = candidate.points[Math.floor(candidate.dockIdx * frac)];
      return {
        id: `b${idx + 1}`,
        label: `B${idx + 1}`,
        order: idx + 1,
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        radius: 22,
      };
    });

    const dockPt = candidate.points[candidate.dockIdx];
    const puzzle: OrbitPuzzle = {
      dateKey,
      puzzleNumber,
      sectorName,
      launchPos: system.launchPos,
      planets: system.planets,
      beacons,
      dock: {
        x: Math.round(dockPt.x),
        y: Math.round(dockPt.y),
        outerRadius: 28,
        innerRadius: 12,
      },
      parLaunches: PAR_LAUNCHES,
      optimal: {
        angleDeg: candidate.angleDeg,
        deltaV: candidate.deltaV,
        flightTime: dockPt.t,
        pathLength: Math.round(candidate.pathLength),
        totalDeflectionDeg: Math.round(candidate.totalDeflectionDeg * 10) / 10,
      },
    };

    const verify = simulateTrajectory(puzzle, {
      angleDeg: candidate.angleDeg,
      deltaV: candidate.deltaV,
    });

    if (verify.status === 'docked' && verify.allBeaconsCaptured) {
      puzzle.optimal.flightTime = verify.flightTime;
      puzzle.optimal.pathLength = Math.round(verify.pathLength);
      puzzle.optimal.totalDeflectionDeg = Math.round(verify.totalDeflectionDeg * 10) / 10;
      return puzzle;
    }
  }

  return buildFallbackPuzzle(dateKey, puzzleNumber, sectorName);
}

export function generatePracticePuzzle(seedIndex: number): OrbitPuzzle {
  const safeIndex = Math.max(1, Math.floor(seedIndex));
  const year = 2027 + Math.floor(safeIndex / 365);
  const dayOfYear = (safeIndex % 365) + 1;
  const dt = new Date(Date.UTC(year, 0, dayOfYear));
  const puzzle = generateDailyPuzzle(getUtcDateKey(dt));
  return {
    ...puzzle,
    puzzleNumber: safeIndex,
  };
}

export function computeMedalTier(launchCount: number): MedalTier {
  if (launchCount <= 2) return 'Gold';
  if (launchCount === 3) return 'Silver';
  return 'Bronze';
}

export function formatFlightTime(seconds: number): string {
  return `${seconds.toFixed(2)}s`;
}

export function buildSpoilerFreeShareCard(input: {
  puzzle: OrbitPuzzle;
  launchCount: number;
  attempts: LaunchAttemptSummary[];
  finalResult: SimulationResult;
  streak: number;
}): string {
  const { puzzle, launchCount, attempts, finalResult, streak } = input;
  const medal = computeMedalTier(launchCount);
  const statusGlyphs = attempts
    .map((a) => {
      if (a.status === 'docked') return '◎';
      if (a.status === 'crashed') return '✕';
      if (a.status === 'out_of_bounds') return '↗';
      return '○';
    })
    .join(' ');

  const beaconChain = puzzle.beacons.map((b) => `[${b.label}]`).join('—');
  const timeDelta = finalResult.flightTime - puzzle.optimal.flightTime;
  const timeDeltaStr = `${timeDelta >= 0 ? '+' : ''}${timeDelta.toFixed(2)}s vs Ghost`;

  return [
    `OrbitDraft Daily #${puzzle.puzzleNumber} (${puzzle.dateKey})`,
    `Sector: ${puzzle.sectorName} | ${medal} (${launchCount}/${puzzle.parLaunches} Par) | Streak: ${streak}d`,
    `Flight log: ${statusGlyphs}`,
    `Route: ${beaconChain}—[Dock] | Δv ${finalResult.params.deltaV} m/s · ${formatFlightTime(finalResult.flightTime)} (${timeDeltaStr})`,
    `Play: https://cocvn157.github.io/orbitdraft-devvit/`,
  ].join('\n');
}
