# hazard-map-demo

久留米市の道路網をグラフとして可視化し、各交差点の「重要度」と「削除した場合の安全度」を
グラフ理論で分析するReactアプリケーション。

[Bas-Graph](https://github.com/torl26/Bas-Graph)（バス停・駅グラフ可視化アプリ）の
`hazard-map-road-graph`ブランチで作ったハザードマップ機能のプロトタイプを、
バス停アプリから完全に独立させて切り出したもの。コード・依存関係・ビルド成果物を
一切共有しない単独のプロジェクト。

## できること

- 久留米市内の道路網(OpenStreetMap由来、32,909交差点)をグラフとして可視化
  ([sigma.js](https://www.sigmajs.org/) / [react-sigma](https://sigma-js.github.io/react-sigma/))
- 実際の緯度経度でノードを配置し、道路の接続関係を線で表示
- 重要度スコア(次数中心性・媒介中心性)を計算し、**円の色のグラデーション(水色→オレンジ)のみ**で
  重要度を表現(円の大きさは一定)
- 関節点(削除するとネットワークが分断される交差点)をTarjanのアルゴリズムで検出し、
  媒介中心性ベースのVitality指標と合わせて「安全 / 注意 / 危険」の削除安全度を判定
- 重要度ランキング・危険度ランキングをパネル表示

## 技術スタック

- [React](https://react.dev/) 18 + [Vite](https://vitejs.dev/)
- [graphology](https://graphology.github.io/)（グラフ構造） + `graphology-metrics` / `graphology-layout-forceatlas2`
- [sigma.js](https://www.sigmajs.org/) / `@react-sigma/core`（グラフ描画）

## セットアップ

```bash
npm install
npm run dev
```

ブラウザで表示されたURL（既定では `http://localhost:5173`）を開き、
「データ読込・描画」ボタンを押すとグラフが表示される。

### テスト

```bash
npm test
```

### ビルド

```bash
npm run build
```

## プロジェクト構成

```
src/main.jsx                        エントリーポイント
src/features/hazard-map/
  RoadGraphView.jsx                 メイン画面・UI（重要度の色分け、危険度ランキング、凡例など）
src/graphAnalysis/
  buildGraph.js                     グラフ構築・重要度スコア計算
  removalSafety.js                  削除安全度判定（関節点・Vitality・最寄り代替拠点）
src/data/roadData.json              道路網データ本体（交差点の座標・接続関係）
```

`buildGraph.js`・`removalSafety.js`は、元々はバス停/駅データと道路データの両方で
共通利用するために書かれたデータセット非依存のロジック（コメントや変数名に
その名残が一部残っている）。このプロジェクトでは道路データのみを対象に使っている。

## データソース

- 道路データ: [OpenStreetMap](https://www.openstreetmap.org/) 経由で取得した久留米市の
  行政境界(bounding box)内の主要道路網(`motorway`〜`residential`、関連する`_link`種別を含む)。
  Overpass APIが取得環境から利用できなかったため、OSM本家API(`/api/0.6/map`)を
  bounding boxで分割して取得し、交差点をノード・道路区間をエッジとするグラフデータに変換した。
  取得・変換スクリプト自体はこのプロジェクトには含まれていない（`roadData.json`は
  固定データとして持ち込んだスナップショット）。

## 既知の制限・今後の課題

- 32,909ノード規模では媒介中心性(betweenness centrality)の計算が実用上重すぎる
  (実測で数十分〜数時間)ため、5,000ノードを超えるグラフでは媒介中心性の計算自体を
  スキップし、次数中心性と関節点判定のみで重要度・危険度を表示している。そのため
  重要度・危険度ランキングは同点が多く、タイブレークが無いためランキングの並びが
  ほぼ意味を持たない。
- `roadData.json`を更新する手段（OSMからの再取得スクリプト）が現状このプロジェクトには
  含まれていない。
- 境界ポリゴンではなくbounding boxで取得しているため、久留米市境界のすぐ外側にある
  近隣自治体の道路が一部混入している可能性がある。
