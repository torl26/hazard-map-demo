// 現在地から最寄りの開かれた避難所までの安全な経路を求める。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。

import { assessDangerAtPoint } from './dangerAssessment.js';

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

// 直線距離（Haversine）で最も近いノードを返す。
export function findNearestNode(lat, lng, nodes) {
  let nearest = null;
  let nearestDistance = Infinity;
  nodes.forEach(node => {
    const distance = haversineDistanceM(lat, lng, node.lat, node.lng);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = node;
    }
  });
  return nearest;
}

// 2点間の区間が危険エリアと重なるかを判定する。
// 両端点と中点のいずれかが'danger'レベルのエリア内にあればtrue。
export function isEdgeBlocked(nodeA, nodeB, dangerZones) {
  const midpoint = { lat: (nodeA.lat + nodeB.lat) / 2, lng: (nodeA.lng + nodeB.lng) / 2 };
  const points = [nodeA, nodeB, midpoint];
  return points.some(
    point => assessDangerAtPoint(point.lat, point.lng, dangerZones).level === 'danger'
  );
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

// 危険エリアで塞がれた区間を除いた隣接リストを作る（双方向のエッジをそのまま辿る）。
function buildAdjacency(graph, dangerZones) {
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));
  const adjacency = new Map();
  graph.nodes.forEach(node => adjacency.set(node.id, []));

  graph.edges.forEach(edge => {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) return;
    if (isEdgeBlocked(from, to, dangerZones)) return;
    adjacency.get(edge.from).push({ to: edge.to, distanceM: edge.distanceM });
  });

  return adjacency;
}

// 開始ノードから全到達可能ノードへの最短距離・経路を1回のダイクストラ法で求める。
function runDijkstra(adjacency, startNodeId) {
  const distances = new Map([[startNodeId, 0]]);
  const previous = new Map();
  const visited = new Set();
  const queue = new MinHeap();
  queue.push(0, startNodeId);

  while (queue.size > 0) {
    const nodeId = queue.pop();
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);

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

// 現在地から最寄りの、安全な道のりで到達できる避難所を探す。
// graph.edges のうち危険エリアに塞がれたものを除いたグラフ上でダイクストラ法を1回実行し、
// 各避難所の最寄りノードのうち到達可能で最短距離のものを選ぶ。
export function findSafeRoute(graph, startLat, startLng, shelters, dangerZones) {
  const notFound = { route: null, shelter: null, distanceM: null };
  if (!shelters || shelters.length === 0) return notFound;

  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));
  const startNode = findNearestNode(startLat, startLng, graph.nodes);
  if (!startNode) return notFound;

  const adjacency = buildAdjacency(graph, dangerZones);
  const { distances, previous } = runDijkstra(adjacency, startNode.id);

  let best = null;
  shelters.forEach(shelter => {
    const shelterNode = findNearestNode(shelter.lat, shelter.lng, graph.nodes);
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
    const node = nodesById.get(nodeId);
    return { lat: node.lat, lng: node.lng };
  });

  return { route, shelter: best.shelter, distanceM: best.distanceM };
}
