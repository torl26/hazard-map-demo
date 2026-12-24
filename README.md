# hazard-map-demo

実際の地図(OpenStreetMap)上にユーザーの現在地をリアルタイムに表示し、危険エリア
データと照合してその場の危険度を判定・表示するReactアプリケーション。危険エリアは
国土数値情報(国土交通省)による実際の洪水浸水想定区域データ(約14.7万件)。

「一般の住民が実際の避難・災害時に使うリアルタイムハザードマップ」を最終目標とする
構想の、最初のサブプロジェクト。旧バージョンはsigma.js/graphologyによる久留米市の
道路網グラフ可視化ツールだったが、「実際の地図の上に現在地と危険度を重ねて表示する」
という最終形に向かないと判断して破棄し、本アプリとして構想をやり直した。

## できること

- `react-leaflet` + `leaflet` + OpenStreetMap標準タイルによる実地図表示
- ブラウザのGeolocation API(`watchPosition`)による現在地のリアルタイム追跡、
  地図上への現在地マーカー表示
- 現在地の危険度を「危険/注意/判定エリア外」の3段階でバッジ表示。判定方法は
  久留米市内と市外で異なる
  - **久留米市内**: 浸水想定区域データは使わず、久留米アメダスの実測1時間雨量と
    気象庁の気象警報(大雨警報・洪水警報・土砂災害警戒情報)だけで判定する。
    1時間雨量20mm以上または大雨警報で「注意」、50mm以上または洪水警報・
    土砂災害警戒情報で「危険」(警報・雨量は危険度を引き上げる方向にのみ働き、
    出ていない=安全を意味しない)
  - **久留米市外**: 従来通り、現在地と危険エリア(円・多角形)を照合し、
    浸水想定深ランクによる危険度で判定する(判定自体は全件データが対象)
- 浸水想定区域を久留米市内外問わず地図全体に薄い色(赤・オレンジ)で表示する。
  久留米市内の区域は固定の浸水想定深ランクではなく、バッジと同じ基準(今の雨量・
  警報)に連動した色で塗る(大雨になるほど赤くなる)。久留米市外の区域は
  浸水想定深ランクによる固定の色分け
- 危険エリアの地図上への描画は、現在表示中の範囲(+余白)に重なるものだけに絞り込む。
  約14.7万件を常に全部描画しようとするとブラウザが応答不能になるため、
  パン・ズームのたびに表示範囲を取り直して絞り込みをやり直す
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
形式チェック)、`zoneBbox.js`(バウンディングボックス計算・矩形重なり判定)、
`zoneRenderGroups.js`(表示範囲内zoneのレイヤーグループ化)、
`routing.js`(避難所ルート探索の各関数)、`warningEscalation.js`(警報エリア状態の
抽出・雨量/警報による危険度引き上げ)、`rainfallData.js`(アメダス観測値の
解析・鮮度判定)、`testScenario.js`(開発用テストシナリオ・URLクエリ上書きの
組み立て)、`useGeolocation.js`の2つの純粋ヘルパー関数(`isGeolocationSupported`・
`describeGeolocationError`)、および`scripts/`配下の生データ変換ロジック
(`build_flood_zones.js`・`fetch_roads.js`・`build_road_graph.js`・
`build_shelters.js`)を対象にした単体テスト。フック本体(`watchPosition`・
`useRainfall`・`useWarnings`のポーリング処理)と地図UI(`HazardMapView.jsx`)は
対象外で、ブラウザでの手動確認とする方針(実機のGPS・DOM依存の挙動や定期fetchは
自動テストで再現しづらいため)。

### ビルド

```bash
npm run build
```

### 気象警報ポーリング

```bash
npm run poll-warnings
```

気象庁の気象警報フィード(VPWW53、福岡県)を10分間隔でポーリングし、久留米市
エリアの大雨警報・洪水警報・土砂災害警戒情報の有無を`public/warnings.json`に
書き出し続けるCLIスクリプト(`scripts/poll_warnings.js`)。常駐プロセスを置ける
環境(自前サーバー等)では、アプリ側の危険度バッジに警報を反映させるために
`npm run dev`(または本番でアプリを配信するプロセス)と**並行して**このプロセスを
動かし続ける必要がある。止めると`warnings.json`の内容がそのまま固まり、アプリは
古い警報状態を表示し続ける。

`npm run poll-warnings -- --once`(`node scripts/poll_warnings.js --once`)は、
常駐させず1回だけ実行してすぐ終了するモード。Vercel/Netlifyのような静的
ホスティング(サーバーに常駐プロセスを置けない)向けに、`.github/workflows/
poll-warnings.yml`がGitHub Actionsのcron(10分おき)でこれを実行し、
`public/warnings.json`が変化していればbotコミット・pushする。push時に
ホスティング側の自動デプロイが走るため、結果的に警報データが定期更新される。

この仕組み上、`public/warnings.json`はビルド時の静的データと同様にgit管理する
(botが定期的にコミットし続ける前提のため、`.gitignore`では除外していない)。
初期状態は警報なしのシードファイルをコミットしてあり、以降はActionsの
コミットで更新され続ける。

## プロジェクト構成

```
src/main.jsx                            エントリーポイント(HazardMapViewを直接レンダリング)
src/features/hazard-map/
  HazardMapView.jsx                     画面本体: 地図・現在地マーカー・危険エリア・危険度バッジ
  HomeScreen.jsx                        起動時のホーム画面(使い方・色分けの凡例・データ出典の説明)
  useGeolocation.js                     navigator.geolocation.watchPositionをラップしたフック
  useGeolocation.test.js                上記の純粋ヘルパー関数のテスト
  hazardZones.js                        架空のテスト用危険エリアデータ(現在は空配列)
  hazardZones.test.js                   上記データの形式チェック
  dangerAssessment.js                   現在地と危険エリアから危険度を判定する純粋関数
  dangerAssessment.test.js              上記のテスト
  zoneBbox.js                           危険エリアのバウンディングボックス計算・矩形重なり判定
                                         (zoneBbox・bboxesOverlap・zonesIntersectingBounds・
                                         excludeZonesOverlappingBounds)
  zoneBbox.test.js                      上記のテスト
  zoneRenderGroups.js                   表示範囲内zoneをレベルごとのマルチポリゴン/円に
                                         グループ化する純粋関数(groupZonesForRendering)
  zoneRenderGroups.test.js              上記のテスト
  routing.js                            現在地から最寄りの安全な避難所までの経路を求める純粋関数
                                         (findNearestNode・isEdgeBlocked・buildSafeRoutingGraph・findSafeRoute)
  routing.test.js                       上記のテスト
  rainfallData.js                       気象庁アメダスの観測値(久留米)を解析・検証する純粋関数
                                         (観測所番号定数・toAmedasTimestamp・isStale・
                                         extractValidatedRainfall1hMm)
  rainfallData.test.js                  上記のテスト
  useRainfall.js                        久留米アメダスの1時間雨量を定期的にfetchするフック
  warningEscalation.js                  警報エリア状態の抽出・久留米市bbox判定・雨量/警報による
                                         危険度引き上げ(getAreaWarningState・isWithinKurumeBbox・
                                         escalateLevelForWarnings)
  warningEscalation.test.js             上記のテスト
  useWarnings.js                        public/warnings.jsonを定期的にfetchするフック
  testScenario.js                       開発用テストシナリオ・URLクエリ上書き(雨量・警報・
                                         テスト位置)の解析・組み立て(本番ビルドでは無効)
  testScenario.test.js                  上記のテスト
scripts/
  build_flood_zones.js                  国土数値情報の生GeoJSONをfloodZones.jsonに変換するCLIスクリプト
  build_flood_zones.test.js             上記の変換ロジックのテスト
  fetch_roads.js                        OpenStreetMap等から久留米市周辺の道路網の生データを取得するCLIスクリプト
  fetch_roads.test.js                   上記の変換ロジックのテスト
  build_road_graph.js                   上記の生データをroadGraph.jsonに変換するCLIスクリプト
  build_road_graph.test.js              上記の変換ロジックのテスト
  fetch_shelters.js                     久留米市の指定避難所データを取得するCLIスクリプト
  build_shelters.js                     上記の生データをshelters.jsonに変換するCLIスクリプト
  build_shelters.test.js                上記の変換ロジックのテスト
public/
  floodZones.json                       build_flood_zones.jsが生成した実際の洪水浸水想定区域データ
                                         (約14.7万件、アプリ起動時にfetchで取得)
  roadGraph.json                        fetch_roads.js → build_road_graph.jsが生成した久留米市周辺の
                                         道路網グラフ(ノード・エッジ、アプリ起動時にfetchで取得)
  shelters.json                         fetch_shelters.js → build_shelters.jsが生成した久留米市周辺の
                                         指定避難所データ(187件、アプリ起動時にfetchで取得)
```

## データ

- **`public/floodZones.json`(約147,677件、実データ)** — 国土数値情報(KSJ)
  ダウンロードサービスが公開する洪水浸水想定区域データ(データ種別`A31a`、
  想定最大規模、河川単位)を結合したもの。久留米市周辺の支流(広川・巨瀬川・
  山ノ井川・小石原川・大刀洗川・高良川・小森野川等、都道府県管理区間)に加え、
  **久留米市最大の水害リスクである筑後川本流(国管理区間)のデータも含む**。
  国管理河川(洪水予報河川・水位周知河川)は都道府県分のデータセットではなく、
  地方整備局単位のデータセットに収録されているため、福岡県分とは別に
  九州地方整備局分をダウンロードする必要がある。浸水深ランク(1〜5)が3以上を
  `danger`、1〜2を`caution`として割り当てているが、これは国の標準的な区分を
  そのまま使った簡易な割り当てであり、実際の危険度評価としての精度を保証する
  ものではない。アプリ内の説明パネルにもこれらの制約を明示している。
  - 生成には`scripts/build_flood_zones.js`を使う。元データは国土数値情報
    ダウンロードサービス(https://nlftp.mlit.go.jp/ksj/)から、データ種別
    「洪水浸水想定区域」(`A31a`)、「想定最大規模」、GeoJSON形式で、
    都道府県管理区間は「福岡県」分、国管理区間は「九州地方整備局」分を
    それぞれダウンロードし、プロジェクトルート直下に
    `A31a-25_40_10_GEOJSON/20_想定最大規模/`・`A31a-25_40_20_GEOJSON/20_想定最大規模/`・
    `A31a-23_89_10_GEOJSON/20_想定最大規模/`として配置する(この3ディレクトリを
    `build_flood_zones.js`が読み込む)。福岡県分と九州地方整備局分の両方に
    同じ河川コードで収録されている国管理河川(矢部川・遠賀川等)については、
    河川コード単位で重複を除外している。配置後に`node scripts/build_flood_zones.js`
    を実行すると`public/floodZones.json`が再生成される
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

これらを使い、現在地から最寄りの、安全に到達できる避難所までのルートを地図上に
表示する。道路区間(線分)と危険エリア(円・多角形)の厳密な交差判定(端点の内外判定+
境界との交差判定、円は中心からの最短距離)で危険エリアにかかる区間を除いたグラフを
作り、ダイクストラ法で最短経路を求める、という設計。現在地(のスナップ先ノード)自体が
危険エリア内にある場合は、そこから脱出できるよう、各区間についてその区間が交差する
危険エリアのうち「出発側のノードが元から含まれていたエリア」を除いたものが他になければ
通行可能とする(そのエリア以外の危険エリアに区間がかかっていたり、脱出先が別の理由で
危険だったりすれば通行不能のまま)。

頂点数の多い(256以上)巨大なポリゴン(筑後川本流など)については、交差判定を全走査
ではなく辺自身の空間インデックスで絞り込んで行っている。これにより`buildSafeRoutingGraph`
(道路網・危険エリア読込時に1回だけ行う重い前処理)は実データで平均約1.4秒程度
(マシン負荷により単発計測では1秒台半ばから2秒台まで振れることがある)。

久留米市内の通行可否判定は、危険度バッジ・地図の塗り色と同じ基準(`kurumeRainLevel`
=今の雨量・警報から判定した危険度)に連動している。`kurumeRainLevel`が「危険」の
ときだけ久留米市内の浸水想定区域を通行不可として扱い、それ以外(「注意」「判定エリア
外」)のときは久留米市内を通行可とする(`excludeZonesOverlappingBounds`で除外)。
久留米市外は雨量・警報データが無いため、従来通り常に通行不可のまま。この判定基準が
変わる(「危険」をまたぐ)たびに`buildSafeRoutingGraph`を作り直すため、約1.4秒の
再計算が雨量ポーリングのたびではなく閾値をまたいだときだけ走る。

外部のリアルタイム災害データとして、以下の2種類を使う。いずれも判定を引き上げる
方向にのみ働くもので、出ていない・取得できないことが安全を意味するわけではない。

- **気象警報**(久留米市を対象に大雨警報・洪水警報・土砂災害警戒情報) —
  `scripts/poll_warnings.js`が気象庁の警報フィードを定期的にポーリングして
  `public/warnings.json`に書き出し、アプリ側(`useWarnings.js`)がそれをポーリングして
  危険度バッジに反映する(詳細は後述の「気象警報ポーリング」を参照)
- **実測雨量**(久留米アメダスの1時間雨量) — アプリ側(`useRainfall.js`)が
  気象庁の`latest_time.txt`(最新観測時刻)・アメダス観測値API
  (`https://www.jma.go.jp/bosai/amedas/data/map/<timestamp>.json`)を既定5分間隔で
  直接fetchし、久留米観測所(観測所番号`82306`)の1時間雨量を取得する。観測時刻が
  既定30分より古い場合は更新停止とみなしエラー扱いにする(`isStale`)。品質フラグが
  立っている値・欠測は採用しない(`extractValidatedRainfall1hMm`)

これら2つを`escalateLevelForWarnings`で合成し、久留米市内の危険度バッジ・地図の
塗り色・避難所ルートの通行可否判定に反映する(前述の`kurumeRainLevel`)。
河川水位との連携は、この基盤ができた後の別サブプロジェクトとして扱う予定で、
現時点では未実装。

開発時には、実際の雨や警報を待たずに動作確認できるよう、`import.meta.env.DEV`
(本番ビルドでは無効)でのみ有効なテストツールを用意している。URLクエリパラメータ
(`?rain=`・`?heavyRain=`・`?flood=`・`?landslide=`・`?lat=`&`?lng=`、詳細は
`testScenario.js`のコメント参照)で雨量・警報・現在地を上書きできるほか、画面右上の
🧪ボタンから、代表的な状況(`TEST_SCENARIOS`)への切り替えや、位置情報の許可なしで
現在地を久留米市内の固定座標に切り替えるボタンをGUIで操作できる。

## 既知の制限・今後の課題

- 浸水深ランクによる`danger`/`caution`の割り当て(久留米市外の判定)、および
  雨量・警報のしきい値による判定(久留米市内の判定)はいずれも簡易なものであり、
  実際の防災判断・避難判断に使える精度の危険度評価ではない
- 久留米市の行政境界データを持たないため、`isWithinKurumeBbox`は緯度経度の矩形
  (bbox)による近似で市内/市外を判定している。市境付近では実際の行政区域と
  ずれることがある
- 気象警報・実測雨量(久留米アメダス)は久留米市内の危険度バッジに反映されるが、
  河川水位など他の外部リアルタイム災害データとはまだ連携していない
- `npm run build`は`public/`配下をそのまま`dist/`にコピーするため、ビルド時点の
  `public/warnings.json`の中身がそのままビルドに焼き付く。自前サーバー等で
  `npm run poll-warnings`を常時動かして配信する運用ならこれは問題にならないが、
  Vercel/Netlifyのような静的ホスティングでビルド1回きりにすると、以後
  `warnings.json`が更新されなくなる(例えば`flood: true`の状態でビルドすると、
  デプロイ後ずっと危険表示のままになる)。これを避けるため、`.github/workflows/
  poll-warnings.yml`がGitHub Actionsのcronで定期的に再ポーリング・再コミットし、
  push経由でホスティング側の自動再デプロイを誘発する運用にしている
  (10分おき。頻度を上げるとホスティング側のビルド時間/デプロイ回数の上限を
  圧迫する可能性があるため、必要に応じて調整する)
- `react-leaflet`/`@react-leaflet/core`はHippocratic License 2.1で配布されており、
  OSI承認オープンソースライセンスではない。一般公開する前に確認が必要
- OpenStreetMapの標準タイルサーバーは個人・低頻度の利用を想定した無料サービスで、
  高頻度・商用規模のアクセスには適さない。実際に住民向けに公開する段階では
  タイル提供元の見直し(有料プランや自前ホスティング等)が必要になる可能性がある
- 実際の浸水想定区域データの読込が完了するまで(または読込に失敗した場合)は避難所
  ルートを表示しない。また避難所データには対応災害種別の情報が含まれておらず、
  選ばれた避難所が実際にその災害(洪水等)に対応しているかは確認していない
- `public/floodZones.json`(約87MB)はgitリポジトリのサイズを大きく増やしており、
  GitHubの1ファイルあたりのpush上限(100MB)に近い。座標の小数点以下桁数を
  6桁(約0.11m精度、元データのメッシュ解像度より十分細かい)に丸め、使っていない
  `name`フィールドを出力から削除することで約101MBから約87MBまでは削減したが、
  今後データが増えると再び上限に近づくおそれがあり、ポリゴンの頂点間引き(Douglas-Peucker等)や
  Git LFS・外部ストレージへの移行を今後の選択肢として検討する必要がある
