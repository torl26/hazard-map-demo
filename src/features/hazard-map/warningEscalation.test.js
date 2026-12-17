// src/features/hazard-map/warningEscalation.test.js
import { describe, it, expect } from 'vitest';
import { getAreaWarningState, escalateLevelForWarnings, KURUME_AREA_CODE } from './warningEscalation.js';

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
