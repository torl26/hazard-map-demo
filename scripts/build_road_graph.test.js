import { describe, it, expect } from 'vitest';
import { buildRoadGraph, haversineDistanceM } from './build_road_graph.js';

describe('buildRoadGraph', () => {
  it('keeps way endpoints and shared nodes as graph nodes, and emits bidirectional edges with summed distances', () => {
    // way A: 1-2-3 (2 is also used by way B -> intersection)
    // way B: 2-4
    const osmData = {
      nodes: [
        { id: '1', lat: 33.30, lng: 130.50 },
        { id: '2', lat: 33.301, lng: 130.50 },
        { id: '3', lat: 33.302, lng: 130.50 },
        { id: '4', lat: 33.301, lng: 130.501 },
      ],
      ways: [
        { id: '10', nodeRefs: ['1', '2', '3'], highway: 'residential' },
        { id: '11', nodeRefs: ['2', '4'], highway: 'residential' },
      ],
    };
    const graph = buildRoadGraph(osmData);
    const nodeIds = graph.nodes.map(n => n.id).sort();
    expect(nodeIds).toEqual(['1', '2', '3', '4']);

    const edge12 = graph.edges.find(e => e.from === '1' && e.to === '2');
    const edge21 = graph.edges.find(e => e.from === '2' && e.to === '1');
    expect(edge12.distanceM).toBeCloseTo(edge21.distanceM, 5);
    expect(edge12.distanceM).toBeGreaterThan(0);
  });

  it('collapses a genuinely intermediate node into a single edge whose distance sums the sub-segments', () => {
    // way 20: a-b-c, straight line but b is NOT shared with any other way
    // and is NOT a way endpoint, so it must be collapsed away.
    const osmData = {
      nodes: [
        { id: 'a', lat: 33.30, lng: 130.50 },
        { id: 'b', lat: 33.301, lng: 130.5005 },
        { id: 'c', lat: 33.302, lng: 130.50 },
      ],
      ways: [
        { id: '20', nodeRefs: ['a', 'b', 'c'], highway: 'residential' },
      ],
    };
    const graph = buildRoadGraph(osmData);

    const nodeIds = graph.nodes.map(n => n.id).sort();
    expect(nodeIds).toEqual(['a', 'c']);

    const expectedDistanceM =
      haversineDistanceM(33.30, 130.50, 33.301, 130.5005) +
      haversineDistanceM(33.301, 130.5005, 33.302, 130.50);

    const edgeAC = graph.edges.find(e => e.from === 'a' && e.to === 'c');
    expect(edgeAC).toBeDefined();
    expect(edgeAC.distanceM).toBeCloseTo(expectedDistanceM, 9);

    const directDistanceM = haversineDistanceM(33.30, 130.50, 33.302, 130.50);
    expect(edgeAC.distanceM).toBeGreaterThan(directDistanceM);
  });
});
