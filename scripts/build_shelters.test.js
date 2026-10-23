import { describe, it, expect } from 'vitest';
import { convertFeatureToShelter } from './build_shelters.js';

describe('convertFeatureToShelter', () => {
  it('converts a Point feature with a name into a shelter', () => {
    const feature = { type: 'Feature', geometry: { type: 'Point', coordinates: [130.5, 33.3] }, properties: { name: '○○小学校', address: '久留米市...' } };
    expect(convertFeatureToShelter(feature, 0)).toEqual({ id: 'shelter-0', name: '○○小学校', lat: 33.3, lng: 130.5 });
  });

  it('returns null for a non-Point geometry', () => {
    const feature = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: { name: 'x' } };
    expect(convertFeatureToShelter(feature, 0)).toBeNull();
  });

  it('returns null when the name property is missing', () => {
    const feature = { type: 'Feature', geometry: { type: 'Point', coordinates: [130.5, 33.3] }, properties: {} };
    expect(convertFeatureToShelter(feature, 0)).toBeNull();
  });
});
