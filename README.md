# hazard-map-demo

実際の地図(OpenStreetMap)上にユーザーの現在地をリアルタイムに表示し、危険エリア
データと照合してその場の危険度を判定・表示するReactアプリケーション。危険エリアは
国土数値情報(国土交通省)による実際の洪水浸水想定区域データ(約99,457件)と、ごく
一部の架空のテストデータ(4件)を組み合わせたもの。

「一般の住民が実際の避難・災害時に使うリアルタイムハザードマップ」を最終目標とする
構想の、最初のサブプロジェクト。旧バージョンはsigma.js/graphologyによる久留米市の
道路網グラフ可視化ツールだったが、「実際の地図の上に現在地と危険度を重ねて表示する」
という最終形に向かないと判断して破棄し、本アプリとして構想をやり直した。

## できること

- `react-leaflet` + `leaflet` + OpenStreetMap標準タイルによる実地図表示
- ブラウザのGeolocation API(`watchPosition`)による現在地のリアルタイム追跡、
  地図上への現在地マーカー表示
- 現在地と危険エリア(円・多角形)を照合し、その場の危険度を
  「危険/注意/判定エリア外」の3段階でバッジ表示
- 初回位置取得時に地図を現在地へ自動センタリング(以降はユーザー操作を優先し、
  「現在地に戻る」ボタンで手動再センタリング)
- 位置情報の許可拒否・取得失敗・非対応環境それぞれに応じたエラー表示
  (取得失敗時は再試行ボタン付き)
- 現在地から最寄りの、安全に到達できる避難所までのルート表示。道路網データ上で
  浸水区域(danger)にかかる区間を避けてダイクストラ法で最短経路を求め、避難所の
  ピンと経路の折れ線を地図上に重ねて表示する

## 技術スタック

- [React](https://react.dev/) 18 + [Vite](https://vitejs.dev/)
- [leaflet](https://leafletjs.com/) + [react-leaflet](https://react-leaflet.js.org/)（地図描画）
- [Vitest](https://vitest.dev/)（純粋ロジックの単体テスト）

## セットアップ

```bash
npm install
npm run dev
```

ブラウザで表示されたURL(既定では`http://localhost:5173`)を開くと、
位置情報の利用許可を求めるブラウザのプロンプトが表示される。許可すると
現在地マーカーと危険度バッジが表示される。

Geolocation APIはセキュアコンテキスト(HTTPSまたは`localhost`)でのみ動作する。
`localhost`以外のホスト名で平文HTTPアクセスした場合は現在地を取得できない。

### テスト

```bash
npm test
```

`dangerAssessment.js`(円・多角形の判定ロジック)、`hazardZones.js`(固定データの
形式チェック)、`useGeolocation.js`の2つの純粋ヘルパー関数(`isGeolocationSupported`・
`describeGeolocationError`)を対象にした単体テスト。フック本体(`watchPosition`との
やり取り)と地図UI(`HazardMapView.jsx`)は対象外で、ブラウザでの手動確認とする方針
(実機のGPS・DOM依存の挙動は自動テストで再現しづらいため)。

### ビルド

```bash
npm run build
```

## プロジェクト構成

```
src/main.jsx                            エントリーポイント(HazardMapViewを直接レンダリング)
src/features/hazard-map/
  HazardMapView.jsx                     画面本体: 地図・現在地マーカー・危険エリア・危険度バッジ
  useGeolocation.js                     navigator.geolocation.watchPositionをラップしたフック
  useGeolocation.test.js                上記の純粋ヘルパー関数のテスト
  hazardZones.js                        架空のテスト用危険エリアデータ(4件、残存分)
  hazardZones.test.js                   上記データの形式チェック
  dangerAssessment.js                   現在地と危険エリアから危険度を判定する純粋関数
  dangerAssessment.test.js              上記のテスト
  routing.js                             現在地から最寄りの安全な避難所までの経路を求める純粋関数
                                          (findNearestNode・isEdgeBlocked・buildSafeRoutingGraph・findSafeRoute)
  routing.test.js                        上記のテスト
scripts/
  build_flood_zones.js                  国土数値情報の生GeoJSONをfloodZones.jsonに変換するCLIスクリプト
  build_flood_zones.test.js             上記の変換ロジックのテスト
  fetch_roads.js                        OpenStreetMap等から久留米市周辺の道路網の生データを取得するCLIスクリプト
  build_road_graph.js                   上記の生データをroadGraph.jsonに変換するCLIスクリプト
  fetch_shelters.js                     久留米市の指定避難所データを取得するCLIスクリプト
  build_shelters.js                     上記の生データをshelters.jsonに変換するCLIスクリプト
public/
  floodZones.json                       build_flood_zones.jsが生成した実際の洪水浸水想定区域データ
                                         (約99,457件、アプリ起動時にfetchで取得)
  roadGraph.json                        fetch_roads.js → build_road_graph.jsが生成した久留米市周辺の
                                         道路網グラフ(ノード・エッジ、アプリ起動時にfetchで取得)
  shelters.json                         fetch_shelters.js → build_shelters.jsが生成した久留米市周辺の
                                         指定避難所データ(187件、アプリ起動時にfetchで取得)
```

## データ

危険エリアは2種類のデータを実行時に結合して使っている。

- **`public/floodZones.json`(約99,457件、実データ)** — 国土数値情報(KSJ)
  ダウンロードサービスが公開する洪水浸水想定区域データ(データ種別`A31a`、
  想定最大規模、河川単位)のうち、久留米市周辺の支流(広川・巨瀬川・山ノ井川・
  小石原川・大刀洗川・高良川・小森野川等)を対象にしたもの。**久留米市最大の
  水害リスクである筑後川本流のデータはこの中に含まれていない**(国管理区間の
  別データセットに属するとみられ、今回のダウンロード対象には含まれなかった
  ため)。浸水深ランク(1〜5)が3以上を`danger`、1〜2を`caution`として割り当てて
  いるが、これは国の標準的な区分をそのまま使った簡易な割り当てであり、実際の
  危険度評価としての精度を保証するものではない。アプリ内の説明パネルにもこれらの
  制約を明示している。
  - 生成には`scripts/build_flood_zones.js`を使う。元データは国土数値情報
    ダウンロードサービス(https://nlftp.mlit.go.jp/ksj/)から、データ種別
    「洪水浸水想定区域」(`A31a`)、「想定最大規模」、「河川単位」、GeoJSON形式で
    福岡県分をダウンロードし、プロジェクトルート直下に
    `A31a-25_40_10_GEOJSON/20_想定最大規模/`・`A31a-25_40_20_GEOJSON/20_想定最大規模/`
    として配置する(この2ディレクトリを`build_flood_zones.js`が読み込む)。
    配置後に`node scripts/build_flood_zones.js`を実行すると`public/floodZones.json`
    が再生成される
- **`hazardZones.js`(4件、架空のテストデータ)** — 実在の地形と無関係な、動作確認用の
  架空データ。実データ導入前からの名残で、結合対象として残っている

避難所ルート機能では、さらに以下の2種類のデータを使う。

- **`public/roadGraph.json`(約32,839ノード・87,648エッジ、実データ)** — OpenStreetMap
  由来の久留米市周辺の道路網をノード・エッジのグラフに変換したもの。
  - 生成には`scripts/fetch_roads.js` → `scripts/build_road_graph.js`の順で実行する。
    `fetch_roads.js`がOpenStreetMapのAPIから久留米市周辺のbbox内の道路データを
    取得してキャッシュし、`build_road_graph.js`がそれを交差点=ノード、
    交差点間の道路区間=エッジ(距離付き)のグラフ形式に変換して
    `public/roadGraph.json`を再生成する
- **`public/shelters.json`(187件、実データ)** — 国土地理院(GSI)が公開する
  指定避難所データのうち、久留米市周辺のbbox内にあるもの。bboxは市境と一致しないため、
  久留米市内の134件に加え、近隣市町(みやき町・広川町・筑後市・鳥栖市・八女市など)の
  一部の避難所53件も含む。
  - 生成には`scripts/fetch_shelters.js` → `scripts/build_shelters.js`の順で実行する。
    `fetch_shelters.js`がGSIの指定避難所GeoJSONタイルを取得してキャッシュし、
    `build_shelters.js`がそれを`{ id, name, lat, lng }`の形式に変換して
    `public/shelters.json`を再生成する

これらを使い、現在地から最寄りの、安全に到達できる避難所までのルートを
地図上に表示する。道路網上で危険エリア(danger)にかかる区間を除いたグラフで
ダイクストラ法により最短経路を求める、という設計。

外部のリアルタイム災害データ(河川水位・気象警報)との連携は、この基盤ができた
後の別サブプロジェクトとして扱う予定で、現時点では未実装。

## 既知の制限・今後の課題

- 筑後川本流のデータが欠けているため、実際には久留米市で最もリスクの高い
  氾濫源が地図に表示されない。利用者に誤った安心感を与えうる既知の制約であり、
  将来必要になれば別途データを調査する
- 浸水深ランクによる`danger`/`caution`の割り当ては簡易なものであり、実際の
  防災判断・避難判断に使える精度の危険度評価ではない
- 外部のリアルタイム災害データ(気象警報・河川水位など)とは連携していない
- `react-leaflet`/`@react-leaflet/core`はHippocratic License 2.1で配布されており、
  OSI承認オープンソースライセンスではない。一般公開する前に確認が必要
- OpenStreetMapの標準タイルサーバーは個人・低頻度の利用を想定した無料サービスで、
  高頻度・商用規模のアクセスには適さない。実際に住民向けに公開する段階では
  タイル提供元の見直し(有料プランや自前ホスティング等)が必要になる可能性がある
- 避難所ルートの安全判定は、道路区間の両端点と中点の3点のみを危険エリアと
  照合する簡易なものであり、区間の途中(3点以外の箇所)が浸水区域にかかっていても
  見逃す場合がある。現在地(のスナップ先ノード)自体が危険エリア内にある場合は、
  そこから脱出できるよう、最初の1区間に限って出発ノード自身の危険判定を除外する
  (その区間の中点・行き先ノードが危険なら通行不能のまま)。実際の浸水想定区域データの
  読込が完了するまで(または読込に失敗した場合)はルートを表示しない。
  また避難所データには対応災害種別の情報が含まれておらず、
  選ばれた避難所が実際にその災害(洪水等)に対応しているかは確認していない
- `public/floodZones.json`(約18MB)はgitリポジトリのサイズを大きく増やす。将来的に
  ホスティング容量やクローン時間が問題になれば、Git LFSや外部ストレージへの移行を
  検討する余地がある
