// Polls the JMA (Japan Meteorological Agency) extra feed for the latest
// VPWW53 warning bulletin of the Fukuoka prefecture office, extracts the
// warning kinds for the Kurume city area, and writes public/warnings.json.
// Regex-based extraction, same approach as fetch_roads.js.

import fs from 'fs';
import { fileURLToPath } from 'url';

const FEED_URL = 'https://www.data.jma.go.jp/developer/xml/feed/extra.xml';
const OFFICE_CODE = '400000';
const AREA_CODE = '4020300';
const POLL_INTERVAL_MS = 10 * 60 * 1000;
const OUTPUT_PATH = 'public/warnings.json';
const MUNICIPALITY_SECTION_TYPE = '気象警報・注意報（市町村等）';

// Returns the href of the first feed entry whose link points at the VPWW53
// bulletin for the given office. The feed lists newest entries first.
export function findLatestDocumentUrl(feedXmlText, officeCode) {
  const suffix = `_VPWW53_${officeCode}.xml`;
  for (const match of feedXmlText.matchAll(/<link\b([^>]*)\/?>/g)) {
    const href = match[1].match(/\bhref="([^"]*)"/)?.[1];
    if (href && href.endsWith(suffix)) {
      return href;
    }
  }
  return null;
}

// Extracts the warning flags for one municipality area from a VPWW53
// bulletin. Only the municipality-level Information block is considered.
export function parseMunicipalityWarnings(documentXmlText, areaCode) {
  const noWarnings = { heavyRain: false, flood: false, landslide: false };

  const sectionRegex = new RegExp(
    `<Information\\b[^>]*type="${MUNICIPALITY_SECTION_TYPE}"[^>]*>([\\s\\S]*?)</Information>`
  );
  const section = documentXmlText.match(sectionRegex)?.[1];
  if (!section) return noWarnings;

  for (const itemMatch of section.matchAll(/<Item>([\s\S]*?)<\/Item>/g)) {
    const item = itemMatch[1];
    const itemAreaCode = item.match(/<Area>[\s\S]*?<Code>([^<]*)<\/Code>[\s\S]*?<\/Area>/)?.[1];
    if (itemAreaCode !== areaCode) continue;

    const kindNames = [...item.matchAll(/<Kind>[\s\S]*?<Name>([^<]*)<\/Name>[\s\S]*?<\/Kind>/g)].map(
      (m) => m[1]
    );
    const hasHeavyRain = kindNames.some((name) => name.includes('大雨警報'));
    return {
      heavyRain: hasHeavyRain,
      flood: kindNames.some((name) => name.includes('洪水警報')),
      // 土砂災害警戒情報 is one name; the other form is 大雨警報(土砂災害).
      landslide: kindNames.some(
        (name) =>
          name.includes('土砂災害警戒情報') || (name.includes('大雨警報') && name.includes('土砂災害'))
      ),
    };
  }
  return noWarnings;
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status} for ${url}`);
  }
  return response.text();
}

// Runs one poll. On any failure the error is logged and the existing
// warnings.json is left untouched, so the last known state stays in place.
async function pollOnce() {
  try {
    const feedText = await fetchText(FEED_URL);
    const documentUrl = findLatestDocumentUrl(feedText, OFFICE_CODE);
    if (!documentUrl) {
      throw new Error(`No VPWW53 bulletin for office ${OFFICE_CODE} in feed`);
    }
    const documentText = await fetchText(documentUrl);
    const result = parseMunicipalityWarnings(documentText, AREA_CODE);
    const output = { fetchedAt: new Date().toISOString(), areas: { [AREA_CODE]: result } };
    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output));
    console.log(`Wrote ${OUTPUT_PATH} at ${output.fetchedAt}`);
  } catch (error) {
    console.error(`Poll failed, keeping existing ${OUTPUT_PATH}:`, error.message);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  pollOnce();
  setInterval(pollOnce, POLL_INTERVAL_MS);
}
