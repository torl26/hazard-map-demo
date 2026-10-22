# 避難所ルーティング機能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 現在地から、浸水想定区域で通行不能になった道路を避けて、最寄りの到達可能な避難所までの実際の道路に沿ったルートを計算・表示する。

**Architecture:** OSM道路網データと国土地理院の避難所データをそれぞれ一回限りのスクリプトで静的JSON（`public/roadGraph.json`・`public/shelters.json`）に変換し、既存の`public/floodZones.json`と同じ「実行時fetch」パターンで読み込む。経路計算は浸水区間を除外した上でのダイクストラ法を行う純粋関数（`routing.js`）として実装し、`HazardMapView.jsx`から呼び出して地図上にルートと避難所ピンを表示する。

**Tech Stack:** Node.js（スクリプト、ESM）、Vitest（純粋関数テスト）、React + react-leaflet（UI）

**Spec:** docs/superpowers/specs/2026-10-22-evacuation-route-design.md

## Global Constraints

- bounding boxは既存の`scripts/build_flood_zones.js`の`KURUME_BBOX`と同じ値を各スクリプトで複製する: `{minLat:33.2239595, minLng:130.3852054, maxLat:33.3683778, maxLng:130.7318683}`
- 避難所データの取得先タイルは国土地理院`https://cyberjapandata.gsi.go.jp/xyz/sih/10/883/411.geojson`（ズームレベル10固定）
- 対象とする道路種別（OSMの`highway`タグ値）: `['motorway','trunk','primary','secondary','tertiary','unclassified','residential','living_street','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link']`
- ノードid・避難所idは文字列型に統一する（道路網ノードはOSMノードidを`String(...)`化したもの、避難所は`shelter-${index}`）
- 道路の1区間につき`{from,to,distanceM}`と`{from:to,to:from,distanceM:同じ値}`の両方向エントリを出力する（一方通行は考慮しない）
- `public/roadGraph.json`・`public/shelters.json`は`public/floodZones.json`と同様、`fetch()`で読み込む静的アセットとしてコミットする（`import`しない）
- OSM本家API（`https://api.openstreetmap.org/api/0.6/map`）へのリクエストには明示的なUser-Agentヘッダー`'hazard-map-demo-script/1.0 (educational project)'`を付与する（Node標準`fetch`はデフォルトでUser-Agentを送らずAPI側に429として扱われることがあるため）
- OSM本家APIが509（クォータ超過）を返した場合は指数バックオフで再試行する: 初回待機2000ms、以降倍々、最大5回
- OSM本家APIへの1リクエストあたりのbbox辺の長さは0.02度以下に収まるよう再帰的に4分割する（`MAX_BBOX_SPAN_DEG = 0.02`）
- 取得済みタイル・生データはディスクキャッシュする（`scripts/.cache/`配下）。このディレクトリは`.gitignore`に追加し、コミットしない
- CLIスクリプトのネットワーク取得・ファイルI/O部分はテスト対象外とする（既存の`build_flood_zones.js`の方針を踏襲）。純粋な変換・判定ロジックのみユニットテストする

## Review Focus

- 到達可能な避難所が1件も無い場合（全経路が浸水区間で塞がれている）に、沈黙せず明示的に「見つかりませんでした」を返す/表示すること
- 現在地（GPS）がまだ取得できていない状態でルート計算を試みて例外を投げないこと
- `public/roadGraph.json`・`public/shelters.json`のいずれかの取得に失敗しても、地図・現在地・浸水エリア表示自体はクラッシュせず従来通り動作し続けること
- 避難所データが0件（`shelters.json`が空配列）の場合に`findSafeRoute`が例外を投げず`null`相当の結果を返すこと
- 道路網データに同じ座標・同じOSMノードidの重複（複数タイルの境界で同じノードが2回取得される）があっても、グラフのノード・エッジが重複登録されないこと

---

## Task 1: 道路網データのOSM取得（fetch_roads.js）

**Files:**
- Create: `scripts/fetch_roads.js`
- Test: `scripts/fetch_roads.test.js`

**Interfaces:**
- Consumes: なし（最初のタスク）
- Produces: `scripts/.cache/raw-roads.json` というファイル、形式
  `{ nodes: [{ id: string, lat: number, lng: number }], ways: [{ id: string, nodeRefs: string[], highway: string }] }`
  （Task 2が読み込む）。純粋関数`splitBboxIntoQuadrants`・`isBboxWithinSizeLimit`・`parseOsmXml`・`mergeOsmTiles`をexportする（このタスクのテスト専用、他タスクからは呼ばれない）

- [ ] **Step 1: 失敗するテストを書く — `splitBboxIntoQuadrants`**

```js
import { describe, it, expect } from 'vitest';
import { splitBboxIntoQuadrants } from './fetch_roads.js';

describe('splitBboxIntoQuadrants', () => {
  it('splits a bbox into 4 non-overlapping quadrants covering the original area', () => {
    const bbox = { minLat: 0, minLng: 0, maxLat: 2, maxLng: 2 };
    const quadrants = splitBboxIntoQuadrants(bbox);
    expect(quadrants).toHaveLength(4);
    expect(quadrants).toContainEqual({ minLat: 0, minLng: 0, maxLat: 1, maxLng: 1 });
    expect(quadrants).toContainEqual({ minLat: 1, minLng: 1, maxLat: 2, maxLng: 2 });
  });
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `npx vitest run scripts/fetch_roads.test.js`
Expected: FAIL（`splitBboxIntoQuadrants`が存在しない）

- [ ] **Step 3: `splitBboxIntoQuadrants(bbox: {minLat,minLng,maxLat,maxLng}) -> Array<{minLat,minLng,maxLat,maxLng}>`（4要素）を`scripts/fetch_roads.js`に実装する**

bboxの中心緯度・中心経度で4分割する（左下・右下・左上・右上の4象限）。

- [ ] **Step 4: テストを実行し成功を確認する**

Run: `npx vitest run scripts/fetch_roads.test.js`
Expected: PASS

- [ ] **Step 5: 失敗するテストを書く — `isBboxWithinSizeLimit`**

```js
describe('isBboxWithinSizeLimit', () => {
  it('returns true when both spans are within the limit', () => {
    expect(isBboxWithinSizeLimit({ minLat: 0, minLng: 0, maxLat: 0.01, maxLng: 0.01 }, 0.02)).toBe(true);
  });
  it('returns false when either span exceeds the limit', () => {
    expect(isBboxWithinSizeLimit({ minLat: 0, minLng: 0, maxLat: 0.03, maxLng: 0.01 }, 0.02)).toBe(false);
  });
});
```

- [ ] **Step 6: テストが失敗することを確認し、`isBboxWithinSizeLimit(bbox, maxSpanDeg: number) -> boolean`を実装、テストが通ることを確認する**

Run: `npx vitest run scripts/fetch_roads.test.js` → FAIL → 実装 → PASS

- [ ] **Step 7: 失敗するテストを書く — `parseOsmXml`**

```js
describe('parseOsmXml', () => {
  it('extracts nodes and highway ways, skipping non-highway ways', () => {
    const xml = `<osm>
      <node id="1" lat="33.30" lon="130.50"/>
      <node id="2" lat="33.31" lon="130.51"/>
      <node id="3" lat="33.32" lon="130.52"/>
      <way id="10"><nd ref="1"/><nd ref="2"/><tag k="highway" v="residential"/></way>
      <way id="11"><nd ref="2"/><nd ref="3"/><tag k="building" v="yes"/></way>
    </osm>`;
    const result = parseOsmXml(xml);
    expect(result.nodes).toEqual([
      { id: '1', lat: 33.30, lng: 130.50 },
      { id: '2', lat: 33.31, lng: 130.51 },
      { id: '3', lat: 33.32, lng: 130.52 },
    ]);
    expect(result.ways).toEqual([
      { id: '10', nodeRefs: ['1', '2'], highway: 'residential' },
    ]);
  });
});
```

- [ ] **Step 8: テストが失敗することを確認する**

Run: `npx vitest run scripts/fetch_roads.test.js`
Expected: FAIL

- [ ] **Step 9: `parseOsmXml(xmlText: string) -> { nodes: {id,lat,lng}[], ways: {id,nodeRefs,highway}[] }`を実装する**

正規表現で`<node id=".." lat=".." lon=".."/>`と`<way id="..">...</way>`を抽出する。`<way>`内の`<nd ref=".."/>`から`nodeRefs`を、`<tag k="highway" v="..">`から`highway`値を読み取る。Global Constraintsの道路種別リストに含まれる`highway`値を持つwayのみ結果に含める。

- [ ] **Step 10: テストを実行し成功を確認する**

Run: `npx vitest run scripts/fetch_roads.test.js`
Expected: PASS

- [ ] **Step 11: 失敗するテストを書く — `mergeOsmTiles`**

```js
describe('mergeOsmTiles', () => {
  it('deduplicates nodes and ways by id across multiple tile results', () => {
    const tileA = { nodes: [{ id: '1', lat: 1, lng: 1 }], ways: [{ id: '10', nodeRefs: ['1', '2'], highway: 'residential' }] };
    const tileB = { nodes: [{ id: '1', lat: 1, lng: 1 }, { id: '2', lat: 2, lng: 2 }], ways: [{ id: '10', nodeRefs: ['1', '2'], highway: 'residential' }] };
    const merged = mergeOsmTiles([tileA, tileB]);
    expect(merged.nodes).toHaveLength(2);
    expect(merged.ways).toHaveLength(1);
  });
});
```

- [ ] **Step 12: テストが失敗することを確認し、`mergeOsmTiles(tiles: {nodes,ways}[]) -> {nodes,ways}`をid基準の重複排除として実装、テストが通ることを確認する**

Run: `npx vitest run scripts/fetch_roads.test.js` → FAIL → 実装 → PASS

- [ ] **Step 13: CLI部分を実装する**

`import.meta.url`がエントリポイントと一致する場合に実行する（`build_flood_zones.js`と同じガード方式）。`KURUME_BBOX`から開始し、`isBboxWithinSizeLimit`がfalseなら`splitBboxIntoQuadrants`で4分割して再帰する。葉のbboxごとに、`scripts/.cache/osm-tiles/<minLat>_<minLng>_<maxLat>_<maxLng>.xml`にキャッシュがあれば読み込み、無ければ`https://api.openstreetmap.org/api/0.6/map?bbox=<minLng>,<minLat>,<maxLng>,<maxLat>`にUser-Agentヘッダー付きで`fetch`し、成功したらキャッシュに書き込む。509が返った場合は指数バックオフ（初回2000ms、倍々、最大5回）で再試行する。全葉タイルを`parseOsmXml`した結果を`mergeOsmTiles`でまとめ、`scripts/.cache/raw-roads.json`に書き出す。

- [ ] **Step 14: `.gitignore`に`scripts/.cache/`を追加する**

- [ ] **Step 15: コミット**

```bash
git add scripts/fetch_roads.js scripts/fetch_roads.test.js .gitignore
git commit -m "Add OSM road-network fetch script with recursive bbox tiling"
```

---

## Task 2: 道路網グラフ生成（build_road_graph.js）

**Files:**
- Create: `scripts/build_road_graph.js`
- Test: `scripts/build_road_graph.test.js`

**Interfaces:**
- Consumes: `scripts/.cache/raw-roads.json`（Task 1の出力、形式は上記参照）
- Produces: `public/roadGraph.json`、形式`{ nodes: [{id:string,lat:number,lng:number}], edges: [{from:string,to:string,distanceM:number}] }`（Task 4のテスト・Task 5が利用）

- [ ] **Step 1: 失敗するテストを書く — `buildRoadGraph`（交差点の抽出とエッジの距離計算）**

```js
import { describe, it, expect } from 'vitest';
import { buildRoadGraph } from './build_road_graph.js';

describe('buildRoadGraph', () => {
  it('keeps way endpoints and shared nodes as graph nodes, and emits bidirectional edges with summed distances', () => {
    // way A: 1-2-3 (2 is also used by way B -> intersection)
    // way B: 2-4
    const osmData = {
      nodes: [
        { id: '1', lat: 33.30, lng: 130.50 },
        { id: '2', lat: 33.301, lng: 130.50 },
        { id: '3', lat: 33.302, lng: 130.50 },
        { id: '4', lat: 33.301, lng: 130.501 },
      ],
      ways: [
        { id: '10', nodeRefs: ['1', '2', '3'], highway: 'residential' },
        { id: '11', nodeRefs: ['2', '4'], highway: 'residential' },
      ],
    };
    const graph = buildRoadGraph(osmData);
    const nodeIds = graph.nodes.map(n => n.id).sort();
    expect(nodeIds).toEqual(['1', '2', '3', '4']);

    const edge12 = graph.edges.find(e => e.from === '1' && e.to === '2');
    const edge21 = graph.edges.find(e => e.from === '2' && e.to === '1');
    expect(edge12.distanceM).toBeCloseTo(edge21.distanceM, 5);
    expect(edge12.distanceM).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `npx vitest run scripts/build_road_graph.test.js`
Expected: FAIL（`buildRoadGraph`が存在しない）

- [ ] **Step 3: `haversineDistanceM(lat1,lng1,lat2,lng2) -> number`を`scripts/build_road_graph.js`に実装する**

`src/features/hazard-map/dangerAssessment.js`内の非公開の同名ロジックと同じ公式（地球半径6371000m）を複製する。

- [ ] **Step 4: `buildRoadGraph(osmData: {nodes,ways}) -> {nodes,edges}`を実装する**

各wayの`nodeRefs`を順に走査し、他のwayとも共有されているノードまたはway内の端点（最初・最後）を「交差点ノード」として残す。交差点ノード同士の間にある中間ノードは、`haversineDistanceM`で算出した各区間距離の合計を1本のエッジの`distanceM`とすることで除去する（可視化用ではなく経路距離計算用のため、中間点の座標情報は捨ててよい）。各交差点間の区間ごとに`{from,to,distanceM}`と逆向きの`{from:to,to:from,distanceM}`の両方を出力する。

- [ ] **Step 5: テストを実行し成功を確認する**

Run: `npx vitest run scripts/build_road_graph.test.js`
Expected: PASS

- [ ] **Step 6: CLI部分を実装する**

`build_flood_zones.js`と同じエントリポイントガードを使う。`scripts/.cache/raw-roads.json`を読み込み、`buildRoadGraph`に通し、結果を`JSON.stringify`して`public/roadGraph.json`に書き出す。ノード数・エッジ数を`console.log`する。

- [ ] **Step 7: `node scripts/fetch_roads.js`を実行し、`scripts/.cache/raw-roads.json`が生成されることを確認する**

Run: `node scripts/fetch_roads.js`
Expected: 正常終了し、キャッシュファイルが作成される（実行に数分かかる可能性がある。509が出ても自動リトライされる）

- [ ] **Step 8: `node scripts/build_road_graph.js`を実行し、`public/roadGraph.json`が生成されることを確認する**

Run: `node scripts/build_road_graph.js`
Expected: 正常終了し、ノード数・エッジ数がログに出力される

- [ ] **Step 9: コミット**

```bash
git add scripts/build_road_graph.js scripts/build_road_graph.test.js public/roadGraph.json
git commit -m "Generate public/roadGraph.json from fetched OSM road data"
```

---

## Task 3: 避難所データの取得・変換（fetch_shelters.js / build_shelters.js）

**Files:**
- Create: `scripts/fetch_shelters.js`
- Create: `scripts/build_shelters.js`
- Test: `scripts/build_shelters.test.js`

**Interfaces:**
- Consumes: `isWithinBbox`（`scripts/build_flood_zones.js`からimport、既存のexport関数）
- Produces: `scripts/.cache/raw-shelters.json`（Task 3内部でのみ使用、GSIの生GeoJSON）、`public/shelters.json`、形式`[{id:string,name:string,lat:number,lng:number}]`（Task 5が利用）

- [ ] **Step 1: `scripts/fetch_shelters.js`を実装する（テスト対象外: ネットワーク取得のみのCLI）**

`https://cyberjapandata.gsi.go.jp/xyz/sih/10/883/411.geojson`を`fetch`し、レスポンスのJSONをそのまま`scripts/.cache/raw-shelters.json`に書き出す。

- [ ] **Step 2: 失敗するテストを書く — `convertFeatureToShelter`**

```js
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
```

- [ ] **Step 3: テストが失敗することを確認する**

Run: `npx vitest run scripts/build_shelters.test.js`
Expected: FAIL（`convertFeatureToShelter`が存在しない）

- [ ] **Step 4: `convertFeatureToShelter(feature, index: number) -> {id,name,lat,lng} | null`を`scripts/build_shelters.js`に実装する**

- [ ] **Step 5: テストを実行し成功を確認する**

Run: `npx vitest run scripts/build_shelters.test.js`
Expected: PASS

- [ ] **Step 6: CLI部分を実装する**

`build_flood_zones.js`と同じエントリポイントガードを使う。`isWithinBbox`を`./build_flood_zones.js`からimportする。`scripts/.cache/raw-shelters.json`を読み込み、`features`の各要素について座標`[lng,lat]`を`isWithinBbox(lat,lng,KURUME_BBOX)`で判定し、該当するもののみ`convertFeatureToShelter`に通し、`null`を除外した配列を`public/shelters.json`に書き出す。

- [ ] **Step 7: `node scripts/fetch_shelters.js`を実行し、`scripts/.cache/raw-shelters.json`が生成されることを確認する**

Run: `node scripts/fetch_shelters.js`
Expected: 正常終了

- [ ] **Step 8: `node scripts/build_shelters.js`を実行し、`public/shelters.json`が生成されることを確認する**

Run: `node scripts/build_shelters.js`
Expected: 正常終了。生成件数をログに出す

- [ ] **Step 9: コミット**

```bash
git add scripts/fetch_shelters.js scripts/build_shelters.js scripts/build_shelters.test.js public/shelters.json
git commit -m "Fetch and convert GSI shelter data into public/shelters.json"
```

---

## Task 4: 経路探索ロジック（routing.js）

**Files:**
- Create: `src/features/hazard-map/routing.js`
- Test: `src/features/hazard-map/routing.test.js`

**Interfaces:**
- Consumes: `assessDangerAtPoint(lat, lng, zones) -> {level, matchedZone}`（`./dangerAssessment.js`から既存のexport）。`graph: {nodes:[{id,lat,lng}], edges:[{from,to,distanceM}]}`・`shelters: [{id,name,lat,lng}]`はTask 2・Task 3が定めた形式
- Produces: `findNearestNode(lat,lng,nodes) -> {id,lat,lng}`、`isEdgeBlocked(nodeA,nodeB,dangerZones) -> boolean`、`findSafeRoute(graph,startLat,startLng,shelters,dangerZones) -> {route:{lat,lng}[]|null, shelter:{id,name,lat,lng}|null, distanceM:number|null}`（Task 5が利用）

- [ ] **Step 1: 失敗するテストを書く — `findNearestNode`**

```js
import { describe, it, expect } from 'vitest';
import { findNearestNode, isEdgeBlocked, findSafeRoute } from './routing.js';

describe('findNearestNode', () => {
  it('returns the closest node by straight-line distance', () => {
    const nodes = [
      { id: 'a', lat: 33.30, lng: 130.50 },
      { id: 'b', lat: 33.40, lng: 130.60 },
    ];
    expect(findNearestNode(33.301, 130.501, nodes).id).toBe('a');
  });
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: FAIL

- [ ] **Step 3: `findNearestNode(lat,lng,nodes) -> node`を実装する**

直線距離（Haversine。`dangerAssessment.js`の同名ロジックを複製する）で最も近いノードを返す。

- [ ] **Step 4: テストを実行し成功を確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: PASS

- [ ] **Step 5: 失敗するテストを書く — `isEdgeBlocked`**

```js
describe('isEdgeBlocked', () => {
  const dangerZone = { id: 'z1', name: 'z', level: 'danger', shape: { type: 'circle', center: [33.30, 130.50], radiusM: 50 } };

  it('returns true when either endpoint is inside a danger zone', () => {
    const a = { id: 'a', lat: 33.30, lng: 130.50 };
    const b = { id: 'b', lat: 33.40, lng: 130.60 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(true);
  });

  it('returns true when only the midpoint is inside a danger zone', () => {
    const a = { id: 'a', lat: 33.2995, lng: 130.4995 };
    const b = { id: 'b', lat: 33.3005, lng: 130.5005 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(true);
  });

  it('returns false when neither endpoint nor midpoint is inside any danger zone', () => {
    const a = { id: 'a', lat: 33.50, lng: 130.70 };
    const b = { id: 'b', lat: 33.51, lng: 130.71 };
    expect(isEdgeBlocked(a, b, [dangerZone])).toBe(false);
  });

  it('returns false when there are no danger zones', () => {
    const a = { id: 'a', lat: 33.30, lng: 130.50 };
    const b = { id: 'b', lat: 33.40, lng: 130.60 };
    expect(isEdgeBlocked(a, b, [])).toBe(false);
  });
});
```

- [ ] **Step 6: テストが失敗することを確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: FAIL

- [ ] **Step 7: `isEdgeBlocked(nodeA,nodeB,dangerZones) -> boolean`を実装する**

`nodeA`・`nodeB`・その中点`{lat:(nodeA.lat+nodeB.lat)/2, lng:(nodeA.lng+nodeB.lng)/2}`の3点それぞれに対して`assessDangerAtPoint(lat,lng,dangerZones).level === 'danger'`を判定し、いずれか1つでも真なら`true`を返す。

- [ ] **Step 8: テストを実行し成功を確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: PASS

- [ ] **Step 9: 失敗するテストを書く — `findSafeRoute`（直接到達・迂回・到達不能・複数避難所から最短選択）**

```js
describe('findSafeRoute', () => {
  // 一直線のグラフ: n1 - n2 - n3 - n4 (各区間 約1km)
  const nodes = [
    { id: 'n1', lat: 33.300, lng: 130.500 },
    { id: 'n2', lat: 33.309, lng: 130.500 },
    { id: 'n3', lat: 33.318, lng: 130.500 },
    { id: 'n4', lat: 33.327, lng: 130.500 },
  ];
  function edge(from, to) { return { from, to, distanceM: 1000 }; }
  const edges = [edge('n1','n2'), edge('n2','n1'), edge('n2','n3'), edge('n3','n2'), edge('n3','n4'), edge('n4','n3')];
  const graph = { nodes, edges };

  it('finds a direct route to the only shelter when nothing is blocked', () => {
    const shelters = [{ id: 's1', name: 'S1', lat: 33.327, lng: 130.500 }];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, []);
    expect(result.shelter.id).toBe('s1');
    expect(result.route[0]).toEqual({ lat: 33.300, lng: 130.500 });
    expect(result.route[result.route.length - 1]).toEqual({ lat: 33.327, lng: 130.500 });
  });

  it('returns no route when every path to the only shelter is blocked', () => {
    const dangerZone = { id: 'z', name: 'z', level: 'danger', shape: { type: 'circle', center: [33.309, 130.500], radiusM: 50 } };
    const shelters = [{ id: 's1', name: 'S1', lat: 33.327, lng: 130.500 }];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, [dangerZone]);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });

  it('picks the reachable shelter with the shortest road distance among multiple candidates', () => {
    const shelters = [
      { id: 'far', name: 'Far', lat: 33.327, lng: 130.500 },
      { id: 'near', name: 'Near', lat: 33.318, lng: 130.500 },
    ];
    const result = findSafeRoute(graph, 33.300, 130.500, shelters, []);
    expect(result.shelter.id).toBe('near');
  });

  it('returns no route when there are no shelters', () => {
    const result = findSafeRoute(graph, 33.300, 130.500, [], []);
    expect(result.route).toBeNull();
    expect(result.shelter).toBeNull();
  });
});
```

- [ ] **Step 10: テストが失敗することを確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: FAIL

- [ ] **Step 11: `findSafeRoute(graph,startLat,startLng,shelters,dangerZones)`を実装する**

`graph.edges`から`isEdgeBlocked`が真になるものを除いた有向グラフを作る。`findNearestNode`で開始ノードを求め、そこから通常のダイクストラ法で全到達可能ノードへの最短距離・経路を1回計算する。各`shelters`要素を`findNearestNode`で最寄りノードにスナップし、到達可能だったもの（ダイクストラ結果に含まれる）の中で距離が最小のものを選ぶ。候補が無ければ`{route:null, shelter:null, distanceM:null}`を返す。見つかった場合は、開始ノードから選ばれた避難所の最寄りノードまでの経路上の各ノード座標を`{lat,lng}`の配列にして`route`に入れる。

- [ ] **Step 12: テストを実行し成功を確認する**

Run: `npx vitest run src/features/hazard-map/routing.test.js`
Expected: PASS

- [ ] **Step 13: コミット**

```bash
git add src/features/hazard-map/routing.js src/features/hazard-map/routing.test.js
git commit -m "Add flood-aware safe-route pathfinding (findNearestNode/isEdgeBlocked/findSafeRoute)"
```

---

## Task 5: 地図UIへの統合（HazardMapView.jsx）

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `public/roadGraph.json`（fetch）、`public/shelters.json`（fetch）、`findSafeRoute`（`./routing.js`、Task 4）、既存の`allZones`（浸水区域+固定テストゾーン、既存コード）
- Produces: なし（末端のUIタスク）

- [ ] **Step 1: `roadGraph`・`shelters`のfetch用stateを追加する**

`floodZones`と同じパターンで、`roadGraph`（初期値`{nodes:[],edges:[]}`）・`roadGraphStatus`、`shelters`（初期値`[]`）・`sheltersStatus`を`useState`で追加し、それぞれ`useEffect`で`/roadGraph.json`・`/shelters.json`を`fetch`する。失敗時は対応する`Status`を`'error'`にする。

- [ ] **Step 2: ルート計算を`useMemo`で行う**

```js
const safeRoute = useMemo(() => {
  if (!position || roadGraph.nodes.length === 0 || shelters.length === 0) return null;
  return findSafeRoute(roadGraph, position.lat, position.lng, shelters, allZones);
}, [position, roadGraph, shelters, allZones]);
```

- [ ] **Step 3: 避難所ピンとルートのPolylineを描画する**

`safeRoute?.shelter`があれば`<Marker position={[safeRoute.shelter.lat, safeRoute.shelter.lng]}>`で避難所名を表示する（`Popup`等、既存のreact-leaflet importに追加が必要なら`Marker`の近くに追加）。`safeRoute?.route`があれば`<Polyline positions={safeRoute.route.map(p => [p.lat, p.lng])} />`を描画する（`react-leaflet`から`Polyline`をimportする）。

- [ ] **Step 4: 「見つからない」「読み込み失敗」のバナーを追加する**

`roadGraphStatus === 'error' || sheltersStatus === 'error'`のとき、既存の`banner`スタイルで「避難所ルート機能の読込に失敗しました」を表示する（地図自体は従来通り表示を続ける）。`roadGraphStatus === 'done' && sheltersStatus === 'done' && position && safeRoute && !safeRoute.shelter`のとき「安全に到達できる避難所が見つかりませんでした」を表示する。

- [ ] **Step 5: README.mdを更新する**

`scripts/build_flood_zones.js`の再生成手順の記述に倣い、`scripts/fetch_roads.js` → `scripts/build_road_graph.js`、`scripts/fetch_shelters.js` → `scripts/build_shelters.js`の実行順序と、それぞれが生成する`public/roadGraph.json`・`public/shelters.json`を説明に追加する。避難所ルート機能の概要（最寄りの到達可能な避難所まで、浸水区間を避けた道路沿いのルートを表示する）と、設計書の「リスク・注意点」にある簡易判定（両端点+中点のみのチェック、避難所の対応災害種別が不明なこと）を1〜2文で追記する。

- [ ] **Step 6: `npm test`を実行しすべて成功することを確認する**

Run: `npm test`
Expected: 全テストPASS

- [ ] **Step 7: `npm run build`を実行しビルドが通ることを確認する**

Run: `npm run build`
Expected: ビルド成功

- [ ] **Step 8: ブラウザで手動確認する**

`npm run dev`で起動し、DevToolsのSensorsタブ等で久留米市内の座標をシミュレートし、(a) 避難所ピンとルートの折れ線が表示されること、(b) 現在地を浸水区域（danger）の近くに動かし、到達不能になった場合に「見つかりませんでした」が表示されるか、迂回ルートが選ばれることを確認する

- [ ] **Step 9: コミット**

```bash
git add src/features/hazard-map/HazardMapView.jsx README.md
git commit -m "Show nearest reachable shelter and flood-aware safe route on the map"
```
