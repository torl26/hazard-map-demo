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

// 警報によって危険度を引き上げるのみ(下げることはしない)。
// - 大雨警報: unknown を caution まで引き上げる
// - 洪水警報・土砂災害警戒情報: caution を danger まで引き上げる
// danger は警報の有無に関わらず danger のまま。
export function escalateLevelForWarnings(level, warningState) {
  if (level === 'danger') return 'danger';

  let result = level;
  if (warningState.heavyRain && result === 'unknown') {
    result = 'caution';
  }
  if ((warningState.flood || warningState.landslide) && result === 'caution') {
    result = 'danger';
  }
  return result;
}
