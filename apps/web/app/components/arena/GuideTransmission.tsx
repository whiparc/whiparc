import { GUIDE_NAME } from './arenaData';

/**
 * A message from the Arena's guide character. The character's artwork is
 * still being designed, so `withSlot` reserves its place with an empty,
 * labelled box instead of drawing it.
 */
export function GuideTransmission({
  message,
  withSlot = false,
  variant = 'card',
}: {
  message: string;
  withSlot?: boolean;
  variant?: 'card' | 'panel';
}) {
  const panel = variant === 'panel';
  return (
    <div
      className={panel ? 'ar-mono' : 'ar-card ar-row'}
      style={
        panel
          ? {
              border: '1px solid rgba(255,106,61,.3)',
              background: 'rgba(255,106,61,.05)',
              borderRadius: 4,
              padding: '15px 18px',
              marginBottom: 20,
            }
          : { padding: '18px 22px' }
      }
    >
      {withSlot && (
        <div className="ar-guide-slot ar-mono" data-slot="guide-character" aria-hidden="true">
          GUIDE
        </div>
      )}
      <div style={{ flex: 1 }}>
        <span
          className="ar-mono"
          style={{
            fontSize: 9.5,
            fontWeight: 700,
            color: panel ? '#A3826E' : '#F59E0B',
            letterSpacing: '0.12em',
          }}
        >
          {'// TRANSMISSION · HANDLER '}
          {GUIDE_NAME.toUpperCase()}
          {' //'}
        </span>
        <p
          className="ar-mono"
          style={{ fontSize: 12.5, lineHeight: panel ? 1.72 : 1.7, color: '#FFB08A', margin: panel ? '9px 0 0' : '7px 0 0' }}
        >
          &ldquo;{message}&rdquo;
        </p>
      </div>
    </div>
  );
}
