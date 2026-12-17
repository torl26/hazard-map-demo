// src/features/hazard-map/warningEscalation.test.js
import { describe, it, expect } from 'vitest';
import {
  getAreaWarningState,
  escalateLevelForWarnings,
  KURUME_AREA_CODE,
  RAIN_CAUTION_THRESHOLD_MM,
  RAIN_DANGER_THRESHOLD_MM,
  KURUME_BBOX,
  isWithinKurumeBbox,
} from './warningEscalation.js';

describe('getAreaWarningState', () => {
  it('warningsDataがnullのとき全てfalse', () => {
    expect(getAreaWarningState(null, KURUME_AREA_CODE)).toEqual({
      heavyRain: false, flood: false, landslide: false,
    });
  });

  it('該当エリアがareasに無いとき全てfalse', () => {
    expect(getAreaWarningState({ fetchedAt: '2026-01-01T00:00:00Z', areas: {} }, KURUME_AREA_CODE)).toEqual({
      heavyRain: false, flood: false, landslide: false,
    });
  });

  it('該当エリアの状態をそのまま返す', () => {
    const data = { fetchedAt: '2026-01-01T00:00:00Z', areas: { [KURUME_AREA_CODE]: { heavyRain: true, flood: false, landslide: true } } };
    expect(getAreaWarningState(data, KURUME_AREA_CODE)).toEqual({ heavyRain: true, flood: false, landslide: true });
  });
});

describe('escalateLevelForWarnings', () => {
  const NONE = { heavyRain: false, flood: false, landslide: false };

  it('警報が無ければlevelは変わらない', () => {
    expect(escalateLevelForWarnings('unknown', NONE)).toBe('unknown');
    expect(escalateLevelForWarnings('caution', NONE)).toBe('caution');
    expect(escalateLevelForWarnings('danger', NONE)).toBe('danger');
  });

  it('大雨警報はunknownをcautionまで上げるが、dangerには上げない', () => {
    const heavyRainOnly = { ...NONE, heavyRain: true };
    expect(escalateLevelForWarnings('unknown', heavyRainOnly)).toBe('caution');
    expect(escalateLevelForWarnings('caution', heavyRainOnly)).toBe('caution');
  });

  it('洪水警報はcautionをdangerまで上げる', () => {
    const floodOnly = { ...NONE, flood: true };
    expect(escalateLevelForWarnings('caution', floodOnly)).toBe('danger');
    expect(escalateLevelForWarnings('unknown', floodOnly)).toBe('unknown');
  });

  it('土砂災害警戒情報はcautionをdangerまで上げる', () => {
    const landslideOnly = { ...NONE, landslide: true };
    expect(escalateLevelForWarnings('caution', landslideOnly)).toBe('danger');
  });

  it('既にdangerの場合はどの警報が出ていてもdangerのまま変わらない', () => {
    expect(escalateLevelForWarnings('danger', { heavyRain: true, flood: true, landslide: true })).toBe('danger');
  });
});

describe('escalateLevelForWarnings with rainfall', () => {
  it('does not escalate unknown when rainfall is below the caution threshold and no warnings are active', () => {
    const noWarnings = { heavyRain: false, flood: false, landslide: false };
    expect(escalateLevelForWarnings('unknown', noWarnings, RAIN_CAUTION_THRESHOLD_MM - 1)).toBe('unknown');
  });

  it('escalates unknown to caution at the rainfall caution threshold alone', () => {
    const noWarnings = { heavyRain: false, flood: false, landslide: false };
    expect(escalateLevelForWarnings('unknown', noWarnings, RAIN_CAUTION_THRESHOLD_MM)).toBe('caution');
  });

  it('does not escalate caution to danger below the rainfall danger threshold and no warnings are active', () => {
    const noWarnings = { heavyRain: false, flood: false, landslide: false };
    expect(escalateLevelForWarnings('caution', noWarnings, RAIN_DANGER_THRESHOLD_MM - 1)).toBe('caution');
  });

  it('escalates caution to danger at the rainfall danger threshold alone', () => {
    const noWarnings = { heavyRain: false, flood: false, landslide: false };
    expect(escalateLevelForWarnings('caution', noWarnings, RAIN_DANGER_THRESHOLD_MM)).toBe('danger');
  });

  it('keeps danger as danger regardless of rainfall', () => {
    const noWarnings = { heavyRain: false, flood: false, landslide: false };
    expect(escalateLevelForWarnings('danger', noWarnings, 999)).toBe('danger');
  });

  it('defaults rainfall1hMm to 0 when omitted (backward compatible with existing 2-arg calls)', () => {
    const heavyRainOnly = { heavyRain: true, flood: false, landslide: false };
    expect(escalateLevelForWarnings('unknown', heavyRainOnly)).toBe('caution');
  });

  it('escalates unknown all the way to danger when a flood warning and caution-level rainfall combine in a single evaluation', () => {
    const floodOnly = { heavyRain: false, flood: true, landslide: false };
    expect(escalateLevelForWarnings('unknown', floodOnly, RAIN_CAUTION_THRESHOLD_MM)).toBe('danger');
  });
});

describe('isWithinKurumeBbox', () => {
  it('returns true for a point near the Kurume AMeDAS station (inside the box)', () => {
    expect(isWithinKurumeBbox(33.303, 130.493)).toBe(true);
  });

  it('returns true exactly on the box boundary (min corner, inclusive)', () => {
    expect(isWithinKurumeBbox(KURUME_BBOX.minLat, KURUME_BBOX.minLng)).toBe(true);
  });

  it('returns true exactly on the box boundary (max corner, inclusive)', () => {
    expect(isWithinKurumeBbox(KURUME_BBOX.maxLat, KURUME_BBOX.maxLng)).toBe(true);
  });

  it('returns false for a point south of the box', () => {
    expect(isWithinKurumeBbox(KURUME_BBOX.minLat - 0.01, 130.493)).toBe(false);
  });

  it('returns false for a point east of the box', () => {
    expect(isWithinKurumeBbox(33.303, KURUME_BBOX.maxLng + 0.01)).toBe(false);
  });
});
