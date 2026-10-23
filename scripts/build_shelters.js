// Pure conversion logic for 国土地理院 指定避難所 GeoJSON features
// into this app's shelter format: { id, name, lat, lng }.

import fs from 'fs';
import { fileURLToPath } from 'url';
import { isWithinBbox } from './build_flood_zones.js';

export function convertFeatureToShelter(feature, index) {
  if (feature.geometry.type !== 'Point') return null;
  const { name } = feature.properties;
  if (!name) return null;

  const [lng, lat] = feature.geometry.coordinates;
  return { id: `shelter-${index}`, name, lat, lng };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const KURUME_BBOX = { minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 };

  const data = JSON.parse(fs.readFileSync('scripts/.cache/raw-shelters.json', 'utf8'));

  const shelters = data.features
    .filter((feature) => {
      const [lng, lat] = feature.geometry.coordinates;
      return isWithinBbox(lat, lng, KURUME_BBOX);
    })
    .map((feature, index) => convertFeatureToShelter(feature, index))
    .filter((shelter) => shelter !== null);

  fs.writeFileSync('public/shelters.json', JSON.stringify(shelters));
  console.log(`Wrote ${shelters.length} shelters to public/shelters.json`);
}
