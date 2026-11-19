// 危険エリア(円・多角形)のバウンディングボックス計算と、それを使った矩形範囲との
// 重なり判定。経路探索の空間インデックス(routing.js)と、地図の表示範囲に応じた
// 描画絞り込み(HazardMapView.jsx)の両方から使う、DOM非依存の純粋関数。

const EARTH_RADIUS_M = 6371000;
const METERS_PER_DEG_LAT = 111320;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

// zoneのバウンディングボックス(度)を返す。
export function zoneBbox(zone) {
  if (zone.shape.type === 'circle') {
    const [lat, lng] = zone.shape.center;
    // 円の外接矩形(度)。Haversineとの誤差を吸収するため少し余裕を持たせる。
    const dLat = (zone.shape.radiusM / METERS_PER_DEG_LAT) * 1.01;
    const dLng = dLat / Math.max(Math.cos(toRad(lat)), 1e-6);
    return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
  }
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  zone.shape.points.forEach(([lat, lng]) => {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  });
  return { minLat, maxLat, minLng, maxLng };
}

// 2つの矩形(バウンディングボックス)が重なるか。接するだけ(端点が一致)の場合もtrue。
export function bboxesOverlap(a, b) {
  return a.minLat <= b.maxLat && a.maxLat >= b.minLat && a.minLng <= b.maxLng && a.maxLng >= b.minLng;
}

// zonesWithBbox({ zone, bbox }の配列)のうち、bounds({ minLat, maxLat, minLng, maxLng })と
// バウンディングボックスが重なるzoneだけを返す。地図の表示範囲外のzoneを描画対象から
// 除外する(ビューポートによる絞り込み)ために使う。実際のポリゴン形状までは見ないので、
// 対象を取りこぼさない代わりに、表示範囲のすぐ外にある一部のzoneも含まれ得る(安全側)。
export function zonesIntersectingBounds(zonesWithBbox, bounds) {
  return zonesWithBbox.filter(({ bbox }) => bboxesOverlap(bbox, bounds)).map(({ zone }) => zone);
}
