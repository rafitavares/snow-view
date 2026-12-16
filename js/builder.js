// Snow View — monta os dados de uma estação direto no navegador.
// Pistas e teleféricos: OpenStreetMap (API 0.6). Altitudes: swisstopo (swissALTI3D, API de perfil).
// O resultado fica guardado no IndexedDB do aparelho; só é refeito quando você pede.

import { isSnowshoe } from './snowshoe.js?v=20261216b';

export const DATA_VERSION = 3;
const OSM = 'https://api.openstreetmap.org/api/0.6/map.json';
const PROFILE = 'https://api3.geo.admin.ch/rest/services/profile.json';

// --- coordenadas suíças (LV95 <-> WGS84, fórmulas aproximadas oficiais da swisstopo, erro ~1 m) ---
export function toLV95([lat, lon]) {
  const p = (lat * 3600 - 169028.66) / 1e4, l = (lon * 3600 - 26782.5) / 1e4;
  return [
    2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3,
    1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3,
  ];
}
export function toWGS([E, N]) {
  const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  const lam = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3;
  const phi = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3;
  return [phi * 100 / 36, lam * 100 / 36];
}

// Projeção métrica: LV95 na Suíça (precisa para a API da swisstopo); fora dela, plano local em metros
function projection(resort) {
  if ((resort.dem || 'swisstopo') === 'swisstopo') return { fwd: toLV95, inv: toWGS };
  const [lat0, lon0] = resort.center, R = 6371008.8, k = Math.cos(lat0 * Math.PI / 180);
  return {
    fwd: ([la, lo]) => [(lo - lon0) * Math.PI / 180 * R * k, (la - lat0) * Math.PI / 180 * R],
    inv: ([x, y]) => [lat0 + y / R * 180 / Math.PI, lon0 + x / (R * k) * 180 / Math.PI],
  };
}

// Altitudes pelo Open Topo Data (EU-DEM 25 m): até 100 pontos por consulta, 1 consulta por segundo
const OTD = 'https://api.opentopodata.org/v1/';
let otdLast = 0;
async function otdElevations(dataset, latlngs) {
  const out = [];
  for (let i = 0; i < latlngs.length; i += 100) {
    const chunk = latlngs.slice(i, i + 100);
    const wait = otdLast + 1150 - Date.now(); if (wait > 0) await new Promise((s) => setTimeout(s, wait));
    const j = await retry(async () => {
      otdLast = Date.now();
      const r = await fetch(OTD + dataset, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locations: chunk.map(([a, b]) => `${a.toFixed(6)},${b.toFixed(6)}`).join('|'), interpolation: 'cubic' }) });
      if (!r.ok) throw new Error('opentopodata ' + r.status);
      return r.json();
    }, 6);
    for (const x of j.results) out.push(x.elevation);
  }
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const polyLen = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };
function resample(pts, n) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const L = cum.at(-1), out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const t = L * k / (n - 1);
    while (j < pts.length - 2 && cum[j + 1] < t) j++;
    const f = (t - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
    out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f]);
  }
  return out;
}
// Linha central de uma pista desenhada como área: divide o contorno nos dois pontos mais distantes
// (topo e base) e tira a média das duas bordas.
function centerline(ring) {
  const r = ring.slice(0, -1);
  let bi = 0, bj = 0, bd = 0;
  for (let i = 0; i < r.length; i++) for (let k = i + 1; k < r.length; k++) {
    const d = dist(r[i], r[k]); if (d > bd) { bd = d; bi = i; bj = k; }
  }
  const A = r.slice(bi, bj + 1), B = r.slice(bj).concat(r.slice(0, bi + 1)).reverse();
  const n = Math.max(10, Math.round(Math.max(polyLen(A), polyLen(B)) / 15));
  const ra = resample(A, n), rb = resample(B, n);
  return ra.map((p, i) => [(p[0] + rb[i][0]) / 2, (p[1] + rb[i][1]) / 2]);
}

// tenta de novo com espera crescente (o OpenStreetMap limita muitas consultas seguidas)
async function retry(fn, tries = 6) {
  let err;
  for (let k = 0; k < tries; k++) {
    try { return await fn(); } catch (e) { err = e; await new Promise((s) => setTimeout(s, 1500 * 2 ** k)); }
  }
  throw err;
}
async function pool(items, n, worker) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await worker(items[k], k); } }));
}

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

// Uma consulta só, com pistas e teleféricos (mais leve para o OpenStreetMap)
const fromOverpass = ([w, s, e, n]) => overpass(`[out:json][timeout:60];(way["piste:type"="downhill"](${s},${w},${n},${e});way["piste:type"="sled"](${s},${w},${n},${e});way["aerialway"](${s},${w},${n},${e}););out body;>;out skel qt;`);
async function overpass(q, emptyOk = false) {
  for (let round = 0; round < (emptyOk ? 3 : 1); round++) {
    if (round) await new Promise((r) => setTimeout(r, 15000 * round));
    for (const url of OVERPASS) {
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 70000);
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(typeof window === 'undefined' ? { 'User-Agent': 'snow-view (github.com/rafitavares/snow-view)' } : {}) }, signal: ctl.signal });
        if (!r.ok) { clearTimeout(t); continue; }
        const j = await r.json(); clearTimeout(t);
        if (j.elements && (j.elements.length || (emptyOk && !j.remark))) return j.elements;
      } catch { /* tenta o próximo servidor */ }
    }
  }
  return null;
}

// Perfil de altitude de uma linha (coordenadas métricas): [[distância, altitude, x, y], ...]
async function fetchProfile(line, proj, dem) {
  const L = polyLen(line);
  if (dem !== 'swisstopo') {
    const pts = resample(line, Math.max(2, Math.round(L / 20) + 1));
    const zs = await otdElevations(dem, pts.map(proj.inv));
    let d0 = 0;
    return pts.map((q, i) => { if (i) d0 += dist(pts[i - 1], q); return [d0, zs[i], q[0], q[1]]; }).filter((q) => q[1] != null);
  }
  const nb = Math.min(1000, Math.max(20, Math.round(L / 8)));
  const j = await retry(async () => {
    const r = await fetch(`${PROFILE}?sr=2056&nb_points=${nb}&distinct_points=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'LineString', coordinates: line.map((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]) }),
    });
    if (!r.ok) throw new Error('swisstopo ' + r.status);
    return r.json();
  });
  return j.map((q) => [q.dist, q.alts.COMB ?? q.alts.DTM2, q.easting, q.northing]);
}
// Reamostra o perfil a cada "step" metros: [[distância, altitude, lat, lon], ...]
function evenProfile(pr, proj, step) {
  const Ltot = pr.at(-1)[0], pts = [];
  let j = 0;
  for (let d = 0; d <= Ltot + 1e-6; d += step) {
    while (j < pr.length - 2 && pr[j + 1][0] < d) j++;
    const f = Math.min(1, Math.max(0, (d - pr[j][0]) / ((pr[j + 1][0] - pr[j][0]) || 1)));
    const lerp = (k) => pr[j][k] + (pr[j + 1][k] - pr[j][k]) * f;
    const ll = proj.inv([lerp(2), lerp(3)]);
    pts.push([+d.toFixed(1), +lerp(1).toFixed(1), +ll[0].toFixed(6), +ll[1].toFixed(6)]);
  }
  if (Ltot - pts.at(-1)[0] > 2) {
    const q = pr.at(-1), ll = proj.inv([q[2], q[3]]);
    pts.push([+q[0].toFixed(1), +q[1].toFixed(1), +ll[0].toFixed(6), +ll[1].toFixed(6)]);
  }
  return pts;
}

// Emenda pedaços soltos (pontas a menos de "tol" metros) em linhas contínuas, a mais longa primeiro
function chainLines(segs, tol = 15) {
  const left = segs.filter((s) => s.length > 1).map((s) => s.slice()), out = [];
  while (left.length) {
    let cur = left.shift(), grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const s = left[i], r = () => s.slice().reverse();
        let m = null;
        if (dist(cur.at(-1), s[0]) < tol) m = cur.concat(s.slice(1));
        else if (dist(cur.at(-1), s.at(-1)) < tol) m = cur.concat(r().slice(1));
        else if (dist(cur[0], s.at(-1)) < tol) m = s.concat(cur.slice(1));
        else if (dist(cur[0], s[0]) < tol) m = r().concat(cur.slice(1));
        if (m) { cur = m; left.splice(i, 1); grew = true; break; }
      }
    }
    out.push(cur);
  }
  return out.sort((a, b) => polyLen(b) - polyLen(a));
}

// Rotas oficiais de raquete de neve (swisstopo / Clube Alpino Suíço), só na Suíça
const SNOWSHOE_LAYER = 'ch.swisstopo-karto.schneeschuhrouten';
async function swissSnowshoe([w, s, e, n]) {
  const feats = new Map();
  for (let offset = 0; offset < 2000; offset += 50) {
    const q = new URLSearchParams({ geometryType: 'esriGeometryEnvelope', geometry: [w, s, e, n].join(','), sr: '4326', layers: 'all:' + SNOWSHOE_LAYER,
      tolerance: '0', returnGeometry: 'true', geometryFormat: 'geojson', imageDisplay: '1000,1000,96', mapExtent: [w, s, e, n].join(','), lang: 'en', limit: '50', offset: String(offset) });
    const j = await retry(async () => {
      const r = await fetch('https://api3.geo.admin.ch/rest/services/api/MapServer/identify?' + q);
      if (!r.ok) throw new Error('swisstopo identify ' + r.status);
      return r.json();
    }, 4);
    for (const f of j.results || []) feats.set(f.featureId ?? f.id, f);
    if ((j.results || []).length < 50) break;
  }
  return [...feats.values()];
}

// Trilhas de raquete de neve + o que falta nos teleféricos: funiculares e estações intermediárias
export async function buildExtras(resort, onProgress = () => {}) {
  const proj = projection(resort), dem = resort.dem || 'swisstopo', [w, s, e, n] = resort.bbox, bb = `(${s},${w},${n},${e})`;
  onProgress({ stage: 'extras', done: 0, total: 1 });
  const els = await overpass(`[out:json][timeout:60];(way["railway"="funicular"]${bb};node["aerialway"="station"]${bb};node["railway"~"^(station|halt|stop)$"]["station"="funicular"]${bb};node["railway"~"^(station|halt|stop)$"]["funicular"="yes"]${bb};
    way["piste:type"~"hike|snowshoe"]${bb};relation["piste:type"~"hike|snowshoe"]${bb};relation["route"="snowshoe"]${bb};);out body;>;out skel qt;
    (node["place"~"village|hamlet|locality|isolated_dwelling"]["name"]${bb};node["natural"~"peak|saddle"]["name"]${bb};node["tourism"="alpine_hut"]["name"]${bb};);out body;`, true);
  if (!els) throw new Error('OpenStreetMap indisponível');
  const nodes = {}, ways = {}, rels = [], stations = [], places = [];
  for (const el of els) {
    if (el.type === 'node') { nodes[el.id] = [el.lat, el.lon]; 
      const t = el.tags || {};
      if (t.aerialway === 'station' || t.station === 'funicular' || t.funicular === 'yes') stations.push([+el.lat.toFixed(6), +el.lon.toFixed(6)]);
      if (t.name && (t.place || t.natural || t.tourism)) places.push([t.name, proj.fwd([el.lat, el.lon])]);
    }
    else if (el.type === 'way') ways[el.id] = { ...ways[el.id], ...el, tags: { ...ways[el.id]?.tags, ...el.tags } };
    else if (el.type === 'relation') rels.push(el);
  }
  const ll = (wy) => (wy?.nodes || []).map((id) => nodes[id]).filter(Boolean);
  const funiculars = Object.values(ways).filter((x) => x.tags.railway === 'funicular' && ll(x).length > 1)
    .map((x) => ({ id: x.id, tags: x.tags, geom: ll(x).map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]) }));

  // --- trilhas ---
  const trails = [];
  if (dem === 'swisstopo') {
    for (const f of await swissSnowshoe(resort.bbox)) {
      const g = f.geometry; if (!g) continue;
      const parts = (g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]).map((c) => c.map(([x, y]) => proj.fwd([y, x])));
      const t = f.properties || {}, tags = {};
      for (const k of ['name', 'name_en', 'name_de', 'difficulty_en', 'difficulty_de', 'ascent_altitude', 'descent_altitude', 'ascent_time_label', 'descent_time_label', 'target_name', 'target_altitude', 'url_sac_en', 'url_sac_de', 'source_url', 'source_txt'])
        if (t[k] != null && t[k] !== '') tags[k] = t[k];
      trails.push({ id: 'ch-' + (f.featureId ?? f.id), src: 'swisstopo', tags, lines: chainLines(parts) });
    }
  }
  const used = new Set();
  for (const r of rels) {
    if (!isSnowshoe(r.tags || {})) continue;
    const ms = (r.members || []).filter((m) => m.type === 'way' && ways[m.ref]);
    const parts = ms.map((m) => { used.add(m.ref); return ll(ways[m.ref]).map(proj.fwd); });
    if (parts.length) trails.push({ id: 'r' + r.id, src: 'osm', tags: r.tags, lines: chainLines(parts) });
  }
  for (const x of Object.values(ways)) if (isSnowshoe(x.tags) && !used.has(x.id)) trails.push({ id: 'w' + x.id, src: 'osm', tags: x.tags, lines: [ll(x).map(proj.fwd)] });

  // lugar conhecido mais perto de cada ponta, para dar nome às rotas que vêm sem nome
  const nearPlace = (q) => { let b = null; for (const [n, xy] of places) { const d = dist(q, xy); if (d < 700 && (!b || d < b.d)) b = { n, d }; } return b?.n || null; };
  const snowshoe = []; let done = 0;
  const jobs = trails.flatMap((t) => t.lines.filter((l) => l.length > 1 && polyLen(l) >= 50).map((line, i) => ({ t, line, i })));
  await pool(jobs, dem === 'swisstopo' ? 4 : 1, async ({ t, line, i }) => {
    try {
      const pr = await fetchProfile(line, proj, dem);
      if (pr.length > 1) snowshoe.push({ id: i ? `${t.id}.${i}` : t.id, src: t.src, tags: t.tags, ends: [nearPlace(line[0]), nearPlace(line.at(-1))], prof: evenProfile(pr, proj, 20) });
    } catch { /* trilha sem altitude: fica de fora */ }
    onProgress({ stage: 'extras', done: ++done, total: jobs.length });
  });
  snowshoe.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { extrasBuilt: new Date().toISOString(), funiculars, stations, snowshoe };
}

export async function buildResort(resort, onProgress = () => {}) {
  const [w, s, e, n] = resort.bbox;
  const nodes = {}, ways = {};
  const take = (el) => {
    if (el.type === 'node') nodes[el.id] = [el.lat, el.lon];
    else if (el.type === 'way' && el.tags && (el.tags['piste:type'] === 'downhill' || el.tags['piste:type'] === 'sled' || el.tags.aerialway)) ways[el.id] = el;
  };
  onProgress({ stage: 'osm', done: 0, total: 1 });
  const ov = await fromOverpass(resort.bbox);
  if (ov) { ov.forEach(take); onProgress({ stage: 'osm', done: 1, total: 1 }); }
  else await fromApi();

  async function fromApi() {
  const tiles = [];
  for (let x = w; x < e - 1e-9; x += 0.02) for (let y = s; y < n - 1e-9; y += 0.015)
    tiles.push([x, y, Math.min(x + 0.02, e), Math.min(y + 0.015, n)]);
  let done = 0;
  onProgress({ stage: 'osm', done, total: tiles.length });
  await pool(tiles, 3, async (b) => {
    const j = await retry(async () => {
      const r = await fetch(`${OSM}?bbox=${b.map((v) => v.toFixed(4)).join(',')}`);
      if (!r.ok) throw new Error('OSM ' + r.status);
      return r.json();
    });
    j.elements.forEach(take);
    onProgress({ stage: 'osm', done: ++done, total: tiles.length });
  });
  }

  const proj = projection(resort), dem = resort.dem || 'swisstopo';
  const pistes = [], lifts = [];
  for (const wy of Object.values(ways)) {
    const g = wy.nodes.map((id) => nodes[id]).filter(Boolean);
    if (g.length < 2) continue;
    const geom = g.map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]);
    if (wy.tags.aerialway) { lifts.push({ id: wy.id, tags: wy.tags, geom }); continue; }
    const closed = wy.nodes[0] === wy.nodes.at(-1) && g.length > 4;
    const xy = g.map(proj.fwd);
    const line = closed ? centerline(xy) : xy;
    pistes.push({ id: wy.id, tags: wy.tags, area: closed, geom, lineLV: line });
  }

  let done = 0;
  onProgress({ stage: 'profile', done, total: pistes.length });
  await pool(pistes, dem === 'swisstopo' ? 4 : 1, async (p) => {
    try { p.prof = await fetchProfile(p.lineLV, proj, dem); } catch { p.prof = null; }
    onProgress({ stage: 'profile', done: ++done, total: pistes.length });
  });

  const out = pistes.filter((p) => p.prof && p.prof.length > 1).map((p) => {
    const pts = evenProfile(p.prof, proj, 10);
    // sempre do topo para a base
    if (pts[0][1] < pts.at(-1)[1]) {
      const L = pts.at(-1)[0];
      pts.reverse(); for (const q of pts) q[0] = +(L - q[0]).toFixed(1);
    }
    return { id: p.id, tags: p.tags, area: p.area, geom: p.geom, prof: pts };
  });

  let extras = {};
  try { extras = await buildExtras(resort, onProgress); } catch (e) { console.warn('extras:', e.message); }
  return { version: DATA_VERSION, resort: resort.id, dem, built: new Date().toISOString(), pistes: out, lifts, ...extras };
}

// --- cache no aparelho (IndexedDB) ---
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('snowview', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('resorts');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export async function loadCached(id) {
  try {
    const d = await db();
    return await new Promise((res) => {
      const q = d.transaction('resorts').objectStore('resorts').get(id);
      q.onsuccess = () => res(q.result && q.result.version === DATA_VERSION ? q.result : null);
      q.onerror = () => res(null);
    });
  } catch { return null; }
}
export async function saveCached(id, data) {
  try {
    const d = await db();
    await new Promise((res) => { const t = d.transaction('resorts', 'readwrite'); t.oncomplete = res; t.onerror = res; t.onabort = res; t.objectStore('resorts').put(data, id); });
  } catch { /* sem cache: segue funcionando nesta sessão */ }
}
