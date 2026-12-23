'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
import { ArcieSays } from './ArcieSays';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { useArenaMe } from './arenaApi';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { SUBMIT_STEPS, canSend, difficultyLabel, difficultyPoints } from './communityLogic';
import {
  COMMUNITY_CATEGORIES,
  COMMUNITY_DIFFICULTIES,
  COMMUNITY_FILES,
} from './arenaSample';
import {
  createSubmission,
  getSubmission,
  saveSubmission,
  sendSubmission,
  testSubmission,
  type CommunityDraft,
  type TestResult,
} from './arenaCommunityApi';

const SIGN_IN_TO_WRITE = '/login?redirect=/arena/community/submit';
const SENT = 5;

type Draft = CommunityDraft;

const START: Draft = { title: '', hook: '', story: '', category: 'NETWORK', difficulty: 'MEDIUM', files: {} };

/** The API takes each file up to this size. */
const MAX_FILE = 64 * 1024;

function Tick({ size = 13, color = '#22C55E' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function Lock({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M5 11h14v10H5zM8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

function Steps({ step }: { step: number }) {
  return (
    <ol className="ar-com-steps">
      {SUBMIT_STEPS.map((s) => (
        <li key={s.id} aria-current={s.id === step ? 'step' : undefined} data-done={s.id < step ? '' : undefined}>
          <div className="ar-mono ar-com-step-k">
            {s.id < step && <Tick size={11} />}0{s.id} · {s.name}
          </div>
          <div className="ar-com-step-t">{s.about}</div>
        </li>
      ))}
    </ol>
  );
}

function Chips<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div>
      <span className="ar-mono ar-com-label">{label}</span>
      <div role="radiogroup" aria-label={label} className="ar-com-chips">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={o.id === value} className="ar-com-chip" onClick={() => onPick(o.id)}>
            {o.label.toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

function StoryStep({ draft, set }: { draft: Draft; set: (patch: Partial<Draft>) => void }) {
  return (
    <div className="ar-com-body">
      <label>
        <span className="ar-mono ar-com-label">CASE TITLE</span>
        <input className="ar-com-input" value={draft.title} onChange={(e) => set({ title: e.target.value })} />
      </label>
      <label>
        <span className="ar-mono ar-com-label">ONE-LINE HOOK · SHOWN ON THE CASE CARD</span>
        <input className="ar-com-input" value={draft.hook} onChange={(e) => set({ hook: e.target.value })} />
      </label>
      <div>
        <label>
          <span className="ar-mono ar-com-label">STORY · WHAT THE PLAYER READS FIRST</span>
          <textarea className="ar-com-input" value={draft.story} onChange={(e) => set({ story: e.target.value })} />
        </label>
        <div className="ar-note" style={{ marginTop: 4 }}>
          Say what broke and what “fixed” looks like. Don’t say how to fix it.
        </div>
      </div>
      <Chips label="CATEGORY" options={COMMUNITY_CATEGORIES} value={draft.category} onPick={(category) => set({ category })} />
      <div>
        <Chips label="DIFFICULTY" options={COMMUNITY_DIFFICULTIES} value={draft.difficulty} onPick={(difficulty) => set({ difficulty })} />
        <div className="ar-note" style={{ marginTop: 6 }}>
          Points follow difficulty: Easy 100, Medium 250, Hard 500. The reviewer can change it.
        </div>
      </div>
    </div>
  );
}

/** A file the author picks; its text goes into the draft. */
function Upload({ label, note, accept, present, onText }: { label: string; note: string; accept: string; present: boolean; onText: (text: string) => void }) {
  const [problem, setProblem] = useState('');
  return (
    <div className="ar-com-up">
      <Lock size={16} color={present ? '#22C55E' : '#A3826E'} />
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
        <div className="ar-mono" style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: '#FFD4B0' }}>
          {label}
        </div>
        <div className="ar-note">{problem || note}</div>
      </div>
      {present && <span className="ar-tag ar-t-pass">UPLOADED</span>}
      <label className="ar-bs" style={{ minHeight: 32 }}>
        {present ? 'Replace' : 'Choose file'}
        <input
          type="file"
          accept={accept}
          aria-label={label}
          className="ar-sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > MAX_FILE) {
              setProblem('That file is over 64 KB.');
              return;
            }
            setProblem('');
            void file.text().then(onText);
          }}
        />
      </label>
    </div>
  );
}

function SeedStep({ draft, set }: { draft: Draft; set: (patch: Partial<Draft>) => void }) {
  const [problem, setProblem] = useState('');
  return (
    <div className="ar-com-body">
      <p className="ar-note" style={{ margin: 0, fontSize: 13 }}>
        Players start from this canvas. It has to be broken on purpose: at least one of your checks must fail on it.
      </p>
      <Upload
        label="CANVAS SEED"
        note="seed.canvas.json · VPC, subnet, security group, server and bucket"
        accept=".json"
        present={!!draft.seed_canvas}
        onText={(text) => {
          try {
            set({ seed_canvas: JSON.parse(text) });
            setProblem('');
          } catch {
            setProblem('That file is not JSON.');
          }
        }}
      />
      {problem && (
        <p className="ar-note" role="alert">
          {problem}
        </p>
      )}
      <div className="ar-com-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <span className="ar-tag ar-t-mute">PUBLIC</span>
        <span className="ar-note">The seed and the story are public once the case is published.</span>
      </div>
    </div>
  );
}

const FILE_KEYS = ['checks', 'solution', 'hints'] as const;

function ChecksStep({ draft, set, result, testing, onTest }: { draft: Draft; set: (patch: Partial<Draft>) => void; result: TestResult | null; testing: boolean; onTest: () => void }) {
  return (
    <div className="ar-com-body">
      <div className="ar-com-priv">
        <Lock size={18} color="#F59E0B" />
        <div>
          <div className="ar-kick">THESE NEVER GO PUBLIC</div>
          <p className="ar-note">
            Only you and Arena reviewers can open these files. They are not on the case page or in the CLI download.
          </p>
        </div>
      </div>
      {COMMUNITY_FILES.map((file, i) => (
        <Upload
          key={file.label}
          label={file.label}
          note={file.note}
          accept={file.accept}
          present={!!draft.files[FILE_KEYS[i]]}
          onText={(text) => set({ files: { ...draft.files, [FILE_KEYS[i]]: text } })}
        />
      ))}
      <div className="ar-com-row" style={{ gap: 12 }}>
        <button type="button" className="ar-bp" onClick={onTest} disabled={testing}>
          {testing ? 'Testing…' : 'Test my checks'}
        </button>
        <span className="ar-note">Runs your checks against the seed (should fail) and the solution (should pass).</span>
      </div>
      {result && (
        <div className="ar-card" style={{ overflow: 'hidden' }} role="status">
          {result.rows.map((row) => (
            <div key={row.title} className="ar-chk">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ar-chk-tt">{row.title}</div>
                <div className="ar-chk-dd">{row.detail}</div>
              </div>
              <span className={`ar-tag ${row.ok ? 'ar-t-pass' : 'ar-t-fail'}`}>{row.ok ? 'GOOD' : 'CAN’T SEND'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SendStep({
  draft,
  handle,
  agreed,
  testOk,
  onAgree,
  onSend,
}: {
  draft: Draft;
  handle: string;
  agreed: boolean;
  testOk: boolean;
  onAgree: () => void;
  onSend: () => void;
}) {
  const ready = canSend(agreed, !testOk);
  const rows = [
    ['TITLE', draft.title],
    [
      'CATEGORY · DIFFICULTY',
      `${COMMUNITY_CATEGORIES.find((c) => c.id === draft.category)!.label} · ${difficultyLabel(draft.difficulty)} · ${difficultyPoints(draft.difficulty)} points`,
    ],
    ['CANVAS SEED', draft.seed_canvas ? 'Uploaded' : 'Missing'],
    ['PRIVATE FILES', COMMUNITY_FILES.filter((_, i) => draft.files[FILE_KEYS[i]]).map((f) => f.name).join(', ') || 'None'],
    ['CHECK TEST', testOk ? 'Passed' : 'Run the test and get it to pass first'],
    ['CREDIT', `${handle}, your public handle`],
  ];
  return (
    <div className="ar-com-body">
      <dl style={{ margin: 0 }}>
        {rows.map(([label, value]) => (
          <div key={label} className="ar-com-review">
            <dt className="ar-lab">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="ar-com-row">
        <span className="ar-note">How it shows once published:</span>
        <CreditChip author={handle} />
      </div>
      <button type="button" role="checkbox" aria-checked={agreed} className="ar-com-agree" onClick={onAgree}>
        <span className="ar-com-box" aria-hidden="true">
          <Tick size={12} color="#0A0906" />
        </span>
        <span>
          I wrote this case. The story and the canvas seed can be published by Whiparc. The checks, solution and hint guide
          stay private.
        </span>
      </button>
      <div className="ar-com-row">
        <button
          type="button"
          className="ar-ba"
          disabled={!ready}
          style={ready ? undefined : { opacity: 0.45, cursor: 'default' }}
          onClick={onSend}
        >
          Send for review
        </button>
      </div>
    </div>
  );
}

const PUBLIC_LINES = ['Title, hook and story', 'Category and difficulty', 'Canvas seed', 'Your handle, as credit'];
const PRIVATE_LINES = ['Checks file', 'Reference solution', 'Hint guide for Arcie'];

function Dot() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" aria-hidden="true">
      <path d="M12 12h.01" />
    </svg>
  );
}

function Side({ draft, handle }: { draft: Draft; handle: string }) {
  return (
    <div className="ar-com-side">
      <div className="ar-card ar-com-where">
        <div className="ar-kick">WHAT GOES WHERE</div>
        <div className="ar-lab" style={{ margin: '12px 0 4px' }}>
          PUBLIC ONCE PUBLISHED
        </div>
        <ul>
          {PUBLIC_LINES.map((line) => (
            <li key={line}>
              <Dot />
              {line}
            </li>
          ))}
        </ul>
        <div className="ar-lab" style={{ margin: '12px 0 4px', color: '#F59E0B' }}>
          ALWAYS PRIVATE
        </div>
        <ul>
          {PRIVATE_LINES.map((line) => (
            <li key={line} data-private="">
              <Dot />
              {line}
            </li>
          ))}
        </ul>
        <p className="ar-note" style={{ margin: '12px 0 0' }}>
          Same rule as the official cases: answers and checks live with the private case content.
        </p>
      </div>
      <div className="ar-card ar-com-where ar-com-extra">
        <div className="ar-lab">CASE CARD PREVIEW</div>
        <div className="ar-com-row" style={{ gap: 8, marginTop: 10 }}>
          <span className="ar-tag ar-t-wait">{difficultyLabel(draft.difficulty).toUpperCase()}</span>
          <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: '#A3826E' }}>
            {draft.category} · COMMUNITY
          </span>
        </div>
        <div style={{ fontSize: 15, fontWeight: 700, color: '#FFD4B0', marginTop: 8 }}>{draft.title || 'Untitled case'}</div>
        <div className="ar-note" style={{ margin: '4px 0 10px' }}>
          {draft.hook}
        </div>
        <CreditChip author={handle} />
      </div>
      <div className="ar-com-extra">
        <ArcieSays label="AUTHOR TIP" line="Write the story like a pager went off at 3 AM. Because one did." bubbleWidth={230} />
      </div>
    </div>
  );
}

/** A box in place of the form, when writing needs an account or a handle. */
function Ask({ title, note, href, action }: { title: string; note: string; href: string; action: string }) {
  return (
    <div className="ar-card ar-com-ask">
      <div className="ar-kick">{title}</div>
      <p className="ar-note">{note}</p>
      <Link href={href} className="ar-bp">
        {action}
      </Link>
    </div>
  );
}

function Sent({ title }: { title: string }) {
  return (
    <div className="ar-com-body" style={{ paddingTop: 30, paddingBottom: 30 }} role="status">
      <div className="ar-com-row" style={{ gap: 12 }}>
        <span className="ar-tag ar-t-wait">IN REVIEW</span>
      </div>
      <h2 style={{ fontSize: 22, fontWeight: 700, color: '#FFD4B0', margin: 0 }}>{title} is with a reviewer</h2>
      <p className="ar-note" style={{ margin: 0, fontSize: 13 }}>
        A reviewer plays it, reads your checks and runs them again. My cases shows what they say.
      </p>
      <div className="ar-com-row">
        <Link href="/arena/community/mine" className="ar-bp">
          See my cases
        </Link>
      </div>
    </div>
  );
}

/** Submit a case: story, canvas seed, private checks, then send for review. */
export function ArenaCommunitySubmit() {
  const token = useAuthStore((s) => s.token);
  const { me, load } = useArenaMe();
  useEffect(() => {
    if (token) void load(token);
  }, [token, load]);

  const [draft, setDraft] = useState<Draft>(START);
  const [id, setId] = useState(() => (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('id') ?? '')));
  const [step, setStep] = useState(1);
  const [result, setResult] = useState<TestResult | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  // Opened from My cases: carry on with that draft.
  const [resume] = useState(id);
  useEffect(() => {
    if (!token || !resume) return;
    void getSubmission(token, resume).then((res) => {
      if (!res.ok || !res.data.draft) {
        setProblem(res.ok ? '' : (res.error.serverMessage ?? res.error.message));
        return;
      }
      setDraft({ ...res.data.draft, files: res.data.draft.files ?? {} });
      setResult(res.data.test ?? null);
    });
  }, [token, resume]);

  const handle = me?.handle ?? 'your handle';
  const noHandle = !!me && me.handle === null;
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setSaved('');
    setResult(null);
  };

  /** Saves the draft, creating it the first time. Returns its id, or '' if refused. */
  async function save(): Promise<string> {
    if (!token) return '';
    if (saved && id) return id;
    setBusy(true);
    let now = id;
    const res = now ? await saveSubmission(token, now, draft) : await createSubmission(token, draft);
    setBusy(false);
    if (!res.ok) {
      setProblem(res.error.serverMessage ?? res.error.message);
      return '';
    }
    if (!now) {
      now = (res.data as { id: string }).id;
      setId(now);
    }
    setProblem('');
    setSaved(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    return now;
  }

  async function test() {
    const now = await save();
    if (!now || !token) return;
    setBusy(true);
    const res = await testSubmission(token, now);
    setBusy(false);
    if (res.ok) setResult(res.data);
    else setProblem(res.error.serverMessage ?? res.error.message);
  }

  async function send() {
    const now = await save();
    if (!now || !token) return;
    const res = await sendSubmission(token, now);
    if (res.ok) setStep(SENT);
    else setProblem(res.error.serverMessage ?? res.error.message);
  }

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · SUBMIT A CASE">
      <ArenaNav active="challenges" variant={token ? 'player' : 'landing'} />
      <CommunityTabs active="submit" />
      <div className="ar-pad ar-com-head">
        <div className="ar-kick">
          <span className="ar-not-phone">* COMMUNITY CASES · SUBMIT *</span>
          <span className="ar-phone-only">* SUBMIT A CASE *</span>
        </div>
        <h1>Write a case for other players</h1>
        <p>
          Break something on purpose, tell its story and bring the checks that prove it’s fixed. A reviewer plays it
          before it goes live.
        </p>
      </div>

      <div className="ar-pad ar-com-cols">
        {!token ? (
          <div className="ar-com-form">
            <Ask title="SIGN IN TO WRITE A CASE" note="Anyone can play community cases. Writing one needs an account." href={SIGN_IN_TO_WRITE} action="Sign in" />
          </div>
        ) : noHandle ? (
          <div className="ar-com-form">
            <Ask title="PICK A HANDLE FIRST" note="Cases are credited to your public handle. Your real name never shows." href="/arena/handle" action="Pick a handle" />
          </div>
        ) : (
          <div className="ar-card ar-com-form">
            {step === SENT ? (
              <Sent title={draft.title} />
            ) : (
              <>
                <Steps step={step} />
                {step === 1 && <StoryStep draft={draft} set={set} />}
                {step === 2 && <SeedStep draft={draft} set={set} />}
                {step === 3 && <ChecksStep draft={draft} set={set} result={result} testing={busy} onTest={() => void test()} />}
                {step === 4 && (
                  <SendStep draft={draft} handle={handle} agreed={agreed} testOk={!!result?.ok} onAgree={() => setAgreed((a) => !a)} onSend={() => void send()} />
                )}
                {problem && (
                  <p className="ar-note" role="alert" style={{ padding: '0 18px' }}>
                    {problem}
                  </p>
                )}
                <div className="ar-com-footer">
                  <span className="ar-mono" style={{ fontSize: 10, color: saved ? '#22C55E' : '#A3826E' }}>
                    {saved ? `● DRAFT SAVED ${saved}` : 'Saved when you press Next'}
                  </span>
                  <div className="ar-com-row" style={{ gap: 8 }}>
                    {step > 1 && (
                      <button type="button" className="ar-bs" onClick={() => setStep(step - 1)}>
                        Back
                      </button>
                    )}
                    {step < 4 && (
                      <button type="button" className="ar-bp" disabled={busy} onClick={() => void save().then((ok) => ok && setStep(step + 1))}>
                        Next
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
        <Side draft={draft} handle={handle} />
      </div>
    </ArenaFrame>
  );
}
