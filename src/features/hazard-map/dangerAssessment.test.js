import { describe, it, expect } from 'vitest';
import { isPointInCircle, isPointInPolygon, assessDangerAtPoint } from './dangerAssessment.js';

describe('isPointInCircle', () => {
  const center = [33.000, 130.000];
  const radiusM = 500;

  it('returns true for the center point itself', () => {
    expect(isPointInCircle(33.000, 130.000, center, radiusM)) .toBe(true);
  });

  it('returns true for a point clearly inside the radius (~334m away)', () => {
    expect(isPointInCircle(33.003, 130.000, center, radiusM)).toBe(true);
  });

  it('returns false for a point clearly outside the radius (~667m away)', () => {
    expect(isPointInCircle(33.006, 130.000, center, radiusM)).toBe(false);
  });

  it('returns false for a point far away (~2003m)', () => {
    expect(isPointInCircle(33.018, 130.000, center, radiusM)).toBe(false);
  });
});

describe('isPointInPolygon', () => {
  // 一辺about1.1kmの正方形 (33.000-33.010, 130.000-130.010)
  const square = [
    [33.000, 130.000],
    [33.010, 130.000],
    [33.010, 130.010],
    [33.000, 130.010],
  ];

  it('returns true for a point in the middle of the square', () => {
    expect(isPointInPolygon(33.005, 130.005, square)).toBe(true);
  });

  it('returns false for a point clearly outside the square', () => {
    expect(isPointInPolygon(33.020, 130.020, square)).toBe(false);
  });

  it('returns true for a point just inside an edge', () => {
    expect(isPointInPolygon(33.0001, 130.005, square)).toBe(true);
  });

  it('returns false for a point just outside an edge', () => {
    expect(isPointInPolygon(32.9999, 130.005, square)).toBe(false);
  });

  it('does not throw for a point exactly on a vertex', () => {
    expect(() => isPointInPolygon(33.000, 130.000, square)).not.toThrow();
  });
});

describe('assessDangerAtPoint', () => {
  const zones = [
    {
      id: 'caution-zone',
      name: 'caution test zone',
      level: 'caution',
      shape: { type: 'circle', center: [33.000, 130.000], radiusM: 1000 },
    },
    {
      id: 'danger-zone',
      name: 'danger test zone',
      level: 'danger',
      shape: { type: 'circle', center: [33.000, 130.000], radiusM: 300 },
    },
  ];

  it('returns unknown with no matchedZone when no zone contains the point', () => {
    const result = assessDangerAtPoint(35.000, 135.000, zones);
    expect(result).toEqual({ level: 'unknown', matchedZone: null });
  });

  it('returns unknown for an empty zones array', () => {
    expect(assessDangerAtPoint(33.000, 130.000, [])).toEqual({ level: 'unknown', matchedZone: null });
  });

  it('returns the single matching zone\'s level when only one zone matches', () => {
    // 700m: caution-zone(半径1000m)の中だが、danger-zone(半径300m)の外
    const result = assessDangerAtPoint(33.0063, 130.000, zones);
    expect(result.level).toBe('caution');
    expect(result.matchedZone.id).toBe('caution-zone');
  });

  it('prefers danger over caution when both zones match the same point', () => {
    // 中心そのもの: 両方のゾーンの中
    const result = assessDangerAtPoint(33.000, 130.000, zones);
    expect(result.level).toBe('danger');
    expect(result.matchedZone.id).toBe('danger-zone');
  });

  it('prefers danger over caution regardless of array order', () => {
    const reversed = [...zones].reverse();
    const result = assessDangerAtPoint(33.000, 130.000, reversed);
    expect(result.level).toBe('danger');
  });

  it('matches a polygon-shaped zone the same way as a circle-shaped one', () => {
    const polyZones = [
      {
        id: 'poly-zone',
        name: 'polygon test zone',
        level: 'danger',
        shape: { type: 'polygon', points: [[33.000, 130.000], [33.010, 130.000], [33.010, 130.010], [33.000, 130.010]] },
      },
    ];
    const result = assessDangerAtPoint(33.005, 130.005, polyZones);
    expect(result.level).toBe('danger');
    expect(result.matchedZone.id).toBe('poly-zone');
  });
});
