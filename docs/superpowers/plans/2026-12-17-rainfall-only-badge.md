# 危険度バッジを浸水区域データから独立させる Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 久留米市内では危険度バッジを浸水区域データから切り離し、実測雨量・JMA警報だけで決めるようにする。久留米市外は従来通り浸水区域データで判定する。地図上の浸水区域ポリゴン表示は全体で廃止する(避難所ルート計算は裏側で浸水区域データを使い続ける)。

**Architecture:** 新規の`isWithinKurumeBbox(lat, lng)`純粋関数(バウンディングボックス近似)で現在地が久留米市内かどうかを判定し、`HazardMapView.jsx`の危険度合成ロジックを「久留米市内なら`escalateLevelForWarnings('unknown', warningState, rainfall1hMm)`のみ、市外なら`assessDangerAtPoint`のみ」の分岐に書き換える。ポリゴン描画コンポーネント(`ZoneOverlays`)とその専用の前処理(表示範囲インデックス構築)は削除するが、`allZones`自体(経路探索・市外判定に必要)は残す。

**Tech Stack:** React, Vite, Vitest(既存構成のまま。新規npm依存なし)

**Spec:** `docs/superpowers/specs/2026-12-17-rainfall-only-badge-design.md`

## Global Constraints

- 久留米市内(`isWithinKurumeBbox`が`true`を返す座標)では、危険度バッジは
  `escalateLevelForWarnings('unknown', warningState, rainfall1hMm ?? 0)`の結果**のみ**で
  決まる。`assessDangerAtPoint`・`floodZones`は久留米市内の判定には一切使わない
- 久留米市外では、危険度バッジは`assessDangerAtPoint(position.lat, position.lng, allZones).level`
  **のみ**で決まる(警報・雨量による引き上げは適用しない。久留米市外対応は今回のv1の
  範囲外のまま)
- 現在地未取得(`position === null`)の場合は、市内/市外の判定ができないため、
  常に`'unknown'`(判定エリア外)
- `KURUME_BBOX = { minLat: 33.15, maxLat: 33.42, minLng: 130.40, maxLng: 130.65 }`
  (各境界は含む=以上・以下)
- 避難所ルート計算(`buildSafeRoutingGraph`)は変更しない。引き続き`allZones`
  (浸水区域データ含む)を使う
- 地図上の浸水区域ポリゴン(`Polygon`・`Circle`要素での描画)は地図全体で表示しない。
  ただし`allZones`データ自体の取得・保持(ルート計算・久留米市外判定に必要)は変更しない
- 新規npm依存を追加しない
- データ取得失敗・初回読み込み中はすべて「判定エリア外」として扱う(読み込み中専用の
  別表示は作らない。ビルダーチェック済みの決定事項)

## Review Focus

- バウンディングボックスの境界ちょうど(`minLat`/`maxLat`/`minLng`/`maxLng`と同じ値)の
  座標が、境界を含む(「以上・以下」)という仕様通りに判定されるか
- 現在地未取得(`position === null`)のとき、久留米市内外どちらの判定ロジックにも
  入らず、常に`unknown`になるか
- 久留米市外の座標で、浸水区域による判定(`assessDangerAtPoint`)が今まで通り
  正しく動く(警報・雨量による引き上げが誤って適用されない)か
- ポリゴン描画を取り除いた後も、現在地マーカー・避難所マーカー・ルート線・
  ズームボタン等、他の地図要素の描画が壊れていないか(未使用になったimportの消し忘れ・
  消しすぎの両方を確認する)
- 情報パネル・ホーム画面の説明文が、「危険/注意の意味が久留米市内と市外で異なる」
  という今回の変更を正しく反映しており、浸水区域の意味だけを久留米市内にも
  当てはまるかのように書いていないか

---

### Task 1: 久留米市内判定の純粋関数(`isWithinKurumeBbox`)

**Files:**
- Modify: `src/features/hazard-map/warningEscalation.js`
- Test: `src/features/hazard-map/warningEscalation.test.js`(既存ファイルに追記)

**Interfaces:**
- Produces:
  - `export const KURUME_BBOX = { minLat: 33.15, maxLat: 33.42, minLng: 130.40, maxLng: 130.65 }`
  - `export function isWithinKurumeBbox(lat: number, lng: number): boolean`

- [ ] **Step 1: Write the failing tests (追記)**

```js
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
```

(`KURUME_BBOX`・`isWithinKurumeBbox`をファイル先頭のimportに追加する)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/hazard-map/warningEscalation.test.js`
Expected: FAIL(`KURUME_BBOX`・`isWithinKurumeBbox`が未定義)

- [ ] **Step 3: Implement in `warningEscalation.js`**

```js
export const KURUME_BBOX = {
  minLat: 33.15,
  maxLat: 33.42,
  minLng: 130.40,
  maxLng: 130.65,
};

// 久留米市の行政境界の正確なデータがないため、緯度経度の範囲によるおおよその近似。
// 誤差があることは許容する(詳細は設計ドキュメント参照)。
export function isWithinKurumeBbox(lat, lng) {
  return (
    lat >= KURUME_BBOX.minLat &&
    lat <= KURUME_BBOX.maxLat &&
    lng >= KURUME_BBOX.minLng &&
    lng <= KURUME_BBOX.maxLng
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/features/hazard-map/warningEscalation.test.js`
Expected: PASS(既存のテスト全件 + 新規5件すべて)

- [ ] **Step 5: Commit**

```bash
git add src/features/hazard-map/warningEscalation.js src/features/hazard-map/warningEscalation.test.js
git commit -m "feat: add isWithinKurumeBbox for area-based danger logic selection"
```

---

### Task 2: 危険度バッジの合成ロジックと情報パネルの文言変更

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx:277-288`(危険度の合成)
- Modify: `src/features/hazard-map/HazardMapView.jsx:12`(import行)
- Modify: `src/features/hazard-map/HazardMapView.jsx:366-393`(情報パネルの説明文)

**Interfaces:**
- Consumes: `isWithinKurumeBbox`, `KURUME_BBOX`(Task 1、`./warningEscalation.js`から)

- [ ] **Step 1: Update imports (line 12)**

現在:
```js
import { KURUME_AREA_CODE, getAreaWarningState, escalateLevelForWarnings } from './warningEscalation.js';
```
これを以下に置き換える:
```js
import { KURUME_AREA_CODE, getAreaWarningState, escalateLevelForWarnings, isWithinKurumeBbox } from './warningEscalation.js';
```

- [ ] **Step 2: Replace the danger composition (lines 277-288)**

現在のコード:
```js
  const baseDanger = position
    ? assessDangerAtPoint(position.lat, position.lng, allZones)
    : { level: 'unknown', matchedZone: null };
  const warningState = getAreaWarningState(warnings, KURUME_AREA_CODE);
  const { rainfall1hMm } = useRainfall();
  const danger = {
    ...baseDanger,
    level: position
      ? escalateLevelForWarnings(baseDanger.level, warningState, rainfall1hMm ?? 0)
      : baseDanger.level,
  };
  const dangerStyle = LEVEL_STYLE[danger.level];
```
これを以下に置き換える:
```js
  const warningState = getAreaWarningState(warnings, KURUME_AREA_CODE);
  const { rainfall1hMm } = useRainfall();
  let dangerLevel = 'unknown';
  if (position) {
    dangerLevel = isWithinKurumeBbox(position.lat, position.lng)
      // 久留米市内: 浸水区域データは使わず、雨量・警報だけで判定する
      ? escalateLevelForWarnings('unknown', warningState, rainfall1hMm ?? 0)
      // 久留米市外: 従来通り浸水区域データだけで判定する
      : assessDangerAtPoint(position.lat, position.lng, allZones).level;
  }
  const danger = { level: dangerLevel };
  const dangerStyle = LEVEL_STYLE[danger.level];
```
(`danger.matchedZone`はこのファイル内の他のどこからも参照されていないため
(確認済み)、削除してよい。`danger`オブジェクト自体を残すか`dangerLevel`を
直接使うかは、以降のコードで`danger.level`が参照されている箇所がどれだけあるかを
確認した上でビルダーが選んでよい)

- [ ] **Step 3: Rewrite the info panel text (lines 366-393)**

現在の説明文(色分けの意味のリスト・末尾の注意書き)は、「危険/注意=想定浸水深による
判定」という前提で書かれている。これは久留米市外にしか当てはまらなくなるため、
書き直す。以下の内容を含めること(正確な文言はビルダーに委ねる):
- 久留米市内では、危険度バッジは浸水区域データを使わず、実測雨量(1時間20mm以上で
  注意、50mm以上で危険)とJMA警報(大雨警報・洪水警報・土砂災害警戒情報)だけで
  決まること
- 久留米市外では、従来通り国土数値情報の洪水浸水想定区域データ(想定浸水深による
  危険/注意の割り当て)で判定すること
- どちらの場合も、雨量・警報データが取得できない、または弱い・出ていないことは
  「安全」を意味しないこと(判定エリア外は「不明」であり「安全」ではない)
- 実際の河川水位とは連携していないこと(既存の注意書きを維持)
- `rainfall1hMm`を使った現在の1時間雨量表示(`{rainfall1hMm != null ? ... : ...}`の
  既存の分岐)は、文言を書き直しつつ残してよい

- [ ] **Step 4: Run the full test suite**

Run: `npx vitest run`
Expected: PASS(既存のテスト全件 + Task 1で追加した分すべて)

- [ ] **Step 5: Manual verification**

Run: `npm run dev`。久留米アメダス周辺の座標と、`KURUME_BBOX`の範囲外に相当する
座標の両方で、バッジが期待通りの判定方法になっているか確認する(ブラウザの開発者
ツールやPlaywright等で、一時的に`position`の値を変えて試してよい)。確認後は
一時的な変更を元に戻す。

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/HazardMapView.jsx
git commit -m "feat: decide danger badge by area — rainfall/warnings in Kurume, flood zones outside"
```

---

### Task 3: 浸水区域ポリゴン表示の廃止

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx`(複数箇所。下記参照)

**Interfaces:**
- Consumes: なし
- Produces: なし(表示のみの削除。`allZones`は変更せず残す)

- [ ] **Step 1: Remove the `ZoneOverlays` component and its call site**

`ZoneOverlays`関数定義全体(`function ZoneOverlays({ zoneGridIndex }) { ... }`、
現在の153〜207行目付近)を削除する。地図内でのその呼び出し
(`<ZoneOverlays zoneGridIndex={zoneGridIndex} />`、現在の426行目付近)も削除する。

- [ ] **Step 2: Remove the now-dead rendering-only precomputation**

`zonesWithBbox`のuseMemo、`zoneGridIndex`のuseMemo(現在の268〜275行目付近、
`ZoneOverlays`にのみ渡されていたもの)を削除する。`allZones`自体のuseMemo
(現在の262行目)は、経路探索(`buildSafeRoutingGraph`)と久留米市外の危険度判定
(`assessDangerAtPoint`)が引き続き必要とするため**残す**。

- [ ] **Step 3: Remove now-dead constants and imports**

`ZONE_PATH_OPTIONS`定数(現在の25〜29行目付近、`ZoneOverlays`内でのみ使われていた)を
削除する。以下のimportを削除する:
- `import { zoneBbox, buildZoneGridIndex, queryZoneGridIndex } from './zoneBbox.js';`
- `import { groupZonesForRendering } from './zoneRenderGroups.js';`

react-leafletからのimport行を、`Circle`・`Polygon`・`useMapEvents`
(いずれも`ZoneOverlays`内でのみ使われていた)を除いた形に書き換える:
```js
import { MapContainer, TileLayer, CircleMarker, Polyline, Popup, useMap } from 'react-leaflet';
```
(`CircleMarker`・`Polyline`・`Popup`・`MapContainer`・`TileLayer`・`useMap`は
他の箇所で引き続き使われているため残す)

- [ ] **Step 4: Run the full test suite**

Run: `npx vitest run`
Expected: PASS(全件。このタスクはロジックを変えないため、既存のテストが
そのまま通ることを確認する)

- [ ] **Step 5: Manual verification**

Run: `npm run dev`。地図を開き、以下を確認する:
- 浸水区域の色付きポリゴン・円が描画されていないこと
- 現在地マーカー、避難所マーカー、ルート線、ズームボタン、「現在地に戻る」ボタンが
  今まで通り正常に表示・動作すること
- ブラウザのコンソールに新規のエラーが出ていないこと(未使用import等の警告が
  出ていた場合は取り除く)

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/HazardMapView.jsx
git commit -m "refactor: remove flood zone polygon rendering from the map"
```

---

### Task 4: ホーム画面の説明文を更新

**Files:**
- Modify: `src/features/hazard-map/HomeScreen.jsx`(色分け説明・注意書き部分)

**Interfaces:**
- Consumes: なし

- [ ] **Step 1: Update the legend/disclaimer text**

現在、`src/features/hazard-map/HomeScreen.jsx`内の色分け説明(`危険`/`注意`の
`desc`フィールド、ファイル先頭付近)と、末尾の注意書き段落(浸水区域データ・
気象庁警報についての説明)は、Task 2で`HazardMapView.jsx`に適用したのと同じ
「危険/注意の意味が久留米市内と市外で異なる」という前提に基づいて書き直す必要が
ある。Task 2のStep 3で列挙した内容(久留米市内は雨量・警報のみで判定、市外は
浸水区域データで判定、データ欠如は安全を意味しない、河川水位とは未連携)を、
このファイルの文言にも反映すること。正確な文言はビルダーに委ねるが、
`HazardMapView.jsx`側の情報パネルと矛盾しない内容にすること。

- [ ] **Step 2: Manual verification**

Run: `npm run dev`。ホーム画面を開き、文言が自然に読め、地図画面の情報パネルの
内容と矛盾していないことを確認する。

- [ ] **Step 3: Commit**

```bash
git add src/features/hazard-map/HomeScreen.jsx
git commit -m "docs: update home screen copy for area-based danger logic"
```
