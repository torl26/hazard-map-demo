// Fetches the GSI (国土地理院) designated-shelter GeoJSON tile covering Kurume
// City and caches the raw response for build_shelters.js to consume.

import fs from 'fs';

const URL = 'https://cyberjapandata.gsi.go.jp/xyz/sih/10/883/411.geojson';

const response = await fetch(URL);
if (!response.ok) {
  throw new Error(`Failed to fetch ${URL}: ${response.status} ${response.statusText}`);
}
const data = await response.json();

fs.mkdirSync('scripts/.cache', { recursive: true });
fs.writeFileSync('scripts/.cache/raw-shelters.json', JSON.stringify(data));
console.log(`Wrote raw shelter GeoJSON to scripts/.cache/raw-shelters.json`);
