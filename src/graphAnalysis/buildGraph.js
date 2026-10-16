import Graph from 'graphology';
import { degreeCentrality } from 'graphology-metrics/centrality/degree';
import betweennessCentrality from 'graphology-metrics/centrality/betweenness';

// 媒介中心性(betweenness centrality)はO(ノード数×エッジ数)で、拠点数が
// 数百件程度では問題にならないが、道路交差点網(数万件)では実測で数十分かかり
// ブラウザがフリーズする(32,803ノードの実データで buildGraphFromLocalData 側が
// 約31分、removalSafety.js の computeVitality 側が約161分かかることを確認済み)。
// このノード数を超えるグラフでは媒介中心性の計算自体をスキップし、
// 次数中心性(高速、O(ノード数+エッジ数))と関節点判定(同じく高速)のみで
// 重要度・危険度を表す。buildGraph.js と removalSafety.js の両方で使う。
export const BETWEENNESS_NODE_THRESHOLD = 5000;

// ノードの大きさは重要度に関わらず一定にし、重要度は色だけで表す
// (円の大小と色の両方で同じ情報を重ねて表すと、小さい円ほど見づらくなるため)
const UNIFORM_NODE_SIZE = 5;

// 重要度カラースケール: 青 → ティール → オリーブ黄 → オレンジ
const COLOR_STOPS = [
  [0, [56, 189, 248]],    // sky-400
  [0.35, [45, 212, 191]], // teal-400
  [0.65, [202, 138, 4]],  // amber-700 (olive)
  [1, [249, 115, 22]],    // orange-500
];

export function scoreToColor(score) {
  for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
    const [t0, c0] = COLOR_STOPS[i];
    const [t1, c1] = COLOR_STOPS[i + 1];
    if (score >= t0 && score <= t1) {
      const t = t1 === t0 ? 0 : (score - t0) / (t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * t);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * t);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * t);
      return `rgb(${r},${g},${b})`;
    }
  }
  const last = COLOR_STOPS[COLOR_STOPS.length - 1][1];
  return `rgb(${last.join(',')})`;
}

// 拠点間の直接接続(connectedStopIds)から作るエッジの色
const CONNECTION_EDGE_COLOR = '#94a3b8'; // slate-400

function normalize(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return values.map(() => 0.5);
  return values.map(v => (v - min) / (max - min));
}

// 重要度スコアの重み付けデフォルト(次数中心性50% + 媒介中心性50%)
const DEFAULT_WEIGHTS = { degree: 0.5, betweenness: 0.5 };

// グラフ全体から中心性(重要度)を計算してノード属性に反映する
// weights: { degree, betweenness } 各0〜1。合計が1でなくても相対比率として正規化する。
function applyImportanceScores(graph, weights = DEFAULT_WEIGHTS) {
  if (graph.order === 0) return graph;

  const degree = degreeCentrality(graph);

  // 媒介中心性(ノード数が多いと重いので上限を設定。BETWEENNESS_NODE_THRESHOLDの説明を参照)
  const skipBetweenness = graph.order > BETWEENNESS_NODE_THRESHOLD;
  let betweenness = {};
  if (skipBetweenness) {
    graph.forEachNode(n => { betweenness[n] = 0; });
  } else {
    try {
      betweenness = betweennessCentrality(graph, { normalized: true });
    } catch {
      graph.forEachNode(n => { betweenness[n] = 0; });
    }
  }

  const nodes = graph.nodes();
  const degreeVals = nodes.map(n => degree[n] ?? 0);
  const betweennessVals = nodes.map(n => betweenness[n] ?? 0);

  const degreeNorm = normalize(degreeVals);
  const betweennessNorm = normalize(betweennessVals);

  // 重みの合計で正規化(スライダーの絶対値に関わらずスコアを0〜1に保つ)。
  // 全て0の場合は2指標を均等に使う。媒介中心性をスキップした場合は、
  // その重みを使わず次数中心性だけで配分し直す(スキップ分を無視して
  // 一律0.5を足すような歪みを避ける)。
  const effectiveWeights = skipBetweenness ? { ...weights, betweenness: 0 } : weights;
  const totalWeight = effectiveWeights.degree + effectiveWeights.betweenness;
  const fallback = skipBetweenness ? { degree: 1, betweenness: 0 } : { degree: 0.5, betweenness: 0.5 };
  const w = totalWeight > 0 ? effectiveWeights : fallback;
  const denom = totalWeight > 0 ? totalWeight : 1;

  nodes.forEach((node, i) => {
    const score = (w.degree * degreeNorm[i] + w.betweenness * betweennessNorm[i]) / denom;
    graph.setNodeAttribute(node, 'importance', score);
    graph.setNodeAttribute(node, 'size', UNIFORM_NODE_SIZE);
    graph.setNodeAttribute(node, 'color', scoreToColor(score));
    graph.setNodeAttribute(node, 'degree', degree[node]);
    graph.setNodeAttribute(node, 'betweenness', betweenness[node]);
  });

  return graph;
}

// 自作JSON(roadData.json等)からグラフを構築する
// データは { stops: [{id, name, lat, lng, connectedStopIds: [id,...]}] } の形式
// (バス停データ用に定まった形式だが、交差点や駅など任意の拠点データに流用できる)。
// lat/lngはnullの場合がある(座標未調査の拠点)。その場合は接続先の座標から位置を推定して描画する。
export function buildGraphFromLocalData(data, { weights } = {}) {
  const graph = new Graph({ multi: false, type: 'undirected' });
  const nodeIds = new Set(data.stops.map(s => String(s.id)));

  data.stops.forEach(s => {
    const nodeId = String(s.id);
    const hasCoords = typeof s.lat === 'number' && typeof s.lng === 'number';
    graph.addNode(nodeId, {
      label: s.name || `地点 ${nodeId}`,
      lat: hasCoords ? s.lat : null,
      lon: hasCoords ? s.lng : null,
      hasCoords,
      x: hasCoords ? s.lng : 0, // sigma用: 経度をX座標に(座標未確定なら後で推定)
      y: hasCoords ? s.lat : 0, // sigma用: 緯度をY座標に(sigmaはy値が大きいほど上に描画するため反転不要、上が北になる)
      size: 3,
      color: '#3b82f6',
    });
  });

  // stops[].connectedStopIdsからのエッジ（拠点間の直接接続）
  data.stops.forEach(s => {
    const src = String(s.id);
    (s.connectedStopIds || []).forEach(targetId => {
      const dst = String(targetId);
      if (src === dst || !nodeIds.has(dst)) return;
      if (!graph.hasEdge(src, dst)) {
        graph.addEdge(src, dst, { size: 1, color: CONNECTION_EDGE_COLOR });
      }
    });
  });

  // 座標未確定ノードの初期位置を埋める
  estimateMissingPositions(graph);

  return applyImportanceScores(graph, weights);
}

// ===== 座標未確定ノードの位置推定 =====
// lat/lngがnullの拠点は、接続relationshipから位置を割り出す。
// 既知座標のノードは動かさず、未知ノードだけを隣接ノードの平均位置に
// 反復して近づけていく(離散ラプラス方程式を緩和法で解く、簡易バネモデル)。
function estimateMissingPositions(graph) {
  const unknownNodes = graph.filterNodes((n, attrs) => !attrs.hasCoords);
  if (unknownNodes.length === 0) return;

  const knownNodes = graph.filterNodes((n, attrs) => attrs.hasCoords);
  let centerX = 0;
  let centerY = 0;
  knownNodes.forEach(n => {
    centerX += graph.getNodeAttribute(n, 'x');
    centerY += graph.getNodeAttribute(n, 'y');
  });
  if (knownNodes.length > 0) {
    centerX /= knownNodes.length;
    centerY /= knownNodes.length;
  }

  // 初期位置: 重心を中心に、黄金角でずらして重なりを避ける
  unknownNodes.forEach((n, i) => {
    const angle = i * 2.399963; // 黄金角(ラジアン)
    const radius = 0.01 * (1 + (i % 5));
    graph.setNodeAttribute(n, 'x', centerX + radius * Math.cos(angle));
    graph.setNodeAttribute(n, 'y', centerY + radius * Math.sin(angle));
  });

  const ITERATIONS = 60;
  for (let iter = 0; iter < ITERATIONS; iter++) {
    unknownNodes.forEach(n => {
      const neighbors = graph.neighbors(n);
      if (neighbors.length === 0) return;
      let sx = 0;
      let sy = 0;
      neighbors.forEach(m => {
        sx += graph.getNodeAttribute(m, 'x');
        sy += graph.getNodeAttribute(m, 'y');
      });
      graph.setNodeAttribute(n, 'x', sx / neighbors.length);
      graph.setNodeAttribute(n, 'y', sy / neighbors.length);
    });
  }
}
