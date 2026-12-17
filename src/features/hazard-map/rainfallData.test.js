import { describe, it, expect } from 'vitest';
import { toAmedasTimestamp, isStale, extractValidatedRainfall1hMm, KURUME_AMEDAS_STATION_ID } from './rainfallData.js';

describe('toAmedasTimestamp', () => {
  it('converts an ISO8601 latest_time string to the map-file timestamp format', () => {
    expect(toAmedasTimestamp('2026-12-17T12:40:00+09:00')).toBe('20261217124000');
  });
});

describe('isStale', () => {
  it('returns false when the timestamp is within maxAgeMs of now', () => {
    const latest = '2026-12-17T12:40:00+09:00';
    const now = new Date('2026-12-17T12:50:00+09:00').getTime();
    expect(isStale(latest, now)).toBe(false);
  });

  it('returns true when the timestamp is older than maxAgeMs', () => {
    const latest = '2026-12-17T12:00:00+09:00';
    const now = new Date('2026-12-17T12:40:00+09:00').getTime();
    expect(isStale(latest, now)).toBe(true);
  });
});

describe('extractValidatedRainfall1hMm', () => {
  it('returns the mm value when the flag is 0', () => {
    const mapData = { [KURUME_AMEDAS_STATION_ID]: { precipitation1h: [31, 0] } };
    expect(extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID)).toBe(31);
  });

  it('returns null when the flag is non-zero', () => {
    const mapData = { [KURUME_AMEDAS_STATION_ID]: { precipitation1h: [31, 1] } };
    expect(extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID)).toBeNull();
  });

  it('returns null when the station is missing from the response', () => {
    const mapData = { '00000': { precipitation1h: [31, 0] } };
    expect(extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID)).toBeNull();
  });

  it('returns null when precipitation1h is missing on the station entry', () => {
    const mapData = { [KURUME_AMEDAS_STATION_ID]: { temp: [13.1, 0] } };
    expect(extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID)).toBeNull();
  });

  it('returns null when the mm value is negative', () => {
    const mapData = { [KURUME_AMEDAS_STATION_ID]: { precipitation1h: [-1, 0] } };
    expect(extractValidatedRainfall1hMm(mapData, KURUME_AMEDAS_STATION_ID)).toBeNull();
  });
});
