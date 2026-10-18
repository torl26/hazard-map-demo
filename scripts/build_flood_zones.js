// Pure conversion logic for 国土数値情報 洪水浸水想定区域 GeoJSON features
// into this app's zone format: { id, name, level, shape }.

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

export function convertFeatureToZones(feature, featureIndex) {
  const { A31a_201: code, A31a_202: name, A31a_205: rank } = feature.properties;
  const level = rank >= 3 ? 'danger' : 'caution';

  // flatMap keeps each polygon's original index as ringIndex even when
  // an empty polygon is skipped, so ids stay stable.
  return getPolygons(feature.geometry).flatMap((rings, ringIndex) => {
    if (!rings || rings.length === 0 || rings[0].length === 0) return [];
    return [{
      id: `flood-${code}-${featureIndex}-${ringIndex}`,
      name: `${name}(浸水想定区域)`,
      level,
      shape: {
        type: 'polygon',
        points: rings[0].map(([lng, lat]) => [lat, lng]),
      },
    }];
  });
}
