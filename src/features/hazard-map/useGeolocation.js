import { useEffect, useRef, useState } from 'react';

// Geolocation APIはセキュアコンテキスト(HTTPSまたはlocalhost)でのみ動作する。
// 非対応ブラウザ・非セキュアコンテキストの場合、watchPositionを呼ぶ前に検出する
// (呼んでしまうと例外や無反応になりうるため)。
export function isGeolocationSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'geolocation' in navigator &&
    typeof window !== 'undefined' &&
    window.isSecureContext === true
  );
}

// GeolocationPositionErrorのcode: 1=PERMISSION_DENIED, 2=POSITION_UNAVAILABLE, 3=TIMEOUT
export function describeGeolocationError(error) {
  if (error?.code === 1) {
    return '位置情報の利用が許可されていません。ブラウザの設定を確認してください。';
  }
  return '現在地を取得できませんでした。';
}

// 現在地をリアルタイムに追跡するフック。
// 戻り値: { position: {lat,lng}|null, status: 'idle'|'locating'|'done'|'error', errorMessage, retry }
export function useGeolocation() {
  const [position, setPosition] = useState(null);
  const [status, setStatus] = useState('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const watchIdRef = useRef(null);

  function startWatching() {
    if (!isGeolocationSupported()) {
      setStatus('error');
      setErrorMessage('この環境では位置情報が利用できません。');
      return;
    }

    setStatus('locating');
    watchIdRef.current = navigator.geolocation.watchPosition(
      pos => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatus('done');
      },
      err => {
        setStatus('error');
        setErrorMessage(describeGeolocationError(err));
      },
      { enableHighAccuracy: true }
    );
  }

  useEffect(() => {
    startWatching();

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // POSITION_UNAVAILABLE/TIMEOUT等でのエラー時、ユーザーがその場で再試行できるようにする。
  // 既存のwatchが残っていれば先に止めてから、mount時と同じ処理を再実行する。
  function retry() {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    startWatching();
  }

  return { position, status, errorMessage, retry };
}
