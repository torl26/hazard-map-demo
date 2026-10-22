import { describe, it, expect } from 'vitest';
import { splitBboxIntoQuadrants, isBboxWithinSizeLimit, parseOsmXml, mergeOsmTiles } from './fetch_roads.js';

describe('splitBboxIntoQuadrants', () => {
  it('splits a bbox into 4 non-overlapping quadrants covering the original area', () => {
    const bbox = { minLat: 0, minLng: 0, maxLat: 2, maxLng: 2 };
    const quadrants = splitBboxIntoQuadrants(bbox);
    expect(quadrants).toHaveLength(4);
    expect(quadrants).toContainEqual({ minLat: 0, minLng: 0, maxLat: 1, maxLng: 1 });
    expect(quadrants).toContainEqual({ minLat: 1, minLng: 1, maxLat: 2, maxLng: 2 });
  });
});

describe('isBboxWithinSizeLimit', () => {
  it('returns true when both spans are within the limit', () => {
    expect(isBboxWithinSizeLimit({ minLat: 0, minLng: 0, maxLat: 0.01, maxLng: 0.01 }, 0.02)).toBe(true);
  });
  it('returns false when either span exceeds the limit', () => {
    expect(isBboxWithinSizeLimit({ minLat: 0, minLng: 0, maxLat: 0.03, maxLng: 0.01 }, 0.02)).toBe(false);
  });
});

describe('parseOsmXml', () => {
  it('extracts nodes and highway ways, skipping non-highway ways', () => {
    const xml = `<osm>
      <node id="1" lat="33.30" lon="130.50"/>
      <node id="2" lat="33.31" lon="130.51"/>
      <node id="3" lat="33.32" lon="130.52"/>
      <way id="10"><nd ref="1"/><nd ref="2"/><tag k="highway" v="residential"/></way>
      <way id="11"><nd ref="2"/><nd ref="3"/><tag k="building" v="yes"/></way>
    </osm>`;
    const result = parseOsmXml(xml);
    expect(result.nodes).toEqual([
      { id: '1', lat: 33.30, lng: 130.50 },
      { id: '2', lat: 33.31, lng: 130.51 },
      { id: '3', lat: 33.32, lng: 130.52 },
    ]);
    expect(result.ways).toEqual([
      { id: '10', nodeRefs: ['1', '2'], highway: 'residential' },
    ]);
  });
});

describe('mergeOsmTiles', () => {
  it('deduplicates nodes and ways by id across multiple tile results', () => {
    const tileA = { nodes: [{ id: '1', lat: 1, lng: 1 }], ways: [{ id: '10', nodeRefs: ['1', '2'], highway: 'residential' }] };
    const tileB = { nodes: [{ id: '1', lat: 1, lng: 1 }, { id: '2', lat: 2, lng: 2 }], ways: [{ id: '10', nodeRefs: ['1', '2'], highway: 'residential' }] };
    const merged = mergeOsmTiles([tileA, tileB]);
    expect(merged.nodes).toHaveLength(2);
    expect(merged.ways).toHaveLength(1);
  });
});
