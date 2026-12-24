import { describe, it, expect } from 'vitest';
import { parseTestOverrides, TEST_SCENARIOS, DEV_TEST_POSITION, withTestPosition } from './testScenario.js';

describe('parseTestOverrides', () => {
  it('returns no overrides for an empty query string', () => {
    expect(parseTestOverrides('')).toEqual({});
  });

  it('parses a rain override as a number', () => {
    expect(parseTestOverrides('?rain=60')).toEqual({ rain: 60 });
  });

  it('ignores a non-numeric rain value', () => {
    expect(parseTestOverrides('?rain=abc')).toEqual({});
  });

  it('parses heavyRain=1 as true', () => {
    expect(parseTestOverrides('?heavyRain=1')).toEqual({ heavyRain: true });
  });

  it('parses heavyRain=0 as false', () => {
    expect(parseTestOverrides('?heavyRain=0')).toEqual({ heavyRain: false });
  });

  it('parses flood and landslide independently', () => {
    expect(parseTestOverrides('?flood=1&landslide=0')).toEqual({
      flood: true,
      landslide: false,
    });
  });

  it('combines rain and warning overrides from the same query string', () => {
    expect(parseTestOverrides('?rain=50&flood=1')).toEqual({ rain: 50, flood: true });
  });

  it('parses lat and lng together as a position override', () => {
    expect(parseTestOverrides('?lat=33.3192&lng=130.5083')).toEqual({
      position: { lat: 33.3192, lng: 130.5083 },
    });
  });

  it('ignores lat without lng (and vice versa)', () => {
    expect(parseTestOverrides('?lat=33.3192')).toEqual({});
    expect(parseTestOverrides('?lng=130.5083')).toEqual({});
  });

  it('ignores a non-numeric lat or lng', () => {
    expect(parseTestOverrides('?lat=abc&lng=130.5083')).toEqual({});
  });

  it('combines a position override with rain/warning overrides', () => {
    expect(parseTestOverrides('?lat=33.3192&lng=130.5083&rain=55')).toEqual({
      position: { lat: 33.3192, lng: 130.5083 },
      rain: 55,
    });
  });
});

describe('withTestPosition', () => {
  it('adds lat/lng onto an empty query string', () => {
    expect(withTestPosition('', DEV_TEST_POSITION)).toBe('?lat=33.3152&lng=130.5113');
  });

  it('adds lat/lng alongside existing params', () => {
    expect(withTestPosition('?rain=55', DEV_TEST_POSITION)).toBe('?rain=55&lat=33.3152&lng=130.5113');
  });

  it('replaces an existing lat/lng rather than duplicating it', () => {
    expect(withTestPosition('?lat=1&lng=2&rain=55', DEV_TEST_POSITION)).toBe('?rain=55&lat=33.3152&lng=130.5113');
  });

  it('round-trips through parseTestOverrides', () => {
    const search = withTestPosition('?rain=55', DEV_TEST_POSITION);
    expect(parseTestOverrides(search).position).toEqual(DEV_TEST_POSITION);
  });
});

describe('TEST_SCENARIOS', () => {
  it('has a unique id and non-empty label for every scenario', () => {
    const ids = new Set();
    for (const scenario of TEST_SCENARIOS) {
      expect(typeof scenario.id).toBe('string');
      expect(scenario.id.length).toBeGreaterThan(0);
      expect(ids.has(scenario.id)).toBe(false);
      ids.add(scenario.id);
      expect(typeof scenario.label).toBe('string');
      expect(scenario.label.length).toBeGreaterThan(0);
    }
  });

  it('includes a real-data scenario with no overrides', () => {
    const real = TEST_SCENARIOS.find(s => s.id === 'real');
    expect(real.overrides).toEqual({});
  });

  it('includes a normal scenario with no rain and no warnings', () => {
    const normal = TEST_SCENARIOS.find(s => s.id === 'normal');
    expect(normal.overrides).toEqual({ rain: 0, heavyRain: false, flood: false, landslide: false });
  });

  it('includes a caution scenario at the 20mm/heavy-rain-warning threshold', () => {
    const caution = TEST_SCENARIOS.find(s => s.id === 'caution');
    expect(caution.overrides).toEqual({ rain: 25, heavyRain: true, flood: false, landslide: false });
  });

  it('includes a danger scenario at the 50mm/flood+landslide threshold', () => {
    const danger = TEST_SCENARIOS.find(s => s.id === 'danger');
    expect(danger.overrides).toEqual({ rain: 55, heavyRain: true, flood: true, landslide: true });
  });

  it('every scenario overrides round-trip through parseTestOverrides via its query string', () => {
    for (const scenario of TEST_SCENARIOS) {
      expect(parseTestOverrides(scenario.toQueryString())).toEqual(scenario.overrides);
    }
  });
});
