// 現在地と固定の危険エリア群を照合し、その場の危険度を判定する。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。

const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineDistanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

// center: [lat, lng]
export function isPointInCircle(lat, lng, center, radiusM) {
  const distance = haversineDistanceM(lat, lng, center[0], center[1]);
  return distance <= radiusM;
}

// points: [[lat, lng], ...] (閉じていない輪郭として扱う。3点以上)
// ray-casting法: 点から真横に伸ばした半直線が多角形の辺と交差する回数の偶奇で判定する
export function isPointInPolygon(lat, lng, points) {
  let inside = false;
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [latI, lngI] = points[i];
    const [latJ, lngJ] = points[j];
    const crossesRay = (lngI > lng) !== (lngJ > lng);
    if (!crossesRay) continue;
    const intersectionLat = ((latJ - latI) * (lng - lngI)) / (lngJ - lngI) + latI;
    if (lat < intersectionLat) inside = !inside;
  }
  return inside;
}

const LEVEL_PRIORITY = { danger: 2, caution: 1 };

// zones: [{ id, name, level: 'caution'|'danger', shape }]
export function assessDangerAtPoint(lat, lng, zones) {
  let best = null;
  zones.forEach(zone => {
    const hit =
      zone.shape.type === 'circle'
        ? isPointInCircle(lat, lng, zone.shape.center, zone.shape.radiusM)
        : isPointInPolygon(lat, lng, zone.shape.points);
    if (!hit) return;
    if (!best || LEVEL_PRIORITY[zone.level] > LEVEL_PRIORITY[best.level]) {
      best = zone;
    }
  });

  if (!best) return { level: 'unknown', matchedZone: null };
  return { level: best.level, matchedZone: best };
}
