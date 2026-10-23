import { describe, it, expect } from 'vitest';
import { findNearestNode, isEdgeBlocked, findSafeRoute } from './routing.js';

describe('findNearestNode', () => {
  it('returns the closest node by straight-line distance', () => {
    const nodes = [
      { id: 'a', lat: 33.30, lng: 130.50 },
      { id: 'b', lat: 33.40, lng: 130.60 },
    ];
    expect(findNearestNode(33.301, 130.501, nodes).id).toBe('a');
  });
});

describe('isEdgeBlocked', () => {
  const dangerZone = { id: 'z1', name: 'z', level: 'danger', shape: { type: 'circle', center: [33.30, 130.50], radiusM: 50 } };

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
});

describe('findSafeRoute', () => {
  // 一直線のグラフ: n1 - n2 - n3 - n4 (各区間 約1km)
  const nodes = [
    { id: 'n1', lat: 33.300, lng: 130.500 },
    { id: 'n2', lat: 33.309, lng: 130.500 },
    { id: 'n3', lat: 33.318, lng: 130.500 },
    { id: 'n4', lat: 33.327, lng: 130.500 },
  ];
  function edge(from, to) { return { from, to, distanceM: 1000 }; }
  const edges = [edge('n1','n2'), edge('n2','n1'), edge('n2','n3'), edge('n3','n2'), edge('n3','n4'), edge('n4','n3')];
  const graph = { nodes, edges };

  it('finds a direct route to the only shelter when nothing is blocked', () => {
    const shelters = [{ id: 's1', name: 'S1', lat: 33.327, lng: 130.500 }];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, []);
    expect(result.shelter.id).toBe('s1');
    expect(result.route[0]).toEqual({ lat: 33.300, lng: 130.500 });
    expect(result.route[result.route.length - 1]).toEqual({ lat: 33.327, lng: 130.500 });
  });

  it('returns no route when every path to the only shelter is blocked', () => {
    const dangerZone = { id: 'z', name: 'z', level: 'danger', shape: { type: 'circle', center: [33.309, 130.500], radiusM: 50 } };
    const shelters = [{ id: 's1', name: 'S1', lat: 33.327, lng: 130.500 }];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, [dangerZone]);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });

  it('picks the reachable shelter with the shortest road distance among multiple candidates', () => {
    const shelters = [
      { id: 'far', name: 'Far', lat: 33.327, lng: 130.500 },
      { id: 'near', name: 'Near', lat: 33.318, lng: 130.500 },
    ];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, []);
    expect(result.shelter.id).toBe('near');
  });

  it('returns no route when there are no shelters', () => {
    const result = findSafeRoute(graph, 33.300, 130.500, [], []);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });
});
