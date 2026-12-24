// 開発時に「大雨が降っている」状況を再現してテストするための、URLクエリパラメータ
// 解析ロジック。DOM・ブラウザAPIに依存しない純粋関数のみで構成する(単体テストしやすくするため)。
// 本番ビルドで使われないことの保証は呼び出し側(import.meta.env.DEV判定)の責務とする。

// 指定可能なクエリパラメータ:
//   ?rain=60        … 1時間雨量(mm)をこの値で上書きする(実際のアメダス取得値を無視する)
//   ?heavyRain=1     … 大雨警報が出ている状態を上書きする(0でfalse、それ以外でtrue)
//   ?flood=1         … 洪水警報が出ている状態を上書きする
//   ?landslide=1     … 土砂災害警戒情報が出ている状態を上書きする
//   ?lat=..&lng=..   … 現在地をこの座標に固定する(実際のGPS取得値を無視する)。
//                      位置情報の許可なしでもバッジ・避難所ルートの挙動を確認できる
//                      ようにするためのもの。両方そろっていないと上書きされない。
// いずれも省略時はundefinedを返し、「上書きしない(実データをそのまま使う)」を表す。
export function parseTestOverrides(search) {
  const params = new URLSearchParams(search);
  const result = {};

  if (params.has('rain')) {
    const value = Number(params.get('rain'));
    if (!Number.isNaN(value)) {
      result.rain = value;
    }
  }

  for (const key of ['heavyRain', 'flood', 'landslide']) {
    if (params.has(key)) {
      result[key] = params.get(key) !== '0';
    }
  }

  if (params.has('lat') && params.has('lng')) {
    const lat = Number(params.get('lat'));
    const lng = Number(params.get('lng'));
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
      result.position = { lat, lng };
    }
  }

  return result;
}

// 開発用シナリオ切替UI向けの、久留米市内の固定テスト座標(日吉校区付近)。
// 位置情報の許可なしでも、避難所ルート・バッジの挙動をこの座標で確認できるようにする。
// 最寄りの避難所(日吉校区コミュニティセンター)からは約370m離れており、現在地マーカーと
// ルートの線がどちらも重ならず見えるようにこの距離を選んでいる(市役所のすぐそば(約16m)
// だと、避難所マーカーの真上に現在地マーカーが重なって見えなくなるため避けた)。
export const DEV_TEST_POSITION = { lat: 33.3152, lng: 130.5113 };

// 既存のクエリ文字列に対して、position(lat/lng)を追加・上書きしたクエリ文字列を返す
// (他のパラメータ(rain等)はそのまま保持する)。既にlat/lngが含まれていれば置き換える。
export function withTestPosition(search, position) {
  const params = new URLSearchParams(search);
  params.delete('lat');
  params.delete('lng');
  params.set('lat', String(position.lat));
  params.set('lng', String(position.lng));
  return `?${params.toString()}`;
}

// 開発用シナリオ切替UI(HazardMapView.jsx)向けの、名前付きシナリオ一覧。
// 実際に大雨が降るのを待たずに、危険度バッジ・避難所ルートの挙動を
// 代表的な状況で確認できるようにするためのもの。
// 各overridesはparseTestOverridesが返す形と揃えてあり、toQueryString()で
// 生成したクエリ文字列をparseTestOverridesに渡すと同じoverridesが得られる
// (=このURLに遷移すれば同じ状況を再現できる)。
export const TEST_SCENARIOS = [
  {
    id: 'real',
    label: '実測(オーバーライドなし)',
    overrides: {},
    toQueryString() {
      return '';
    },
  },
  {
    id: 'normal',
    label: '平常(雨量0mm・警報なし)',
    overrides: { rain: 0, heavyRain: false, flood: false, landslide: false },
    toQueryString() {
      return '?rain=0&heavyRain=0&flood=0&landslide=0';
    },
  },
  {
    id: 'caution',
    label: '注意(雨量25mm・大雨警報あり)',
    overrides: { rain: 25, heavyRain: true, flood: false, landslide: false },
    toQueryString() {
      return '?rain=25&heavyRain=1&flood=0&landslide=0';
    },
  },
  {
    id: 'danger',
    label: '危険(雨量55mm・洪水/土砂災害警戒あり)',
    overrides: { rain: 55, heavyRain: true, flood: true, landslide: true },
    toQueryString() {
      return '?rain=55&heavyRain=1&flood=1&landslide=1';
    },
  },
];
