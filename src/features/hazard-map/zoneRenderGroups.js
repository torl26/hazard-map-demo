// 表示範囲内のzone配列を、Leafletに渡すレイヤー数を抑えるためのグループに
// まとめ直す純粋関数。危険エリアは実データで約14.7万件あり、ビューポートで
// 絞り込んだ後でも場所によっては数百〜数千件が同時に表示範囲に入り得る。
// zoneひとつにつきLeafletのPolygon/Circleレイヤーを1つずつ生成していると、
// パン・ズームのたびにそれだけの数のレイヤー構築が発生して重くなる。
// 多角形(polygon)は同じ危険度レベルどうしなら1つのLeaflet Polygon
// (マルチポリゴン)にまとめて描画でき、形状はそのまま保てる。円(circle)は
// Leaflet側にマルチサークルの仕組みがないため、個別のCircleレイヤーのまま扱う
// (実データにcircle形状のzoneはほぼ無い想定)。
export function groupZonesForRendering(zones) {
  const polygonPositionsByLevel = {};
  const circles = [];

  zones.forEach(zone => {
    if (zone.shape.type === 'circle') {
      circles.push(zone);
      return;
    }
    // Leafletのマルチポリゴン形式はLatLng[polygon数][リング数(穴なら2以上)][点]。
    // 穴は使わないので、zoneごとに外周リング1つだけを持つ配列にする。
    if (!polygonPositionsByLevel[zone.level]) {
      polygonPositionsByLevel[zone.level] = [];
    }
    polygonPositionsByLevel[zone.level].push([zone.shape.points]);
  });

  return { polygonPositionsByLevel, circles };
}
