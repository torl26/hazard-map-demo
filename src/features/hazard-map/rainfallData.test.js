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

  it('works correctly with a pre-trimmed string, as the hook-level fetch boundary must provide (neither isStale nor toAmedasTimestamp trims internally; a real latest_time.txt response commonly has a trailing newline, which makes Date.parse return NaN and isStale incorrectly report stale forever)', () => {
    const latestWithTrailingNewline = '2026-12-17T12:40:00+09:00\n';
    const trimmed = latestWithTrailingNewline.trim();
    const now = new Date('2026-12-17T12:50:00+09:00').getTime();

    // Untrimmed input breaks isStale: Date.parse(...) returns NaN for the
    // trailing-newline string, so isStale fails safe to `true` even though the
    // timestamp is actually fresh. This is the bug the hook-level trim fixes.
    expect(isStale(latestWithTrailingNewline, now)).toBe(true);

    // Once trimmed (as useRainfall.js does immediately after reading the response
    // text, before passing it to either downstream function), isStale correctly
    // reports fresh, and toAmedasTimestamp produces the expected map-file timestamp.
    expect(isStale(trimmed, now)).toBe(false);
    expect(toAmedasTimestamp(trimmed)).toBe('20261217124000');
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
