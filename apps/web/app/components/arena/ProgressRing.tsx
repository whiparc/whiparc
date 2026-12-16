import { RING_CIRCUMFERENCE, ringOffset } from './arenaData';

export function ProgressRing({
  done,
  total,
  size,
  stroke = 9,
  label,
  fontSize = 10,
  color = '#FF6A3D',
}: {
  done: number;
  total: number;
  size: number;
  stroke?: number;
  label: string;
  fontSize?: number;
  color?: string;
}) {
  return (
    <div
      role="img"
      aria-label={`${done} of ${total}`}
      style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}
    >
      <svg width={size} height={size} viewBox="0 0 86 86" style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
        <circle cx="43" cy="43" r="36" fill="none" stroke="#2A2117" strokeWidth={stroke} />
        <circle
          cx="43"
          cy="43"
          r="36"
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={ringOffset(done, total)}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span className="ar-mono" style={{ fontSize, fontWeight: 700, color }}>
          {label}
        </span>
      </div>
    </div>
  );
}
