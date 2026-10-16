import { describe, it, expect } from 'vitest';
import { hazardZones } from './hazardZones.js';

describe('hazardZones', () => {
  it('has at least one zone', () => {
    expect(hazardZones.length).toBeGreaterThan(0);
  });

  it('every zone has a valid id, name, level, and shape', () => {
    hazardZones.forEach(zone => {
      expect(typeof zone.id).toBe('string');
      expect(zone.id.length).toBeGreaterThan(0);
      expect(typeof zone.name).toBe('string');
      expect(['caution', 'danger']).toContain(zone.level);

      if (zone.shape.type === 'circle') {
        expect(zone.shape.center).toHaveLength(2);
        expect(zone.shape.radiusM).toBeGreaterThan(0);
      } else if (zone.shape.type === 'polygon') {
        expect(zone.shape.points.length).toBeGreaterThanOrEqual(3);
      } else {
        throw new Error(`zone ${zone.id} has an unknown shape.type: ${zone.shape.type}`);
      }
    });
  });

  it('has unique zone ids', () => {
    const ids = hazardZones.map(z => z.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
