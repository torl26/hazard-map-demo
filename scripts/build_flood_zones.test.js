import { describe, it, expect } from 'vitest';
import { isWithinBbox, featureIntersectsBbox, convertFeatureToZones } from './build_flood_zones.js';

const BBOX = { minLat: 33.0, minLng: 130.0, maxLat: 33.1, maxLng: 130.1 };

describe('isWithinBbox', () => {
  it('returns true for a point inside the box', () => {
    expect(isWithinBbox(33.05, 130.05, BBOX)).toBe(true);
  });
  it('returns true for a point exactly on the min edge', () => {
    expect(isWithinBbox(33.0, 130.0, BBOX)).toBe(true);
  });
  it('returns true for a point exactly on the max edge', () => {
    expect(isWithinBbox(33.1, 130.1, BBOX)).toBe(true);
  });
  it('returns false for a point outside the box', () => {
    expect(isWithinBbox(33.2, 130.2, BBOX)).toBe(false);
  });
});

describe('featureIntersectsBbox', () => {
  it('checks every polygon of a MultiPolygon, not just the first', () => {
    const feature = {
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[130.2, 33.2], [130.3, 33.3], [130.3, 33.2], [130.2, 33.2]]], // entirely outside
          [[[130.05, 33.05], [130.2, 33.2], [130.2, 33.05], [130.05, 33.05]]], // vertex inside
        ],
      },
    };
    expect(featureIntersectsBbox(feature, BBOX)).toBe(true);
  });
  it('returns true when at least one vertex is inside the box', () => {
    const feature = { geometry: { type: 'Polygon', coordinates: [[[130.05, 33.05], [130.2, 33.2], [130.2, 33.05]]] } };
    expect(featureIntersectsBbox(feature, BBOX)).toBe(true);
  });
  it('returns false when every vertex is outside the box', () => {
    const feature = { geometry: { type: 'Polygon', coordinates: [[[130.2, 33.2], [130.3, 33.3], [130.3, 33.2]]] } };
    expect(featureIntersectsBbox(feature, BBOX)).toBe(false);
  });
});

describe('convertFeatureToZones', () => {
  it('returns an empty array for a Polygon feature with empty coordinates', () => {
    const feature = {
      properties: { A31a_201: '9999990004', A31a_202: 'テスト川4', A31a_205: 3 },
      geometry: { type: 'Polygon', coordinates: [] },
    };
    expect(convertFeatureToZones(feature, 0)).toEqual([]);
  });

  it('converts a Polygon feature with rank >= 3 to a single danger zone, flipping [lng,lat] to [lat,lng]', () => {
    const feature = {
      properties: { A31a_201: '9999990001', A31a_202: 'テスト川', A31a_205: 3 },
      geometry: { type: 'Polygon', coordinates: [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.31], [130.5, 33.3]]] },
    };
    const zones = convertFeatureToZones(feature, 0);
    expect(zones).toHaveLength(1);
    expect(zones[0]).toEqual({
      id: 'flood-9999990001-0-0',
      level: 'danger',
      shape: { type: 'polygon', points: [[33.3, 130.5], [33.3, 130.51], [33.31, 130.51], [33.31, 130.5], [33.3, 130.5]] },
    });
  });

  it('rounds coordinates to 6 decimal places', () => {
    const feature = {
      properties: { A31a_201: '9999990005', A31a_202: 'テスト川5', A31a_205: 3 },
      geometry: { type: 'Polygon', coordinates: [[[130.123456789, 33.987654321]]] },
    };
    const zones = convertFeatureToZones(feature, 0);
    expect(zones[0].shape.points).toEqual([[33.987654, 130.123457]]);
  });

  it('converts a Polygon feature with rank < 3 to a caution zone', () => {
    const feature = {
      properties: { A31a_201: '9999990001', A31a_202: 'テスト川', A31a_205: 2 },
      geometry: { type: 'Polygon', coordinates: [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.3]]] },
    };
    expect(convertFeatureToZones(feature, 0)[0].level).toBe('caution');
  });

  it('produces one zone per polygon for a MultiPolygon feature, using each polygon\'s index as ringIndex in the id', () => {
    const feature = {
      properties: { A31a_201: '9999990002', A31a_202: 'テスト川2', A31a_205: 4 },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.3]]],
          [[[130.6, 33.4], [130.61, 33.4], [130.61, 33.41], [130.6, 33.4]]],
        ],
      },
    };
    const zones = convertFeatureToZones(feature, 5);
    expect(zones).toHaveLength(2);
    expect(zones[0].id).toBe('flood-9999990002-5-0');
    expect(zones[1].id).toBe('flood-9999990002-5-1');
  });

  it('discards a polygon\'s holes (every ring after the first)', () => {
    const feature = {
      properties: { A31a_201: '9999990003', A31a_202: 'テスト川3', A31a_205: 1 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[130.5, 33.3], [130.6, 33.3], [130.6, 33.4], [130.5, 33.3]], // outer
          [[130.52, 33.31], [130.54, 33.31], [130.54, 33.33], [130.52, 33.31]], // hole
        ],
      },
    };
    const zones = convertFeatureToZones(feature, 0);
    expect(zones).toHaveLength(1);
    expect(zones[0].shape.points).toHaveLength(4); // outer ring's 4 points only
  });
});
