import { describe, it, expect } from 'vitest';
import {
  zoneBbox,
  bboxesOverlap,
  zonesIntersectingBounds,
  buildZoneGridIndex,
  queryZoneGridIndex,
  excludeZonesOverlappingBounds,
  overrideZoneLevelsOverlappingBounds,
} from './zoneBbox.js';

function circleZone(id, lat, lng, radiusM) {
  return { id, name: id, level: 'danger', shape: { type: 'circle', center: [lat, lng], radiusM } };
}

function polygonZone(id, points) {
  return { id, name: id, level: 'danger', shape: { type: 'polygon', points } };
}

describe('zoneBbox', () => {
  it('computes a circumscribing box around a circle zone', () => {
    const bbox = zoneBbox(circleZone('c', 33.30, 130.50, 200));
    expect(bbox.minLat).toBeLessThan(33.30);
    expect(bbox.maxLat).toBeGreaterThan(33.30);
    expect(bbox.minLng).toBeLessThan(130.50);
    expect(bbox.maxLng).toBeGreaterThan(130.50);
  });

  it('computes the min/max extent of a polygon zone', () => {
    const bbox = zoneBbox(polygonZone('p', [
      [33.300, 130.500],
      [33.303, 130.500],
      [33.303, 130.503],
      [33.300, 130.503],
    ]));
    expect(bbox).toEqual({ minLat: 33.300, maxLat: 33.303, minLng: 130.500, maxLng: 130.503 });
  });
});

describe('bboxesOverlap', () => {
  it('returns true when two boxes overlap', () => {
    const a = { minLat: 0, maxLat: 10, minLng: 0, maxLng: 10 };
    const b = { minLat: 5, maxLat: 15, minLng: 5, maxLng: 15 };
    expect(bboxesOverlap(a, b)).toBe(true);
  });

  it('returns true when boxes only touch at an edge', () => {
    const a = { minLat: 0, maxLat: 10, minLng: 0, maxLng: 10 };
    const b = { minLat: 10, maxLat: 20, minLng: 0, maxLng: 10 };
    expect(bboxesOverlap(a, b)).toBe(true);
  });

  it('returns false when two boxes are entirely separate', () => {
    const a = { minLat: 0, maxLat: 10, minLng: 0, maxLng: 10 };
    const b = { minLat: 20, maxLat: 30, minLng: 20, maxLng: 30 };
    expect(bboxesOverlap(a, b)).toBe(false);
  });

  it('is order-independent', () => {
    const a = { minLat: 0, maxLat: 10, minLng: 0, maxLng: 10 };
    const b = { minLat: 5, maxLat: 15, minLng: 5, maxLng: 15 };
    expect(bboxesOverlap(b, a)).toBe(bboxesOverlap(a, b));
  });

  it('returns true when one box fully contains the other (huge zone, small viewport)', () => {
    const hugeZone = { minLat: -50, maxLat: 50, minLng: -50, maxLng: 50 };
    const smallViewport = { minLat: 1, maxLat: 2, minLng: 1, maxLng: 2 };
    expect(bboxesOverlap(hugeZone, smallViewport)).toBe(true);
  });

  it('returns true when one box fully contains the other (tiny zone, large viewport)', () => {
    const tinyZone = { minLat: 1, maxLat: 2, minLng: 1, maxLng: 2 };
    const largeViewport = { minLat: -50, maxLat: 50, minLng: -50, maxLng: 50 };
    expect(bboxesOverlap(tinyZone, largeViewport)).toBe(true);
  });
});

describe('zonesIntersectingBounds', () => {
  const zoneIn = circleZone('in', 33.300, 130.500, 10);
  const zoneOut = circleZone('out', 34.000, 131.000, 10);
  const zonesWithBbox = [zoneIn, zoneOut].map(zone => ({ zone, bbox: zoneBbox(zone) }));
  const bounds = { minLat: 33.290, maxLat: 33.310, minLng: 130.490, maxLng: 130.510 };

  it('keeps only zones whose bbox overlaps the given bounds', () => {
    expect(zonesIntersectingBounds(zonesWithBbox, bounds)).toEqual([zoneIn]);
  });

  it('returns an empty array when no zone overlaps', () => {
    const farBounds = { minLat: -10, maxLat: -5, minLng: -10, maxLng: -5 };
    expect(zonesIntersectingBounds(zonesWithBbox, farBounds)).toEqual([]);
  });
});

describe('buildZoneGridIndex / queryZoneGridIndex', () => {
  const zoneIn = circleZone('in', 33.300, 130.500, 10);
  const zoneOut = circleZone('out', 34.000, 131.000, 10);
  // セルサイズ(0.1)を複数またぐ大きなゾーン。登録時に複数セルへ入り、
  // 問い合わせ時にそのうち1セルだけがboundsと重なっても1回だけ返ること、
  // かつ重複排除されることを確認する。
  const hugeZone = polygonZone('huge', [
    [33.0, 130.0],
    [33.0, 130.5],
    [33.5, 130.5],
    [33.5, 130.0],
  ]);
  const zonesWithBbox = [zoneIn, zoneOut, hugeZone].map(zone => ({ zone, bbox: zoneBbox(zone) }));
  const index = buildZoneGridIndex(zonesWithBbox, 0.1);
  const bounds = { minLat: 33.290, maxLat: 33.310, minLng: 130.490, maxLng: 130.510 };

  it('matches zonesIntersectingBounds for a normal query', () => {
    const viaIndex = queryZoneGridIndex(index, bounds);
    const viaLinearScan = zonesIntersectingBounds(zonesWithBbox, bounds);
    expect(new Set(viaIndex.map(z => z.id))).toEqual(new Set(viaLinearScan.map(z => z.id)));
  });

  it('returns an empty array when no zone overlaps', () => {
    const farBounds = { minLat: -10, maxLat: -5, minLng: -10, maxLng: -5 };
    expect(queryZoneGridIndex(index, farBounds)).toEqual([]);
  });

  it('does not return a multi-cell zone more than once', () => {
    const result = queryZoneGridIndex(index, bounds);
    const hugeMatches = result.filter(z => z.id === 'huge');
    expect(hugeMatches).toHaveLength(1);
  });
});

describe('excludeZonesOverlappingBounds', () => {
  const kurumeBbox = { minLat: 33.15, maxLat: 33.42, minLng: 130.40, maxLng: 130.65 };

  it('keeps a zone entirely outside the given bounds', () => {
    const zoneOutside = circleZone('outside', 34.000, 131.000, 10);
    expect(excludeZonesOverlappingBounds([zoneOutside], kurumeBbox)).toEqual([zoneOutside]);
  });

  it('removes a zone entirely inside the given bounds', () => {
    const zoneInside = circleZone('inside', 33.300, 130.500, 10);
    expect(excludeZonesOverlappingBounds([zoneInside], kurumeBbox)).toEqual([]);
  });

  it('removes a zone that only partially overlaps the given bounds', () => {
    const zoneStraddling = polygonZone('straddling', [
      [33.40, 130.50],
      [33.50, 130.50],
      [33.50, 130.60],
      [33.40, 130.60],
    ]);
    expect(excludeZonesOverlappingBounds([zoneStraddling], kurumeBbox)).toEqual([]);
  });

  it('keeps zones outside and removes zones inside when mixed', () => {
    const zoneOutside = circleZone('outside', 34.000, 131.000, 10);
    const zoneInside = circleZone('inside', 33.300, 130.500, 10);
    expect(excludeZonesOverlappingBounds([zoneOutside, zoneInside], kurumeBbox)).toEqual([zoneOutside]);
  });
});

describe('overrideZoneLevelsOverlappingBounds', () => {
  const kurumeBbox = { minLat: 33.15, maxLat: 33.42, minLng: 130.40, maxLng: 130.65 };

  it('replaces the level of a zone overlapping the bounds', () => {
    const zoneInside = circleZone('inside', 33.300, 130.500, 10);
    const [result] = overrideZoneLevelsOverlappingBounds([zoneInside], kurumeBbox, 'caution');
    expect(result.level).toBe('caution');
  });

  it('leaves zones outside the bounds unchanged', () => {
    const zoneOutside = circleZone('outside', 34.000, 131.000, 10);
    const [result] = overrideZoneLevelsOverlappingBounds([zoneOutside], kurumeBbox, 'caution');
    expect(result).toBe(zoneOutside);
    expect(result.level).toBe('danger');
  });

  it('does not mutate the original zone object', () => {
    const zoneInside = circleZone('inside', 33.300, 130.500, 10);
    overrideZoneLevelsOverlappingBounds([zoneInside], kurumeBbox, 'caution');
    expect(zoneInside.level).toBe('danger');
  });

  it('preserves the rest of the zone fields when overriding', () => {
    const zoneInside = circleZone('inside', 33.300, 130.500, 10);
    const [result] = overrideZoneLevelsOverlappingBounds([zoneInside], kurumeBbox, 'unknown');
    expect(result).toEqual({ ...zoneInside, level: 'unknown' });
  });
});
