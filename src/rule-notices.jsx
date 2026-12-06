import {useEffect} from 'react';
import {areas, claimKey, levelCapFor} from './catalog';
import {dismissWarning, ruleWarnings} from './rules';

const areaName = key => {
  const name = areas.find(a => claimKey(a) === key)?.name;
  return name?.match(/^Route \d+/)?.[0] || name || key;
};

/** Rule warnings for the running attempt. The app warns; the player decides. */
export function RuleNotices({run, change, active}) {
  if (!active) return null;
  const warnings = ruleWarnings(run, levelCapFor(run), areaName);
  if (!warnings.length) return null;
  return <section className="notice rule-notice" role="status" aria-label="Rule warnings">
    <ul>{warnings.map(w => <li key={w.id}><span>{w.text}</span>
      <button className="minimal" onClick={() => change(r => dismissWarning(r, w.id))}>Dismiss</button></li>)}</ul>
  </section>;
}

/** Short confirmation after a manual correction, with a way back. */
export function UndoToast({undo, onUndo, onClose}) {
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(onClose, 10000);
    return () => clearTimeout(timer);
  }, [undo]);
  if (!undo) return null;
  return <div className="undo-toast" role="status"><span>{undo.label}</span>
    <button onClick={onUndo}>Undo</button><button className="minimal" aria-label="Close" onClick={onClose}>✕</button></div>;
}
