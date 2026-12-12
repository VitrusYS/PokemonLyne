import {useEffect, useRef, useState} from 'react';
import {dismissLost, initialWatch, shownLabel, stepWatch} from './connectionWatch';

// Two soft tones, made in the browser (no sound files). Browsers may block sound until the page was clicked once.
function chime() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const audio = new Context();
    audio.resume?.();
    [[660, 0], [880, 0.18]].forEach(([frequency, start]) => {
      const tone = audio.createOscillator(), gain = audio.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      const at = audio.currentTime + start;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.4);
    });
    setTimeout(() => audio.close?.(), 1000);
  } catch { /* no sound available */ }
}

/**
 * Follows the game feed. During a brief gap the last live state stays on screen (so Live doesn't flash),
 * and when the game stays away a reminder appears with a chime. Recording always uses the real feed.
 */
export function useConnectionWatch(feed, enabled) {
  const label = feed.label;
  const lastLive = useRef(null);
  if (label === 'Connected') lastLive.current = feed.state;
  const [watch, setWatch] = useState(initialWatch);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setWatch(w => stepWatch(w, {label, now: Date.now(), enabled})); }, [label, enabled, now]);
  useEffect(() => {
    if (watch.phase !== 'gap') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [watch.phase]);
  useEffect(() => { if (watch.chime) chime(); }, [watch.chime]);
  const shown = shownLabel(watch, label, Date.now());
  const display = shown === label ? feed : {...feed, label: shown, state: lastLive.current};
  return {watch, feed: watch.phase === 'lost' ? {...display, reminded: true} : display, dismiss: () => setWatch(dismissLost)};
}

export function ConnectionNotice({watch, dismiss}) {
  if (watch.phase !== 'lost') return null;
  return <section className="notice connection-notice" role="alert">
    <div>
      <strong>The game stopped sending updates</strong>
      <span>Check that mGBA is running with the Lua script. Nothing is recorded until it reconnects.</span>
    </div>
    <div className="row-end"><button className="minimal" onClick={dismiss}>Dismiss</button></div>
  </section>;
}
