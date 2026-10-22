// テスト用の固定危険エリアデータ(架空の座標・名称、久留米市周辺)。
// 国土数値情報による実際の洪水浸水想定区域データ(public/floodZones.json、
// 約99,457件)とHazardMapView.jsxで結合して使われる。こちらは実データ導入前
// からの名残で、動作確認用として残っている(実在の地形とは無関係)。
export const hazardZones = [
  {
    id: 'zone-river-main',
    name: '河川氾濫想定区域(テストデータ・架空)',
    level: 'danger',
    shape: { type: 'circle', center: [33.3192, 130.5083], radiusM: 800 },
  },
  {
    id: 'zone-river-sub',
    name: '支流氾濫注意区域(テストデータ)',
    level: 'caution',
    shape: { type: 'circle', center: [33.3050, 130.5200], radiusM: 1200 },
  },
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
  {
    id: 'zone-kosen',
    name: '久留米高専周辺氾濫想定区域(テストデータ)',
    level: 'danger',
    shape: { type: 'circle', center: [33.335373, 130.509216], radiusM: 500 },
  },
];
