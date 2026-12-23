'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { useAuthStore } from '../../store/useAuthStore';
import { AVATAR_ACCEPT } from '../../lib/avatar';
import AvatarCropper from '../AvatarCropper';
import AvatarFace from '../AvatarFace';
import { AccountDevices } from './AccountDevices';
import { AccountNotify } from './AccountNotify';
import { ViewHead } from './AccountViewHead';
import { VerifyNote } from './VerifyNote';
import { providerLinkUrl, requestPasswordLink, unlinkProvider, type Provider, type SignInMethods } from './accountApi';
import { WORKSPACE_HREF, canDisconnect, clockParts, initialsOf, type AccountView, type LinkNotice } from './accountLogic';
import { trapTab } from './accountFocus';
import {
  BellGlyph,
  ChevronIcon,
  CloseIcon,
  DevicesGlyph,
  DownloadGlyph,
  EmailGlyph,
  GitHubIcon,
  GoogleIcon,
  OverviewGlyph,
  PasswordGlyph,
  ProfileGlyph,
  SignInGlyph,
  SignOutIcon,
  WarnIcon,
  WhiparcMark,
} from './accountIcons';
import { deviceCount, deviceRows, useDevices } from './deviceSessions';

export interface AccountUser {
  name: string;
  email: string;
  avatar_url: string;
}

const SECTIONS: Array<{ view: AccountView; label: string; Glyph: () => React.ReactNode }> = [
  { view: 'home', label: 'Account overview', Glyph: OverviewGlyph },
  { view: 'profile', label: 'Profile', Glyph: ProfileGlyph },
  { view: 'email', label: 'Email', Glyph: EmailGlyph },
  { view: 'signin', label: 'Sign-in methods', Glyph: SignInGlyph },
  { view: 'password', label: 'Password', Glyph: PasswordGlyph },
  { view: 'data', label: 'Download my data', Glyph: () => <DownloadGlyph /> },
  { view: 'notify', label: 'Email notifications', Glyph: BellGlyph },
  { view: 'sessions', label: 'Signed-in devices', Glyph: DevicesGlyph },
];

const ACTIONS: Array<{ view: AccountView; title: string; note: string; isNew?: boolean }> = [
  { view: 'profile', title: 'PROFILE', note: 'Name and photo' },
  { view: 'email', title: 'EMAIL', note: 'Change your sign-in email' },
  { view: 'signin', title: 'SIGN-IN METHODS', note: 'GitHub and Google' },
  { view: 'password', title: 'PASSWORD', note: 'Change or set a password' },
  { view: 'data', title: 'DOWNLOAD MY DATA', note: 'A copy of your account as JSON' },
  { view: 'notify', title: 'EMAIL NOTIFICATIONS', note: 'Streaks, unlocks, weekly summary', isNew: true },
  // The note is the number of devices, filled in where the list is drawn.
  { view: 'sessions', title: 'SIGNED-IN DEVICES', note: '', isNew: true },
];

const PROVIDERS: Array<{ id: Provider; name: string; Icon: () => React.ReactNode }> = [
  { id: 'github', name: 'GitHub', Icon: GitHubIcon },
  { id: 'google', name: 'Google', Icon: GoogleIcon },
];

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return clockParts(now);
}

function Clock() {
  const { hm, ss } = useNow();
  return (
    <div className="clock">
      <div className="seg" aria-hidden="true">
        <span className="ghost">
          88:88<span className="s">88</span>
        </span>
        <span className="live">
          {hm}
          <span className="s">{ss}</span>
        </span>
      </div>
      <div className="seg-l">LOCAL TIME</div>
    </div>
  );
}

function Portrait({ user }: { user: AccountUser }) {
  return (
    <div className="portrait" aria-hidden="true">
      <div className="face">
        <AvatarFace url={user.avatar_url} name={user.name} fallback={initialsOf(user.name)} />
      </div>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return text ? (
    <p className="am-err" role="alert">
      {text}
    </p>
  ) : null;
}

function ProfileView({ user, screen, onBack }: { user: AccountUser; screen: HTMLElement; onBack: () => void }) {
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [cropFile, setCropFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    setSaved(false);
    if (!trimmed) {
      setError('Name cannot be empty.');
      return;
    }
    setError('');
    setBusy('save');
    const result = await useAuthStore.getState().updateProfile({ name: trimmed });
    setBusy(null);
    if (result.success) setSaved(true);
    else setError(result.error || 'Failed to update your profile.');
  };

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be picked again after a cancel
    if (!file) return;
    setSaved(false);
    setError('');
    setCropFile(file);
  };

  const upload = async (cropped: Blob): Promise<string | null> => {
    const result = await useAuthStore.getState().uploadAvatar(cropped);
    if (!result.success) return result.error || 'Failed to upload the photo.';
    setCropFile(null);
    setSaved(true);
    return null;
  };

  const remove = async () => {
    setSaved(false);
    setError('');
    setBusy('remove');
    const result = await useAuthStore.getState().removeAvatar();
    setBusy(null);
    if (result.success) setSaved(true);
    else setError(result.error || 'Failed to remove the photo.');
  };

  return (
    <>
      <ViewHead title="PROFILE" sub="How you show up on the leaderboard and to your teammates." onBack={onBack} />
      <form className="p-form" onSubmit={save}>
        <div className="field">
          <label className="lab" htmlFor="am-name">
            NAME
          </label>
          <input id="am-name" className="in" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <span className="lab">PHOTO</span>
          <div className="p-ph">
            <Portrait user={user} />
            <div className="p-phx">
              <div className="p-phb">
                <button type="button" className="p-gh" onClick={() => fileRef.current?.click()}>
                  UPLOAD PHOTO
                </button>
                <button type="button" className="p-gh" onClick={remove} disabled={!user.avatar_url || busy !== null}>
                  {busy === 'remove' ? 'REMOVING…' : 'REMOVE'}
                </button>
              </div>
              <p className="p-hint">JPG or PNG, cropped square to 256×256.</p>
              <input ref={fileRef} type="file" accept={AVATAR_ACCEPT} onChange={pick} hidden data-testid="avatar-file-input" />
            </div>
          </div>
        </div>
        {saved && (
          <div className="p-ok" role="status">
            <div>
              <b>SAVED</b>Your name and photo are updated everywhere in Whiparc.
            </div>
          </div>
        )}
        <ErrorLine text={error} />
        <button type="submit" className="go" disabled={busy !== null}>
          {busy === 'save' ? 'SAVING…' : 'SAVE CHANGES'}
        </button>
      </form>
      {cropFile &&
        createPortal(
          <div className="am-crop" data-am-keep data-am-crop>
            <AvatarCropper file={cropFile} onCancel={() => setCropFile(null)} onConfirm={upload} />
          </div>,
          screen,
        )}
    </>
  );
}

function EmailView({
  user,
  methods,
  onBack,
  onPassword,
}: {
  user: AccountUser;
  methods: SignInMethods | null;
  onBack: () => void;
  onPassword: () => void;
}) {
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim() || !password) {
      setError('Enter the new email and your current password.');
      return;
    }
    setError('');
    setBusy(true);
    const result = await useAuthStore.getState().requestEmailChange(newEmail.trim(), password);
    setBusy(false);
    if (result.success) setSent(true);
    else setError(result.error?.trim() || 'Failed to request an email change.');
  };

  const current = (
    <div className="p-cur">
      <span>CURRENT</span>
      {user.email}
    </div>
  );

  return (
    <>
      <ViewHead title="EMAIL" sub="You sign in with this address. It changes only after you confirm from the new inbox." onBack={onBack} />
      {sent ? (
        <div className="p-form">
          {current}
          <div className="p-ok" role="status">
            <div>
              <b>CHECK YOUR INBOX</b>We sent a link to the new address. Your email changes only after you open it, and we let the old address know
              too.
            </div>
          </div>
        </div>
      ) : methods && !methods.hasPassword ? (
        <div className="p-form">
          {current}
          <p className="p-hint">Changing your email needs a password, to confirm it’s you. Set one first.</p>
          <button type="button" className="go" onClick={onPassword}>
            SET A PASSWORD
          </button>
        </div>
      ) : (
        <form className="p-form" onSubmit={send}>
          {current}
          <div className="field">
            <label className="lab" htmlFor="am-email">
              NEW EMAIL
            </label>
            <input
              id="am-email"
              className="in"
              type="email"
              placeholder="you@newdomain.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="lab" htmlFor="am-email-pw">
              CURRENT PASSWORD
            </label>
            <input
              id="am-email-pw"
              className="in"
              type="password"
              placeholder="••••••••"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <ErrorLine text={error} />
          <button type="submit" className="go" disabled={busy}>
            {busy ? 'SENDING…' : 'SEND CONFIRMATION LINK'}
          </button>
        </form>
      )}
    </>
  );
}

function SignInView({
  methods,
  loadError,
  reload,
  linkNotice,
  onBack,
}: {
  methods: SignInMethods | null;
  loadError: string;
  reload: () => Promise<void>;
  linkNotice: LinkNotice | null;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState('');

  const run = async (provider: Provider, action: (token: string) => Promise<void>, fallback: string) => {
    const { token } = useAuthStore.getState();
    if (!token) return;
    setBusy(provider);
    setError('');
    try {
      await action(token);
    } catch (err) {
      setError(errorText(err, fallback));
    }
    setBusy(null);
  };

  const connect = (provider: Provider) =>
    run(
      provider,
      async (token) => window.location.assign(await providerLinkUrl(token, provider, window.location.pathname)),
      'Could not start connecting that provider.',
    );

  const disconnect = (provider: Provider) =>
    run(
      provider,
      async (token) => {
        await unlinkProvider(token, provider);
        await reload();
      },
      'Could not disconnect that provider.',
    );

  const linked = methods?.identities ?? [];
  const locked = !!methods && linked.length > 0 && !canDisconnect(methods.hasPassword, linked.length);
  const onlyName = locked ? (PROVIDERS.find((p) => p.id === linked[0].provider)?.name ?? linked[0].provider) : '';
  const otherName = locked ? PROVIDERS.find((p) => p.id !== linked[0].provider)?.name : '';

  return (
    <>
      <ViewHead title="SIGN-IN METHODS" sub="Link GitHub or Google so you can sign in either way." onBack={onBack} />
      <div className="p-form">
        {linkNotice?.title && (
          <div className="p-ok" role="status">
            <div>
              <b>{linkNotice.title}</b>
              {linkNotice.text}
            </div>
          </div>
        )}
        {linkNotice && !linkNotice.title && <ErrorLine text={linkNotice.text} />}
        {!methods ? (
          <p className="p-hint">{loadError ? '' : 'Loading…'}</p>
        ) : (
          <>
            {PROVIDERS.map(({ id, name, Icon }) => {
              const identity = linked.find((i) => i.provider === id);
              return (
                <div className="p-idr" key={id}>
                  <Icon />
                  <div className="who">
                    <div className="nm">{name.toUpperCase()}</div>
                    <div className="em">{identity ? identity.email || 'Linked' : 'Not linked yet'}</div>
                  </div>
                  <span className={identity ? 'bdg' : 'bdg off'}>{identity ? 'CONNECTED' : 'NOT CONNECTED'}</span>
                  {identity ? (
                    <button
                      type="button"
                      className="p-gh"
                      onClick={() => disconnect(id)}
                      disabled={locked || busy !== null}
                      aria-label={`Disconnect ${name}`}
                      aria-describedby="am-si-note"
                    >
                      DISCONNECT
                    </button>
                  ) : (
                    <button type="button" className="p-gh" onClick={() => connect(id)} disabled={busy !== null} aria-label={`Connect ${name}`}>
                      CONNECT
                    </button>
                  )}
                </div>
              );
            })}
            <p id="am-si-note" className="p-hint">
              {locked
                ? `${onlyName} is your only way to sign in, so it can’t be disconnected. Set a password or connect ${otherName} first.`
                : 'You always keep at least one way to sign in.'}
            </p>
          </>
        )}
        <ErrorLine text={error || loadError} />
      </div>
    </>
  );
}

function PasswordView({
  user,
  methods,
  loadError,
  onBack,
}: {
  user: AccountUser;
  methods: SignInMethods | null;
  loadError: string;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const has = methods?.hasPassword ?? true;

  const send = async () => {
    const { token } = useAuthStore.getState();
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      await requestPasswordLink(token);
      setSent(true);
    } catch (err) {
      setError(errorText(err, 'Could not send the link.'));
    }
    setBusy(false);
  };

  return (
    <>
      <ViewHead
        title="PASSWORD"
        sub={
          has
            ? 'We email you a link to choose a new password.'
            : 'You sign in with GitHub or Google only. Set a password to also sign in with your email. You also need one to delete your account.'
        }
        onBack={onBack}
      />
      <div className="p-form">
        {!methods ? (
          <p className="p-hint">{loadError ? '' : 'Loading…'}</p>
        ) : (
          <>
            <div className="p-cur">
              <span>PASSWORD</span>
              {has ? 'SET' : 'NOT SET'}
            </div>
            {sent ? (
              <div className="p-ok" role="status">
                <div>
                  <b>CHECK YOUR INBOX</b>We sent a link to {user.email}.
                </div>
              </div>
            ) : (
              <>
                <button type="button" className="go" onClick={send} disabled={busy}>
                  {busy ? 'SENDING…' : has ? 'CHANGE PASSWORD' : 'SET A PASSWORD'}
                </button>
                <p className="p-hint">{has ? `The link goes to ${user.email}.` : `We email a link to ${user.email} to choose one.`}</p>
              </>
            )}
          </>
        )}
        <ErrorLine text={error || loadError} />
      </div>
    </>
  );
}

function DataView({ onBack }: { onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const download = async () => {
    setBusy(true);
    setError('');
    const result = await useAuthStore.getState().exportAccountData();
    setBusy(false);
    if (!result.success) setError(result.error || 'Failed to export your data.');
  };

  return (
    <>
      <ViewHead
        title="DOWNLOAD MY DATA"
        sub="A JSON file with your profile, the teams you own with their projects, and the templates you published. Passwords, keys and cloud credentials are left out."
        onBack={onBack}
      />
      <div className="p-form">
        <button type="button" className="go" onClick={download} disabled={busy} data-testid="export-data">
          <DownloadGlyph size={14} fill="#0A0906" />
          {busy ? 'PREPARING…' : 'DOWNLOAD MY DATA'}
        </button>
        <p className="p-hint">Large accounts can take a few seconds to prepare.</p>
        <ErrorLine text={error} />
      </div>
    </>
  );
}

export function AccountPad({
  ref,
  user,
  view,
  methods,
  methodsError,
  linkNotice,
  screen,
  onView,
  reloadMethods,
  onClose,
  onSignOut,
  onDelete,
}: {
  ref: Ref<HTMLDivElement>;
  user: AccountUser;
  view: AccountView;
  methods: SignInMethods | null;
  methodsError: string;
  linkNotice: LinkNotice | null;
  screen: HTMLElement;
  onView: (view: AccountView) => void;
  reloadMethods: () => Promise<void>;
  onClose: () => void;
  onSignOut: () => void;
  onDelete: () => void;
}) {
  const home = () => onView('home');
  const [today] = useState(() => clockParts(new Date()).date);
  const greyed = useDevices((s) => s.greyed);
  const removed = useDevices((s) => s.removed);
  const list = useDevices((s) => s.list);
  const token = useAuthStore((s) => s.token);
  useEffect(() => {
    if (token) void useDevices.getState().load(token);
  }, [token]);
  const devices = deviceCount(deviceRows(list, greyed, removed).live);

  return (
    <div
      ref={ref}
      className="pad"
      role="dialog"
      aria-label="Account menu"
      tabIndex={-1}
      data-am-keep
      onKeyDown={(e) => trapTab(e, e.currentTarget)}
    >
      <div className="pad-notch am-wide" aria-hidden="true" />
      <div className="pad-in">
        <div className="pad-head">
          <span>
            <b>WHIPARC</b> ACCOUNT UNIT · AU-02
          </span>
          <span className="am-wide">
            SIGNED IN <b>·</b> THIS DEVICE
          </span>
          <button type="button" className="pad-x am-narrow" aria-label="Close account menu" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="pad-body">
          <nav className="p-glyphs" aria-label="Account sections">
            {SECTIONS.map(({ view: target, label, Glyph }) => (
              <button
                key={target}
                type="button"
                className={target === view ? 'pg on' : 'pg'}
                aria-label={label}
                aria-current={target === view ? 'true' : undefined}
                data-arcie-say={target}
                onClick={() => onView(target)}
              >
                <Glyph />
              </button>
            ))}
          </nav>
          <div className="p-id">
            <Clock />
            <div className="boxlab am-wide">OPERATOR</div>
            <Portrait user={user} />
            <div className="id-txt">
              <div className="boxlab fill">{user.name.toUpperCase()}</div>
              <div className="p-mail">{user.email}</div>
              <Link className="p-link" href="/arena/profile" onClick={onClose}>
                VIEW PLAYER PROFILE <ChevronIcon />
              </Link>
              <Link className="p-link" href={WORKSPACE_HREF} onClick={onClose}>
                OPEN THE WORKSPACE <ChevronIcon />
              </Link>
            </div>
            {view === 'home' && <VerifyNote />}
          </div>
          <div className="p-act">
            {view === 'home' && (
              <>
                <div className="p-h">
                  ACCOUNT ACTIONS <i>{'////'}</i>
                </div>
                <ul className="p-list">
                  {ACTIONS.map((a, i) => (
                    <li key={a.view}>
                      <button type="button" className="p-it" data-arcie-say={a.view} onClick={() => onView(a.view)}>
                        <span className="p-n">{String(i + 1).padStart(2, '0')}</span>
                        <span className="p-t">
                          {a.title}
                          {a.isNew && <span className="prop">NEW</span>}
                          <span className="p-s">{a.view === 'sessions' ? devices : a.note}</span>
                        </span>
                        <ChevronIcon />
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type="button" className="p-it" data-arcie-say="signout" onClick={onSignOut}>
                      <span className="p-n">{String(ACTIONS.length + 1).padStart(2, '0')}</span>
                      <span className="p-t">
                        SIGN OUT<span className="p-s">On this device</span>
                      </span>
                      <SignOutIcon />
                    </button>
                  </li>
                </ul>
                <button type="button" className="p-del" onClick={onDelete}>
                  <WarnIcon />
                  DELETE ACCOUNT
                </button>
              </>
            )}
            {view === 'profile' && <ProfileView user={user} screen={screen} onBack={home} />}
            {view === 'email' && <EmailView user={user} methods={methods} onBack={home} onPassword={() => onView('password')} />}
            {view === 'signin' && <SignInView methods={methods} loadError={methodsError} reload={reloadMethods} linkNotice={linkNotice} onBack={home} />}
            {view === 'password' && <PasswordView user={user} methods={methods} loadError={methodsError} onBack={home} />}
            {view === 'data' && <DataView onBack={home} />}
            {view === 'notify' && <AccountNotify email={user.email} onBack={home} />}
            {view === 'sessions' && <AccountDevices onBack={home} />}
          </div>
        </div>
        <div className="pad-foot">
          <span className="am-wide">ESC OR CLICK OUTSIDE TO CLOSE</span>
          <span className="am-narrow">{today}</span>
          <div className="mini-mark" aria-hidden="true">
            <WhiparcMark />
            <span>whiparc</span>
          </div>
        </div>
      </div>
    </div>
  );
}
