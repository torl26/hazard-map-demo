// 現在地から最寄りの、安全な道のりで到達できる避難所までの経路を求める。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。
//
// 使い方(2段階):
//   1. buildSafeRoutingGraph(roadGraph, dangerZones)
//      — 道路グラフ・危険エリアの組ごとに1回だけ実行する重い前処理。
//        危険エリアの空間インデックスを作り、各ノード・各道路区間の通行可否を判定して
//        隣接リストを作る(実データで平均約1.4秒程度。頂点数の多い一部の巨大な
//        ポリゴンは辺自身の空間インデックスで絞り込んでいる。詳細はREADME
//        「既知の制限・今後の課題」を参照)。
//   2. findSafeRoute(safeGraph, startLat, startLng, shelters)
//      — 現在地が変わるたびに実行する軽い処理(スナップ+ダイクストラ法1回+避難所選択)。

import { isPointInCircle, isPointInPolygon } from './dangerAssessment.js';

const EARTH_RADIUS_M = 6371000;
const METERS_PER_DEG_LAT = 111320;

// 危険エリア空間インデックスのグリッドセルの大きさ(度)。約110m(緯度)×約93m(経度、久留米付近)。
// 実データ(public/floodZones.json、筑後川本流を含む)のdangerレベル21,492件の
// バウンディングボックスは中央値で約0.00004°×0.00006°(数m)、99パーセンタイルでも
// 約0.0021°×0.0028°で、大半のエリアはこれで1〜数セルに収まる。ただし最大では
// 約0.055°×0.069°(筑後川本流など、数万セルに及ぶ)に達するものがあり、そうした
// 巨大なポリゴンについてはgetPolygonEdgeIndexで辺自身の空間インデックスを別途作り、
// 全走査を避けている。
const DANGER_INDEX_CELL_DEG = 0.001;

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

// 直線距離（Haversine）で最も近いノードを返す。
// 大圏距離は緯度差だけの弧長(R×|Δ緯度|)以上になるので、それが現在の最短距離以上の
// ノードはHaversineの計算を省く(結果は全件計算した場合と同じ)。
export function findNearestNode(lat, lng, nodes) {
  let nearest = null;
  let nearestDistance = Infinity;
  nodes.forEach(node => {
    if (EARTH_RADIUS_M * Math.abs(toRad(node.lat - lat)) >= nearestDistance) return;
    const distance = haversineDistanceM(lat, lng, node.lat, node.lng);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = node;
    }
  });
  return nearest;
}

function zoneBbox(zone) {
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

function cellKey(latCell, lngCell) {
  return `${latCell},${lngCell}`;
}

// 'danger'レベルのエリアだけを対象にした、バウンディングボックス単位のグリッド空間インデックスを作る。
// 経路探索で通行不能とみなすのはdangerレベルのみなので、caution等のエリアは含めない
// (assessDangerAtPointでは、dangerのエリアに1つでも含まれれば結果は必ず'danger'になるため、
// 「dangerのエリアのいずれかに含まれるか」だけを調べれば同じ判定になる)。
export function buildDangerZoneIndex(zones) {
  const cells = new Map();
  zones.forEach(zone => {
    if (zone.level !== 'danger') return;
    const bbox = zoneBbox(zone);
    const entry = { zone, bbox };
    const minLatCell = Math.floor(bbox.minLat / DANGER_INDEX_CELL_DEG);
    const maxLatCell = Math.floor(bbox.maxLat / DANGER_INDEX_CELL_DEG);
    const minLngCell = Math.floor(bbox.minLng / DANGER_INDEX_CELL_DEG);
    const maxLngCell = Math.floor(bbox.maxLng / DANGER_INDEX_CELL_DEG);
    for (let latCell = minLatCell; latCell <= maxLatCell; latCell++) {
      for (let lngCell = minLngCell; lngCell <= maxLngCell; lngCell++) {
        const key = cellKey(latCell, lngCell);
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  });
  return { cells };
}

// 指定地点がインデックス内のいずれかのdangerエリアに含まれるか。
export function isPointInDangerZone(lat, lng, dangerIndex) {
  return zonesContainingPoint(lat, lng, dangerIndex).size > 0;
}

// 指定地点を含む'danger'レベルのエリアの集合を返す(空集合ならどのエリアにも含まれない)。
function zonesContainingPoint(lat, lng, dangerIndex) {
  const result = new Set();
  const bucket = dangerIndex.cells.get(
    cellKey(Math.floor(lat / DANGER_INDEX_CELL_DEG), Math.floor(lng / DANGER_INDEX_CELL_DEG))
  );
  if (!bucket) return result;
  for (const { zone, bbox } of bucket) {
    if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) continue;
    const hit =
      zone.shape.type === 'circle'
        ? isPointInCircle(lat, lng, zone.shape.center, zone.shape.radiusM)
        : isPointInPolygonZone(lat, lng, zone);
    if (hit) result.add(zone);
  }
  return result;
}

// 区間(線分)のバウンディングボックスが重なるグリッドセルを調べ、重なる可能性のある
// 'danger'レベルのエリアの候補(重複なし)を返す。厳密な交差判定はsegmentIntersectsZoneで行う。
function candidateZonesForSegment(dangerIndex, latA, lngA, latB, lngB) {
  const minLat = Math.min(latA, latB);
  const maxLat = Math.max(latA, latB);
  const minLng = Math.min(lngA, lngB);
  const maxLng = Math.max(lngA, lngB);
  const minLatCell = Math.floor(minLat / DANGER_INDEX_CELL_DEG);
  const maxLatCell = Math.floor(maxLat / DANGER_INDEX_CELL_DEG);
  const minLngCell = Math.floor(minLng / DANGER_INDEX_CELL_DEG);
  const maxLngCell = Math.floor(maxLng / DANGER_INDEX_CELL_DEG);
  const seen = new Set();
  const zones = [];
  for (let latCell = minLatCell; latCell <= maxLatCell; latCell++) {
    for (let lngCell = minLngCell; lngCell <= maxLngCell; lngCell++) {
      const bucket = dangerIndex.cells.get(cellKey(latCell, lngCell));
      if (!bucket) continue;
      for (const { zone } of bucket) {
        if (seen.has(zone)) continue;
        seen.add(zone);
        zones.push(zone);
      }
    }
  }
  return zones;
}

// 緯度経度を、refLatを基準にしたローカル平面座標(メートル)に変換する。
// 交差判定(向き比較)には緯度経度をそのまま使えるが、距離計算(円との判定)には使えないため、
// 円判定専用にこの近似変換を使う。zoneBboxと同じ近似(緯度1度=METERS_PER_DEG_LAT)。
function toLocalMeters(lat, lng, refLat) {
  return {
    x: lng * METERS_PER_DEG_LAT * Math.max(Math.cos(toRad(refLat)), 1e-6),
    y: lat * METERS_PER_DEG_LAT,
  };
}

// 点pから線分abへの最短距離(メートル)。a, b, pはいずれも{x, y}のローカル平面座標。
function pointToSegmentDistanceM(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  let t = lengthSq === 0 ? 0 : ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const closestX = a.x + t * abx;
  const closestY = a.y + t * aby;
  return Math.hypot(p.x - closestX, p.y - closestY);
}

// 線分(nodeA-nodeB)が円形の危険エリアと交差するか(円の内側に入るか)。
// 平面近似(toLocalMeters)による距離計算なので、端点が円の境界ぎりぎりにある場合、
// dangerAssessment.jsのisPointInCircle(正確なHaversine距離)とはわずかに結果が
// ずれる可能性がある(zonesContainingPointはisPointInCircleを使うため)。実データの
// 規模・円エリアの大きさでは無視できる差だが、境界上の挙動を厳密に揃える必要が
// 出てきた場合は見直しの余地がある。
function segmentIntersectsCircle(latA, lngA, latB, lngB, centerLat, centerLng, radiusM) {
  const a = toLocalMeters(latA, lngA, centerLat);
  const b = toLocalMeters(latB, lngB, centerLat);
  const center = toLocalMeters(centerLat, centerLng, centerLat);
  return pointToSegmentDistanceM(center, a, b) <= radiusM;
}

// 2次元での向き(outer product of (q-p) と (r-p))の符号。緯度経度をそのまま座標として使っても、
// ローカル平面座標への変換は軸ごとの正のスケーリングにすぎないため、向きの符号(交差判定)は
// 変わらない(距離を求める円判定とは異なり、交差判定では変換が不要)。
function orientation(p, q, r) {
  const value = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
  if (value > 0) return 1;
  if (value < 0) return -1;
  return 0;
}

// rがpq上(一直線上にある前提)の範囲内にあるか。
function onSegment(p, q, r) {
  return (
    Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1])
  );
}

// 線分p1p2と線分p3p4が交差する(端点での接触・一直線上での重なりも含む)か。
// 各点は[lat, lng]。
function segmentsIntersect(p1, p2, p3, p4) {
  const o1 = orientation(p1, p2, p3);
  const o2 = orientation(p1, p2, p4);
  const o3 = orientation(p3, p4, p1);
  const o4 = orientation(p3, p4, p2);

  if (o1 !== o2 && o3 !== o4) return true;

  if (o1 === 0 && onSegment(p1, p2, p3)) return true;
  if (o2 === 0 && onSegment(p1, p2, p4)) return true;
  if (o3 === 0 && onSegment(p3, p4, p1)) return true;
  if (o4 === 0 && onSegment(p3, p4, p2)) return true;

  return false;
}

// 線分(latA,lngA)-(latB,lngB)が多角形(points、辺の空間インデックスなし)の境界の
// いずれかの辺と交差するか。各辺のバウンディングボックスで明らかに重ならないものを
// 先に弾くことで、無駄な交差判定(向きの計算)を避ける。小さい多角形(辺の空間インデックス
// を作らないもの)向けの総当たり実装で、巨大な多角形にはsegmentIntersectsPolygonBoundaryIndexed
// を使う。
function segmentIntersectsPolygonBoundary(latA, lngA, latB, lngB, points) {
  const segMinLat = Math.min(latA, latB);
  const segMaxLat = Math.max(latA, latB);
  const segMinLng = Math.min(lngA, lngB);
  const segMaxLng = Math.max(lngA, lngB);
  const p1 = [latA, lngA];
  const p2 = [latB, lngB];
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [latI, lngI] = points[i];
    const [latJ, lngJ] = points[j];
    if (Math.min(latI, latJ) > segMaxLat || Math.max(latI, latJ) < segMinLat) continue;
    if (Math.min(lngI, lngJ) > segMaxLng || Math.max(lngI, lngJ) < segMinLng) continue;
    if (segmentsIntersect(p1, p2, points[i], points[j])) return true;
  }
  return false;
}

// 多角形の辺の数がこれ以上なら、辺ごとの空間インデックス(buildPolygonEdgeIndex)を作る。
// 実データでは筑後川本流など数千〜2万頂点規模の多角形が少数あり、総当たりでの
// 交差判定(buildSafeRoutingGraphで道路区間の数だけ呼ばれる)が前処理時間の大半を
// 占めていた。小さい多角形(大半)は総当たりのままで十分速いので、インデックス構築
// 自体のオーバーヘッドをかけない。
const POLYGON_EDGE_INDEX_THRESHOLD = 256;

// 危険エリアのポリゴンの辺の空間インデックスのグリッドセルの大きさ(度)。
// DANGER_INDEX_CELL_DEGと同じ粒度を使う。
const EDGE_INDEX_CELL_DEG = DANGER_INDEX_CELL_DEG;

// 多角形(zone.shape.points)の各辺を、辺自身のバウンディングボックスが重なる
// グリッドセルに登録する(isPointInPolygon・segmentIntersectsPolygonBoundaryと同じ
// 辺の定義: 辺i = points[i-1]-points[i])。zoneごとに1回だけ作り、以後は
// getPolygonEdgeIndexがキャッシュを返す。
function buildPolygonEdgeIndex(points) {
  const cells = new Map();
  let minLatCell = Infinity, maxLatCell = -Infinity, minLngCell = Infinity, maxLngCell = -Infinity;
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [latI, lngI] = points[i];
    const [latJ, lngJ] = points[j];
    const edgeMinLatCell = Math.floor(Math.min(latI, latJ) / EDGE_INDEX_CELL_DEG);
    const edgeMaxLatCell = Math.floor(Math.max(latI, latJ) / EDGE_INDEX_CELL_DEG);
    const edgeMinLngCell = Math.floor(Math.min(lngI, lngJ) / EDGE_INDEX_CELL_DEG);
    const edgeMaxLngCell = Math.floor(Math.max(lngI, lngJ) / EDGE_INDEX_CELL_DEG);
    minLatCell = Math.min(minLatCell, edgeMinLatCell);
    maxLatCell = Math.max(maxLatCell, edgeMaxLatCell);
    minLngCell = Math.min(minLngCell, edgeMinLngCell);
    maxLngCell = Math.max(maxLngCell, edgeMaxLngCell);
    for (let latCell = edgeMinLatCell; latCell <= edgeMaxLatCell; latCell++) {
      for (let lngCell = edgeMinLngCell; lngCell <= edgeMaxLngCell; lngCell++) {
        const key = cellKey(latCell, lngCell);
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }
  return { cells, minLatCell, maxLatCell, minLngCell, maxLngCell };
}

const polygonEdgeIndexCache = new WeakMap();

// zone(多角形)の辺の空間インデックスを返す(辺の数がPOLYGON_EDGE_INDEX_THRESHOLD未満なら
// 作らずnullを返し、呼び出し側は総当たり実装にフォールバックする)。同じzoneオブジェクトに
// 対しては一度だけ構築し、WeakMapでキャッシュする。
function getPolygonEdgeIndex(zone) {
  const points = zone.shape.points;
  if (points.length < POLYGON_EDGE_INDEX_THRESHOLD) return null;
  let index = polygonEdgeIndexCache.get(zone);
  if (!index) {
    index = buildPolygonEdgeIndex(points);
    polygonEdgeIndexCache.set(zone, index);
  }
  return index;
}

// 辺の空間インデックスを使い、指定地点が多角形内にあるかを判定する(ray-casting法)。
// 点の経度が属するセル列(緯度方向の全セル)に登録されている辺だけを調べればよい
// (isPointInPolygonの交差条件 (lngI > lng) !== (lngJ > lng) は経度方向の範囲にしか
// 依存しないため)。
function isPointInPolygonIndexed(lat, lng, points, edgeIndex) {
  const lngCell = Math.floor(lng / EDGE_INDEX_CELL_DEG);
  if (lngCell < edgeIndex.minLngCell || lngCell > edgeIndex.maxLngCell) return false;
  let inside = false;
  const seen = new Set();
  for (let latCell = edgeIndex.minLatCell; latCell <= edgeIndex.maxLatCell; latCell++) {
    const bucket = edgeIndex.cells.get(cellKey(latCell, lngCell));
    if (!bucket) continue;
    for (const i of bucket) {
      if (seen.has(i)) continue;
      seen.add(i);
      const j = i === 0 ? points.length - 1 : i - 1;
      const [latI, lngI] = points[i];
      const [latJ, lngJ] = points[j];
      const crossesRay = (lngI > lng) !== (lngJ > lng);
      if (!crossesRay) continue;
      const intersectionLat = ((latJ - latI) * (lng - lngI)) / (lngJ - lngI) + latI;
      if (lat < intersectionLat) inside = !inside;
    }
  }
  return inside;
}

// 辺の空間インデックスを使い、線分が多角形の境界のいずれかの辺と交差するかを判定する。
// 線分のバウンディングボックスが重なるセルに登録されている辺だけを調べる。
function segmentIntersectsPolygonBoundaryIndexed(latA, lngA, latB, lngB, points, edgeIndex) {
  const minLatCell = Math.max(edgeIndex.minLatCell, Math.floor(Math.min(latA, latB) / EDGE_INDEX_CELL_DEG));
  const maxLatCell = Math.min(edgeIndex.maxLatCell, Math.floor(Math.max(latA, latB) / EDGE_INDEX_CELL_DEG));
  const minLngCell = Math.max(edgeIndex.minLngCell, Math.floor(Math.min(lngA, lngB) / EDGE_INDEX_CELL_DEG));
  const maxLngCell = Math.min(edgeIndex.maxLngCell, Math.floor(Math.max(lngA, lngB) / EDGE_INDEX_CELL_DEG));
  const p1 = [latA, lngA];
  const p2 = [latB, lngB];
  const seen = new Set();
  for (let latCell = minLatCell; latCell <= maxLatCell; latCell++) {
    for (let lngCell = minLngCell; lngCell <= maxLngCell; lngCell++) {
      const bucket = edgeIndex.cells.get(cellKey(latCell, lngCell));
      if (!bucket) continue;
      for (const i of bucket) {
        if (seen.has(i)) continue;
        seen.add(i);
        const j = i === 0 ? points.length - 1 : i - 1;
        if (segmentsIntersect(p1, p2, points[i], points[j])) return true;
      }
    }
  }
  return false;
}

// 指定地点が多角形danger zone内にあるか(辺の空間インデックスが使えるなら使う)。
function isPointInPolygonZone(lat, lng, zone) {
  const edgeIndex = getPolygonEdgeIndex(zone);
  if (!edgeIndex) return isPointInPolygon(lat, lng, zone.shape.points);
  return isPointInPolygonIndexed(lat, lng, zone.shape.points, edgeIndex);
}

// 線分が多角形の危険エリアと重なるか。端点のいずれかが多角形内にある場合(通り抜けずに
// 内部で収まる場合も含む)、または境界のいずれかの辺と交差する場合にtrue。
// 辺の空間インデックスが使えるなら使う(巨大な多角形向け)。
function segmentIntersectsPolygon(latA, lngA, latB, lngB, zone) {
  const points = zone.shape.points;
  if (isPointInPolygonZone(latA, lngA, zone) || isPointInPolygonZone(latB, lngB, zone)) return true;
  const edgeIndex = getPolygonEdgeIndex(zone);
  if (!edgeIndex) return segmentIntersectsPolygonBoundary(latA, lngA, latB, lngB, points);
  return segmentIntersectsPolygonBoundaryIndexed(latA, lngA, latB, lngB, points, edgeIndex);
}

// 線分(nodeA-nodeB)が1つの危険エリア(zone)と重なるかの厳密な判定。
// 円は中心からの最短距離、多角形は端点の内外判定+境界との交差判定で、区間全体を調べる
// (従来の「両端点と中点のみ」のサンプリングでは、区間の他の部分だけにかかる危険エリアを
// 見逃すことがあったため、この厳密な判定に置き換えた)。
function segmentIntersectsZone(latA, lngA, latB, lngB, zone) {
  if (zone.shape.type === 'circle') {
    const [centerLat, centerLng] = zone.shape.center;
    return segmentIntersectsCircle(latA, lngA, latB, lngB, centerLat, centerLng, zone.shape.radiusM);
  }
  return segmentIntersectsPolygon(latA, lngA, latB, lngB, zone);
}

// 2点間の区間が危険エリアと重なるかを判定する(区間全体を対象にした厳密な交差判定)。
// (単発の判定用。経路探索ではbuildSafeRoutingGraphが同じ判定を空間インデックス経由で
// まとめて行う。)
export function isEdgeBlocked(nodeA, nodeB, dangerZones) {
  const dangerIndex = buildDangerZoneIndex(dangerZones);
  const candidates = candidateZonesForSegment(dangerIndex, nodeA.lat, nodeA.lng, nodeB.lat, nodeB.lng);
  return candidates.some(zone => segmentIntersectsZone(nodeA.lat, nodeA.lng, nodeB.lat, nodeB.lng, zone));
}

function undirectedPairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// 経路探索用の前処理済みグラフを作る(道路グラフ・危険エリアの組ごとに1回だけ実行する)。
// - 各ノードについて、それを含む危険エリアの集合を1回ずつ求める(集合が空でなければ危険)
// - 各道路区間(無向のノード対)が危険エリアと交差するかの厳密な判定を1回だけ行い、
//   roadGraph.jsonに含まれる両方向の有向エッジで結果を共有する(区間自体は向きに関係ないため)
// - 有向エッジ(from→to)は、区間が交差する危険エリアのうち、fromノード自身が含まれている
//   エリアを除いたものが1つでもあれば隣接リストから除く。つまり「現在いる場所が危険エリア内
//   であること」自体は、そのエリアに限ってはその場からの移動を妨げない(現在地のスナップ先
//   ノードが危険エリア内でも、そこから脱出できるようにするため)が、区間が他の危険エリアに
//   かかっていたり、脱出先が別の理由で危険だったりすれば通行不能のままになる。
export function buildSafeRoutingGraph(graph, dangerZones) {
  const dangerIndex = buildDangerZoneIndex(dangerZones);
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));

  const nodeDangerZones = new Map();
  graph.nodes.forEach(node => {
    nodeDangerZones.set(node.id, zonesContainingPoint(node.lat, node.lng, dangerIndex));
  });
  const nodeInDanger = new Map();
  nodeDangerZones.forEach((zones, nodeId) => nodeInDanger.set(nodeId, zones.size > 0));

  const segmentZoneHitsByPair = new Map();
  const adjacency = new Map();
  graph.nodes.forEach(node => adjacency.set(node.id, []));

  graph.edges.forEach(edge => {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) return;

    const pairKey = undirectedPairKey(edge.from, edge.to);
    let hits = segmentZoneHitsByPair.get(pairKey);
    if (hits === undefined) {
      const candidates = candidateZonesForSegment(dangerIndex, from.lat, from.lng, to.lat, to.lng);
      hits = candidates.filter(zone => segmentIntersectsZone(from.lat, from.lng, to.lat, to.lng, zone));
      segmentZoneHitsByPair.set(pairKey, hits);
    }

    const fromZones = nodeDangerZones.get(edge.from);
    const blocked = hits.some(zone => !fromZones.has(zone));
    if (blocked) return;
    adjacency.get(edge.from).push({ to: edge.to, distanceM: edge.distanceM });
  });

  return {
    nodes: graph.nodes,
    nodesById,
    nodeInDanger,
    adjacency,
    // 避難所→最寄りノードのスナップ結果のキャッシュ(避難所オブジェクトをキーにする)。
    // 全ノード走査を位置更新のたびに避難所の件数分繰り返さないため。結果は変わらない。
    shelterNodeCache: new WeakMap(),
  };
}

// 二分ヒープによる最小優先度キュー（ダイクストラ法の全探索ノード数向けに
// 線形探索を避ける）。
class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(priority, value) {
    this.items.push({ priority, value });
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].priority <= this.items[i].priority) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }

  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      for (;;) {
        const left = 2 * i + 1;
        const right = 2 * i + 2;
        let smallest = i;
        if (left < n && this.items[left].priority < this.items[smallest].priority) smallest = left;
        if (right < n && this.items[right].priority < this.items[smallest].priority) smallest = right;
        if (smallest === i) break;
        [this.items[smallest], this.items[i]] = [this.items[i], this.items[smallest]];
        i = smallest;
      }
    }
    return top ? top.value : undefined;
  }
}

// 開始ノードから全到達可能ノードへの最短距離・経路を1回のダイクストラ法で求める。
// 危険エリア内のノードからは先へ進まない。ただし開始ノード自身は例外とし、
// buildSafeRoutingGraphが構築した隣接リストの通行可否判定(開始ノードが元から
// 含まれていた危険エリアを除外する仕組み。詳細は同関数のコメントを参照)をそのまま使う
// (危険な場所にいる人が、そこから脱出する経路を得られるようにするため)。
function runDijkstra(safeGraph, startNodeId) {
  const { adjacency, nodeInDanger } = safeGraph;
  const distances = new Map([[startNodeId, 0]]);
  const previous = new Map();
  const visited = new Set();
  const queue = new MinHeap();
  queue.push(0, startNodeId);

  while (queue.size > 0) {
    const nodeId = queue.pop();
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    if (nodeId !== startNodeId && nodeInDanger.get(nodeId)) continue;

    const currentDistance = distances.get(nodeId);
    const neighbors = adjacency.get(nodeId) || [];
    neighbors.forEach(({ to, distanceM }) => {
      const candidateDistance = currentDistance + distanceM;
      if (!distances.has(to) || candidateDistance < distances.get(to)) {
        distances.set(to, candidateDistance);
        previous.set(to, nodeId);
        queue.push(candidateDistance, to);
      }
    });
  }

  return { distances, previous };
}

function buildPath(previous, startNodeId, targetNodeId) {
  const path = [targetNodeId];
  let current = targetNodeId;
  while (current !== startNodeId) {
    current = previous.get(current);
    path.push(current);
  }
  path.reverse();
  return path;
}

function snapShelter(safeGraph, shelter) {
  if (safeGraph.shelterNodeCache.has(shelter)) return safeGraph.shelterNodeCache.get(shelter);
  const node = findNearestNode(shelter.lat, shelter.lng, safeGraph.nodes);
  safeGraph.shelterNodeCache.set(shelter, node);
  return node;
}

// 現在地から最寄りの、安全な道のりで到達できる避難所を探す。
// safeGraph は buildSafeRoutingGraph の結果(危険エリアで塞がれた区間を除外済み)。
// ダイクストラ法を1回実行し、各避難所の最寄りノードのうち到達可能で最短距離のものを選ぶ。
export function findSafeRoute(safeGraph, startLat, startLng, shelters) {
  const notFound = { route: null, shelter: null, distanceM: null };
  if (!shelters || shelters.length === 0) return notFound;

  const startNode = findNearestNode(startLat, startLng, safeGraph.nodes);
  if (!startNode) return notFound;

  const { distances, previous } = runDijkstra(safeGraph, startNode.id);

  let best = null;
  shelters.forEach(shelter => {
    const shelterNode = snapShelter(safeGraph, shelter);
    if (!shelterNode) return;
    if (!distances.has(shelterNode.id)) return;
    const distanceM = distances.get(shelterNode.id);
    if (!best || distanceM < best.distanceM) {
      best = { shelter, shelterNodeId: shelterNode.id, distanceM };
    }
  });

  if (!best) return notFound;

  const pathNodeIds = buildPath(previous, startNode.id, best.shelterNodeId);
  const route = pathNodeIds.map(nodeId => {
    const node = safeGraph.nodesById.get(nodeId);
    return { lat: node.lat, lng: node.lng };
  });

  return { route, shelter: best.shelter, distanceM: best.distanceM };
}
