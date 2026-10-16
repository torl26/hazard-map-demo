# Realtime Location-Based Danger Display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the discarded sigma.js road-graph visualization with a real OpenStreetMap-based map that tracks the user's live location and shows a real-time danger level by checking it against fixed test hazard zones.

**Architecture:** `react-leaflet` renders an OpenStreetMap tile layer with the user's live position (from a `useGeolocation` hook wrapping the browser's Geolocation API) and a set of hardcoded test hazard zones (circles/polygons with a danger level). A pure, dependency-free module (`dangerAssessment.js`) checks the current position against the zones and returns the highest-priority matching level, which the UI shows as a badge.

**Tech Stack:** React 18 + Vite (existing), `leaflet` + `react-leaflet` (new), Vitest (existing, for the pure-logic unit tests)

**Spec:** `docs/superpowers/specs/2026-10-16-realtime-location-danger-design.md`

## Global Constraints

- Hazard zone shape is exactly `{ type: 'circle', center: [lat, lng], radiusM }` or `{ type: 'polygon', points: [[lat, lng], ...] }` (at least 3 points) — this is the only shape vocabulary; do not add others.
- A zone's `level` is `'caution'` or `'danger'`. `assessDangerAtPoint`'s result `level` is `'danger'` | `'caution'` | `'unknown'` — `'unknown'` means no zone matched, and must never be rendered or treated as equivalent to "safe".
- When a point matches more than one zone, `'danger'` always outranks `'caution'`.
- Map tiles come from the standard OpenStreetMap tile server with proper attribution; no API key.
- Map auto-centers on the user's position exactly once, on the first fix received — never re-centers automatically afterward. A "recenter" button lets the user return to their position manually.
- `src/graphAnalysis/`, `src/data/`, and the old `RoadGraphView.jsx` (sigma.js / graphology-based road-graph visualization) are deleted entirely, along with their now-unused dependencies (`@react-sigma/core`, `graphology`, `graphology-metrics`).
- Per the spec's Testing section: `dangerAssessment.js` gets full unit-test coverage (pure, no DOM). `useGeolocation.js`'s two small pure helpers (`isGeolocationSupported`, `describeGeolocationError`) are unit-tested; the hook itself and `HazardMapView.jsx` (real DOM/map/GPS) are verified manually in a browser, matching how this project already treats `RoadGraphView.jsx`.
- Scope is exactly: real map + live position + fixed test hazard zones + danger assessment. No external hazard data (weather/river APIs), no shelters, no routing — these are explicitly out of scope per the spec.

## Review Focus

- A current position that falls inside zero hazard zones must show a distinct "判定エリア外" (out of assessed area) state — never "安全" and never a blank/missing badge. Covered in Task 2 (`assessDangerAtPoint` returns `'unknown'`) and Task 4's manual check.
- A position inside two overlapping zones of different levels must resolve to the higher one (`'danger'` over `'caution'`), regardless of which zone appears first in the array. Covered in Task 2.
- A position very close to a circle's radius or a polygon's edge must not crash and must not flip unpredictably between adjacent calls with the same input (determinism) — covered in Task 2 with near-boundary (not exact-boundary, which is float-dependent by construction of ray-casting/haversine) test points on both sides.
- Geolocation permission denied, or the browser/environment not supporting it (non-secure context, e.g. plain HTTP), must show a clear Japanese error message and never throw past the hook into the component tree. Covered in Task 3 (`describeGeolocationError`, `isGeolocationSupported`) and Task 4's manual check.
- Visiting the app before the first GPS fix arrives must show a loading state, not a blank map or a crash from `position` being `null`. Covered in Task 4 (`HazardMapView.jsx` null-guards `position` throughout) and its manual verification step.

---

### Task 1: Remove legacy road-graph code and add map dependencies

**Files:**
- Delete: `src/graphAnalysis/` (entire directory: `buildGraph.js`, `buildGraph.test.js`)
- Delete: `src/data/` (entire directory: `roadData.json`)
- Delete: `src/features/hazard-map/RoadGraphView.jsx`
- Modify: `package.json`
- Modify: `vite.config.js`
- Modify: `index.html`
- Modify: `src/main.jsx` (temporary placeholder; replaced for real in Task 4)

**Interfaces:**
- Produces: a buildable, empty-slate project with `leaflet`/`react-leaflet` installed and `npm test` passing (0 tests) — Tasks 2-4 build on this.

- [ ] **Step 1: Delete the old road-graph code**

```bash
rm -rf src/graphAnalysis
rm -rf src/data
rm -f src/features/hazard-map/RoadGraphView.jsx
```

- [ ] **Step 2: Replace `package.json`'s dependencies**

Replace the full contents of `package.json` with:

```json
{
  "name": "hazard-map-demo",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "leaflet": "^1.9.4",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "react-leaflet": "^4.2.1"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.0.0",
    "vite": "^4.4.0",
    "vitest": "^0.34.6"
  }
}
```

- [ ] **Step 3: Install dependencies**

```bash
npm install
```

Expected: installs `leaflet` and `react-leaflet`, removes `@react-sigma/core`/`graphology`/`graphology-metrics` from `node_modules`, no errors.

- [ ] **Step 4: Add `passWithNoTests` to the Vitest config**

All test files were just deleted; later tasks add new ones. Without this, `npm test` fails with "No test files found" in the meantime.

Replace the full contents of `vite.config.js` with:

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: { passWithNoTests: true },
})
```

- [ ] **Step 5: Update the page title in `index.html`**

In `index.html`, change:

```html
    <title>久留米市 道路網グラフ（ハザードマップ基盤）</title>
```

to:

```html
    <title>リアルタイム危険度マップ</title>
```

- [ ] **Step 6: Replace `src/main.jsx` with a temporary placeholder**

`HazardMapView.jsx` doesn't exist yet (Task 4 creates it). Replace the full contents of `src/main.jsx` with:

```jsx
import React from 'react';
import ReactDOM from 'react-dom/client';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      リアルタイム危険度マップ(準備中)
    </div>
  </React.StrictMode>
);
```

- [ ] **Step 7: Verify the project builds and tests pass**

```bash
npm test
npm run build
```

Expected: `npm test` reports 0 test files, 0 tests, exits with code 0 (not an error, thanks to `passWithNoTests`). `npm run build` completes with no errors and no references to the removed packages.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Remove legacy road-graph code, add map dependencies

Discards the sigma.js/graphology road-graph visualization entirely in
favor of a real map (react-leaflet) showing the user's live location
against fixed hazard zones, per the restarted project concept. This
commit clears the slate: old code and dependencies removed, new
dependencies installed, a placeholder entry point so the project still
builds while Tasks 2-4 build the real feature.
EOF
)"
```

---

### Task 2: Danger assessment logic (`dangerAssessment.js`)

**Files:**
- Create: `src/features/hazard-map/dangerAssessment.js`
- Create: `src/features/hazard-map/dangerAssessment.test.js`

**Interfaces:**
- Consumes: nothing from Task 1 beyond a working Vitest setup.
- Produces: `isPointInCircle(lat, lng, center, radiusM)`, `isPointInPolygon(lat, lng, points)`, `assessDangerAtPoint(lat, lng, zones)` — all exported from `src/features/hazard-map/dangerAssessment.js`. `assessDangerAtPoint` returns `{ level: 'danger'|'caution'|'unknown', matchedZone: zone|null }`. Task 4's `hazardZones.js` (zone shape) and `HazardMapView.jsx` (calls `assessDangerAtPoint`) both depend on this exact shape and these exact names.

- [ ] **Step 1: Write the failing tests**

Create `src/features/hazard-map/dangerAssessment.test.js`:

```javascript
import { describe, it, expect } from 'vitest';
import { isPointInCircle, isPointInPolygon, assessDangerAtPoint } from './dangerAssessment.js';

describe('isPointInCircle', () => {
  const center = [33.000, 130.000];
  const radiusM = 500;

  it('returns true for the center point itself', () => {
    expect(isPointInCircle(33.000, 130.000, center, radiusM)) .toBe(true);
  });

  it('returns true for a point clearly inside the radius (~334m away)', () => {
    expect(isPointInCircle(33.003, 130.000, center, radiusM)).toBe(true);
  });

  it('returns false for a point clearly outside the radius (~667m away)', () => {
    expect(isPointInCircle(33.006, 130.000, center, radiusM)).toBe(false);
  });

  it('returns false for a point far away (~2003m)', () => {
    expect(isPointInCircle(33.018, 130.000, center, radiusM)).toBe(false);
  });
});

describe('isPointInPolygon', () => {
  // 一辺about1.1kmの正方形 (33.000-33.010, 130.000-130.010)
  const square = [
    [33.000, 130.000],
    [33.010, 130.000],
    [33.010, 130.010],
    [33.000, 130.010],
  ];

  it('returns true for a point in the middle of the square', () => {
    expect(isPointInPolygon(33.005, 130.005, square)).toBe(true);
  });

  it('returns false for a point clearly outside the square', () => {
    expect(isPointInPolygon(33.020, 130.020, square)).toBe(false);
  });

  it('returns true for a point just inside an edge', () => {
    expect(isPointInPolygon(33.0001, 130.005, square)).toBe(true);
  });

  it('returns false for a point just outside an edge', () => {
    expect(isPointInPolygon(32.9999, 130.005, square)).toBe(false);
  });

  it('does not throw for a point exactly on a vertex', () => {
    expect(() => isPointInPolygon(33.000, 130.000, square)).not.toThrow();
  });
});

describe('assessDangerAtPoint', () => {
  const zones = [
    {
      id: 'caution-zone',
      name: 'caution test zone',
      level: 'caution',
      shape: { type: 'circle', center: [33.000, 130.000], radiusM: 1000 },
    },
    {
      id: 'danger-zone',
      name: 'danger test zone',
      level: 'danger',
      shape: { type: 'circle', center: [33.000, 130.000], radiusM: 300 },
    },
  ];

  it('returns unknown with no matchedZone when no zone contains the point', () => {
    const result = assessDangerAtPoint(35.000, 135.000, zones);
    expect(result).toEqual({ level: 'unknown', matchedZone: null });
  });

  it('returns unknown for an empty zones array', () => {
    expect(assessDangerAtPoint(33.000, 130.000, [])).toEqual({ level: 'unknown', matchedZone: null });
  });

  it('returns the single matching zone\'s level when only one zone matches', () => {
    // 700m: caution-zone(半径1000m)の中だが、danger-zone(半径300m)の外
    const result = assessDangerAtPoint(33.0063, 130.000, zones);
    expect(result.level).toBe('caution');
    expect(result.matchedZone.id).toBe('caution-zone');
  });

  it('prefers danger over caution when both zones match the same point', () => {
    // 中心そのもの: 両方のゾーンの中
    const result = assessDangerAtPoint(33.000, 130.000, zones);
    expect(result.level).toBe('danger');
    expect(result.matchedZone.id).toBe('danger-zone');
  });

  it('prefers danger over caution regardless of array order', () => {
    const reversed = [...zones].reverse();
    const result = assessDangerAtPoint(33.000, 130.000, reversed);
    expect(result.level).toBe('danger');
  });

  it('matches a polygon-shaped zone the same way as a circle-shaped one', () => {
    const polyZones = [
      {
        id: 'poly-zone',
        name: 'polygon test zone',
        level: 'danger',
        shape: { type: 'polygon', points: [[33.000, 130.000], [33.010, 130.000], [33.010, 130.010], [33.000, 130.010]] },
      },
    ];
    const result = assessDangerAtPoint(33.005, 130.005, polyZones);
    expect(result.level).toBe('danger');
    expect(result.matchedZone.id).toBe('poly-zone');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/features/hazard-map/dangerAssessment.test.js`
Expected: FAIL — `dangerAssessment.js` does not exist yet / none of the three functions are exported.

- [ ] **Step 3: Write the implementation**

Create `src/features/hazard-map/dangerAssessment.js`:

```javascript
// 現在地と固定の危険エリア群を照合し、その場の危険度を判定する。
// DOM・地図ライブラリに依存しない純粋関数のみで構成する(単体テストしやすくするため)。

const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineDistanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

// center: [lat, lng]
export function isPointInCircle(lat, lng, center, radiusM) {
  const distance = haversineDistanceM(lat, lng, center[0], center[1]);
  return distance <= radiusM;
}

// points: [[lat, lng], ...] (閉じていない輪郭として扱う。3点以上)
// ray-casting法: 点から真横に伸ばした半直線が多角形の辺と交差する回数の偶奇で判定する
export function isPointInPolygon(lat, lng, points) {
  let inside = false;
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [latI, lngI] = points[i];
    const [latJ, lngJ] = points[j];
    const crossesRay = (lngI > lng) !== (lngJ > lng);
    if (!crossesRay) continue;
    const intersectionLat = ((latJ - latI) * (lng - lngI)) / (lngJ - lngI) + latI;
    if (lat < intersectionLat) inside = !inside;
  }
  return inside;
}

const LEVEL_PRIORITY = { danger: 2, caution: 1 };

// zones: [{ id, name, level: 'caution'|'danger', shape }]
export function assessDangerAtPoint(lat, lng, zones) {
  let best = null;
  zones.forEach(zone => {
    const hit =
      zone.shape.type === 'circle'
        ? isPointInCircle(lat, lng, zone.shape.center, zone.shape.radiusM)
        : isPointInPolygon(lat, lng, zone.shape.points);
    if (!hit) return;
    if (!best || LEVEL_PRIORITY[zone.level] > LEVEL_PRIORITY[best.level]) {
      best = zone;
    }
  });

  if (!best) return { level: 'unknown', matchedZone: null };
  return { level: best.level, matchedZone: best };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/features/hazard-map/dangerAssessment.test.js`
Expected: PASS — all tests green (14 tests).

- [ ] **Step 5: Run the full test suite to confirm nothing else broke**

```bash
npm test
```

Expected: all tests passing (14/14 — this task's tests are the only ones that exist so far).

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/dangerAssessment.js src/features/hazard-map/dangerAssessment.test.js
git commit -m "$(cat <<'EOF'
Add danger-assessment logic (circle/polygon hit-testing, level priority)

isPointInCircle/isPointInPolygon/assessDangerAtPoint are pure functions
with no DOM or map-library dependency, so they're fully unit-tested
here. assessDangerAtPoint resolves overlapping zones by level priority
(danger > caution) and returns 'unknown' (never a false "safe") when no
zone matches the point.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Geolocation hook (`useGeolocation.js`)

**Files:**
- Create: `src/features/hazard-map/useGeolocation.js`
- Create: `src/features/hazard-map/useGeolocation.test.js`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `useGeolocation()` (default-exported-free, named export), returning `{ position: {lat, lng}|null, status: 'idle'|'locating'|'done'|'error', errorMessage: string }`, from `src/features/hazard-map/useGeolocation.js`. Also exports the two pure helpers `isGeolocationSupported()` and `describeGeolocationError(error)` used by Task 4's `HazardMapView.jsx` is not required (it only uses the hook), but they must stay exported since this task's tests import them directly.

- [ ] **Step 1: Write the failing tests for the two pure helpers**

Create `src/features/hazard-map/useGeolocation.test.js`:

```javascript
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/features/hazard-map/useGeolocation.test.js`
Expected: FAIL — `useGeolocation.js` does not exist yet.

- [ ] **Step 3: Write the implementation**

Create `src/features/hazard-map/useGeolocation.js`:

```javascript
import { useEffect, useRef, useState } from 'react';

// Geolocation APIはセキュアコンテキスト(HTTPSまたはlocalhost)でのみ動作する。
// 非対応ブラウザ・非セキュアコンテキストの場合、watchPositionを呼ぶ前に検出する
// (呼んでしまうと例外や無反応になりうるため)。
export function isGeolocationSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'geolocation' in navigator &&
    typeof window !== 'undefined' &&
    window.isSecureContext === true
  );
}

// GeolocationPositionErrorのcode: 1=PERMISSION_DENIED, 2=POSITION_UNAVAILABLE, 3=TIMEOUT
export function describeGeolocationError(error) {
  if (error?.code === 1) {
    return '位置情報の利用が許可されていません。ブラウザの設定を確認してください。';
  }
  return '現在地を取得できませんでした。';
}

// 現在地をリアルタイムに追跡するフック。
// 戻り値: { position: {lat,lng}|null, status: 'idle'|'locating'|'done'|'error', errorMessage }
export function useGeolocation() {
  const [position, setPosition] = useState(null);
  const [status, setStatus] = useState('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const watchIdRef = useRef(null);

  useEffect(() => {
    if (!isGeolocationSupported()) {
      setStatus('error');
      setErrorMessage('この環境では位置情報が利用できません。');
      return;
    }

    setStatus('locating');
    watchIdRef.current = navigator.geolocation.watchPosition(
      pos => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatus('done');
      },
      err => {
        setStatus('error');
        setErrorMessage(describeGeolocationError(err));
      },
      { enableHighAccuracy: true }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  return { position, status, errorMessage };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/features/hazard-map/useGeolocation.test.js`
Expected: PASS — all 7 tests green.

- [ ] **Step 5: Run the full test suite to confirm nothing else broke**

```bash
npm test
```

Expected: 21/21 passing (14 from Task 2 + 7 from this task).

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/useGeolocation.js src/features/hazard-map/useGeolocation.test.js
git commit -m "$(cat <<'EOF'
Add useGeolocation hook wrapping watchPosition/clearWatch

isGeolocationSupported() and describeGeolocationError() are small pure
helpers, unit-tested directly. The hook itself (real browser GPS,
React state) is verified manually in Task 4, matching this project's
existing convention for DOM/browser-API-dependent code.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Hazard zone data and the map view (`HazardMapView.jsx`)

**Files:**
- Create: `src/features/hazard-map/hazardZones.js`
- Create: `src/features/hazard-map/hazardZones.test.js`
- Create: `src/features/hazard-map/HazardMapView.jsx`
- Modify: `src/main.jsx` (replace Task 1's placeholder with the real view)

**Interfaces:**
- Consumes: `assessDangerAtPoint` from Task 2 (`src/features/hazard-map/dangerAssessment.js`); `useGeolocation` from Task 3 (`src/features/hazard-map/useGeolocation.js`).
- Produces: `HazardMapView` (default export) from `src/features/hazard-map/HazardMapView.jsx`, mounted directly by `src/main.jsx`. `hazardZones` (named export, array matching the shape Task 2's tests use) from `src/features/hazard-map/hazardZones.js`.

- [ ] **Step 1: Write the failing test for the hazard zone fixture data**

Create `src/features/hazard-map/hazardZones.test.js`:

```javascript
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/features/hazard-map/hazardZones.test.js`
Expected: FAIL — `hazardZones.js` does not exist yet.

- [ ] **Step 3: Write the hazard zone fixture data**

Create `src/features/hazard-map/hazardZones.js`:

```javascript
// テスト用の固定危険エリアデータ(架空の座標・名称、久留米市周辺)。
// 外部の実データ(気象庁・国土交通省等)との連携は別サブプロジェクトで扱う。
export const hazardZones = [
  {
    id: 'zone-river-main',
    name: '筑後川氾濫想定区域(テストデータ)',
    level: 'danger',
    shape: { type: 'circle', center: [33.3192, 130.5083], radiusM: 800 },
  },
  {
    id: 'zone-river-sub',
    name: '支流氾濫注意区域(テストデータ)',
    level: 'caution',
    shape: { type: 'circle', center: [33.3050, 130.5200], radiusM: 1200 },
  },
  {
    id: 'zone-lowland',
    name: '低地浸水想定区域(テストデータ)',
    level: 'caution',
    shape: {
      type: 'polygon',
      points: [
        [33.3100, 130.5000],
        [33.3150, 130.5000],
        [33.3150, 130.5100],
        [33.3100, 130.5100],
      ],
    },
  },
];
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/features/hazard-map/hazardZones.test.js`
Expected: PASS — all 3 tests green.

- [ ] **Step 5: Write the map view component**

Create `src/features/hazard-map/HazardMapView.jsx`:

```jsx
import React, { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { useGeolocation } from './useGeolocation.js';
import { hazardZones } from './hazardZones.js';
import { assessDangerAtPoint } from './dangerAssessment.js';

// Leafletのデフォルトマーカー画像はVite等のバンドラー経由だとパス解決に失敗する
// (既知の問題)。明示的にimportした画像を割り当てて回避する。
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const LEVEL_STYLE = {
  danger: { badge: '危険', color: '#ef4444' },
  caution: { badge: '注意', color: '#f59e0b' },
  unknown: { badge: '判定エリア外', color: '#64748b' },
};

// 現在地取得前の初期表示用(久留米市中心付近)
const DEFAULT_CENTER = [33.3192, 130.5083];
const DEFAULT_ZOOM = 15;

// 初回の位置取得時に一度だけ地図を現在地へ寄せる。以降はユーザーの操作を優先し、
// 自動では動かさない(「現在地に戻る」ボタンで手動再センタリングする)。
function AutoCenterOnce({ position }) {
  const map = useMap();
  const hasCenteredRef = useRef(false);

  useEffect(() => {
    if (position && !hasCenteredRef.current) {
      map.setView([position.lat, position.lng], DEFAULT_ZOOM);
      hasCenteredRef.current = true;
    }
  }, [position, map]);

  return null;
}

function RecenterButton({ position }) {
  const map = useMap();
  if (!position) return null;
  return (
    <button
      style={styles.recenterBtn}
      onClick={() => map.setView([position.lat, position.lng], map.getZoom())}
    >
      現在地に戻る
    </button>
  );
}

export default function HazardMapView() {
  const { position, status, errorMessage } = useGeolocation();

  const danger = position
    ? assessDangerAtPoint(position.lat, position.lng, hazardZones)
    : { level: 'unknown', matchedZone: null };
  const dangerStyle = LEVEL_STYLE[danger.level];

  return (
    <div style={styles.root}>
      <div style={styles.header}>
        <span style={styles.title}>リアルタイム危険度マップ</span>
        <span style={{ ...styles.badge, background: dangerStyle.color }}>
          {dangerStyle.badge}
        </span>
      </div>

      {status === 'error' && <div style={styles.banner}>{errorMessage}</div>}
      {(status === 'idle' || status === 'locating') && (
        <div style={styles.banner}>現在地を取得中...</div>
      )}

      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} style={{ flex: 1 }}>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />

        {hazardZones.map(zone => {
          const zoneStyle = LEVEL_STYLE[zone.level];
          const pathOptions = { color: zoneStyle.color, fillOpacity: 0.2 };
          return zone.shape.type === 'circle' ? (
            <Circle
              key={zone.id}
              center={zone.shape.center}
              radius={zone.shape.radiusM}
              pathOptions={pathOptions}
            />
          ) : (
            <Polygon key={zone.id} positions={zone.shape.points} pathOptions={pathOptions} />
          );
        })}

        {position && <Marker position={[position.lat, position.lng]} />}
        <AutoCenterOnce position={position} />
        <RecenterButton position={position} />
      </MapContainer>
    </div>
  );
}

const styles = {
  root: { display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw' },
  header: {
    display: 'flex', alignItems: 'center', gap: 12,
    padding: '12px 20px', background: '#0b0f19', color: '#f8fafc',
  },
  title: { fontWeight: 700, fontSize: 16 },
  badge: { color: '#fff', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 },
  banner: { padding: '8px 20px', background: '#1e293b', color: '#f8fafc', fontSize: 13 },
  recenterBtn: {
    position: 'absolute', bottom: 24, right: 24, zIndex: 1000,
    padding: '8px 14px', background: '#2563eb', color: '#fff',
    border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600,
  },
};
```

- [ ] **Step 6: Wire up the real entry point in `main.jsx`**

Replace the full contents of `src/main.jsx` with:

```jsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import HazardMapView from './features/hazard-map/HazardMapView.jsx';

const style = document.createElement('style');
style.textContent = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { overflow: hidden; }
`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HazardMapView />
  </React.StrictMode>
);
```

- [ ] **Step 7: Run the full test suite**

```bash
npm test
```

Expected: 24/24 passing (14 Task 2 + 7 Task 3 + 3 this task).

- [ ] **Step 8: Run the build**

```bash
npm run build
```

Expected: succeeds with no errors.

- [ ] **Step 9: Manual browser verification**

```bash
npm run dev
```

Open the printed URL. Expected, in order:

1. The map loads immediately, centered on Kurume city, with visible OpenStreetMap tiles (roads, place names) — not a blank grey box.
2. The header shows "判定エリア外" (grey) initially, and a "現在地を取得中..." banner, since no GPS fix has arrived yet.
3. The browser prompts for location permission. **Grant it.** Expected: the banner disappears, a marker appears at your actual location, and the map re-centers on it once.
4. The badge updates based on your actual location (almost certainly "判定エリア外" / grey, since the test hazard zones are fixed, fictional coordinates near Kurume — this is expected and correct, not a bug).
5. Pan the map away from your location, then click "現在地に戻る". Expected: the map re-centers back on your marker without changing zoom unexpectedly.
6. Reload the page and **deny** the location permission this time. Expected: the banner shows "位置情報の利用が許可されていません。ブラウザの設定を確認してください。", the badge stays "判定エリア外", and the map still renders (no crash, no blank page).
7. Open the browser devtools console. Expected: no errors logged in any of the above steps.

If any step doesn't match, fix it in this task's files and re-run Steps 7-9.

- [ ] **Step 10: Commit**

```bash
git add src/features/hazard-map/hazardZones.js src/features/hazard-map/hazardZones.test.js src/features/hazard-map/HazardMapView.jsx src/main.jsx
git commit -m "$(cat <<'EOF'
Add hazard zone data and the real-time map view

HazardMapView.jsx renders an OpenStreetMap tile layer via react-leaflet,
the user's live position from useGeolocation, fixed test hazard zones
as colored overlays, and a danger badge from assessDangerAtPoint. The
map auto-centers once on the first GPS fix and otherwise leaves panning
to the user, with a manual recenter button. main.jsx now mounts this
as the app's real entry point.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
