import { BackIcon } from './accountIcons';

/** The back link, title and one-line summary at the top of an account view. */
export function ViewHead({ title, sub, onBack }: { title: string; sub: string; onBack: () => void }) {
  return (
    <>
      <button type="button" className="p-back" onClick={onBack}>
        <BackIcon />
        ACCOUNT ACTIONS
      </button>
      <h3 className="p-st">{title}</h3>
      <p className="p-sub">{sub}</p>
    </>
  );
}
