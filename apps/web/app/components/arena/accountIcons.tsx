// Icons drawn on the "Account, profile menu" boards of the Arena design canvas.

function Glyph({ size = 16, fill = '#FF6A3D', children }: { size?: number; fill?: string; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill={fill} aria-hidden="true">
      {children}
    </svg>
  );
}

export const OverviewGlyph = () => (
  <Glyph>
    <path d="M0 0h6v6H0zM10 0h6v6h-6zM0 10h6v6H0zM10 10h6v6h-6z" />
  </Glyph>
);

export const ProfileGlyph = () => (
  <Glyph>
    <path d="M5 0h6v6H5z" />
    <path d="M1 9h14v7H1z" />
  </Glyph>
);

export const EmailGlyph = () => (
  <Glyph>
    <path fillRule="evenodd" d="M0 2h16v12H0zM2 4.5v7.5h12V4.5L8 9z" />
  </Glyph>
);

export const SignInGlyph = () => (
  <Glyph>
    <path fillRule="evenodd" d="M0 3h9v9H0zM2 5v5h5V5z" />
    <path fillRule="evenodd" d="M7 4h9v9H7zM9 6v5h5V6z" />
  </Glyph>
);

export const PasswordGlyph = () => (
  <Glyph>
    <path d="M3.5 7V4.5a4.5 4.5 0 019 0V7h-2.2V4.5a2.3 2.3 0 00-4.6 0V7z" />
    <path fillRule="evenodd" d="M1.5 7h13v9h-13zM7 10v3h2v-3z" />
  </Glyph>
);

export function DownloadGlyph({ size = 16, fill }: { size?: number; fill?: string }) {
  return (
    <Glyph size={size} fill={fill}>
      <path d="M7 0h2v7h3l-4 4.5L4 7h3z" />
      <path d="M0 13h16v3H0z" />
    </Glyph>
  );
}

export const BellGlyph = () => (
  <Glyph>
    <path d="M8 0a1 1 0 011 1v1.1A5 5 0 0113 7v4l2 2v1H1v-1l2-2V7a5 5 0 014-4.9V1a1 1 0 011-1z" />
  </Glyph>
);

export const DevicesGlyph = () => (
  <Glyph>
    <path fillRule="evenodd" d="M0 1h10v7H0zM2 3v3h6V3z" />
    <path d="M3 9h4v1.6H3zM1 11h8v1.6H1z" />
    <path fillRule="evenodd" d="M11 5h5v11h-5zM12.5 6.5v6.5h2V6.5z" />
  </Glyph>
);

/** One signed-in device in the list. */
export function DeviceIcon({ kind }: { kind: 'computer' | 'phone' | 'cli' }) {
  return (
    <Glyph size={18}>
      {kind === 'computer' && (
        <>
          <path fillRule="evenodd" d="M0 2h16v10H0zM2 4v6h12V4z" />
          <path d="M5 13h6v2H5z" />
        </>
      )}
      {kind === 'phone' && (
        <>
          <path fillRule="evenodd" d="M4 0h8v16H4zM5.6 2v10h4.8V2z" />
          <path d="M7 13h2v1.5H7z" />
        </>
      )}
      {kind === 'cli' && (
        <>
          <path fillRule="evenodd" d="M0 1h16v14H0zM2 3v10h12V3z" />
          <path d="M3.5 5l3 2.5-3 2.5V8.6l1.4-1.1-1.4-1.1zM7.5 10h4v1.5h-4z" />
        </>
      )}
    </Glyph>
  );
}

export const SignOutIcon = () => (
  <Glyph size={14} fill="currentColor">
    <path d="M0 0h9v3H3v10h6v3H0z" />
    <path d="M10 4l5 4-5 4V9H6V7h4z" />
  </Glyph>
);

export const WarnIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 1l7.5 14H.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
    <path d="M7.2 6h1.6v4.5H7.2zM7.2 11.6h1.6v1.6H7.2z" fill="currentColor" />
  </svg>
);

export const ChevronIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
  </svg>
);

export const BackIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M8 2L4 6l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
  </svg>
);

export const CaretIcon = () => (
  <svg className="car" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M1 3h8L5 8z" fill="#FF8A63" />
  </svg>
);

export const CloseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M2 2l10 10M12 2L2 12" stroke="#FF8A63" strokeWidth="1.8" />
  </svg>
);

export const WhiparcMark = () => (
  <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
    <path d="M3 5L8 21L12 9" stroke="#FFD4B0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 21L13 9L17 21" stroke="#FF6A3D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13 9L18 21L23 5" stroke="#FFD4B0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ArcieMini = () => (
  <svg width="26" height="24" viewBox="0 0 26 24" aria-hidden="true">
    <path d="M9 1l4 5 4-5" stroke="#C98A2E" strokeWidth="1.4" fill="none" />
    <rect x="1" y="6" width="24" height="17" rx="4" fill="#F5B83D" />
    <rect x="4" y="9" width="15" height="11" rx="2" fill="#1A0F08" />
    <circle cx="9" cy="13.5" r="1.3" fill="#FFB08A" />
    <circle cx="14" cy="13.5" r="1.3" fill="#FFB08A" />
    <path d="M9.5 16.5q2 1.4 4 0" stroke="#FFB08A" strokeWidth="1.1" fill="none" />
    <circle cx="21.5" cy="11" r="1.3" fill="#9C6E1C" />
    <circle cx="21.5" cy="16" r="1.3" fill="#9C6E1C" />
  </svg>
);

export const GitHubIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#FFD4B0"
      d="M12 .5a11.5 11.5 0 00-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 015.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.8 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0012 .5z"
    />
  </svg>
);

// Google keeps its own colours.
export const GoogleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#FFC107"
      d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"
    />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
  </svg>
);
