# 河川浸水想定区域データ統合 設計書

## 背景・目的

このアプリは現在、`hazardZones.js`に手書きした架空のテストデータ（円・多角形）で
「現在地の危険度」を判定・表示している。最終目標である「リアルタイムハザードマップ」
に向けた最初のサブプロジェクトとして、本スペックでは**実際の河川浸水想定区域データ
を取り込み、テストデータの代わりに(正確には、テストデータに加えて)危険エリアとして
表示する**ことを対象にする。

避難所データ・ルート計算は、この後の別サブプロジェクトで扱う。

## 調査結果・制約

- 国土交通省「川の防災情報」のリアルタイム水位データは、一般財団法人 河川情報センター
  経由の有償サービス（水防災オープンデータ提供サービス）でのみ機械取得可能で、個人
  プロジェクトでは利用しない。本サブプロジェクトでは**リアルタイム水位は扱わず**、
  無料でダウンロードできる**洪水浸水想定区域（想定最大規模、静的データ）**のみを扱う
- このデータは国土数値情報（KSJ）ダウンロードサービスから、都道府県単位・河川単位で
  GeoJSON形式でダウンロードできる（データ種別コード`A31a`）
- **久留米市を流れる本流「筑後川」自体のデータは、今回ダウンロードできた2つの
  データセット（`A31a-25_40_10_GEOJSON`・`A31a-25_40_20_GEOJSON`、どちらも福岡県・
  想定最大規模）には含まれていなかった**。含まれるのは久留米市周辺の支流（広川・
  巨瀬川・山ノ井川・小石原川・大刀洗川・高良川・小森野川等、久留米市のbounding box
  内だけで約99,122件のポリゴン）。筑後川本流は国管理区間の別データセットに属する
  と見られ、今回は追わない（将来必要になれば別途調査する）
- 各ポリゴンは5点の単純な長方形（ラスターセルをベクトル化したもの）で、ポリゴン1つ
  あたりの頂点数は少なく、`isPointInPolygon`での判定コストは無視できる
  （99,122件でも1回の位置更新あたり数ミリ秒程度）。複雑な空間インデックスや
  ポリゴン統合（dissolve）は不要
- 浸水深ランク（属性`A31a_205`、値1〜5）の内訳（久留米市bbox内）:
  ランク1(0.5m未満)=65,560、ランク2(0.5〜3m未満)=27,508、ランク3(3〜5m未満)=5,325、
  ランク4(5〜10m未満)=661、ランク5(10〜20m未満)=68
- 全ランクを含める方針とする(約99,122件、JSON化すると概算18MB程度)

## スコープ

**対象:**
- ダウンロード済みの生GeoJSONファイル群から、久留米市のbounding box内のポリゴンを
  抽出し、浸水深ランクを`caution`/`danger`に変換する一回限りの変換スクリプト
- 変換結果を`public/floodZones.json`として書き出し、アプリ起動後に非同期で取得して
  危険度判定・地図表示に組み込む
- 取得失敗時のフォールバック（既存のテストデータのみで動作継続）

**対象外（やらないこと）:**
- リアルタイム水位データとの連携（有償サービスが必要なため見送り）
- 筑後川本流のデータ（今回のダウンロードに含まれていなかったため）
- 避難所データ・ルート計算
- ポリゴンの統合・簡略化（dissolve）— 性能上不要と判明したため

## アーキテクチャ・ファイル構成

```
(gitignore対象、プロジェクトルート直下、ダウンロードしたまま)
A31a-25_40_10_GEOJSON/20_想定最大規模/*.geojson
A31a-25_40_20_GEOJSON/20_想定最大規模/*.geojson

scripts/
  build_flood_zones.js       変換ロジック(純粋関数)+CLI実行部
  build_flood_zones.test.js  変換ロジックのテスト

public/
  floodZones.json            変換結果(コミット対象、約18MB)

src/features/hazard-map/
  hazardZones.js             既存の架空テストデータ(無変更)
  HazardMapView.jsx          floodZones.jsonを非同期取得し、hazardZonesと結合して使う
```

### 各ファイルの役割

- **`scripts/build_flood_zones.js`** — 純粋関数`convertFeatureToZones(feature)`と
  `isWithinBbox(lat, lng, bbox)`をエクスポートする。CLI実行部は、2つの生GeoJSON
  フォルダ配下の全`.geojson`ファイルを読み込み、各フィーチャーについて
  bounding box判定→通過したものだけをzone形式に変換し、`public/floodZones.json`
  に書き出す。
  - `convertFeatureToZones(feature)`: GeoJSONの1 feature(`Polygon`または
    `MultiPolygon`)を受け取り、`hazardZones.js`と同じ形式の zone配列を返す
    （`Polygon`なら1件、`MultiPolygon`ならリングごとに複数件。穴(2つ目以降の
    リング)は無視する）。`A31a_205`(浸水深ランク)が3以上なら`level:'danger'`、
    1〜2なら`level:'caution'`とする。`id`は`` `flood-${A31a_201}-${featureIndex}-${ringIndex}` ``
    のように、ファイル内で一意になるよう生成する。`name`は
    `` `${A31a_202}(浸水想定区域)` ``とする
  - `isWithinBbox(lat, lng, bbox)`: 久留米市のbounding box
    `{ minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 }`
    内かどうかを判定する（過去の道路網グラフプロジェクトで算出した久留米市行政境界
    のbounding boxをそのまま流用する）。ポリゴンの頂点のうち1つでもbbox内にあれば
    対象に含める(ポリゴン全体がbbox内にある保証はないが、小さな長方形セルなので
    実用上問題ない)

- **`public/floodZones.json`** — `[{id, name, level, shape}, ...]`形式の配列
  （`hazardZones.js`の`hazardZones`配列と同じ要素形状）。`import`文ではなく
  `fetch('/floodZones.json')`で実行時に取得する（Viteの`public/`配下はビルド時に
  そのまま`dist/`直下にコピーされ、JSバンドルには含まれない）

- **`HazardMapView.jsx`の変更点** —
  マウント時に`fetch('/floodZones.json')`を実行し、取得できたら
  `hazardZones`配列と結合(`[...hazardZones, ...floodZones]`)して
  `assessDangerAtPoint`・地図描画の両方に渡す。取得中・失敗時の状態を
  `floodZonesStatus: 'loading'|'done'|'error'`のように管理し、失敗しても
  `hazardZones`(テストデータ)のみで動作を継続する

## データフロー

```
(一回限り、手動実行)
build_flood_zones.js CLI実行
  → 生GeoJSONファイル群を読み込み
  → 久留米市bbox内のフィーチャーのみ convertFeatureToZones() で変換
  → public/floodZones.json に書き出し (約99,122件、約18MB)

(アプリ実行時、毎回)
HazardMapView マウント
  → useGeolocation() で現在地取得開始(既存のまま)
  → 並行して fetch('/floodZones.json') を開始
  → 取得できたら hazardZones と結合してstateに保持
  → 取得失敗時は hazardZones のみを使い、失敗の旨を控えめに表示
  → 現在地が更新されるたびに assessDangerAtPoint(lat, lng, [...hazardZones, ...floodZones]) を実行
  → 地図上には hazardZones と floodZones の両方をオーバーレイ表示
```

## エラーハンドリング

- `fetch('/floodZones.json')`が失敗（ネットワークエラー・404等）した場合:
  `floodZonesStatus`を`'error'`にし、画面上部に「実際の浸水想定区域データの
  読込に失敗しました（テストデータのみ表示中）」という控えめな通知を表示する。
  現在地の危険度判定自体は`hazardZones`(テストデータ)だけで継続し、アプリを
  止めない
- JSON解析に失敗した場合も同様に`'error'`状態として扱う

## テスト

- `build_flood_zones.test.js`: `convertFeatureToZones()`について、
  `Polygon`形状の変換、`MultiPolygon`形状の複数zoneへの展開、穴ありポリゴンで
  穴(2つ目以降のリング)が無視されること、ランク3以上が`danger`・1〜2が
  `caution`になること、を検証する。`isWithinBbox()`についても境界値を含めて
  検証する
- CLI実行部（ファイルI/O）自体はテスト対象外（`fetch_roads.js`・
  `build_road_graph.js`と同じ方針、手動実行前提の一回限りスクリプトのため）
- `HazardMapView.jsx`の`fetch`呼び出し・結合ロジックはブラウザでの手動確認とする
  （既存のGeolocation関連コードと同じ方針）

## リスク・注意点

- `public/floodZones.json`(約18MB)はgitリポジトリのサイズを大きく増やす。
  将来的にホスティング容量やクローン時間が問題になれば、Git LFSや外部ストレージ
  への移行を検討する余地がある（今回は見送る）
- 筑後川本流のデータが欠けているため、実際には久留米市で最もリスクの高い氾濫源が
  地図に表示されない。これは利用者に誤った安心感を与えうる既知の制約であり、
  README等で明示する
- 浸水深ランク→`caution`/`danger`の閾値(3m)は国の標準的な区分をそのまま使った
  簡易な割り当てであり、実際の危険度評価としての精度を保証するものではない
  （テストデータと同様、本番の防災判断に使う想定ではないことをアプリ内の
  説明パネルに追記する）
