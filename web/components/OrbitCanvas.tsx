import { useRef, useState } from 'react';
import {
  FIELD_HEIGHT,
  FIELD_WIDTH,
  MAX_ANGLE_DEG,
  MAX_DELTA_V,
  MIN_ANGLE_DEG,
  MIN_DELTA_V,
  type LaunchParams,
  type OrbitPuzzle,
  type PlanetKind,
  type SimulationResult,
  type TrajectoryPoint,
} from '../../shared/orbitEngine';

interface OrbitCanvasProps {
  puzzle: OrbitPuzzle;
  params: LaunchParams;
  previewPoints: TrajectoryPoint[];
  activeFlight: SimulationResult | null;
  animIndex: number;
  isFlying: boolean;
  priorTrails: SimulationResult[];
  ghostPoints: TrajectoryPoint[] | null;
  showGhost: boolean;
  isSolved: boolean;
  onAimChange: (next: LaunchParams) => void;
}

const PLANET_COLORS: Record<PlanetKind, { light: string; dark: string; rim: string }> = {
  gas: { light: '#d7a96f', dark: '#5e4124', rim: 'rgba(215, 169, 111, 0.36)' },
  terrestrial: { light: '#7fa2c9', dark: '#27384d', rim: 'rgba(127, 162, 201, 0.36)' },
  dwarf: { light: '#a9b1c2', dark: '#3e4452', rim: 'rgba(169, 177, 194, 0.32)' },
};

function pointsToPolyline(pts: TrajectoryPoint[]): string {
  if (pts.length === 0) return '';
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export function OrbitCanvas({
  puzzle,
  params,
  previewPoints,
  activeFlight,
  animIndex,
  isFlying,
  priorTrails,
  ghostPoints,
  showGhost,
  isSolved,
  onAimChange,
}: OrbitCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const rad = (params.angleDeg * Math.PI) / 180;
  const handleLength = Math.max(48, Math.min(180, params.deltaV * 0.68));
  const handleX = puzzle.launchPos.x + Math.cos(rad) * handleLength;
  const handleY = puzzle.launchPos.y + Math.sin(rad) * handleLength;

  const updateAimFromClient = (clientX: number, clientY: number) => {
    if (isFlying || isSolved) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const svgX = ((clientX - rect.left) / rect.width) * FIELD_WIDTH;
    const svgY = ((clientY - rect.top) / rect.height) * FIELD_HEIGHT;
    const dx = Math.max(12, svgX - puzzle.launchPos.x);
    const dy = svgY - puzzle.launchPos.y;

    const rawAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const clampedAngle = Math.max(
      MIN_ANGLE_DEG,
      Math.min(MAX_ANGLE_DEG, Math.round(rawAngle * 2) / 2)
    );
    const dist = Math.hypot(dx, dy);
    const rawDv = dist / 0.68;
    const clampedDv = Math.max(MIN_DELTA_V, Math.min(MAX_DELTA_V, Math.round(rawDv)));

    onAimChange({ angleDeg: clampedAngle, deltaV: clampedDv });
  };

  const visibleFlightPoints = activeFlight
    ? activeFlight.points.slice(0, Math.max(1, animIndex + 1))
    : [];
  const currentCraft =
    visibleFlightPoints.length > 0
      ? visibleFlightPoints[visibleFlightPoints.length - 1]
      : null;

  const capturedAtTime = new Set<string>();
  if (activeFlight && currentCraft) {
    for (const ev of activeFlight.capturedBeacons) {
      if (ev.t <= currentCraft.t + 1e-6) {
        capturedAtTime.add(ev.id);
      }
    }
  }

  const nextExpectedOrder = capturedAtTime.size + 1;
  const allBeaconsCapturedNow = capturedAtTime.size === puzzle.beacons.length;

  return (
    <div className="canvas-frame">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${FIELD_WIDTH} ${FIELD_HEIGHT}`}
        role="img"
        aria-label={`Orbital chart for ${puzzle.sectorName}`}
        onPointerDown={(e) => {
          if (isFlying || isSolved) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateAimFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          updateAimFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (!dragging) return;
          setDragging(false);
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => setDragging(false)}
      >
        <defs>
          {puzzle.planets.map((p) => {
            const palette = PLANET_COLORS[p.kind];
            return (
              <radialGradient key={`grad-${p.id}`} id={`planet-grad-${p.id}`} cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor={palette.light} />
                <stop offset="100%" stopColor={palette.dark} />
              </radialGradient>
            );
          })}
        </defs>

        {/* Deep background */}
        <rect x={0} y={0} width={FIELD_WIDTH} height={FIELD_HEIGHT} fill="#07080d" />

        {/* Coordinate grid */}
        <g stroke="rgba(238, 240, 245, 0.05)" strokeWidth={1}>
          {Array.from({ length: 17 }, (_, i) => (i + 1) * 50).map((x) => (
            <line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={FIELD_HEIGHT} />
          ))}
          {Array.from({ length: 10 }, (_, i) => (i + 1) * 50).map((y) => (
            <line key={`hy-${y}`} x1={0} y1={y} x2={FIELD_WIDTH} y2={y} />
          ))}
        </g>

        {/* Axis coordinate labels */}
        <g fill="rgba(122, 130, 150, 0.55)" fontSize={10} fontFamily="IBM Plex Mono, monospace">
          {[100, 300, 500, 700].map((x) => (
            <text key={`lx-${x}`} x={x + 4} y={14}>
              {x}
            </text>
          ))}
          {[100, 250, 400, 500].map((y) => (
            <text key={`ly-${y}`} x={8} y={y - 4}>
              {y}
            </text>
          ))}
        </g>

        {/* Prior attempt trajectories */}
        {priorTrails.map((trail, idx) => (
          <polyline
            key={`prior-${idx}`}
            fill="none"
            stroke="rgba(163, 169, 184, 0.2)"
            strokeWidth={1.25}
            strokeDasharray="3 4"
            points={pointsToPolyline(trail.points)}
          />
        ))}

        {/* Ghost Optimal Reference Arc */}
        {showGhost && ghostPoints && ghostPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="rgba(229, 169, 60, 0.72)"
            strokeWidth={1.75}
            strokeDasharray="6 4"
            points={pointsToPolyline(ghostPoints)}
          />
        )}

        {/* Real-time RK4 Preview Arc */}
        {!isFlying && previewPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="rgba(56, 189, 248, 0.65)"
            strokeWidth={1.75}
            strokeDasharray="5 5"
            points={pointsToPolyline(previewPoints)}
          />
        )}

        {/* Planetary Gravity Wells & Roche Crash Rings */}
        {puzzle.planets.map((p) => {
          const palette = PLANET_COLORS[p.kind];
          const crashedHere =
            activeFlight?.status === 'crashed' &&
            activeFlight.crashedPlanetId === p.id &&
            !isFlying;
          return (
            <g key={p.id}>
              {/* Outer gravity influence reference */}
              <circle
                cx={p.x}
                cy={p.y}
                r={p.atmosphereRing}
                fill="none"
                stroke={palette.rim}
                strokeWidth={1}
                strokeDasharray="2 5"
              />
              {/* Roche crash limit */}
              <circle
                cx={p.x}
                cy={p.y}
                r={p.rocheLimit}
                fill={crashedHere ? 'rgba(229, 72, 77, 0.14)' : 'none'}
                stroke={crashedHere ? '#e5484d' : 'rgba(229, 72, 77, 0.36)'}
                strokeWidth={1.25}
                strokeDasharray="4 3"
              />
              {/* Solid celestial sphere */}
              <circle
                cx={p.x}
                cy={p.y}
                r={p.radius}
                fill={`url(#planet-grad-${p.id})`}
                stroke="rgba(238, 240, 245, 0.18)"
                strokeWidth={1}
              />
              <text
                x={p.x}
                y={p.y + p.rocheLimit + 14}
                textAnchor="middle"
                fill="#a3a9b8"
                fontSize={11}
                fontFamily="IBM Plex Mono, monospace"
              >
                {p.name}
              </text>
            </g>
          );
        })}

        {/* Sequential Relay Beacons */}
        {puzzle.beacons.map((b) => {
          const captured = capturedAtTime.has(b.id);
          const isNext = !captured && b.order === nextExpectedOrder;
          const stroke = captured ? '#4cc38a' : isNext ? '#38bdf8' : '#7a8296';
          const fill = captured
            ? 'rgba(76, 195, 138, 0.14)'
            : isNext
              ? 'rgba(56, 189, 248, 0.1)'
              : 'rgba(17, 20, 28, 0.7)';
          const planetAbove = puzzle.planets.some(
            (p) => Math.abs(p.x - b.x) < 60 && p.y < b.y && b.y - p.y < p.rocheLimit + 44
          );
          const labelY = planetAbove ? b.y + b.radius + 14 : b.y - b.radius - 6;

          return (
            <g key={b.id}>
              <circle
                cx={b.x}
                cy={b.y}
                r={b.radius}
                fill={fill}
                stroke={stroke}
                strokeWidth={isNext || captured ? 1.75 : 1.25}
              />
              <circle cx={b.x} cy={b.y} r={3.5} fill={stroke} />
              <text
                x={b.x}
                y={labelY}
                textAnchor="middle"
                fill={stroke}
                fontSize={11}
                fontFamily="IBM Plex Mono, monospace"
              >
                {b.label}
              </text>
            </g>
          );
        })}

        {/* Target Dock Ring */}
        <g>
          <circle
            cx={puzzle.dock.x}
            cy={puzzle.dock.y}
            r={puzzle.dock.outerRadius}
            fill={
              activeFlight?.status === 'docked' && !isFlying
                ? 'rgba(76, 195, 138, 0.18)'
                : allBeaconsCapturedNow
                  ? 'rgba(56, 189, 248, 0.12)'
                  : 'rgba(17, 20, 28, 0.65)'
            }
            stroke={
              activeFlight?.status === 'docked' && !isFlying
                ? '#4cc38a'
                : allBeaconsCapturedNow
                  ? '#38bdf8'
                  : '#a3a9b8'
            }
            strokeWidth={1.75}
          />
          <circle
            cx={puzzle.dock.x}
            cy={puzzle.dock.y}
            r={puzzle.dock.innerRadius}
            fill="none"
            stroke="rgba(238, 240, 245, 0.35)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          {/* Crosshair ticks */}
          <line
            x1={puzzle.dock.x - puzzle.dock.outerRadius - 5}
            y1={puzzle.dock.y}
            x2={puzzle.dock.x - puzzle.dock.outerRadius + 4}
            y2={puzzle.dock.y}
            stroke="#a3a9b8"
            strokeWidth={1.25}
          />
          <line
            x1={puzzle.dock.x + puzzle.dock.outerRadius - 4}
            y1={puzzle.dock.y}
            x2={puzzle.dock.x + puzzle.dock.outerRadius + 5}
            y2={puzzle.dock.y}
            stroke="#a3a9b8"
            strokeWidth={1.25}
          />
          <text
            x={puzzle.dock.x}
            y={puzzle.dock.y - puzzle.dock.outerRadius - 8}
            textAnchor="middle"
            fill="#eef0f5"
            fontSize={11}
            fontFamily="IBM Plex Mono, monospace"
          >
            Dock
          </text>
        </g>

        {/* Active Animated Trajectory */}
        {visibleFlightPoints.length > 1 && (
          <polyline
            fill="none"
            stroke={
              activeFlight?.status === 'docked' && !isFlying
                ? '#4cc38a'
                : activeFlight?.status === 'crashed' && !isFlying
                  ? '#e5484d'
                  : '#eef0f5'
            }
            strokeWidth={2}
            points={pointsToPolyline(visibleFlightPoints)}
          />
        )}

        {/* Launch Pad & Aim Vector Handle */}
        <g>
          {/* Baseline horizontal reference */}
          <line
            x1={puzzle.launchPos.x}
            y1={puzzle.launchPos.y}
            x2={puzzle.launchPos.x + 56}
            y2={puzzle.launchPos.y}
            stroke="rgba(238, 240, 245, 0.16)"
            strokeWidth={1}
          />
          {/* Aim vector line */}
          {!isSolved && (
            <>
              <line
                x1={puzzle.launchPos.x}
                y1={puzzle.launchPos.y}
                x2={handleX}
                y2={handleY}
                stroke="#38bdf8"
                strokeWidth={1.75}
              />
              <circle
                cx={handleX}
                cy={handleY}
                r={7}
                fill="#0b0d14"
                stroke="#38bdf8"
                strokeWidth={2}
                style={{ cursor: isFlying ? 'default' : 'grab' }}
              />
            </>
          )}
          {/* Launch Pad Marker */}
          <circle
            cx={puzzle.launchPos.x}
            cy={puzzle.launchPos.y}
            r={6}
            fill="#eef0f5"
            stroke="#07080d"
            strokeWidth={1.5}
          />
          <text
            x={puzzle.launchPos.x}
            y={puzzle.launchPos.y + 22}
            textAnchor="middle"
            fill="#7a8296"
            fontSize={11}
            fontFamily="IBM Plex Mono, monospace"
          >
            Pad
          </text>
        </g>

        {/* Live Spacecraft Marker */}
        {currentCraft && (
          <g transform={`translate(${currentCraft.x}, ${currentCraft.y})`}>
            <circle
              r={5.5}
              fill={
                activeFlight?.status === 'crashed' && !isFlying
                  ? '#e5484d'
                  : activeFlight?.status === 'docked' && !isFlying
                    ? '#4cc38a'
                    : '#eef0f5'
              }
              stroke="#07080d"
              strokeWidth={1.5}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
