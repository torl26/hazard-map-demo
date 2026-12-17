// public/warnings.json (気象庁の警報フィードを定期取得したもの) から
// 対象エリアの警報状態を取り出し、その場の危険度を警報で引き上げる。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。

export const KURUME_AREA_CODE = '4020300';

const NO_WARNINGS = Object.freeze({ heavyRain: false, flood: false, landslide: false });

// warningsData: { fetchedAt, areas: { [areaCode]: { heavyRain, flood, landslide } } } | null
export function getAreaWarningState(warningsData, areaCode) {
  const entry = warningsData?.areas?.[areaCode];
  if (!entry) return { ...NO_WARNINGS };
  return {
    heavyRain: Boolean(entry.heavyRain),
    flood: Boolean(entry.flood),
    landslide: Boolean(entry.landslide),
  };
}

// 1時間雨量による引き上げしきい値(mm)。警報が無くても雨量だけで危険度を上げる。
export const RAIN_CAUTION_THRESHOLD_MM = 20;
export const RAIN_DANGER_THRESHOLD_MM = 50;

// 警報・雨量によって危険度を引き上げるのみ(下げることはしない)。
// - 大雨警報 または 1時間雨量が RAIN_CAUTION_THRESHOLD_MM 以上: unknown を caution まで引き上げる
// - 洪水警報・土砂災害警戒情報 または 1時間雨量が RAIN_DANGER_THRESHOLD_MM 以上: caution を danger まで引き上げる
// danger は警報・雨量の有無に関わらず danger のまま。
// 単一パスで評価するため、同一呼び出し内で unknown から danger まで段階的に上がる。
export function escalateLevelForWarnings(level, warningState, rainfall1hMm = 0) {
  if (level === 'danger') return 'danger';

  let result = level;
  if (result === 'unknown' && (warningState.heavyRain || rainfall1hMm >= RAIN_CAUTION_THRESHOLD_MM)) {
    result = 'caution';
  }
  if (
    result === 'caution' &&
    (warningState.flood || warningState.landslide || rainfall1hMm >= RAIN_DANGER_THRESHOLD_MM)
  ) {
    result = 'danger';
  }
  return result;
}

export const KURUME_BBOX = {
  minLat: 33.15,
  maxLat: 33.42,
  minLng: 130.40,
  maxLng: 130.65,
};

// 久留米市の行政境界の正確なデータがないため、緯度経度の範囲によるおおよその近似。
// 誤差があることは許容する(詳細は設計ドキュメント参照)。
export function isWithinKurumeBbox(lat, lng) {
  return (
    lat >= KURUME_BBOX.minLat &&
    lat <= KURUME_BBOX.maxLat &&
    lng >= KURUME_BBOX.minLng &&
    lng <= KURUME_BBOX.maxLng
  );
}
