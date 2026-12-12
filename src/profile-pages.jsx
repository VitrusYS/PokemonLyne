import {useCallback, useRef, useState} from 'react';
import {
  PROFILE_COLORS, activeProfile, addProfile, assignNewGame, attemptSummary, confirmReset, currentAttempt,
  dismissReset, editProfile, endAttempt, ignoreNewGame, latestAttempt, removeProfile, selectProfile,
  startAttempt, unfreezeAttempt,
} from './workspace';
import {backupText, parseBackup} from './storage';
import {Heading, pathFor} from './shared';

const statusText = {active: 'Running', wiped: 'Wiped', ended: 'Ended', reset: 'Reset'};
const date = time => time ? new Date(time).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '—';

/** Promise-based confirmation dialog: `const [confirm, dialog] = useConfirm()`. */
export function useConfirm() {
  const ref = useRef(null);
  const [request, setRequest] = useState(null);
  const confirm = useCallback((message, action = 'Confirm', danger = false) => new Promise(resolve => {
    setRequest({message, action, danger, resolve});
    requestAnimationFrame(() => ref.current?.showModal());
  }), []);
  const answer = value => {
    ref.current?.close();
    request?.resolve(value);
    setRequest(null);
  };
  const dialog = (
    <dialog ref={ref} className="confirm" onCancel={e => {e.preventDefault(); answer(false);}}>
      {request && <>
        <p>{request.message}</p>
        <div className="row-end">
          <button type="button" onClick={() => answer(false)}>Cancel</button>
          <button type="button" className={request.danger ? 'danger' : 'primary'} autoFocus onClick={() => answer(true)}>{request.action}</button>
        </div>
      </>}
    </dialog>
  );
  return [confirm, dialog];
}

const liveText = {
  tracking: 'Connected to your game',
  elsewhere: 'Game connected, but not tracked in this attempt',
  off: 'Game not connected',
};
/** `live`: 'tracking' (pulses), 'elsewhere' or 'off'. */
export function ProfileChip({ws, live = 'off'}) {
  const profile = activeProfile(ws), attempt = currentAttempt(ws);
  return (
    <a className="profile-chip" href={pathFor('profiles')} style={{'--profile': profile.color}} title={liveText[live] + ' · Profiles and attempts'}>
      <span className="dot" data-live={live} aria-hidden="true"/>
      <span className="visually-hidden">{liveText[live]}.</span>
      <strong>{profile.name}</strong>
      <span>Attempt {attempt.number}{attempt.status !== 'active' ? ' · ' + statusText[attempt.status] : ''}</span>
    </a>
  );
}

/** Global banners: automatic-detection questions, frozen attempts and storage messages. */
export function RunNotices({ws, update, status, dismissNotice, battle}) {
  const [confirm, dialog] = useConfirm();
  const attempt = currentAttempt(ws), profile = activeProfile(ws);
  const prompt = ws.prompt;
  let banner = null;
  if (prompt?.kind === 'new-game') {
    banner = (
      <section className="notice" role="alert">
        <div>
          <strong>New game detected{prompt.playerName ? ` · ${prompt.playerName}` : ''}</strong>
          <span>Which profile should track it? Its running attempt will count as reset.</span>
        </div>
        <div className="row-end">
          {ws.profiles.map(p => (
            <button key={p.id} style={{'--profile': p.color}} className="profile-button" onClick={() => update(w => assignNewGame(w, p.id))}>
              <span className="dot" aria-hidden="true"/>{p.name}
            </button>
          ))}
          <button className="minimal" onClick={() => update(ignoreNewGame)}>Don’t track</button>
        </div>
      </section>
    );
  } else if (prompt?.kind === 'reset') {
    banner = (
      <section className="notice" role="alert">
        <div>
          <strong>Did you reset?</strong>
          <span>The game now shows only one Pokémon. Nothing is recorded until you answer.</span>
        </div>
        <div className="row-end">
          <button className="primary" onClick={() => update(w => confirmReset(w))}>Yes, start attempt {latestAttempt(profile).number + 1}</button>
          <button onClick={() => update(w => dismissReset(w, battle))}>No, keep attempt {attempt.number}</button>
        </div>
      </section>
    );
  } else if (attempt.status !== 'active') {
    banner = (
      <section className="notice frozen">
        <div>
          <strong>Attempt {attempt.number} · {statusText[attempt.status]}</strong>
          <span>{attempt.endReason} on {date(attempt.endedAt)}. Recording is paused.</span>
        </div>
        <div className="row-end">
          <button onClick={async () => {
            if (await confirm(`Continue attempt ${attempt.number}? It will record again as if it never ended.`, 'Continue attempt'))
              update(w => unfreezeAttempt(w, attempt.id));
          }}>Continue attempt</button>
          <button className="primary" onClick={() => update(w => startAttempt(w, profile.id))}>Start attempt {attempt.number + 1}</button>
        </div>
      </section>
    );
  }
  return <>
    {status.error && <p role="alert" className="notice error-notice">{status.error}</p>}
    {status.notice && <p role="status" className="notice"><span>{status.notice}</span><button className="minimal" onClick={dismissNotice}>Dismiss</button></p>}
    {banner}
    {dialog}
  </>;
}

export function ProfilesPage({ws, update, replace}) {
  const [confirm, dialog] = useConfirm();
  const [message, setMessage] = useState('');
  const file = useRef(null);

  function download() {
    const blob = new Blob([backupText(ws)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `pokemon-lyne-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
  async function restore(event) {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    try {
      const restored = parseBackup(await chosen.text());
      const attempts = restored.profiles.reduce((n, p) => n + p.attempts.length, 0);
      if (await confirm(`Replace everything in this browser with the backup (${restored.profiles.length} profiles, ${attempts} attempts)? Export a backup first if you want to keep the current data.`, 'Replace data', true)) {
        await replace(restored);
        setMessage('Backup restored.');
      }
    } catch (error) {
      setMessage(error.message);
    }
  }

  return <>
    <Heading title="Profiles">
      <button onClick={download}>Export backup</button>
      <button onClick={() => file.current.click()}>Import backup</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={restore}/>
      <button className="primary" onClick={() => update(w => addProfile(w, `Profile ${w.profiles.length + 1}`))}>New profile</button>
    </Heading>
    {message && <p role="status" className="muted section-gap">{message}</p>}
    <div className="profile-list">
      {ws.profiles.map(profile => <ProfileCard key={profile.id} {...{ws, update, profile, confirm}}/>)}
    </div>
    {dialog}
  </>;
}

function ProfileCard({ws, update, profile, confirm}) {
  const active = profile.id === ws.activeProfileId;
  const latest = latestAttempt(profile);
  const attempts = [...profile.attempts].reverse();
  return (
    <section className="panel profile-card" style={{'--profile': profile.color}} data-active={active || undefined}>
      <header>
        <div className="row">
          <span className="dot large" aria-hidden="true"/>
          <input aria-label="Profile name" className="profile-name" defaultValue={profile.name} key={profile.name}
            onBlur={e => update(w => editProfile(w, profile.id, {name: e.target.value}))}
            onKeyDown={e => {if (e.key === 'Enter') e.currentTarget.blur();}}/>
        </div>
        <div className="row-end">
          {active ? <span className="badge">Selected</span> : <button onClick={() => update(w => selectProfile(w, profile.id))}>Select</button>}
          <button className="minimal danger-text" disabled={ws.profiles.length <= 1} onClick={async () => {
            if (await confirm(`Delete profile “${profile.name}” with all ${profile.attempts.length} attempts? This cannot be undone.`, 'Delete profile', true))
              update(w => removeProfile(w, profile.id));
          }}>Delete</button>
        </div>
      </header>
      <div className="color-row" role="group" aria-label="Profile color">
        {PROFILE_COLORS.map(color => (
          <button key={color} className="swatch" style={{'--swatch': color}} aria-label={'Color ' + color} aria-pressed={profile.color === color}
            onClick={() => update(w => editProfile(w, profile.id, {color}))}/>
        ))}
      </div>
      <table className="attempt-table">
        <thead><tr><th>#</th><th>Status</th><th>Started</th><th>Ended</th><th>Wins</th><th>Caught</th><th>Deaths</th><th/></tr></thead>
        <tbody>
          {attempts.map(attempt => {
            const sum = attemptSummary(attempt);
            const newest = attempt.id === latest.id;
            return (
              <tr key={attempt.id} data-status={attempt.status}>
                <td>{attempt.number}</td>
                <td><span className="status-pill">{statusText[attempt.status]}</span>{attempt.endReason && attempt.status !== 'active' && attempt.endReason !== statusText[attempt.status] && <small> · {attempt.endReason}</small>}</td>
                <td>{date(attempt.startedAt)}</td>
                <td>{date(attempt.endedAt)}</td>
                <td>{sum.wins}</td><td>{sum.caught}</td><td>{sum.deaths}</td>
                <td><div className="row-end">
                  {newest && attempt.status === 'active' && <button className="minimal" onClick={async () => {
                    if (await confirm(`End attempt ${attempt.number} of “${profile.name}”? Recording stops until you continue it or start a new attempt.`, 'End run', true))
                      update(w => endAttempt(w, attempt.id));
                  }}>End run</button>}
                  {newest && attempt.status !== 'active' && <button className="minimal" onClick={async () => {
                    if (await confirm(`Continue attempt ${attempt.number}? It will record again as if it never ended.`, 'Continue attempt'))
                      update(w => unfreezeAttempt(w, attempt.id));
                  }}>Continue</button>}
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row-end">
        <button onClick={async () => {
          if (latest.status !== 'active' || await confirm(`Start attempt ${latest.number + 1}? Attempt ${latest.number} will be marked as reset.`, 'Start new attempt'))
            update(w => startAttempt(w, profile.id));
        }}>New attempt</button>
      </div>
    </section>
  );
}
