// Pure conversion logic for 国土数値情報 洪水浸水想定区域 GeoJSON features
// into this app's zone format: { id, name, level, shape }.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export function isWithinBbox(lat, lng, bbox) {
  return lat >= bbox.minLat && lat <= bbox.maxLat && lng >= bbox.minLng && lng <= bbox.maxLng;
}

function getPolygons(geometry) {
  return geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
}

export function featureIntersectsBbox(feature, bbox) {
  return getPolygons(feature.geometry).some((rings) =>
    rings.some((ring) => ring.some(([lng, lat]) => isWithinBbox(lat, lng, bbox)))
  );
}

// 6 decimal places (~0.11m at this latitude) is well beyond the source
// mesh data's actual resolution, so rounding to it loses no real precision
// while meaningfully shrinking the generated file (fewer digits per
// coordinate across ~3.5 million points).
function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

export function convertFeatureToZones(feature, featureIndex) {
  const { A31a_201: code, A31a_205: rank } = feature.properties;
  const level = rank >= 3 ? 'danger' : 'caution';

  // flatMap keeps each polygon's original index as ringIndex even when
  // an empty polygon is skipped, so ids stay stable.
  return getPolygons(feature.geometry).flatMap((rings, ringIndex) => {
    if (!rings || rings.length === 0 || rings[0].length === 0) return [];
    return [{
      id: `flood-${code}-${featureIndex}-${ringIndex}`,
      level,
      shape: {
        type: 'polygon',
        points: rings[0].map(([lng, lat]) => [round6(lat), round6(lng)]),
      },
    }];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const KURUME_BBOX = { minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 };
  const RAW_DIRS = [
    'A31a-25_40_10_GEOJSON/20_想定最大規模',
    'A31a-25_40_20_GEOJSON/20_想定最大規模',
    'A31a-23_89_10_GEOJSON/20_想定最大規模',
  ];

  // 国管理河川(洪水予報河川)は都道府県分のファイルと地方整備局分のファイルの
  // 両方に同じ河川コードで収録されている場合があるため、河川コード単位で
  // 重複を除く(先に処理したディレクトリのデータを優先する)。
  const seenRiverCodes = new Set();
  const zones = [];
  for (const dir of RAW_DIRS) {
    for (const filename of fs.readdirSync(dir)) {
      if (!filename.endsWith('.geojson')) continue;
      const data = JSON.parse(fs.readFileSync(path.join(dir, filename), 'utf8'));
      const riverCode = data.features[0]?.properties.A31a_201;
      if (seenRiverCodes.has(riverCode)) continue;
      seenRiverCodes.add(riverCode);
      data.features.forEach((feature, featureIndex) => {
        if (featureIntersectsBbox(feature, KURUME_BBOX)) {
          zones.push(...convertFeatureToZones(feature, featureIndex));
        }
      });
    }
  }

  fs.writeFileSync('public/floodZones.json', JSON.stringify(zones));
  console.log(`Wrote ${zones.length} flood zones to public/floodZones.json`);
}
