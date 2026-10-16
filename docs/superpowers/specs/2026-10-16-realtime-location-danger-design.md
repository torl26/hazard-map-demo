# リアルタイム現在地危険度表示 設計書

## 背景・目的

このプロジェクト(`hazard-map-demo`)は、もともと久留米市の道路網をグラフとして可視化し
グラフ理論で重要度・削除安全度を分析するツール(`sigma.js`ベース)として始まった。

最終的な目標は「一般の住民が実際の避難・災害時に使うリアルタイムハザードマップ」で
あり、具体的には以下の組み合わせを指す:

- 外部の災害データ(気象警報・河川水位など)をリアルタイムに取り込んで危険度に反映する
- ユーザーの現在地をリアルタイムに追跡し、今いる場所の危険度を常時表示する

この目標に対して、これまでのsigma.jsによる道路網グラフ可視化は「実際の地図(道路・
地形が見える)の上に現在地と危険度を重ねて表示する」という最終形に向かないと判断し、
**破棄する**。本スペックは、構想をやり直した上での最初のサブプロジェクトとして
**「実際の地図上に現在地を表示し、固定のテスト用危険エリアデータと照合して
その場の危険度をリアルタイムに判定・表示する」**基盤を対象にする。

外部の実データ(気象庁・国土交通省等)との連携、避難所データ・ルート計算は、
この基盤ができた後の別サブプロジェクトとして扱う。

## スコープ

**対象:**
- `react-leaflet` + `leaflet` + OpenStreetMap標準タイルによる実地図表示
- ブラウザのGeolocation API(`watchPosition`)による現在地のリアルタイム追跡
- 固定のテスト用危険エリアデータ(円・多角形、危険度レベル付き)を用意
- 現在地と危険エリア群を照合し、その場の危険度を判定するロジック(`dangerAssessment.js`)
- 地図上に現在地マーカー・危険エリアのオーバーレイ・危険度バッジを表示するUI

**対象外(やらないこと):**
- 気象庁・国土交通省等の外部リアルタイム災害データとの連携
- 避難所データの取得・統合
- 避難所までのルート計算
- 旧・道路網グラフ可視化(sigma.js)との統合(完全に破棄する)

## アーキテクチャ・ファイル構成

既存の`src/graphAnalysis/`・`src/features/hazard-map/`(sigma.js版)は削除し、
以下の構成に置き換える。

```
src/
  main.jsx                       エントリーポイント(HazardMapViewを直接レンダリング)
  features/hazard-map/
    HazardMapView.jsx            画面本体: 地図・現在地マーカー・危険エリア・危険度バッジ
    useGeolocation.js            navigator.geolocation.watchPositionをラップしたフック
    hazardZones.js               テスト用の固定危険エリアデータ
    dangerAssessment.js          現在地と危険エリアから危険度を判定する純粋関数
    dangerAssessment.test.js     上記のテスト
```

旧`src/graphAnalysis/`(buildGraph.js・removalSafety.js)、`src/data/roadData.json`、
`graphology`系の依存関係は全て削除する。

### 各ファイルの役割

- **`useGeolocation.js`** — `navigator.geolocation.watchPosition`/`clearWatch`を
  ラップし、`{ position: {lat, lng} | null, status: 'idle'|'locating'|'done'|'error', errorMessage }`
  を返すカスタムフック。UIから位置追跡ロジックを分離し、`HazardMapView.jsx`から
  利用する。ブラウザ非対応・非セキュアコンテキスト(HTTPS以外)の場合はAPI呼び出し前に
  検出し、`status: 'error'`として扱う。

- **`hazardZones.js`** — テスト用の固定危険エリアデータ。形式:
  ```js
  export const hazardZones = [
    {
      id: 'zone-1',
      name: '○○川氾濫想定区域(テストデータ)',
      level: 'danger', // 'caution' | 'danger'
      shape: { type: 'circle', center: [33.123, 130.456], radiusM: 500 },
    },
    {
      id: 'zone-2',
      name: '...',
      level: 'caution',
      shape: { type: 'polygon', points: [[33.1,130.4],[33.11,130.4],[33.11,130.41],[33.1,130.41]] },
    },
  ];
  ```
  最初は久留米市周辺に数件(円2〜3件、多角形1件程度)、実在の地形と無関係な
  架空のテストデータとして用意する。

- **`dangerAssessment.js`** — 純粋関数。DOM・地図ライブラリに依存しないため
  単体テストしやすい。
  - `isPointInCircle(lat, lng, center, radiusM)`: Haversine距離で判定
  - `isPointInPolygon(lat, lng, points)`: ray-casting法で判定
  - `assessDangerAtPoint(lat, lng, zones)`: 上記2つを使い、現在地が該当する
    ゾーンのうち最も危険度の高いもの(`danger` > `caution`)を返す。該当ゾーンが
    無い場合は`level: 'unknown'`(「安全」と断定しない、判定対象エリア外を表す)。
    戻り値: `{ level: 'danger'|'caution'|'unknown', matchedZone: zone|null }`

- **`HazardMapView.jsx`** — 画面本体。
  - `useGeolocation()`で現在地を取得し、`assessDangerAtPoint`で危険度を算出
  - `MapContainer`(react-leaflet)に`TileLayer`(OSM)・現在地`Marker`・
    `hazardZones`を`Circle`/`Polygon`としてレンダリング(色は`level`に応じる)
  - 初回位置取得時に地図を現在地へ自動センタリング、以降はユーザーが自由に
    パン・ズーム可能。画面に「現在地に戻る」ボタンを設置し、押すと再センタリング
  - 画面上部に危険度バッジ(安全系の色分け: `danger`=赤「危険」、`caution`=黄「注意」、
    `unknown`=グレー「判定エリア外」)を表示

## データフロー

```
useGeolocation() が navigator.geolocation.watchPosition を開始
  → 位置が更新されるたびに position state が更新される
  → HazardMapView が assessDangerAtPoint(position.lat, position.lng, hazardZones) を実行
  → 結果(level, matchedZone)でバッジ表示を更新
  → 現在地マーカーの位置を更新(地図の中心は自動追従しない。ユーザー操作を優先)
危険エリア(hazardZones)は起動時に一度だけ描画される固定オーバーレイ
```

## エラーハンドリング

- 位置情報の許可が拒否された(`PERMISSION_DENIED`) → 「位置情報の利用が許可されて
  いません。ブラウザの設定を確認してください」を表示
- 取得失敗(`POSITION_UNAVAILABLE`/`TIMEOUT`) → 「現在地を取得できませんでした」+
  再試行ボタン
- Geolocation API非対応、または非セキュアコンテキスト(HTTPでのアクセス等) →
  API呼び出し前に検出し、「この環境では位置情報が利用できません」を表示
- 取得中(まだ1回も位置が取れていない) → 「現在地を取得中...」のローディング表示
- 該当する危険エリアが無い現在地 → `unknown`(判定エリア外)として表示し、
  「安全」と区別する(誤った安心感を避けるため)

## テスト

- `dangerAssessment.test.js`: `isPointInCircle`・`isPointInPolygon`・
  `assessDangerAtPoint`の単体テスト。円の境界付近、多角形の内外、複数ゾーンが
  重なる場合の優先順位(danger優先)、該当ゾーンが無い場合の`unknown`判定を網羅する
- `useGeolocation.js`・`HazardMapView.jsx`(地図描画・実際のGPS追跡)は、
  ブラウザでの手動確認とする(実機の位置情報取得は自動テストで再現しづらいため、
  これまでの`RoadGraphView.jsx`と同じ方針)

## リスク・注意点

- ブラウザのGeolocation APIは精度(数m〜数百m)が端末・環境に依存する。実運用では
  この誤差を踏まえた余裕を持った危険エリア設計が必要になるが、今回のテスト用
  データではその点は考慮しない
- OpenStreetMapの標準タイルサーバーは個人・低頻度の利用を想定した無料サービスで
  あり、利用規約上、高頻度・商用規模のアクセスには適さない。実際に住民向けに
  公開する段階では、タイル提供元の見直し(有料プランや自前ホスティング等)が
  必要になる可能性がある
- 本スペックでは危険エリアデータを固定値としてハードコードする。外部リアル
  タイムデータとの連携は、位置判定の枠組みが固まった後の別サブプロジェクトで
  改めて設計する
