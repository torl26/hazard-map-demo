// Fetches the Kurume-area road network from OpenStreetMap's main API (not
// Overpass, which is unavailable in this environment), recursively tiling
// the bbox to respect the API's request-size limits, and parses the result
// into a simple { nodes, ways } structure cached to disk for Task 2.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export function splitBboxIntoQuadrants(bbox) {
  const { minLat, minLng, maxLat, maxLng } = bbox;
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;
  return [
    { minLat, minLng, maxLat: midLat, maxLng: midLng },
    { minLat, minLng: midLng, maxLat: midLat, maxLng },
    { minLat: midLat, minLng, maxLat, maxLng: midLng },
    { minLat: midLat, minLng: midLng, maxLat, maxLng },
  ];
}

export function isBboxWithinSizeLimit(bbox, maxSpanDeg) {
  const latSpan = bbox.maxLat - bbox.minLat;
  const lngSpan = bbox.maxLng - bbox.minLng;
  return latSpan <= maxSpanDeg && lngSpan <= maxSpanDeg;
}

const HIGHWAY_TYPES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified',
  'residential', 'living_street', 'motorway_link', 'trunk_link',
  'primary_link', 'secondary_link', 'tertiary_link',
];

// Parses the attribute="value" pairs out of an XML opening tag's inner
// content (the text between the tag name and its closing `>` or `/>`).
// Order-independent, so it doesn't assume e.g. `id` comes before `lat`.
function extractAttrs(tagContent) {
  const attrs = {};
  const attrRegex = /(\w+)="([^"]*)"/g;
  let match;
  while ((match = attrRegex.exec(tagContent))) {
    attrs[match[1]] = match[2];
  }
  return attrs;
}

export function parseOsmXml(xmlText) {
  const nodes = [];
  // Matches the opening tag only (`<node ...>` or `<node .../>`), so this
  // also covers nodes that carry child <tag> elements and aren't self-closing.
  const nodeRegex = /<node\b([^>]*)>/g;
  for (const match of xmlText.matchAll(nodeRegex)) {
    const attrs = extractAttrs(match[1]);
    nodes.push({ id: attrs.id, lat: parseFloat(attrs.lat), lng: parseFloat(attrs.lon) });
  }

  const ways = [];
  const wayRegex = /<way\b([^>]*)>([\s\S]*?)<\/way>/g;
  for (const match of xmlText.matchAll(wayRegex)) {
    const attrs = extractAttrs(match[1]);
    const body = match[2];
    const nodeRefs = [...body.matchAll(/<nd\b([^>]*)\/?>/g)].map((m) => extractAttrs(m[1]).ref);
    const tags = [...body.matchAll(/<tag\b([^>]*)\/?>/g)].map((m) => extractAttrs(m[1]));
    const highway = tags.find((tag) => tag.k === 'highway')?.v ?? null;
    if (highway && HIGHWAY_TYPES.includes(highway)) {
      ways.push({ id: attrs.id, nodeRefs, highway });
    }
  }

  return { nodes, ways };
}

export function mergeOsmTiles(tiles) {
  const nodesById = new Map();
  const waysById = new Map();
  for (const tile of tiles) {
    for (const node of tile.nodes) nodesById.set(node.id, node);
    for (const way of tile.ways) waysById.set(way.id, way);
  }
  return { nodes: [...nodesById.values()], ways: [...waysById.values()] };
}

const MAX_BBOX_SPAN_DEG = 0.02;
const CACHE_DIR = 'scripts/.cache';
const TILE_CACHE_DIR = path.join(CACHE_DIR, 'osm-tiles');
const RAW_ROADS_PATH = path.join(CACHE_DIR, 'raw-roads.json');
const USER_AGENT = 'hazard-map-demo-script/1.0 (educational project)';
const MAX_RETRIES = 5;
const INITIAL_BACKOFF_MS = 2000;

function tileCachePath(bbox) {
  return path.join(TILE_CACHE_DIR, `${bbox.minLat}_${bbox.minLng}_${bbox.maxLat}_${bbox.maxLng}.xml`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOsmXmlForBbox(bbox) {
  const cachePath = tileCachePath(bbox);
  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath, 'utf8');
  }

  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${bbox.minLng},${bbox.minLat},${bbox.maxLng},${bbox.maxLat}`;
  let backoffMs = INITIAL_BACKOFF_MS;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (response.status === 509 && attempt < MAX_RETRIES) {
      await sleep(backoffMs);
      backoffMs *= 2;
      continue;
    }
    if (!response.ok) {
      throw new Error(`OSM API request failed with status ${response.status} for bbox ${JSON.stringify(bbox)}`);
    }
    const xmlText = await response.text();
    fs.mkdirSync(TILE_CACHE_DIR, { recursive: true });
    fs.writeFileSync(cachePath, xmlText);
    return xmlText;
  }
  throw new Error(`OSM API request exhausted retries (509) for bbox ${JSON.stringify(bbox)}`);
}

async function fetchTilesForBbox(bbox) {
  if (isBboxWithinSizeLimit(bbox, MAX_BBOX_SPAN_DEG)) {
    const xmlText = await fetchOsmXmlForBbox(bbox);
    return [parseOsmXml(xmlText)];
  }
  const quadrants = splitBboxIntoQuadrants(bbox);
  const tiles = [];
  for (const quadrant of quadrants) {
    tiles.push(...(await fetchTilesForBbox(quadrant)));
  }
  return tiles;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const KURUME_BBOX = { minLat: 33.2239595, minLng: 130.3852054, maxLat: 33.3683778, maxLng: 130.7318683 };

  const tiles = await fetchTilesForBbox(KURUME_BBOX);
  const merged = mergeOsmTiles(tiles);

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(RAW_ROADS_PATH, JSON.stringify(merged));
  console.log(`Wrote ${merged.nodes.length} nodes and ${merged.ways.length} ways to ${RAW_ROADS_PATH}`);
}
