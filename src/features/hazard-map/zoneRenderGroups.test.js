import { describe, it, expect } from 'vitest';
import { groupZonesForRendering } from './zoneRenderGroups.js';

function polygonZone(id, level, points) {
  return { id, level, shape: { type: 'polygon', points } };
}

function circleZone(id, level, center, radiusM) {
  return { id, level, shape: { type: 'circle', center, radiusM } };
}

describe('groupZonesForRendering', () => {
  it('groups polygon zones of the same level into one multi-polygon positions array', () => {
    const a = polygonZone('a', 'danger', [[0, 0], [0, 1], [1, 1]]);
    const b = polygonZone('b', 'danger', [[2, 2], [2, 3], [3, 3]]);
    const { polygonPositionsByLevel } = groupZonesForRendering([a, b]);

    expect(polygonPositionsByLevel.danger).toEqual([
      [a.shape.points],
      [b.shape.points],
    ]);
  });

  it('keeps separate levels in separate groups', () => {
    const danger = polygonZone('d', 'danger', [[0, 0], [0, 1], [1, 1]]);
    const caution = polygonZone('c', 'caution', [[5, 5], [5, 6], [6, 6]]);
    const { polygonPositionsByLevel } = groupZonesForRendering([danger, caution]);

    expect(Object.keys(polygonPositionsByLevel).sort()).toEqual(['caution', 'danger']);
    expect(polygonPositionsByLevel.danger).toEqual([[danger.shape.points]]);
    expect(polygonPositionsByLevel.caution).toEqual([[caution.shape.points]]);
  });

  it('keeps circle zones separate, one per zone', () => {
    const circle = circleZone('circ', 'danger', [1, 1], 50);
    const { polygonPositionsByLevel, circles } = groupZonesForRendering([circle]);

    expect(polygonPositionsByLevel).toEqual({});
    expect(circles).toEqual([circle]);
  });

  it('returns empty groups for an empty input', () => {
    expect(groupZonesForRendering([])).toEqual({ polygonPositionsByLevel: {}, circles: [] });
  });
});
