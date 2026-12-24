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

// boundsと(端点が触れるだけでも)重なるzoneを取り除く。「このエリア内では
// このzoneデータを判定根拠にもルート計算にも使わない」場面の表示用絞り込みに使う
// (例: 久留米市内は雨量・警報だけで危険度バッジを決めており、浸水区域データとは
// 無関係なため、久留米市内と重なるzoneを地図上に塗ってしまうと判定根拠と矛盾して
// 紛らわしい。HazardMapView.jsxのZoneOverlaysが、この関数でKURUME_BBOXと重なる
// zoneを除いてから描画する)。
export function excludeZonesOverlappingBounds(zones, bounds) {
  return zones.filter(zone => !bboxesOverlap(zoneBbox(zone), bounds));
}

// boundsと重なるzoneのlevelだけを指定のlevelに置き換える(元の配列・zoneオブジェクトは
// 変更しない)。久留米市内のzoneの塗り色を、固定の浸水想定深ランクではなく「今の雨量・
// 警報から判定した危険度」に連動させるために使う(HazardMapView.jsxのZoneOverlays参照)。
export function overrideZoneLevelsOverlappingBounds(zones, bounds, level) {
  return zones.map(zone =>
    bboxesOverlap(zoneBbox(zone), bounds) ? { ...zone, level } : zone
  );
}

// パン・ズームのたびにzonesIntersectingBounds(全件=約14.7万件の線形スキャン)を
// 呼び直すと、表示範囲が変わる操作そのものが重く感じられる。緯度経度を固定サイズの
// 格子(セル)に分けたインデックスを一度だけ作り、以降の問い合わせはその表示範囲に
// 重なるセルだけを見ればよいようにする(典型的な空間インデックスの簡易版)。
const DEFAULT_GRID_CELL_SIZE_DEG = 0.01; // 久留米市周辺(緯度約33度)で概ね900m四方

export function buildZoneGridIndex(zonesWithBbox, cellSizeDeg = DEFAULT_GRID_CELL_SIZE_DEG) {
  const cells = new Map();
  zonesWithBbox.forEach(entry => {
    const { bbox } = entry;
    const minCx = Math.floor(bbox.minLng / cellSizeDeg);
    const maxCx = Math.floor(bbox.maxLng / cellSizeDeg);
    const minCy = Math.floor(bbox.minLat / cellSizeDeg);
    const maxCy = Math.floor(bbox.maxLat / cellSizeDeg);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = `${cx},${cy}`;
        let list = cells.get(key);
        if (!list) {
          list = [];
          cells.set(key, list);
        }
        list.push(entry);
      }
    }
  });
  return { cells, cellSizeDeg };
}

// グリッドインデックスを使ってboundsに重なるzoneだけを返す。セルをまたいで登録された
// 巨大なzone(筑後川本流など)が複数セルから重複してヒットし得るため、zone.idで
// 重複排除する。
export function queryZoneGridIndex(index, bounds) {
  const { cells, cellSizeDeg } = index;
  const minCx = Math.floor(bounds.minLng / cellSizeDeg);
  const maxCx = Math.floor(bounds.maxLng / cellSizeDeg);
  const minCy = Math.floor(bounds.minLat / cellSizeDeg);
  const maxCy = Math.floor(bounds.maxLat / cellSizeDeg);

  const seenIds = new Set();
  const result = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const list = cells.get(`${cx},${cy}`);
      if (!list) continue;
      for (const entry of list) {
        if (seenIds.has(entry.zone.id) || !bboxesOverlap(entry.bbox, bounds)) continue;
        seenIds.add(entry.zone.id);
        result.push(entry.zone);
      }
    }
  }
  return result;
}
