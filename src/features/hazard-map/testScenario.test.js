import { describe, it, expect } from 'vitest';
import { parseTestOverrides } from './testScenario.js';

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
});
