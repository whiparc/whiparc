// Line icons used on the Arena screens, drawn as in the design canvas.

const FLAME =
  'M12 2c1 4-4 5-4 9a4 4 0 008 0c0-2-1-3-2-4 1 3-1 4-2 2 0 0 1-2 0-3-1 2-3 3-3 6a3 3 0 006 0c0-3-2-5-3-10z';

export function Line({ d, size, color, width = 2 }: { d: string; size: number; color: string; width?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path d={d} />
    </svg>
  );
}

export function FlameIcon({ size = 18, color = '#F59E0B' }: { size?: number; color?: string }) {
  return <Line d={FLAME} size={size} color={color} />;
}

export function TerminalIcon({ size = 20, color = '#FF6A3D' }: { size?: number; color?: string }) {
  return <Line d="M4 17l6-6-6-6M12 19h8" size={size} color={color} />;
}

export function UsersIcon({ size = 20, color = '#22C55E' }: { size?: number; color?: string }) {
  return (
    <Line
      d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m5-5.13a4 4 0 100-8 4 4 0 000 8zm6 2a4 4 0 100-8"
      size={size}
      color={color}
    />
  );
}

export function CheckIcon({ size = 15, color = '#FF6A3D', width = 2.5 }: { size?: number; color?: string; width?: number }) {
  return <Line d="M20 6L9 17l-5-5" size={size} color={color} width={width} />;
}

export function ArrowLeftIcon({ size = 13, color = '#A3826E' }: { size?: number; color?: string }) {
  return <Line d="M19 12H5M12 19l-7-7 7-7" size={size} color={color} />;
}

export function PlayCircleIcon({ size = 15, color = '#6B4A38' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <path d="M10 9l5 3-5 3V9z" fill={color} />
    </svg>
  );
}

export function LockIcon({ size = 16, color = '#6B4A38' }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

export function SearchIcon({ size = 13, color = '#6B4A38' }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}
