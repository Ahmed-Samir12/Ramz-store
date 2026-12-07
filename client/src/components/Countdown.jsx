import { useEffect, useState } from 'react';
import { countdownTone, formatRemaining } from '../lib/countdown.js';

// Counts down to `dueAt` using the SERVER's clock: the time left is computed once from `serverNow` (the database
// clock, sent with the answer) and then advanced by this computer's timer, so a wrong clock on the employee's
// computer cannot mislead them. The server stays the authority: after the deadline it refuses the actions.
function Ticker({ dueAt, serverNow }) {
  const [now, setNow] = useState(() => Date.parse(serverNow));

  useEffect(() => {
    const base = Date.parse(serverNow);
    const started = Date.now();
    const id = setInterval(() => setNow(base + (Date.now() - started)), 1000);
    return () => clearInterval(id);
  }, [serverNow]);

  const left = Date.parse(dueAt) - now;
  if (Number.isNaN(left)) return <span className="countdown">—</span>;

  const tone = countdownTone(left);
  return (
    <span className={`countdown countdown--${tone}`} role="timer" aria-live="off">
      {tone === 'expired' ? (
        'انتهت المهلة'
      ) : (
        <>
          <span className="sr-only">الوقت المتبقي: </span>
          <bdi dir="ltr">{formatRemaining(left)}</bdi>
        </>
      )}
    </span>
  );
}

// A new answer from the server (a different `serverNow`) starts the clock again from the new value.
export function Countdown({ dueAt, serverNow }) {
  return <Ticker key={serverNow} dueAt={dueAt} serverNow={serverNow} />;
}
