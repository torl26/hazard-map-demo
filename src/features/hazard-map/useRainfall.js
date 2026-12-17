import { useEffect, useState } from 'react';
import { KURUME_AMEDAS_STATION_ID, extractValidatedRainfall1hMm, isStale, toAmedasTimestamp } from './rainfallData.js';

const DEFAULT_POLL_INTERVAL_MS = 5 * 60 * 1000;

const LATEST_TIME_URL = 'https://www.jma.go.jp/bosai/amedas/data/latest_time.txt';

// 気象庁アメダスの「久留米」観測所の1時間雨量を定期的にfetchする。
// latest_time.txt で最新観測時刻を取得し、古すぎる(既定30分超)場合は
// 観測データが更新されていないとみなしてエラー扱いにする。
export function useRainfall(pollIntervalMs = DEFAULT_POLL_INTERVAL_MS) {
  const [rainfall1hMm, setRainfall1hMm] = useState(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;

    function poll() {
      fetch(LATEST_TIME_URL)
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.text();
        })
        .then(text => text.trim())
        .then(latestTimeText => {
          if (cancelled) return;

          if (isStale(latestTimeText, Date.now())) {
            setRainfall1hMm(null);
            setStatus('error');
            return;
          }

          const timestamp = toAmedasTimestamp(latestTimeText);
          fetch(`https://www.jma.go.jp/bosai/amedas/data/map/${timestamp}.json`)
            .then(res => {
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              return res.json();
            })
            .then(mapData => {
              if (cancelled) return;
              const mm = extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID);
              setRainfall1hMm(mm);
              setStatus(mm === null ? 'error' : 'done');
            })
            .catch(() => {
              if (cancelled) return;
              setRainfall1hMm(null);
              setStatus('error');
            });
        })
        .catch(() => {
          if (cancelled) return;
          setRainfall1hMm(null);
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

  return { rainfall1hMm, status };
}
