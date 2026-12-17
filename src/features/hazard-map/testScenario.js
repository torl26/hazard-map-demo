// 開発時に「大雨が降っている」状況を再現してテストするための、URLクエリパラメータ
// 解析ロジック。DOM・ブラウザAPIに依存しない純粋関数のみで構成する(単体テストしやすくするため)。
// 本番ビルドで使われないことの保証は呼び出し側(import.meta.env.DEV判定)の責務とする。

// 指定可能なクエリパラメータ:
//   ?rain=60        … 1時間雨量(mm)をこの値で上書きする(実際のアメダス取得値を無視する)
//   ?heavyRain=1     … 大雨警報が出ている状態を上書きする(0でfalse、それ以外でtrue)
//   ?flood=1         … 洪水警報が出ている状態を上書きする
//   ?landslide=1     … 土砂災害警戒情報が出ている状態を上書きする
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

  return result;
}
