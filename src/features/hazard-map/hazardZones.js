// テスト用の固定危険エリアデータ(架空の座標・名称、久留米市周辺)。
// 国土数値情報による実際の洪水浸水想定区域データ(public/floodZones.json、
// 約99,457件)とHazardMapView.jsxで結合して使われる。こちらは実データ導入前
// からの名残で、動作確認用として残っている(実在の地形とは無関係)。
// 円形のテストゾーン3件(zone-river-main・zone-river-sub・zone-kosen)は、
// 実データの不規則な形状と紛らわしい(大きな円として目立ってしまう)ため削除した。
export const hazardZones = [
  {
    id: 'zone-lowland',
    name: '低地浸水想定区域(テストデータ)',
    level: 'caution',
    shape: {
      type: 'polygon',
      points: [
        [33.3100, 130.5000],
        [33.3150, 130.5000],
        [33.3150, 130.5100],
        [33.3100, 130.5100],
      ],
    },
  },
];
