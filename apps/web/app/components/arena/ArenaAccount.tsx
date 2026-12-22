'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuthStore } from '../../store/useAuthStore';
import AvatarFace from '../AvatarFace';
import { fetchSignInMethods, type SignInMethods } from './accountApi';
import { SIGN_IN_HREF, initialsOf, padPosition, readAccountLink, readLinkReturn, type AccountView, type LinkNotice } from './accountLogic';
import { useAccountNotice } from './accountNotice';
import { useDevices } from './deviceSessions';
import { useArcieStore } from './arcieStore';
import { AccountDelete } from './AccountDelete';
import { AccountPad, type AccountUser } from './AccountPad';
import { CaretIcon } from './accountIcons';
import { AccountArcie } from './screenGuides';
import './account.css';

// The menu, the delete console and the toasts are drawn on the screen glass
// (.ar-screen), not inside the scrolling page, so they stay put.
const screenOf = (node: Element | null) => node?.closest<HTMLElement>('.ar-screen') ?? null;

const NOTICE_MS = 8000;

/** The message on the home page after signing out or deleting from the menu. */
function AccountToast() {
  const { notice, leaving } = useAccountNotice();
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const anchor = useCallback((node: HTMLSpanElement | null) => setScreen(screenOf(node)), []);

  useEffect(() => {
    if (leaving) useAccountNotice.setState({ leaving: false });
  }, [leaving]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useAccountNotice.setState({ notice: null }), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <>
      <span ref={anchor} hidden />
      {notice &&
        screen &&
        createPortal(
          <div className="am am-layer">
            <div className="toast" role="status">
              {notice === 'signed-out' ? (
                <>
                  <b>SIGNED OUT</b>
                  <span>You’re signed out on this device.</span>
                  <Link href={SIGN_IN_HREF} onClick={() => useAccountNotice.setState({ notice: null })}>
                    SIGN IN
                  </Link>
                </>
              ) : (
                <>
                  <b>ACCOUNT DELETED</b>
                  <span>Your account and its data are gone. Thanks for playing.</span>
                </>
              )}
            </div>
          </div>,
          screen,
        )}
    </>
  );
}

interface Placement {
  top: number;
  right: number;
  room: number;
  bar: number;
}

/** The profile icon and the account menu it opens. */
function AccountMenu({ user }: { user: AccountUser }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [view, setView] = useState<AccountView>('home');
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<Placement>({ top: 0, right: 6, room: 600, bar: 0 });
  const [methods, setMethods] = useState<SignInMethods | null>(null);
  const [methodsError, setMethodsError] = useState('');
  const [linkNotice, setLinkNotice] = useState<LinkNotice | null>(null);
  const iconRef = useRef<HTMLButtonElement>(null);
  const padRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    useAccountNotice.setState({ notice: null, leaving: false });
  }, []);

  const measure = useCallback(() => {
    const icon = iconRef.current;
    const glass = screenOf(icon);
    if (!icon || !glass) return;
    const screenBox = glass.getBoundingClientRect();
    const bar = icon.closest('.ar-nav, [data-am-bar]') ?? icon;
    setScreen(glass);
    setPlace({ ...padPosition(icon.getBoundingClientRect(), screenBox), bar: Math.max(0, bar.getBoundingClientRect().bottom - screenBox.top) });
  }, []);

  const loadMethods = useCallback(async () => {
    const { token } = useAuthStore.getState();
    if (!token) return;
    try {
      setMethods(await fetchSignInMethods(token));
      setMethodsError('');
    } catch (err) {
      setMethodsError(err instanceof Error ? err.message : 'Could not load your sign-in methods.');
    }
  }, []);

  const openAt = useCallback(
    (next: AccountView) => {
      measure();
      setView(next);
      setOpen(true);
      void loadMethods();
      void useAuthStore.getState().fetchMe();
    },
    [measure, loadMethods],
  );

  const showView = useCallback((next: AccountView) => {
    setView(next);
    setLinkNotice(null);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    showView('home');
    useDevices.getState().forget();
  }, [showView]);

  // Back from connecting GitHub or Google: open the menu where it was left, and
  // take the outcome out of the address so a reload does not repeat it.
  useEffect(() => {
    const back = readLinkReturn(window.location.search);
    if (!back) return;
    window.history.replaceState(null, '', window.location.pathname + back.search + window.location.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting once to the API's redirect, not derived render state
    setLinkNotice(back.notice);
    openAt('signin');
  }, [openAt]);

  // From an email link (?account=): open the menu on that view, once.
  useEffect(() => {
    const link = readAccountLink(window.location.search);
    if (!link) return;
    window.history.replaceState(null, '', window.location.pathname + link.search + window.location.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting once to the address, not derived render state
    openAt(link.view);
  }, [openAt]);

  // The menu brings its own Arcie, so the screen's steps aside.
  useEffect(() => {
    if (!open && !deleting) return;
    useArcieStore.setState({ menuOpen: true });
    return () => useArcieStore.setState({ menuOpen: false });
  }, [open, deleting]);

  const cancelDelete = useCallback(() => {
    setDeleting(false);
    iconRef.current?.focus();
  }, []);

  // While the menu is open: Esc and a press outside close it, and it follows
  // the icon if the window or the page behind moves.
  useEffect(() => {
    if (!open) return;
    const cropping = () => document.querySelector('[data-am-crop]') !== null;
    const onKey = (e: KeyboardEvent) => {
      // The cropper closes itself on Esc; the menu under it stays.
      if (e.key !== 'Escape' || cropping() || (e.target as Element).closest?.('[data-am-crop]')) return;
      close();
      iconRef.current?.focus();
    };
    const onPress = (e: PointerEvent) => {
      const target = e.target as Element;
      if (iconRef.current?.contains(target) || target.closest?.('[data-am-keep]')) return;
      close();
    };
    const content = screenOf(iconRef.current)?.querySelector('.ar-content');
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    window.addEventListener('resize', measure);
    content?.addEventListener('scroll', measure, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      window.removeEventListener('resize', measure);
      content?.removeEventListener('scroll', measure);
    };
  }, [open, close, measure]);

  // Focus moves into the menu when it opens, and stays in it when a section
  // replaces the control that had it.
  useEffect(() => {
    const pad = padRef.current;
    if (open && screen && pad && !pad.contains(document.activeElement)) pad.focus({ preventScroll: true });
  }, [open, view, screen]);

  const signOut = () => {
    useAccountNotice.setState({ notice: 'signed-out', leaving: true });
    useAuthStore.getState().logout();
    router.push('/');
  };

  const style = {
    '--am-top': `${place.top}px`,
    '--am-right': `${place.right}px`,
    '--am-room': `${place.room}px`,
    '--am-bar': `${place.bar}px`,
  } as CSSProperties;

  return (
    <div className="am acct">
      <button
        ref={iconRef}
        type="button"
        className={open ? 'ico on' : 'ico'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Account menu, ${user.name}`}
        onClick={() => (open ? close() : openAt('home'))}
      >
        <span className="av" aria-hidden="true">
          <AvatarFace url={user.avatar_url} name={user.name} fallback={initialsOf(user.name)} />
        </span>
        <CaretIcon />
      </button>

      {screen &&
        (open || deleting) &&
        createPortal(
          <div className="am am-layer" style={style}>
            {open && (
              <>
                <div className="p-scrim" />
                <AccountPad
                  ref={padRef}
                  user={user}
                  view={view}
                  methods={methods}
                  methodsError={methodsError}
                  linkNotice={linkNotice}
                  screen={screen}
                  onView={showView}
                  reloadMethods={loadMethods}
                  onClose={() => {
                    close();
                    iconRef.current?.focus();
                  }}
                  onSignOut={signOut}
                  onDelete={() => {
                    close();
                    setDeleting(true);
                  }}
                />
              </>
            )}
            {deleting && (
              <AccountDelete
                email={user.email}
                hasPassword={methods?.hasPassword ?? true}
                onCancel={cancelDelete}
                onDownload={() => {
                  setDeleting(false);
                  openAt('data');
                }}
                onSetPassword={() => {
                  setDeleting(false);
                  openAt('password');
                }}
              />
            )}
            <AccountArcie view={view} deleting={deleting} />
          </div>,
          screen,
        )}
    </div>
  );
}

/**
 * The right end of every Arena top bar. Signed in, it is the profile icon.
 * Signed out, it is `signedOut` (the home page's Sign in and Start free).
 * The session lives in localStorage, so the server renders the signed-out side.
 */
export function ArenaAccount({ signedOut }: { signedOut?: ReactNode }) {
  const { user, token, hasHydrated } = useAuthStore();

  if (hasHydrated && user && token) return <AccountMenu user={user} />;
  if (!signedOut) return null;
  return (
    <>
      {signedOut}
      <AccountToast />
    </>
  );
}
