# 実測雨量による危険度判定の拡張 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 久留米アメダス(観測点ID `82306`)の直近1時間雨量をブラウザから直接取得し、既存の危険度バッジ(浸水区域+JMA警報)にしきい値ベースでさらに反映する。

**Architecture:** 気象庁のアメダス公開JSON(CORS開放済み、サーバーポーラー不要)をポーリングする新規フック`useRainfall.js`を追加し、レスポンスの検証・変換は`rainfallData.js`の純粋関数に切り出す。しきい値判定は既存の`warningEscalation.js`の`escalateLevelForWarnings(level, warningState, rainfall1hMm = 0)`を拡張する形で組み込み、警報と雨量の両方の信号を1回の評価パスで見ることで合成順序に依存しない結果を得る(別関数を順に適用する方式は不採用。詳細はTask 2のRuling参照)。`HazardMapView.jsx`では、この拡張済み関数の呼び出しに雨量の値を渡す。

**Tech Stack:** React, Vite, Vitest(既存プロジェクトの構成をそのまま使用。新規npm依存は追加しない)

**Spec:** `docs/superpowers/specs/2026-12-17-rainfall-amount-danger-design.md`

## Global Constraints

- 雨量による判定は常に「上げる方向」にのみ働く。`danger`は雨量の有無に関わらず`danger`のまま変わらない
- しきい値: 1時間雨量 `20mm`以上で`unknown→caution`、`50mm`以上で`caution→danger`
- v1は久留米アメダス観測点(`82306`)固定。他地点には対応しない
- アメダスデータの取得に失敗しても、浸水区域・警報による既存の判定は変わらず機能する(劣化はしてもクラッシュしない)
- `precipitation1h`のフラグが`0`以外、または値が異常(非数値・負数)な場合は取得失敗と同様に扱い、雨量なし(0mm相当)にフォールバックする
- `latest_time.txt`が返す時刻が現在時刻より30分以上古い場合も取得失敗と同様に扱う
- 新規npm依存を追加しない(既存の`scripts/fetch_roads.js`等と同じ、正規表現・標準fetch APIベースの実装方針を踏襲する)
- 位置情報(`position`)が未取得の場合、雨量による引き上げも適用しない(既存の警報側と同じガード)

## Review Focus

- アメダスJSONの該当観測点キー(`82306`)がレスポンスに存在しない場合に、例外を投げずに「雨量なし」へ安全にフォールバックするか
- `precipitation1h`が`[mm, flag]`以外の形(欠損・`null`・配列でない等)で返ってきた場合に、クラッシュせず「雨量なし」として扱われるか
- `latest_time.txt`の内容が古い(30分以上前)場合に、それを使って`map/{timestamp}.json`を取得しに行かず「雨量なし」として扱われるか
- 警報と雨量の両方が同時に別々の段階を引き上げる場合(例: 警報で`unknown→caution`、雨量で`caution→danger`)に、合成順序に関わらず最終結果が一意に`danger`になるか
- `position`が`null`(現在地未取得)のときに、雨量の値が高くても危険度バッジが`unknown`から動かないか

---

### Task 1: アメダスレスポンスの解析・検証用の純粋関数(`rainfallData.js`)

**Files:**
- Create: `src/features/hazard-map/rainfallData.js`
- Test: `src/features/hazard-map/rainfallData.test.js`

**Interfaces:**
- Produces:
  - `export const KURUME_AMEDAS_STATION_ID = '82306'`
  - `export function toAmedasTimestamp(latestTimeIso: string): string` — `"2026-12-17T12:40:00+09:00"`のようなISO8601文字列を`"20261217124000"`形式に変換する
  - `export function isStale(latestTimeIso: string, nowMs: number, maxAgeMs?: number): boolean` — `maxAgeMs`のデフォルトは`30 * 60 * 1000`
  - `export function extractValidatedRainfall1hMm(mapData: unknown, stationId: string): number | null` — 検証に通れば1時間雨量(mm)、通らなければ`null`

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/hazard-map/rainfallData.test.js`
Expected: FAIL (`rainfallData.js` does not exist yet)

- [ ] **Step 3: Implement `rainfallData.js`**

`toAmedasTimestamp`は`Date`で文字列をパースせず、ISO8601文字列からタイムゾーン部分を除く数字部分(`YYYY-MM-DDTHH:mm:ss`)を正規表現で抜き出し、ハイフン・コロン・`T`を取り除いて連結する(ローカルタイムゾーンの扱いに依存しないため)。`isStale`は`Date.parse(latestTimeIso)`で得たUnix時刻と`nowMs`の差が`maxAgeMs`を超えるかどうかを見る。`extractValidatedRainfall1hMm`は`mapData?.[stationId]?.precipitation1h`を取り出し、`Array.isArray`かつ長さ2、`flag === 0`、`typeof mm === 'number'`かつ`mm >= 0`のすべてを満たす場合のみ`mm`を返し、それ以外は`null`を返す。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/features/hazard-map/rainfallData.test.js`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add src/features/hazard-map/rainfallData.js src/features/hazard-map/rainfallData.test.js
git commit -m "feat: add pure parsing/validation helpers for AMeDAS rainfall data"
```

---

### Task 2: 雨量しきい値によるエスカレーションロジック(`warningEscalation.js`拡張)

> **Ruling(実装中に発覚した設計修正、2026-12-17):** 当初案は`escalateLevelForWarnings(level, warningState)`と
> `escalateLevelForRainfall(level, rainfall1hMm)`を別々の2段階関数として実装し、それを順に適用する
> (`escalateLevelForRainfall(escalateLevelForWarnings(level, warningState), rainfall1hMm)`)ものだった。
> これは**誤り**: 片方の信号(例: 雨量20mm)が`unknown→caution`の段を満たし、もう片方の信号(例: 洪水警報)が
> `caution→danger`の段を満たす場合、2つの独立した関数を順に適用すると、どちらを先に適用するかで最終結果が
> `caution`にも`danger`にもなってしまう(警報→雨量の順だと`caution`止まり、雨量→警報の順だと`danger`まで
> 届く)。「合成順序に依存しない」という設計上の要件(design doc参照)を満たせないため、関数を2つに分けず、
> **既存の`escalateLevelForWarnings`を拡張し、両方の信号を1回のパスで評価する1つの関数にする**(design docが
> ビルダーに委ねていた「既存関数にオプション引数を足す」案を採用)。これにより「順序」という概念自体がなくなり、
> 要件を正しく満たす。

**Files:**
- Modify: `src/features/hazard-map/warningEscalation.js`
- Test: `src/features/hazard-map/warningEscalation.test.js`(既存ファイルに追記)

**Interfaces:**
- Consumes: なし(このタスクは既存ファイルへの追記のみ)
- Produces:
  - `export const RAIN_CAUTION_THRESHOLD_MM = 20`
  - `export const RAIN_DANGER_THRESHOLD_MM = 50`
  - `escalateLevelForWarnings(level, warningState, rainfall1hMm = 0)` — **既存関数のシグネチャを拡張**
    (第3引数`rainfall1hMm`を追加。デフォルト値`0`により、既存の2引数呼び出し・既存テストはすべて
    そのまま動作する)。`escalateLevelForRainfall`という別名の関数は作らない

- [ ] **Step 1: Write the failing tests (追記)**

```js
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
    // この1件が、今回のルーリングで修正した「合成順序」問題そのものを検証するテストケース。
    // heavyRain警報なし・flood警報あり・雨量はcautionしきい値ちょうど(dangerしきい値には届かない)。
    // 単一の評価パス内で、まず雨量がunknown→cautionを満たし、続けて同じパス内でflood警報が
    // caution→dangerを満たすため、最終的にdangerになる(2つの別関数を順に適用するのではなく、
    // 1回の評価で両方の信号を見るため、呼び出し順という概念自体が存在しない)。
    const floodOnly = { heavyRain: false, flood: true, landslide: false };
    expect(escalateLevelForWarnings('unknown', floodOnly, RAIN_CAUTION_THRESHOLD_MM)).toBe('danger');
  });
});
```

(`RAIN_CAUTION_THRESHOLD_MM`・`RAIN_DANGER_THRESHOLD_MM`をファイル先頭のimportに追加する)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/hazard-map/warningEscalation.test.js`
Expected: FAIL(`RAIN_CAUTION_THRESHOLD_MM`等が未定義、または3引数目が無視される)

- [ ] **Step 3: Extend `escalateLevelForWarnings` in `warningEscalation.js`**

既存の`escalateLevelForWarnings(level, warningState)`を次のように書き換える
(ロジックは1回の評価パスのまま、各段の条件に雨量のOR条件を追加するだけ):

```js
export const RAIN_CAUTION_THRESHOLD_MM = 20;
export const RAIN_DANGER_THRESHOLD_MM = 50;

// 警報の有無(ForWarnings)に加えて、実測1時間雨量(rainfall1hMm、デフォルト0=未取得/影響なし)
// も同じ1回の評価パスで見る。関数を分けて順に適用すると、どちらの信号がどちらの段を先に
// 満たすかで最終結果が変わってしまう(合成順序に依存してしまう)ため、あえて1つの関数内で
// 両方の信号をORで評価する。
export function escalateLevelForWarnings(level, warningState, rainfall1hMm = 0) {
  if (level === 'danger') return 'danger';
  let result = level;
  if (result === 'unknown' && (warningState.heavyRain || rainfall1hMm >= RAIN_CAUTION_THRESHOLD_MM)) {
    result = 'caution';
  }
  if (
    result === 'caution' &&
    (warningState.flood || warningState.landslide || rainfall1hMm >= RAIN_DANGER_THRESHOLD_MM)
  ) {
    result = 'danger';
  }
  return result;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/features/hazard-map/warningEscalation.test.js`
Expected: PASS(既存のテスト全件 + 新規7件すべて)

- [ ] **Step 5: Commit**

```bash
git add src/features/hazard-map/warningEscalation.js src/features/hazard-map/warningEscalation.test.js
git commit -m "feat: factor rainfall amount into escalateLevelForWarnings"
```

---

### Task 3: アメダスをポーリングするフック(`useRainfall.js`)

**Files:**
- Create: `src/features/hazard-map/useRainfall.js`

**Interfaces:**
- Consumes: `toAmedasTimestamp`, `isStale`, `extractValidatedRainfall1hMm`, `KURUME_AMEDAS_STATION_ID`(いずれも`./rainfallData.js`、Task 1で定義)
- Produces: `export function useRainfall(pollIntervalMs?: number): { rainfall1hMm: number | null, status: 'loading' | 'done' | 'error' }` — `pollIntervalMs`のデフォルトは`5 * 60 * 1000`

このタスクは`useWarnings.js`と同じ構造の、DOM/ブラウザ依存のフックであり、プロジェクトの既存方針(ブラウザ依存のフック本体はVitestでなく手動確認)に従い自動テストは書かない。

- [ ] **Step 1: Implement `useRainfall.js`**

`useWarnings.js`と同じ`cancelled`フラグ + `setInterval`のパターンに従う。`poll()`の中で:
1. `fetch('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt')` → テキストを取得
2. `isStale(latestTimeText, Date.now())`が`true`なら`status: 'error'`にして終了(`rainfall1hMm`はそれまでの値を保持しない。`null`にリセットする)
3. `toAmedasTimestamp(latestTimeText)`でタイムスタンプを作り、
   `` `https://www.jma.go.jp/bosai/amedas/data/map/${timestamp}.json` `` をfetchしてJSONを取得
4. `extractValidatedRainfall1hMm(mapJson, KURUME_AMEDAS_STATION_ID)`の結果を`rainfall1hMm`にセットし、`null`なら`status: 'error'`、数値なら`status: 'done'`
5. いずれかのfetchが失敗(`!res.ok`または例外)した場合も`status: 'error'`、`rainfall1hMm: null`

- [ ] **Step 2: Manually verify in the dev server**

Run: `npm run dev`、ブラウザで地図画面を開き、ブラウザのDevToolsのNetworkタブで
`latest_time.txt`と`map/*.json`へのリクエストが実際に成功していることを確認する
(このタスクの時点ではまだUIに表示されないため、`useRainfall`をコンソールから
一時的に呼ぶか、React DevToolsでフックの戻り値を確認する)。

- [ ] **Step 3: Commit**

```bash
git add src/features/hazard-map/useRainfall.js
git commit -m "feat: add useRainfall hook polling JMA AMeDAS Kurume station"
```

---

### Task 4: `HazardMapView.jsx`への統合

> **Task 2のルーリングに伴う変更:** Task 2は当初案の2関数(`escalateLevelForWarnings`→
> `escalateLevelForRainfall`を順に適用)から、`escalateLevelForWarnings(level, warningState, rainfall1hMm = 0)`
> という**1つの関数に両方の信号を渡す**方式に変わった。以下のStep 2はこれを反映済み。

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx:12`(import行)
- Modify: `src/features/hazard-map/HazardMapView.jsx:276-283`(危険度の合成)
- Modify: `src/features/hazard-map/HazardMapView.jsx:375-384`(情報パネルの説明文)

**Interfaces:**
- Consumes:
  - `useRainfall` from `./useRainfall.js`(Task 3)
  - `escalateLevelForWarnings(level, warningState, rainfall1hMm = 0)` from `./warningEscalation.js`(Task 2、拡張後のシグネチャ)

- [ ] **Step 1: Update imports (line 12 付近)**

既存の
```js
import { useWarnings } from './useWarnings.js';
import { KURUME_AREA_CODE, getAreaWarningState, escalateLevelForWarnings } from './warningEscalation.js';
```
の下に、以下を追加する(`escalateLevelForWarnings`の呼び出し側のimport文自体は変更不要。
シグネチャが拡張されただけで、名前・importパスは変わっていない):
```js
import { useRainfall } from './useRainfall.js';
```

- [ ] **Step 2: Pass rainfall into the warning escalation call (lines 276-283)**

現在のコード:
```js
  const baseDanger = position
    ? assessDangerAtPoint(position.lat, position.lng, allZones)
    : { level: 'unknown', matchedZone: null };
  const warningState = getAreaWarningState(warnings, KURUME_AREA_CODE);
  const danger = {
    ...baseDanger,
    level: position ? escalateLevelForWarnings(baseDanger.level, warningState) : baseDanger.level,
  };
```
これを以下に置き換える:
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
```
(`useRainfall()`の呼び出しはReact Hooksのルール上、コンポーネント内のトップレベルで
他のフック呼び出しと同じ順序で毎回呼ばれる必要がある。`useWarnings()`の呼び出しと
並べて配置すること)

- [ ] **Step 3: Display current rainfall and update the disclaimer (lines 375-384)**

現在の情報パネルの末尾の`<p style={styles.infoNote}>`ブロックに、雨量の説明を追記する。
`rainfall1hMm`が`null`のとき(取得失敗)と数値が取れているときで表示を分ける。
既存の警報に関する一文(「気象庁が大雨警報・洪水警報・土砂災害警戒情報を発表している
場合は...」)の直後に、以下の内容を追加する(文言はこの通りでなくてよいが、
「雨量による引き上げも常に上げる方向のみ」「取得できないことがある」という
既存の警報の説明と一貫した注意書きにすること):
- 久留米アメダスの直近1時間雨量を取得できている場合、その数値(例:「現在の1時間雨量: 31mm」)を表示する
- 取得できていない場合は、その旨(例:「雨量情報: 取得できませんでした」)を表示する
- 「1時間20mm以上で注意、50mm以上で危険に引き上げられる」という基準を、警報と同様「上げる方向にのみ働く」ことと合わせて一文で説明する

- [ ] **Step 4: Run the full test suite**

Run: `npx vitest run`
Expected: PASS(既存のテスト全件 + Task 1, 2で追加した分すべて)

- [ ] **Step 5: Manual verification**

Run: `npm run dev`、ブラウザで地図画面を開き、情報パネルに現在の1時間雨量が表示されること、
Networkタブでアメダスへのリクエストが成功していることを確認する。可能であれば
`rainfall1hMm`を一時的にハードコードして(例: `60`)、`caution`/`danger`への引き上げが
実際にバッジに反映されることを目視確認し、確認後に元に戻す。

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/HazardMapView.jsx
git commit -m "feat: integrate rainfall-amount escalation into the hazard map view"
```
