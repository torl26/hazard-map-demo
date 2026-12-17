# 気象警報による危険度判定の拡張 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 気象庁防災情報XMLの警報(大雨警報・洪水警報・土砂災害警戒情報)を久留米市分だけ定期取得し、現在地の危険度バッジにリアルタイムに反映する。

**Architecture:** 気象庁の防災情報XMLはCORS非対応(`curl -D -`で検証済み。`Access-Control-Allow-Origin`ヘッダが無い)なので、Node.jsの常駐スクリプト`scripts/poll_warnings.js`が定期的にフィードを取得・解析し、結果を`public/warnings.json`に書き出す。フロントエンドは新規フック`useWarnings`でこのJSONを数分おきにポーリングし、新規の純粋関数モジュール`warningEscalation.js`で既存の`assessDangerAtPoint`の判定結果と合成する。

**Tech Stack:** 既存どおり(React + Vite、Node.js組み込みの`fetch`、追加の依存パッケージなし。XMLは既存の`scripts/fetch_roads.js`と同じく正規表現で必要な要素だけ抜き出す方式)。

**Spec:** `docs/superpowers/specs/2026-12-10-rainfall-warning-danger-design.md`

## 実データ調査で確定した事実(計画の前提)

計画作成時に実際の気象庁フィードを取得して確認した内容。これらはビルダーが再調査する必要はない。

- フィードURL: `https://www.data.jma.go.jp/developer/xml/feed/extra.xml` (Atom形式、`<entry><link type="application/xml" href="...">`で個別電文のURLを指す)
- CORS: レスポンスヘッダに`Access-Control-Allow-Origin`が無い。ブラウザから直接fetchすると別オリジンでは失敗するため、サーバー側ポーラーが必須
- 久留米市を含む電文は「福岡管区気象台」発表分で、電文URLは`..._VPWW53_400000.xml`という形式(データ種類コード`VPWW53`、官署コード`400000`)
- 電文(Report)のXML構造:
  ```xml
  <Report>
    <Head>...</Head>
    <Body>
      <Warning>
        <Information type="気象警報・注意報（市町村等）">
          <Item>
            <Kind><Name>大雨警報</Name><Code>...</Code></Kind>
            <Kind><Name>洪水警報</Name><Code>...</Code></Kind>
            <Area><Name>久留米市</Name><Code>4020300</Code></Area>
          </Item>
          <!-- 警報が無い市町村のItemはこの形: -->
          <Item>
            <Kind><Status>発表警報・注意報はなし</Status></Kind>
            <Area><Name>大牟田市</Name><Code>4020200</Code></Area>
          </Item>
        </Information>
        <!-- 同じ文書内に type="気象警報・注意報（府県予報区等）" 等、他の粒度の
             Informationブロックも並んでいる。市町村単位の判定には
             type="気象警報・注意報（市町村等）" のブロックだけを見ること -->
      </Warning>
    </Body>
  </Report>
  ```
- 久留米市の気象庁エリアコード: `4020300`(実際の電文中で`<Area><Name>久留米市</Name><Code>4020300</Code></Area>`として確認済み)
- 警報種別名(`<Kind><Name>`)は`大雨警報`・`洪水警報`のようにそのまま日本語の文字列。数値の`<Code>`は2024年の電文改定で意味が変わった経緯があり不安定なため、**`<Code>`ではなく`<Name>`の文字列一致で判定する**
- `土砂災害警戒情報`は気象庁の資料上「大雨警報(土砂災害)発表中に都道府県と気象庁が共同発表する情報」であり、同じ`VPWW53`電文の中で`大雨警報(土砂災害)`という`Kind`名のサブ種別として表現されている可能性がある(2024年の電文統合の告知に基づく推測)。実際に`土砂災害警戒情報`というKind名そのものが出現するか、`大雨警報`の括弧付きサブ種別として出現するかは、警報が実際に出ているタイミングでしか確認できなかった(調査時点で該当する警報が発表されていなかったため)。Task 1でこの判定ロジックを実装する際、両方の表記を許容するマッチングにする(詳細はTask 1参照)

## Global Constraints

- 大雨警報は判定を`caution`までしか上げない(`danger`には上げない)
- 洪水警報・土砂災害警戒情報は判定を`danger`まで上げる
- 警報による補正は常に**単調に上げる方向のみ**。既に`danger`の判定はどの警報が出ていても`danger`のまま変わらない
- v1の対象は久留米市(エリアコード`4020300`)のみ。他市町村は対象外(非ゴール)
- `warnings.json`の取得に失敗した場合(404・パース失敗・ポーラー未起動等)は「警報なし」として扱い、既存の浸水区域ベースの判定だけで動作を継続する(クラッシュしない)
- 既存のテスト方針を踏襲する: DOM非依存の純粋関数はVitestで単体テスト、フック本体(ネットワーク・タイマーとのやり取り)とUIはブラウザでの手動確認とする
- 追加の npm 依存パッケージは入れない(既存の`fetch_roads.js`同様、XMLは正規表現で必要な要素だけ取り出す)

## Review Focus

1. `public/warnings.json`が404(ポーラー未起動)のとき、既存の浸水区域判定だけで動き続けること(クラッシュしない)
2. `warnings.json`に久留米市のエリアコードのキーが無い(ポーラーがまだ書き込んでいない等)とき、警報なし(全てfalse)として扱われること
3. 既に`danger`判定の場所でどの警報が出ていても`danger`のまま変わらないこと(ダウングレードもしないこと)
4. 電文中で久留米市のItemが「発表警報・注意報はなし」のとき、別のItem(他市町村)のKindを誤って久留米市の警報として拾わないこと
5. 同じ電文内に市町村単位以外の粒度(府県予報区等・一次細分区域等)の`Information`ブロックが並んでいるとき、それらのKindを久留米市の判定に混ぜないこと(`type="気象警報・注意報（市町村等）"`のブロックだけを見ること)

---

### Task 1: 警報電文の取得・解析スクリプト

**Files:**
- Create: `scripts/poll_warnings.js`
- Test: `scripts/poll_warnings.test.js`
- Modify: `package.json`(scriptsに`poll-warnings`を追加)

**Interfaces:**
- Consumes: なし(このタスクが起点)
- Produces:
  - `findLatestDocumentUrl(feedXmlText: string, officeCode: string): string | null` — Atomフィードのテキストから、指定した官署コード(例:`'400000'`)を含む`VPWW53`電文のうち最初に見つかったものの`href`を返す(見つからなければ`null`)
  - `parseMunicipalityWarnings(documentXmlText: string, areaCode: string): { heavyRain: boolean, flood: boolean, landslide: boolean }` — 電文テキストから、`type="気象警報・注意報（市町村等）"`の`Information`ブロック内にある、指定エリアコードの`Item`だけを見て、そのKind名に基づき3つのフラグを立てる。該当するItemが無ければ全てfalseを返す
  - `public/warnings.json`のファイル形式: `{ fetchedAt: string (ISO8601), areas: { [areaCode: string]: { heavyRain: boolean, flood: boolean, landslide: boolean } } }`

- [ ] **Step 1: 固定のXML文字列フィクスチャを使って `parseMunicipalityWarnings` の失敗するテストを書く**

```js
// scripts/poll_warnings.test.js
import { describe, it, expect } from 'vitest';
import { findLatestDocumentUrl, parseMunicipalityWarnings } from './poll_warnings.js';

const SAMPLE_DOCUMENT = `<?xml version="1.0" encoding="UTF-8"?>
<Report>
<Body>
<Warning>
<Information type="気象警報・注意報（府県予報区等）">
<Item>
<Kind><Name>大雨警報</Name><Code>03</Code></Kind>
<Area><Name>福岡県</Name><Code>400000</Code></Area>
</Item>
</Information>
<Information type="気象警報・注意報（市町村等）">
<Item>
<Kind><Status>発表警報・注意報はなし</Status></Kind>
<Area><Name>大牟田市</Name><Code>4020200</Code></Area>
</Item>
<Item>
<Kind><Name>大雨警報</Name><Code>03</Code></Kind>
<Kind><Name>洪水警報</Name><Code>04</Code></Kind>
<Area><Name>久留米市</Name><Code>4020300</Code></Area>
</Item>
</Information>
</Warning>
</Body>
</Report>`;

describe('parseMunicipalityWarnings', () => {
  it('市町村等セクションの該当エリアのKindから警報種別を判定する', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '4020300')).toEqual({
      heavyRain: true,
      flood: true,
      landslide: false,
    });
  });

  it('発表警報・注意報はなしの場合は全てfalse', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '4020200')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('該当エリアコードが無い場合は全てfalse', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '9999999')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('市町村等以外のセクション(府県予報区等)のKindは拾わない', () => {
    // SAMPLE_DOCUMENTの府県予報区等セクションには400000向けの大雨警報があるが、
    // これは市町村コード4020300とは別物なので混ざらないことを確認する
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '400000')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('土砂災害警戒情報は「土砂災害警戒情報」表記・「大雨警報(土砂災害)」表記のどちらでもlandslideになる', () => {
    const doc = SAMPLE_DOCUMENT.replace(
      '<Kind><Name>洪水警報</Name><Code>04</Code></Kind>',
      '<Kind><Name>洪水警報</Name><Code>04</Code></Kind><Kind><Name>大雨警報(土砂災害)</Name><Code>03</Code></Kind>'
    );
    expect(parseMunicipalityWarnings(doc, '4020300').landslide).toBe(true);
  });
});

describe('findLatestDocumentUrl', () => {
  const FEED = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<entry>
<id>https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml</id>
<link type="application/xml" href="https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml"/>
</entry>
<entry>
<id>https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_471000.xml</id>
<link type="application/xml" href="https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_471000.xml"/>
</entry>
</feed>`;

  it('指定した官署コードのVPWW53電文のURLを返す', () => {
    expect(findLatestDocumentUrl(FEED, '400000')).toBe(
      'https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml'
    );
  });

  it('見つからない場合はnullを返す', () => {
    expect(findLatestDocumentUrl(FEED, '999999')).toBeNull();
  });
});
```

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `npm test -- scripts/poll_warnings.test.js`
Expected: FAIL(`poll_warnings.js`が存在しないため)

- [ ] **Step 3: `scripts/poll_warnings.js` に `findLatestDocumentUrl` と `parseMunicipalityWarnings` を実装する**

`fetch_roads.js`と同じ方針(正規表現で必要な要素だけ抜き出す)で実装する。

`findLatestDocumentUrl`: フィードXMLから`<entry>`ごとに`<link ... href="...">`を正規表現で抜き出し、`_VPWW53_${officeCode}.xml`を含む最初のURLを返す(フィードは新しい電文が先頭に来るため「最初に見つかったもの」で最新になる)。

`parseMunicipalityWarnings`: まず`<Information type="気象警報・注意報（市町村等）">...</Information>`の範囲だけを正規表現で切り出す(複数の`Information`ブロックがある中からこれだけを対象にするため)。その範囲内で`<Item>...</Item>`ごとに切り出し、内部の`<Area><Code>areaCode</Code></Area>`(または`<Name>`と`<Code>`の順序に依存せず`Code`タグの値)が引数の`areaCode`と一致する`Item`を探す。見つからなければ全てfalseを返す。見つかったら、その`Item`内の各`<Kind><Name>...</Name></Kind>`のテキストを集め、`大雨警報`を含むものがあれば`heavyRain: true`、`洪水警報`を含むものがあれば`flood: true`、`土砂災害警戒情報`を含む、または`大雨警報`と`土砂災害`を両方含むものがあれば`landslide: true`とする。

- [ ] **Step 4: テストを実行して通ることを確認する**

Run: `npm test -- scripts/poll_warnings.test.js`
Expected: PASS

- [ ] **Step 5: ポーリング本体(CLI実行部分)を実装する**

`fetch_roads.js`の`if (process.argv[1] === fileURLToPath(import.meta.url))`と同じパターンで、このファイルが直接実行されたときだけ動く常駐ループを書く。テスト対象外(fetch_roads.jsの`fetchOsmXmlForBbox`等と同様、ネットワーク呼び出しそのものは手動確認とする)。

- 定数: `FEED_URL = 'https://www.data.jma.go.jp/developer/xml/feed/extra.xml'`、`OFFICE_CODE = '400000'`、`AREA_CODE = '4020300'`、`POLL_INTERVAL_MS = 10 * 60 * 1000`(10分)、`OUTPUT_PATH = 'public/warnings.json'`
- 1回分の処理を行う`async function pollOnce()`を定義: `FEED_URL`をfetch → `findLatestDocumentUrl(text, OFFICE_CODE)` → そのURLをfetch → `parseMunicipalityWarnings(text, AREA_CODE)` → `{ fetchedAt: new Date().toISOString(), areas: { [AREA_CODE]: 結果 } }`を`OUTPUT_PATH`に書き込む
- 取得・解析のいずれかで例外が起きた場合はコンソールにエラーを出すだけで、既存の`warnings.json`はそのまま残す(上書きしない。既存の制約「取得失敗時も既存の浸水区域判定で動作継続」を支える側)
- `pollOnce()`を即座に1回実行し、その後`setInterval(pollOnce, POLL_INTERVAL_MS)`で繰り返す
- 1日あたりのアクセス量はフィード+電文の2リクエストを10分おき(1日144回)で、気象庁の「1日10GB超えで遮断」という制約に対して無視できる量のため、条件付きGET(If-Modified-Since等)は本v1では実装しない(既存の制約を踏まえた判断)

- [ ] **Step 6: `package.json`に起動用スクリプトを追加する**

```json
"scripts": {
  "dev": "vite",
  "build": "vite build",
  "test": "vitest run",
  "poll-warnings": "node scripts/poll_warnings.js"
}
```

- [ ] **Step 7: 実際のフィードに対して1回動かして確認する**

Run: `node scripts/poll_warnings.js` (数秒待ってからCtrl+Cで止めてよい)
Expected: `public/warnings.json`が生成され、`{"fetchedAt":"...","areas":{"4020300":{"heavyRain":false,"flood":false,"landslide":false}}}`のような内容になっている(調査時点では久留米市に警報は出ていなかったため、全てfalseになるはずだが、実行時に警報が出ていれば該当フラグがtrueになる)

- [ ] **Step 8: Commit**

```bash
git add scripts/poll_warnings.js scripts/poll_warnings.test.js package.json
git commit -m "feat: add JMA warning feed poller for Kurume city"
```

---

### Task 2: 警報による危険度エスカレーションの純粋ロジック

**Files:**
- Create: `src/features/hazard-map/warningEscalation.js`
- Test: `src/features/hazard-map/warningEscalation.test.js`

**Interfaces:**
- Consumes: なし(`public/warnings.json`のスキーマはTask 1で定義済み: `{ fetchedAt, areas: { [areaCode]: { heavyRain, flood, landslide } } }`)
- Produces:
  - `KURUME_AREA_CODE = '4020300'`(エクスポートする定数)
  - `getAreaWarningState(warningsData: object | null, areaCode: string): { heavyRain: boolean, flood: boolean, landslide: boolean }`
  - `escalateLevelForWarnings(level: 'unknown' | 'caution' | 'danger', warningState: { heavyRain: boolean, flood: boolean, landslide: boolean }): 'unknown' | 'caution' | 'danger'`

- [ ] **Step 1: 失敗するテストを書く**

```js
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
```

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `npm test -- src/features/hazard-map/warningEscalation.test.js`
Expected: FAIL(ファイルが存在しない)

- [ ] **Step 3: `warningEscalation.js` を実装する**

`dangerAssessment.js`と同じ方針(DOM非依存の純粋関数のみ)で実装する。`escalateLevelForWarnings`は`level === 'danger'`なら即`'danger'`を返し、それ以外は`heavyRain`で`unknown→caution`、`flood`または`landslide`で現在の結果を`danger`まで上げる、という順序で合成する(Global Constraintsの「単調に上げる方向のみ」を満たす)。

- [ ] **Step 4: テストを実行して通ることを確認する**

Run: `npm test -- src/features/hazard-map/warningEscalation.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/features/hazard-map/warningEscalation.js src/features/hazard-map/warningEscalation.test.js
git commit -m "feat: add pure logic for escalating danger level by JMA warnings"
```

---

### Task 3: `warnings.json` をポーリングするフック

**Files:**
- Create: `src/features/hazard-map/useWarnings.js`

**Interfaces:**
- Consumes: `public/warnings.json`(Task 1が書き込むファイル。`fetch('/warnings.json')`で読む)
- Produces: `useWarnings(pollIntervalMs?: number): { warnings: object | null, status: 'loading' | 'done' | 'error' }`
  - `warnings`は`getAreaWarningState`に渡す想定のオブジェクト(Task 1のスキーマ、または未取得/失敗時は`null`)
  - デフォルトの`pollIntervalMs`は3分(`180000`)

- [ ] **Step 1: `useGeolocation.js`と同じ構成(useState + useEffect、クリーンアップでタイマー解除)で `useWarnings` を実装する**

```js
import { useEffect, useRef, useState } from 'react';

const DEFAULT_POLL_INTERVAL_MS = 3 * 60 * 1000;

// public/warnings.json(scripts/poll_warnings.jsが書き込む)を定期的にfetchする。
// 取得に失敗しても直前の警報状態を保持する(「取得失敗時は警報なしとして扱う」の
// 実際の判断はwarningEscalation.jsのgetAreaWarningState側で行う。ここでは
// 取得できなかった、という事実をstatusで伝えるだけ)。
export function useWarnings(pollIntervalMs = DEFAULT_POLL_INTERVAL_MS) {
  const [warnings, setWarnings] = useState(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;

    function poll() {
      fetch('/warnings.json')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(data => {
          if (cancelled) return;
          setWarnings(data);
          setStatus('done');
        })
        .catch(() => {
          if (cancelled) return;
          setStatus('error');
        });
    }

    poll();
    const intervalId = setInterval(poll, pollIntervalMs);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [pollIntervalMs]);

  return { warnings, status };
}
```

このステップはテストなしで実装してよい(`useGeolocation`も本体はテスト対象外。このフックには独立した純粋ヘルパーが無いため、手動確認のみとする)。

- [ ] **Step 2: 手動確認**

`npm run dev`を起動し、ブラウザの開発者ツールのNetworkタブで`/warnings.json`へのリクエストが即時+設定した間隔で発生することを確認する。`public/warnings.json`が存在しない状態でも(404)、コンソールに未処理の例外が出ないことを確認する。

- [ ] **Step 3: Commit**

```bash
git add src/features/hazard-map/useWarnings.js
git commit -m "feat: add useWarnings hook polling warnings.json"
```

---

### Task 4: `HazardMapView.jsx` への統合

**Files:**
- Modify: `src/features/hazard-map/HazardMapView.jsx`

**Interfaces:**
- Consumes:
  - `useWarnings()` from Task 3 → `{ warnings, status }`
  - `KURUME_AREA_CODE`, `getAreaWarningState`, `escalateLevelForWarnings` from Task 2 (`warningEscalation.js`)
- Produces: (このタスクはUI末端なので、他タスクが依存する新しい関数は作らない)

- [ ] **Step 1: import文を追加する**

`HazardMapView.jsx`の既存のimport群に以下を追加する:

```js
import { useWarnings } from './useWarnings.js';
import { KURUME_AREA_CODE, getAreaWarningState, escalateLevelForWarnings } from './warningEscalation.js';
```

- [ ] **Step 2: 危険度計算に警報を合成する**

既存の`HazardMapView.jsx:273-276`付近(`const danger = position ? assessDangerAtPoint(...) : ...`)を次のように変更する:

```js
const { warnings } = useWarnings();
const baseDanger = position
  ? assessDangerAtPoint(position.lat, position.lng, allZones)
  : { level: 'unknown', matchedZone: null };
const warningState = getAreaWarningState(warnings, KURUME_AREA_CODE);
const danger = { ...baseDanger, level: escalateLevelForWarnings(baseDanger.level, warningState) };
const dangerStyle = LEVEL_STYLE[danger.level];
```

(`useWarnings()`の呼び出しはコンポーネント内の他のHooks呼び出しと同じ並びの位置に置く。既存の`position`計算より前でも後でもHooksのルール上問題ないが、既存の`useGeolocation()`呼び出しの直後に置くのが自然)

- [ ] **Step 3: 説明パネルの文言を更新する**

`HazardMapView.jsx`内の`infoNote`の文(「実際の河川水位・気象警報などとは連携していません。」を含む段落、359-373行目付近)を、気象警報と連携するようになった事実に合わせて更新する。具体的な文言はビルダーの判断とするが、「久留米市を対象に、気象庁の大雨警報・洪水警報・土砂災害警戒情報が発表されている場合は危険度表示に反映する(警報は判定を上げる方向にのみ働き、警報が出ていないことが安全を意味しない)」という内容を伝えること。河川水位等とは依然連携していない点は残す。

- [ ] **Step 4: 手動確認(警報なしの状態)**

`npm run dev`を起動し、`public/warnings.json`が無い(または`{"areas":{}}`)状態でアプリが従来どおり動作すること(危険度バッジが浸水区域判定どおりに表示されること)を確認する。

- [ ] **Step 5: 手動確認(警報ありの状態)**

一時的に`public/warnings.json`に以下を書き込み、ブラウザをリロードする:

```json
{ "fetchedAt": "2026-01-01T00:00:00Z", "areas": { "4020300": { "heavyRain": true, "flood": false, "landslide": false } } }
```

浸水区域判定で「判定エリア外」だった地点にいるとき、バッジが「注意」に変わることを確認する。続けて`flood: true`に変えてリロードし、バッジが「危険」に変わることを確認する。確認後、一時的に書いた`public/warnings.json`は削除するか、Task 1のポーラーで上書きされる状態に戻す。

- [ ] **Step 6: Commit**

```bash
git add src/features/hazard-map/HazardMapView.jsx
git commit -m "feat: escalate danger badge with JMA warnings for Kurume city"
```
