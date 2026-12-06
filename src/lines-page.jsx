import {useState} from 'react';
import {trainers} from './catalog';
import {BattleLine} from './battle-pages';
import {exportLine, importLine, patchNode, removeBranch} from './lines';
import {useConfirm} from './profile-pages';
import {Heading, pathFor} from './shared';

export const lineName = (run, key) =>
  run.lineNames?.[key] || trainers.find(t => t.id === key)?.name || (key.startsWith('wild:') ? 'Wild ' + key.slice(5) : 'Battle plan');

/** Editing callbacks for one line's planned turns; deletions get the undo toast. */
export const lineEditor = (change, key) => ({
  patch: (id, patch) => change(r => ({...r, lines: {...r.lines, [key]: patchNode(r.lines[key] || [], id, patch)}})),
  remove: id => change(r => ({...r, lines: {...r.lines, [key]: removeBranch(r.lines[key] || [], id)}}), 'Planned turns deleted'),
});

function LineCard({run, change, lineKey, nodes, load, confirm}) {
  const [copied, setCopied] = useState(false);
  const name = lineName(run, lineKey);
  return (
    <section className="panel section-gap line-card">
      <header className="row">
        <input className="line-name" aria-label="Line name" defaultValue={name} key={name}
          onBlur={e => { const v = e.target.value.trim(); if (v && v !== name) change(r => ({...r, lineNames: {...(r.lineNames ?? {}), [lineKey]: v}})); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>
        <span className="muted">{nodes.length} planned turn{nodes.length === 1 ? '' : 's'}</span>
        <div className="row-end">
          {trainers.some(t => t.id === lineKey) && <a className="button minimal" href={pathFor('trainer', lineKey)}>Trainer</a>}
          <button onClick={() => navigator.clipboard?.writeText(exportLine(name, nodes)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>{copied ? 'Copied' : 'Export'}</button>
          <button className="minimal danger-text" onClick={async () => {
            if (await confirm(`Delete the line “${name}” with ${nodes.length} planned turns?`, 'Delete line', true))
              change(r => { const {[lineKey]: _, ...lines} = r.lines; return {...r, lines}; }, 'Line deleted');
          }}>Delete line</button>
        </div>
      </header>
      <BattleLine planned={nodes} edit={lineEditor(change, lineKey)} onLoad={node => load(node, lineKey)}/>
    </section>
  );
}

export function LinesPage({run, change, load}) {
  const [confirm, dialog] = useConfirm();
  const [text, setText] = useState(''), [message, setMessage] = useState('');
  function doImport() {
    try {
      const line = importLine(text, () => crypto.randomUUID());
      const key = 'shared:' + crypto.randomUUID();
      const taken = new Set(Object.keys(run.lines).map(k => lineName(run, k)));
      const name = taken.has(line.name) ? line.name + ' (imported)' : line.name;
      change(r => ({...r, lines: {...r.lines, [key]: line.nodes}, lineNames: {...(r.lineNames ?? {}), [key]: name}}));
      setText(''); setMessage(`Imported “${name}”.`);
    } catch (error) { setMessage(error.message); }
  }
  const lines = Object.entries(run.lines).filter(([, nodes]) => nodes.length);
  const recorded = Object.entries(run.recorded).reverse();
  return <>
    <Heading title="Line planner"><a className="button" href={pathFor('calculator')}>Calculator</a></Heading>
    <details className="panel import-line">
      <summary>Import a shared line</summary>
      <textarea rows={3} placeholder="Paste a line string (LYNE1:…)" value={text} onChange={e => setText(e.target.value)}/>
      <div className="row-end">{message && <span className="muted">{message}</span>}<button className="primary" disabled={!text.trim()} onClick={doImport}>Import</button></div>
    </details>
    {!lines.length && !recorded.length && <p className="muted section-gap">No lines yet. Open a trainer in the calculator, choose an action on each side and add a planned turn.</p>}
    {lines.map(([key, nodes]) => <LineCard key={key} {...{run, change, nodes, load, confirm}} lineKey={key}/>)}
    {recorded.length > 0 && <h2 className="group-title">Recorded fights</h2>}
    {recorded.map(([key, nodes]) => (
      <section className="panel section-gap" key={key}>
        <h2>{nodes[0].battle.trainerName || nodes[0].battle.foes[0]?.species || 'Recorded battle'}</h2>
        <BattleLine observed={nodes} planned={(run.lines[nodes[0].key] || []).filter(n => nodes.some(obs => obs.id === n.parent))}
          edit={lineEditor(change, nodes[0].key)} onLoad={node => load(node, nodes[0].key)}/>
      </section>
    ))}
    {dialog}
  </>;
}
