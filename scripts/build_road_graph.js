// Converts the raw OSM road data fetched by fetch_roads.js into a routable
// graph: intersections (way endpoints and nodes shared across ways) become
// graph nodes, and the road segments between consecutive intersections
// become edges carrying the real-world distance between them.

import fs from 'fs';
import { fileURLToPath } from 'url';

const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceM(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

export function buildRoadGraph(osmData) {
  const { nodes, ways } = osmData;
  const nodesById = new Map(nodes.map((n) => [n.id, n]));

  // Count how many ways reference each node, so we can tell intersections
  // (nodes shared across ways) apart from mid-segment points.
  const wayCountByNodeId = new Map();
  for (const way of ways) {
    const seenInThisWay = new Set();
    for (const nodeRef of way.nodeRefs) {
      if (seenInThisWay.has(nodeRef)) continue;
      seenInThisWay.add(nodeRef);
      wayCountByNodeId.set(nodeRef, (wayCountByNodeId.get(nodeRef) || 0) + 1);
    }
  }

  function isIntersection(nodeRef, indexInWay, nodeRefs) {
    const isWayEndpoint = indexInWay === 0 || indexInWay === nodeRefs.length - 1;
    const isSharedAcrossWays = (wayCountByNodeId.get(nodeRef) || 0) > 1;
    return isWayEndpoint || isSharedAcrossWays;
  }

  const intersectionNodeIds = new Set();
  const edges = [];

  for (const way of ways) {
    const { nodeRefs } = way;
    let segmentStartIndex = 0;
    let segmentDistanceM = 0;

    for (let i = 0; i < nodeRefs.length; i++) {
      const nodeRef = nodeRefs[i];

      if (i > segmentStartIndex) {
        const prevNode = nodesById.get(nodeRefs[i - 1]);
        const currNode = nodesById.get(nodeRef);
        segmentDistanceM += haversineDistanceM(
          prevNode.lat, prevNode.lng, currNode.lat, currNode.lng
        );
      }

      if (i === segmentStartIndex) continue;

      if (isIntersection(nodeRef, i, nodeRefs)) {
        const fromId = nodeRefs[segmentStartIndex];
        const toId = nodeRef;
        intersectionNodeIds.add(fromId);
        intersectionNodeIds.add(toId);
        edges.push({ from: fromId, to: toId, distanceM: segmentDistanceM });
        edges.push({ from: toId, to: fromId, distanceM: segmentDistanceM });

        segmentStartIndex = i;
        segmentDistanceM = 0;
      }
    }
  }

  const resultNodes = [...intersectionNodeIds].map((id) => {
    const node = nodesById.get(id);
    return { id: node.id, lat: node.lat, lng: node.lng };
  });

  return { nodes: resultNodes, edges };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const osmData = JSON.parse(fs.readFileSync('scripts/.cache/raw-roads.json', 'utf8'));
  const graph = buildRoadGraph(osmData);
  fs.writeFileSync('public/roadGraph.json', JSON.stringify(graph));
  console.log(`Wrote ${graph.nodes.length} nodes and ${graph.edges.length} edges to public/roadGraph.json`);
}
