import { describe, it, expect, afterEach, vi } from 'vitest';
import { isGeolocationSupported, describeGeolocationError } from './useGeolocation.js';

describe('isGeolocationSupported', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when navigator.geolocation exists and the context is secure', () => {
    vi.stubGlobal('navigator', { geolocation: {} });
    vi.stubGlobal('window', { isSecureContext: true });
    expect(isGeolocationSupported()).toBe(true);
  });

  it('returns false when navigator has no geolocation property', () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('window', { isSecureContext: true });
    expect(isGeolocationSupported()).toBe(false);
  });

  it('returns false when the context is not secure (e.g. plain HTTP)', () => {
    vi.stubGlobal('navigator', { geolocation: {} });
    vi.stubGlobal('window', { isSecureContext: false });
    expect(isGeolocationSupported()).toBe(false);
  });
});

describe('describeGeolocationError', () => {
  it('returns a permission-denied message for code 1 (PERMISSION_DENIED)', () => {
    expect(describeGeolocationError({ code: 1 })).toMatch(/許可/);
  });

  it('returns a failure message for code 2 (POSITION_UNAVAILABLE)', () => {
    expect(describeGeolocationError({ code: 2 })).toMatch(/取得できません/);
  });

  it('returns a failure message for code 3 (TIMEOUT)', () => {
    expect(describeGeolocationError({ code: 3 })).toMatch(/取得できません/);
  });

  it('returns a failure message for an unrecognized error code', () => {
    expect(describeGeolocationError({ code: 999 })).toMatch(/取得できません/);
  });
});
