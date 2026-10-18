# Flood Zone Data Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace/extend the app's fictional test hazard zones with real flood-hazard-area data (洪水浸水想定区域) downloaded from 国土数値情報, fetched at runtime rather than bundled.

**Architecture:** A one-time Node.js CLI script converts the already-downloaded raw GeoJSON files into the app's existing `{id, name, level, shape}` zone format, filtered to Kurume city's bounding box, written to `public/floodZones.json`. `HazardMapView.jsx` fetches that file at runtime (not via `import`, to keep it out of the JS bundle) and merges it with the existing `hazardZones` array for both danger assessment and map rendering.

**Tech Stack:** Node.js (CLI script, no new dependencies), Vitest (pure-logic tests), native `fetch` (runtime loading)

**Spec:** `docs/superpowers/specs/2026-10-17-flood-zone-integration-design.md`

## Global Constraints

- Zone shape stays exactly `{id, name, level, shape}` with `shape: {type:'polygon', points:[[lat,lng],...]}` — the same format `hazardZones.js` and `dangerAssessment.js` already use. No new shape vocabulary.
- `level` is `'danger'` when the source rank (`A31a_205`) is `>= 3`, `'caution'` when `< 3`.
- Kurume city bounding box: `{ minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 }` (reused verbatim from the earlier road-graph project's computed value).
- Raw input files live at `A31a-25_40_10_GEOJSON/20_想定最大規模/*.geojson` and `A31a-25_40_20_GEOJSON/20_想定最大規模/*.geojson` (already downloaded, gitignored, project root).
- `public/floodZones.json` is fetched via `fetch('/floodZones.json')` at runtime — never `import`ed as a JS module (keeps the ~18MB file out of the JS bundle).
- A fetch/parse failure for `floodZones.json` must not break the app: danger assessment and the map must keep working with `hazardZones` alone, with a non-blocking notice shown.
- GeoJSON coordinates are `[lng, lat]`; the zone format is `[lat, lng]` — every conversion must flip the order.
- A `MultiPolygon` feature's holes (every ring after the first in each polygon) are discarded — only the outer ring becomes a zone.
- CLI file-I/O code is not unit-tested, matching this project's existing convention for one-time data scripts (`fetch_roads.js`/`build_road_graph.js` from the prior project). Only the pure conversion/filter functions are.

## Review Focus

- `floodZones.json` fails to load (network error, 404, malformed JSON): the app must keep assessing danger and rendering the map using `hazardZones` alone, and show a non-blocking notice — not crash or show a blank screen. Covered in Task 3's error-path code and its manual verification step.
- A `MultiPolygon` feature with a hole (an inner ring) must not have that hole turned into its own zone — only each polygon's outer ring (index 0) becomes a zone. Covered in Task 1.
- A point exactly on the bounding box's edge must be treated as inside (inclusive bounds), not dropped by an off-by-one `<` vs `<=`. Covered in Task 1.
- A feature whose rank is exactly `3` (the caution/danger threshold) must be classified `'danger'`, not `'caution'`. Covered in Task 1.
- Generated zone ids (`flood-...`) must never collide with the existing `hazardZones.js` ids (`zone-...`), since both arrays are concatenated and rendered with `key={zone.id}` in React — a collision would cause duplicate-key rendering bugs. Covered in Task 1 by construction (distinct prefix) and asserted in Task 2's output spot-check.

---

### Task 1: Conversion logic (`scripts/build_flood_zones.js`)

**Files:**
- Create: `scripts/build_flood_zones.js`
- Create: `scripts/build_flood_zones.test.js`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `isWithinBbox(lat, lng, bbox)`, `featureIntersectsBbox(feature, bbox)`, `convertFeatureToZones(feature, featureIndex)` — all exported from `scripts/build_flood_zones.js`. `bbox` is `{minLat, minLng, maxLat, maxLng}`. `convertFeatureToZones` returns an array of `{id, name, level, shape}` zones (one per polygon in the feature; empty array if `feature.geometry.coordinates` is empty). Task 2's CLI section (same file) is the only consumer.

- [ ] **Step 1: Write the failing tests**

Create `scripts/build_flood_zones.test.js`:

```javascript
import { describe, it, expect } from 'vitest';
import { isWithinBbox, featureIntersectsBbox, convertFeatureToZones } from './build_flood_zones.js';

const BBOX = { minLat: 33.0, minLng: 130.0, maxLat: 33.1, maxLng: 130.1 };

describe('isWithinBbox', () => {
  it('returns true for a point inside the box', () => {
    expect(isWithinBbox(33.05, 130.05, BBOX)).toBe(true);
  });
  it('returns true for a point exactly on the min edge', () => {
    expect(isWithinBbox(33.0, 130.0, BBOX)).toBe(true);
  });
  it('returns true for a point exactly on the max edge', () => {
    expect(isWithinBbox(33.1, 130.1, BBOX)).toBe(true);
  });
  it('returns false for a point outside the box', () => {
    expect(isWithinBbox(33.2, 130.2, BBOX)).toBe(false);
  });
});

describe('featureIntersectsBbox', () => {
  it('returns true when at least one vertex is inside the box', () => {
    const feature = { geometry: { type: 'Polygon', coordinates: [[[130.05, 33.05], [130.2, 33.2], [130.2, 33.05]]] } };
    expect(featureIntersectsBbox(feature, BBOX)).toBe(true);
  });
  it('returns false when every vertex is outside the box', () => {
    const feature = { geometry: { type: 'Polygon', coordinates: [[[130.2, 33.2], [130.3, 33.3], [130.3, 33.2]]] } };
    expect(featureIntersectsBbox(feature, BBOX)).toBe(false);
  });
});

describe('convertFeatureToZones', () => {
  it('converts a Polygon feature with rank >= 3 to a single danger zone, flipping [lng,lat] to [lat,lng]', () => {
    const feature = {
      properties: { A31a_201: '9999990001', A31a_202: 'テスト川', A31a_205: 3 },
      geometry: { type: 'Polygon', coordinates: [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.31], [130.5, 33.3]]] },
    };
    const zones = convertFeatureToZones(feature, 0);
    expect(zones).toHaveLength(1);
    expect(zones[0]).toEqual({
      id: 'flood-9999990001-0-0',
      name: 'テスト川(浸水想定区域)',
      level: 'danger',
      shape: { type: 'polygon', points: [[33.3, 130.5], [33.3, 130.51], [33.31, 130.51], [33.31, 130.5], [33.3, 130.5]] },
    });
  });

  it('converts a Polygon feature with rank < 3 to a caution zone', () => {
    const feature = {
      properties: { A31a_201: '9999990001', A31a_202: 'テスト川', A31a_205: 2 },
      geometry: { type: 'Polygon', coordinates: [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.3]]] },
    };
    expect(convertFeatureToZones(feature, 0)[0].level).toBe('caution');
  });

  it('produces one zone per polygon for a MultiPolygon feature, using each polygon\'s index as ringIndex in the id', () => {
    const feature = {
      properties: { A31a_201: '9999990002', A31a_202: 'テスト川2', A31a_205: 4 },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[130.5, 33.3], [130.51, 33.3], [130.51, 33.31], [130.5, 33.3]]],
          [[[130.6, 33.4], [130.61, 33.4], [130.61, 33.41], [130.6, 33.4]]],
        ],
      },
    };
    const zones = convertFeatureToZones(feature, 5);
    expect(zones).toHaveLength(2);
    expect(zones[0].id).toBe('flood-9999990002-5-0');
    expect(zones[1].id).toBe('flood-9999990002-5-1');
  });

  it('discards a polygon\'s holes (every ring after the first)', () => {
    const feature = {
      properties: { A31a_201: '9999990003', A31a_202: 'テスト川3', A31a_205: 1 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[130.5, 33.3], [130.6, 33.3], [130.6, 33.4], [130.5, 33.3]], // outer
          [[130.52, 33.31], [130.54, 33.31], [130.54, 33.33], [130.52, 33.31]], // hole
        ],
      },
    };
    const zones = convertFeatureToZones(feature, 0);
    expect(zones).toHaveLength(1);
    expect(zones[0].shape.points).toHaveLength(4); // outer ring's 4 points only
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run scripts/build_flood_zones.test.js`
Expected: FAIL — `build_flood_zones.js` does not exist yet.

- [ ] **Step 3: Implement `isWithinBbox(lat, lng, bbox)`, `featureIntersectsBbox(feature, bbox)`, `convertFeatureToZones(feature, featureIndex)` in `scripts/build_flood_zones.js`**

`isWithinBbox`: inclusive range check (`lat >= bbox.minLat && lat <= bbox.maxLat && lng >= bbox.minLng && lng <= bbox.maxLng`).

`featureIntersectsBbox`: normalize `feature.geometry.coordinates` to an array of polygons (wrap in an extra array when `geometry.type !== 'MultiPolygon'`), then return true if any `[lng, lat]` vertex in any ring of any polygon satisfies `isWithinBbox`.

`convertFeatureToZones`: same normalization to an array of polygons; for each polygon at index `ringIndex`, take only `rings[0]` (discard holes), map each `[lng, lat]` to `[lat, lng]`, and build one zone object per polygon using `feature.properties.A31a_201`/`A31a_202`/`A31a_205` and the `id`/`name`/`level` rules from the Global Constraints section and the test's exact expected id format (`` `flood-${A31a_201}-${featureIndex}-${ringIndex}` ``).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run scripts/build_flood_zones.test.js`
Expected: PASS — all 9 tests green.

- [ ] **Step 5: Run the full test suite to confirm nothing else broke**

```bash
npm test
```

Expected: all prior tests (25) plus these 9 = 34 passing.

- [ ] **Step 6: Commit**

```bash
git add scripts/build_flood_zones.js scripts/build_flood_zones.test.js
git commit -m "$(cat <<'EOF'
Add GeoJSON-to-hazard-zone conversion logic for flood data

isWithinBbox/featureIntersectsBbox/convertFeatureToZones are pure
functions converting raw 国土数値情報 洪水浸水想定区域 GeoJSON features
into this app's existing {id, name, level, shape} zone format: rank>=3
becomes 'danger', holes are discarded, MultiPolygon features expand to
one zone per polygon, and ids are prefixed 'flood-' to stay distinct
from hazardZones.js's 'zone-' ids.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Generate `public/floodZones.json`

**Files:**
- Modify: `scripts/build_flood_zones.js` (add CLI entry point)
- Create (generated, not hand-written): `public/floodZones.json`

**Interfaces:**
- Consumes: `isWithinBbox`, `featureIntersectsBbox`, `convertFeatureToZones` from Task 1 (same file, invoked via this file's own CLI block — this task does not import them from elsewhere).
- Produces: `public/floodZones.json`, an array of `{id, name, level, shape}` zones. Task 3's `HazardMapView.jsx` fetches this file directly.

- [ ] **Step 1: Add the CLI entry point to `scripts/build_flood_zones.js`**

Guard it the same way the prior project's `build_road_graph.js` did (only runs when the file is executed directly, not when its functions are imported by the test file):

```javascript
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const KURUME_BBOX = { minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 };
  const RAW_DIRS = [
    'A31a-25_40_10_GEOJSON/20_想定最大規模',
    'A31a-25_40_20_GEOJSON/20_想定最大規模',
  ];

  const zones = [];
  for (const dir of RAW_DIRS) {
    for (const filename of fs.readdirSync(dir)) {
      if (!filename.endsWith('.geojson')) continue;
      const data = JSON.parse(fs.readFileSync(path.join(dir, filename), 'utf8'));
      data.features.forEach((feature, featureIndex) => {
        if (featureIntersectsBbox(feature, KURUME_BBOX)) {
          zones.push(...convertFeatureToZones(feature, featureIndex));
        }
      });
    }
  }

  fs.writeFileSync('public/floodZones.json', JSON.stringify(zones));
  console.log(`Wrote ${zones.length} flood zones to public/floodZones.json`);
}
```

Add the needed imports (`fs`, `path`, `fileURLToPath` from `url`) to the top of the file alongside the existing ones.

- [ ] **Step 2: Create the output directory and run the script**

```bash
mkdir -p public
node scripts/build_flood_zones.js
```

Expected: prints `Wrote N flood zones to public/floodZones.json` with N in the tens of thousands (per the spec's investigation, approximately 99,122 — accept anything in the same order of magnitude; if N is 0 or under 100, something is wrong with the bbox or file paths — report DONE_WITH_CONCERNS rather than silently proceeding).

- [ ] **Step 3: Spot-check the output**

```bash
node -e "
const d = JSON.parse(require('fs').readFileSync('public/floodZones.json', 'utf8'));
console.log('count:', d.length);
console.log('sample:', JSON.stringify(d[0]));
console.log('any id collides with zone- prefix:', d.some(z => z.id.startsWith('zone-')));
console.log('all levels valid:', d.every(z => z.level === 'danger' || z.level === 'caution'));
"
```

Expected: `count` matches Step 2's printed number; `sample` has exactly the fields `id` (string starting with `flood-`), `name` (string), `level` (`'danger'` or `'caution'`), `shape` (`{type:'polygon', points:[[lat,lng],...]}`); the id-collision check prints `false`; the levels check prints `true`.

- [ ] **Step 4: Run the full test suite to confirm nothing broke**

```bash
npm test
```

Expected: still 34/34 passing (this task adds no new tests — the CLI block is untested by convention, per Global Constraints).

- [ ] **Step 5: Commit**

```bash
git add scripts/build_flood_zones.js public/floodZones.json
git commit -m "$(cat <<'EOF'
Generate public/floodZones.json from the downloaded flood-hazard data

Runs build_flood_zones.js's CLI entry against the two raw GeoJSON
folders (福岡県, 想定最大規模), filtered to Kurume city's bounding box.
Committed as a static public/ asset (not imported as a JS module) so
HazardMapView.jsx can fetch it at runtime without bloating the JS
bundle.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Fetch and merge flood zones in `HazardMapView.jsx`

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx`

**Interfaces:**
- Consumes: `public/floodZones.json` from Task 2, fetched via `fetch('/floodZones.json')` (served by Vite from `public/` at the site root in both dev and production builds).
- Produces: no new exports — this is the final integration point.

- [ ] **Step 1: Add flood-zone fetch state and merge it into the zones used for assessment and rendering**

In `HazardMapView.jsx`, inside `HazardMapView`, add state for the fetched flood zones and their load status, and a `useEffect` that fetches `/floodZones.json` once on mount:

```javascript
const [floodZones, setFloodZones] = useState([]);
const [floodZonesStatus, setFloodZonesStatus] = useState('loading'); // 'loading' | 'done' | 'error'

useEffect(() => {
  fetch('/floodZones.json')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      setFloodZones(data);
      setFloodZonesStatus('done');
    })
    .catch(() => setFloodZonesStatus('error'));
}, []);

const allZones = useMemo(() => [...hazardZones, ...floodZones], [floodZones]);
```

Add `useState` and `useMemo` to the existing `react` import if not already present (the file currently imports `useEffect, useRef, useState` — add `useMemo`).

Replace every use of `hazardZones` for danger assessment and map rendering (the `assessDangerAtPoint(...)` call and the `hazardZones.map(zone => ...)` rendering loop) with `allZones`.

- [ ] **Step 2: Show a non-blocking notice when the flood-zone fetch fails**

Add a banner for the error case, alongside the existing geolocation-status banners (it must not replace or block them — both can be visible at once):

```jsx
{floodZonesStatus === 'error' && (
  <div style={styles.banner}>実際の浸水想定区域データの読込に失敗しました（テストデータのみ表示中）</div>
)}
```

- [ ] **Step 3: Run the full test suite and the build**

```bash
npm test
npm run build
```

Expected: 34/34 tests passing (this task adds no new automated tests, per the spec's manual-verification policy for fetch/DOM-dependent code in this component). Build succeeds with no errors.

- [ ] **Step 4: Manual browser verification**

```bash
npm run dev
```

Open the printed URL. Expected, in order:

1. The map loads immediately; the header badge and geolocation banners behave as before (unaffected by this change).
2. Within a few seconds, a large number of small reddish/orange rectangles (flood zones) appear across the map, concentrated along the rivers near Kurume (巨瀬川, 山ノ井川, 広川, etc. — visibly denser than the three original test zones).
3. Open DevTools → Network, reload, and block or fail the request to `/floodZones.json` (e.g., via DevTools' request blocking) — expected: the "実際の浸水想定区域データの読込に失敗しました" banner appears, the three original test zones and the geolocation flow still work normally, and the browser console shows no uncaught errors.
4. Open the browser devtools console on a normal (unblocked) load: no errors.

If any step doesn't match, fix it in this task's file and re-run Steps 3-4.

- [ ] **Step 5: Commit**

```bash
git add src/features/hazard-map/HazardMapView.jsx
git commit -m "$(cat <<'EOF'
Fetch and merge real flood-zone data into the map view

HazardMapView now fetches public/floodZones.json at runtime (not
bundled) and merges it with the existing hazardZones test data for
both danger assessment and map rendering. A fetch/parse failure falls
back to the test data alone with a non-blocking banner, rather than
breaking the app.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
