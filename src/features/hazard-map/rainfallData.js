// 気象庁アメダスのデータ(観測所の最新時刻・1時間雨量)を解析・検証する純粋関数群。
// fetch や React には依存しない(取得処理は別の層で行い、ここでは受け取った値だけを扱う)。

// 久留米市の代表観測所(アメダス)の観測所番号
export const KURUME_AMEDAS_STATION_ID = '82306';

const DEFAULT_MAX_AGE_MS = 30 * 60 * 1000;

// "2026-12-17T12:40:00+09:00" -> "20261217124000"
// Date で解析すると実行環境のタイムゾーンに影響されるため、数字部分を正規表現で直接取り出す。
export function toAmedasTimestamp(latestTimeIso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(latestTimeIso);
  if (!match) {
    throw new Error(`Invalid ISO8601 timestamp: ${latestTimeIso}`);
  }
  const [, year, month, day, hour, minute, second] = match;
  return `${year}${month}${day}${hour}${minute}${second}`;
}

// 観測時刻が nowMs から maxAgeMs より古いかどうか。
// 時刻が解釈できない場合は、新しいとは判断できないため古いものとして扱う。
export function isStale(latestTimeIso, nowMs, maxAgeMs = DEFAULT_MAX_AGE_MS) {
  const latestMs = Date.parse(latestTimeIso);
  if (Number.isNaN(latestMs)) return true;
  return nowMs - latestMs > maxAgeMs;
}

// map データ: { [stationId]: { precipitation1h: [mm, flag] } }
// flag が 0 以外の値は品質情報に問題がある(欠測・準正常値など)ことを示すため採用しない。
export function extractValidatedRainfall1hMm(mapData, stationId) {
  const entry = mapData?.[stationId]?.precipitation1h;
  if (!Array.isArray(entry) || entry.length !== 2) return null;

  const [mm, flag] = entry;
  if (flag !== 0) return null;
  if (typeof mm !== 'number' || mm < 0) return null;
  return mm;
}
