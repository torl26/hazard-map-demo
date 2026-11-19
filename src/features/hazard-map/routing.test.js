import { describe, it, expect } from 'vitest';
import {
  findNearestNode,
  isEdgeBlocked,
  buildDangerZoneIndex,
  isPointInDangerZone,
  buildSafeRoutingGraph,
  findSafeRoute,
} from './routing.js';

function circleZone(id, lat, lng, radiusM, level = 'danger') {
  return { id, name: id, level, shape: { type: 'circle', center: [lat, lng], radiusM } };
}

describe('findNearestNode', () => {
  it('returns the closest node by straight-line distance', () => {
    const nodes = [
      { id: 'a', lat: 33.30, lng: 130.50 },
      { id: 'b', lat: 33.40, lng: 130.60 },
    ];
    expect(findNearestNode(33.301, 130.501, nodes).id).toBe('a');
  });

  it('is not fooled by a node with the same latitude but far away in longitude', () => {
    const nodes = [
      { id: 'sameLatFar', lat: 33.300, lng: 130.600 },
      { id: 'closest', lat: 33.301, lng: 130.500 },
      { id: 'farLat', lat: 33.400, lng: 130.500 },
    ];
    expect(findNearestNode(33.300, 130.500, nodes).id).toBe('closest');
  });
});

describe('isEdgeBlocked', () => {
  const dangerZone = circleZone('z1', 33.30, 130.50, 50);

  it('returns true when either endpoint is inside a danger zone', () => {
    const a = { id: 'a', lat: 33.30, lng: 130.50 };
    const b = { id: 'b', lat: 33.40, lng: 130.60 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(true);
  });

  it('returns true when only the midpoint is inside a danger zone', () => {
    const a = { id: 'a', lat: 33.2995, lng: 130.4995 };
    const b = { id: 'b', lat: 33.3005, lng: 130.5005 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(true);
  });

  it('returns false when neither endpoint nor midpoint is inside any danger zone', () => {
    const a = { id: 'a', lat: 33.50, lng: 130.70 };
    const b = { id: 'b', lat: 33.51, lng: 130.71 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(false);
  });

  it('returns false when there are no danger zones', () => {
    const a = { id: 'a', lat: 33.30, lng: 130.50 };
    const b = { id: 'b', lat: 33.40, lng: 130.60 };
    expect(isEdgeBlocked(a, b, [])).toBe(false);
  });

  it('ignores caution-level zones', () => {
    const a = { id: 'a', lat: 33.30, lng: 130.50 };
    const b = { id: 'b', lat: 33.40, lng: 130.60 };
    expect(isEdgeBlocked(a, b, [circleZone('c', 33.30, 130.50, 50, 'caution')])).toBe(false);
  });

  it('detects a danger zone that slices through the segment without touching either endpoint or the midpoint', () => {
    // 区間: (33.300,130.500) -> (33.304,130.500)。中点は(33.302,130.500)。
    // 危険エリアは区間の1/4付近(33.301,130.500)だけにかかる狭い多角形で、
    // 両端点・中点のいずれも含まない。
    const a = { id: 'a', lat: 33.300, lng: 130.500 };
    const b = { id: 'b', lat: 33.304, lng: 130.500 };
    const slice = {
      id: 'slice',
      name: 'slice',
      level: 'danger',
      shape: {
        type: 'polygon',
        points: [
          [33.3005, 130.4995],
          [33.3015, 130.4995],
          [33.3015, 130.5005],
          [33.3005, 130.5005],
        ],
      },
    };
    expect(isEdgeBlocked(a, b, [slice])).toBe(true);
  });

  describe('large polygon (辺の空間インデックスを使う経路)', () => {
    // 頂点を末尾に複製して、辺の空間インデックスを作る閾値(256)を超えさせる。
    // 複製した点は長さ0の辺になるだけで、多角形の形状自体は変わらないため、
    // 総当たり実装(閾値未満)と同じ結果になるはずである。
    function withPaddedVertices(points, minCount) {
      const padded = [...points];
      while (padded.length < minCount) padded.push(points[points.length - 1]);
      return padded;
    }

    const slicePoints = [
      [33.3005, 130.4995],
      [33.3015, 130.4995],
      [33.3015, 130.5005],
      [33.3005, 130.5005],
    ];
    const smallSlice = { id: 'small', name: 'small', level: 'danger', shape: { type: 'polygon', points: slicePoints } };
    const largeSlice = {
      id: 'large',
      name: 'large',
      level: 'danger',
      shape: { type: 'polygon', points: withPaddedVertices(slicePoints, 300) },
    };

    it('matches the brute-force result for a point inside the polygon', () => {
      const index = buildDangerZoneIndex([largeSlice]);
      expect(isPointInDangerZone(33.301, 130.500, index)).toBe(true);
    });

    it('matches the brute-force result for a point outside the polygon', () => {
      const index = buildDangerZoneIndex([largeSlice]);
      expect(isPointInDangerZone(33.350, 130.500, index)).toBe(false);
    });

    it('detects the same mid-segment slice as the small (brute-force) polygon', () => {
      const a = { id: 'a', lat: 33.300, lng: 130.500 };
      const b = { id: 'b', lat: 33.304, lng: 130.500 };
      expect(isEdgeBlocked(a, b, [largeSlice])).toBe(isEdgeBlocked(a, b, [smallSlice]));
      expect(isEdgeBlocked(a, b, [largeSlice])).toBe(true);
    });

    it('does not falsely block a segment that passes nowhere near the polygon', () => {
      const a = { id: 'a', lat: 33.400, lng: 130.600 };
      const b = { id: 'b', lat: 33.401, lng: 130.601 };
      expect(isEdgeBlocked(a, b, [largeSlice])).toBe(false);
    });
  });
});

describe('buildDangerZoneIndex / isPointInDangerZone', () => {
  const polygonZone = {
    id: 'p',
    name: 'p',
    level: 'danger',
    // 複数のグリッドセルにまたがる大きさ(約0.003°四方)の多角形
    shape: { type: 'polygon', points: [[33.300, 130.500], [33.303, 130.500], [33.303, 130.503], [33.300, 130.503]] },
  };

  it('finds points inside a polygon danger zone that spans several grid cells', () => {
    const index = buildDangerZoneIndex([polygonZone]);
    expect(isPointInDangerZone(33.3005, 130.5005, index)).toBe(true);
    expect(isPointInDangerZone(33.3025, 130.5025, index)).toBe(true);
  });

  it('does not report points outside the polygon', () => {
    const index = buildDangerZoneIndex([polygonZone]);
    expect(isPointInDangerZone(33.3040, 130.5015, index)).toBe(false);
    expect(isPointInDangerZone(33.2990, 130.5015, index)).toBe(false);
  });

  it('handles circle zones', () => {
    const index = buildDangerZoneIndex([circleZone('c', 33.30, 130.50, 200)]);
    expect(isPointInDangerZone(33.3015, 130.50, index)).toBe(true); // 約167m北
    expect(isPointInDangerZone(33.3025, 130.50, index)).toBe(false); // 約278m北
  });

  it('only indexes danger-level zones', () => {
    const index = buildDangerZoneIndex([{ ...polygonZone, level: 'caution' }]);
    expect(isPointInDangerZone(33.3005, 130.5005, index)).toBe(false);
  });
});

describe('findSafeRoute', () => {
  // 一直線のグラフ: n1 - n2 - n3 - n4 (各区間 約1km)
  const nodes = [
    { id: 'n1', lat: 33.300, lng: 130.500 },
    { id: 'n2', lat: 33.309, lng: 130.500 },
    { id: 'n3', lat: 33.318, lng: 130.500 },
    { id: 'n4', lat: 33.327, lng: 130.500 },
  ];
  function edge(from, to, distanceM = 1000) { return { from, to, distanceM }; }
  const edges = [edge('n1','n2'), edge('n2','n1'), edge('n2','n3'), edge('n3','n2'), edge('n3','n4'), edge('n4','n3')];
  const graph = { nodes, edges };
  const farShelter = [{ id: 's1', name: 'S1', lat: 33.327, lng: 130.500 }];

  function route(dangerZones, shelters, startLat = 33.300, startLng = 130.500, g = graph) {
    return findSafeRoute(buildSafeRoutingGraph(g, dangerZones), startLat, startLng, shelters);
  }

  it('finds a direct route to the only shelter when nothing is blocked', () => {
    const result = route([], farShelter);
    expect(result.shelter.id).toBe('s1');
    expect(result.route[0]).toEqual({ lat: 33.300, lng: 130.500 });
    expect(result.route[result.route.length - 1]).toEqual({ lat: 33.327, lng: 130.500 });
    expect(result.distanceM).toBe(3000);
  });

  it('returns no route when every path to the only shelter is blocked', () => {
    const result = route([circleZone('z', 33.309, 130.500, 50)], farShelter);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });

  it('picks the reachable shelter with the shortest road distance among multiple candidates', () => {
    const shelters = [
      { id: 'far', name: 'Far', lat: 33.327, lng: 130.500 },
      { id: 'near', name: 'Near', lat: 33.318, lng: 130.500 },
    ];
    expect(route([], shelters).shelter.id).toBe('near');
  });

  it('returns no route when there are no shelters', () => {
    const result = route([], []);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });

  it('reuses one precomputed safe graph across several start positions', () => {
    const safeGraph = buildSafeRoutingGraph(graph, []);
    expect(findSafeRoute(safeGraph, 33.300, 130.500, farShelter).distanceM).toBe(3000);
    expect(findSafeRoute(safeGraph, 33.318, 130.500, farShelter).distanceM).toBe(1000);
  });

  describe('detour around a blocked edge', () => {
    // 2経路のあるグラフ:
    //   短い経路: S -(1km)- A -(1km)- T            計2km
    //   長い経路: S -(1km)- B -(2km)- C -(1km)- T  計4km
    const detourNodes = [
      { id: 'S', lat: 33.300, lng: 130.500 },
      { id: 'A', lat: 33.309, lng: 130.500 },
      { id: 'T', lat: 33.318, lng: 130.500 },
      { id: 'B', lat: 33.300, lng: 130.510 },
      { id: 'C', lat: 33.318, lng: 130.510 },
    ];
    const both = (a, b, d) => [edge(a, b, d), edge(b, a, d)];
    const detourGraph = {
      nodes: detourNodes,
      edges: [
        ...both('S', 'A', 1000), ...both('A', 'T', 1000),
        ...both('S', 'B', 1000), ...both('B', 'C', 2000), ...both('C', 'T', 1000),
      ],
    };
    const shelterAtT = [{ id: 'st', name: 'ST', lat: 33.318, lng: 130.500 }];
    const coordsOf = ids => ids.map(id => {
      const n = detourNodes.find(node => node.id === id);
      return { lat: n.lat, lng: n.lng };
    });

    it('takes the short path when nothing is blocked (control)', () => {
      const result = route([], shelterAtT, 33.300, 130.500, detourGraph);
      expect(result.route).toEqual(coordsOf(['S', 'A', 'T']));
      expect(result.distanceM).toBe(2000);
    });

    it('takes the longer clear detour when the short path has a dangerous midpoint', () => {
      // S-A区間の中点(33.3045, 130.500)だけが危険エリア内。S・A自体は約500m離れていて安全。
      const result = route([circleZone('mid', 33.3045, 130.500, 50)], shelterAtT, 33.300, 130.500, detourGraph);
      expect(result.shelter.id).toBe('st');
      expect(result.route).toEqual(coordsOf(['S', 'B', 'C', 'T']));
      expect(result.distanceM).toBe(4000);
    });

    it('takes the longer clear detour when a node on the short path is dangerous', () => {
      const result = route([circleZone('nodeA', 33.309, 130.500, 50)], shelterAtT, 33.300, 130.500, detourGraph);
      expect(result.route).toEqual(coordsOf(['S', 'B', 'C', 'T']));
      expect(result.distanceM).toBe(4000);
    });

    it('takes the longer clear detour when the short path is sliced by a zone that misses both endpoints and the midpoint', () => {
      // S-A区間(33.300,130.500)-(33.309,130.500)の1/4付近だけにかかる狭い多角形。
      // 両端点(S,A)・中点(約33.3045)のいずれも含まないため、旧来の3点チェックでは
      // 見逃していたケース。
      const sliceZone = {
        id: 'slice',
        name: 'slice',
        level: 'danger',
        shape: {
          type: 'polygon',
          points: [
            [33.3015, 130.4995],
            [33.3025, 130.4995],
            [33.3025, 130.5005],
            [33.3015, 130.5005],
          ],
        },
      };
      const result = route([sliceZone], shelterAtT, 33.300, 130.500, detourGraph);
      expect(result.shelter.id).toBe('st');
      expect(result.route).toEqual(coordsOf(['S', 'B', 'C', 'T']));
      expect(result.distanceM).toBe(4000);
    });
  });

  describe('start position inside a danger zone', () => {
    const startZone = circleZone('start', 33.300, 130.500, 50); // n1だけを含む

    it('can still escape along a first edge whose midpoint and far endpoint are safe', () => {
      const result = route([startZone], farShelter);
      expect(result.shelter.id).toBe('s1');
      expect(result.route[0]).toEqual({ lat: 33.300, lng: 130.500 });
      expect(result.distanceM).toBe(3000);
    });

    it('still returns no route when the only way out has a dangerous midpoint', () => {
      const midZone = circleZone('mid', 33.3045, 130.500, 50); // n1-n2区間の中点
      const result = route([startZone, midZone], farShelter);
      expect(result.route).toBeNull();
      expect(result.shelter).toBeNull();
    });

    it('still returns no route when the only way out leads to a dangerous node', () => {
      // 免除されるのは開始ノード自身の危険判定だけで、行き先のn2が危険なら塞がれたまま
      const n2Zone = circleZone('n2', 33.309, 130.500, 50);
      const result = route([startZone, n2Zone], farShelter);
      expect(result.route).toBeNull();
      expect(result.shelter).toBeNull();
    });
  });
});
