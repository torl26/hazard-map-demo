import { useEffect, useRef, useState } from 'react';

const DEFAULT_POLL_INTERVAL_MS = 3 * 60 * 1000;

// public/warnings.json(scripts/poll_warnings.jsが書き込む)を定期的にfetchする。
// 取得に失敗しても直前の警報状態を保持する(「取得失敗時は警報なしとして扱う」の
// 実際の判断はwarningEscalation.jsのgetAreaWarningState側で行う。ここでは
// 取得できなかった、という事実をstatusで伝えるだけ)。
export function useWarnings(pollIntervalMs = DEFAULT_POLL_INTERVAL_MS) {
  const [warnings, setWarnings] = useState(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;

    function poll() {
      fetch('/warnings.json')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(data => {
          if (cancelled) return;
          setWarnings(data);
          setStatus('done');
        })
        .catch(() => {
          if (cancelled) return;
          setStatus('error');
        });
    }

    poll();
    const intervalId = setInterval(poll, pollIntervalMs);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [pollIntervalMs]);

  return { warnings, status };
}
