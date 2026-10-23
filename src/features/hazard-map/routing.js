// 現在地から最寄りの、安全な道のりで到達できる避難所までの経路を求める。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。
//
// 使い方(2段階):
//   1. buildSafeRoutingGraph(roadGraph, dangerZones)
//      — 道路グラフ・危険エリアの組ごとに1回だけ実行する重い前処理。
//        危険エリアの空間インデックスを作り、各ノード・各道路区間の通行可否を判定して
//        隣接リストを作る(実データで数百ms程度)。
//   2. findSafeRoute(safeGraph, startLat, startLng, shelters)
//      — 現在地が変わるたびに実行する軽い処理(スナップ+ダイクストラ法1回+避難所選択)。

import { isPointInCircle, isPointInPolygon } from './dangerAssessment.js';

const EARTH_RADIUS_M = 6371000;
const METERS_PER_DEG_LAT = 111320;

// 危険エリア空間インデックスのグリッドセルの大きさ(度)。約110m(緯度)×約93m(経度、久留米付近)。
// 実データ(public/floodZones.json)のdangerレベル6,064件のバウンディングボックスは
// 中央値で約0.00004°×0.00006°(数m)、99パーセンタイルでも約0.0016°×0.0023°、
// 最大で約0.015°×0.018°。大半のエリアが1〜数セルに収まり、最大のものでも数百セル程度
// なので、セルあたりの候補数が小さく保たれる。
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
  const bucket = dangerIndex.cells.get(
    cellKey(Math.floor(lat / DANGER_INDEX_CELL_DEG), Math.floor(lng / DANGER_INDEX_CELL_DEG))
  );
  if (!bucket) return false;
  for (const { zone, bbox } of bucket) {
    if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) continue;
    const hit =
      zone.shape.type === 'circle'
        ? isPointInCircle(lat, lng, zone.shape.center, zone.shape.radiusM)
        : isPointInPolygon(lat, lng, zone.shape.points);
    if (hit) return true;
  }
  return false;
}

function midpointOf(nodeA, nodeB) {
  return { lat: (nodeA.lat + nodeB.lat) / 2, lng: (nodeA.lng + nodeB.lng) / 2 };
}

// 2点間の区間が危険エリアと重なるかを判定する。
// 両端点と中点のいずれかが'danger'レベルのエリア内にあればtrue。
// (単発の判定用。経路探索ではbuildSafeRoutingGraphが同じ判定を空間インデックス経由で
// まとめて行う。)
export function isEdgeBlocked(nodeA, nodeB, dangerZones) {
  const dangerIndex = buildDangerZoneIndex(dangerZones);
  const midpoint = midpointOf(nodeA, nodeB);
  return [nodeA, nodeB, midpoint].some(point =>
    isPointInDangerZone(point.lat, point.lng, dangerIndex)
  );
}

function undirectedPairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// 経路探索用の前処理済みグラフを作る(道路グラフ・危険エリアの組ごとに1回だけ実行する)。
// - 各ノードが危険エリア内かを1回ずつ判定する
// - 各道路区間の中点が危険エリア内かを、物理的な区間(無向のノード対)ごとに1回だけ判定し、
//   roadGraph.jsonに含まれる両方向の有向エッジで結果を共有する
// - 中点・行き先ノードのどちらかが危険な有向エッジは隣接リストから除く。出発元ノードが
//   危険かどうかは、findSafeRouteが探索時に判定する(現在地のスナップ先ノード自身が
//   危険エリア内でも、そこから最初の1区間だけは脱出できるようにするため)
// 結果として、出発ノード以外では isEdgeBlocked と同じ3点チェックになる。
export function buildSafeRoutingGraph(graph, dangerZones) {
  const dangerIndex = buildDangerZoneIndex(dangerZones);
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));

  const nodeInDanger = new Map();
  graph.nodes.forEach(node => {
    nodeInDanger.set(node.id, isPointInDangerZone(node.lat, node.lng, dangerIndex));
  });

  const midpointInDangerByPair = new Map();
  const adjacency = new Map();
  graph.nodes.forEach(node => adjacency.set(node.id, []));

  graph.edges.forEach(edge => {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) return;

    const pairKey = undirectedPairKey(edge.from, edge.to);
    let midpointInDanger = midpointInDangerByPair.get(pairKey);
    if (midpointInDanger === undefined) {
      const midpoint = midpointOf(from, to);
      midpointInDanger = isPointInDangerZone(midpoint.lat, midpoint.lng, dangerIndex);
      midpointInDangerByPair.set(pairKey, midpointInDanger);
    }

    if (midpointInDanger || nodeInDanger.get(edge.to)) return;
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
// 開始ノードから出る区間は「中点・行き先ノードが安全か」だけで判定する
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
