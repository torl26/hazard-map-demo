# hazard-map-demo

実際の地図(OpenStreetMap)上にユーザーの現在地をリアルタイムに表示し、
固定のテスト用危険エリアデータと照合してその場の危険度を判定・表示するReactアプリケーション。

「一般の住民が実際の避難・災害時に使うリアルタイムハザードマップ」を最終目標とする
構想の、最初のサブプロジェクト。旧バージョンはsigma.js/graphologyによる久留米市の
道路網グラフ可視化ツールだったが、「実際の地図の上に現在地と危険度を重ねて表示する」
という最終形に向かないと判断して破棄し、本アプリとして構想をやり直した。

## できること

- `react-leaflet` + `leaflet` + OpenStreetMap標準タイルによる実地図表示
- ブラウザのGeolocation API(`watchPosition`)による現在地のリアルタイム追跡、
  地図上への現在地マーカー表示
- 現在地と固定のテスト用危険エリア(円・多角形)を照合し、その場の危険度を
  「危険/注意/判定エリア外」の3段階でバッジ表示
- 初回位置取得時に地図を現在地へ自動センタリング(以降はユーザー操作を優先し、
  「現在地に戻る」ボタンで手動再センタリング)
- 位置情報の許可拒否・取得失敗・非対応環境それぞれに応じたエラー表示
  (取得失敗時は再試行ボタン付き)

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
  hazardZones.js                        テスト用の固定危険エリアデータ
  hazardZones.test.js                   上記データの形式チェック
  dangerAssessment.js                   現在地と危険エリアから危険度を判定する純粋関数
  dangerAssessment.test.js              上記のテスト
```

## データ

`hazardZones.js`は実在の地形と無関係な、架空のテスト用危険エリアデータを
ハードコードしている(気象庁・国土交通省等の実データではない)。外部のリアルタイム
災害データとの連携、避難所データ・ルート計算は、この基盤ができた後の別サブ
プロジェクトとして扱う予定で、現時点では未実装。

## 既知の制限・今後の課題

- 外部の実際の災害データ(気象警報・河川水位など)とは連携していない。危険エリアは
  すべて固定のテストデータ
- `react-leaflet`/`@react-leaflet/core`はHippocratic License 2.1で配布されており、
  OSI承認オープンソースライセンスではない。一般公開する前に確認が必要
- OpenStreetMapの標準タイルサーバーは個人・低頻度の利用を想定した無料サービスで、
  高頻度・商用規模のアクセスには適さない。実際に住民向けに公開する段階では
  タイル提供元の見直し(有料プランや自前ホスティング等)が必要になる可能性がある
