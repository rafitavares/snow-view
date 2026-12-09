// Snow View — mapa interativo de pistas com perfil de inclinação.
import { buildResort, loadCached, saveCached, DATA_VERSION } from './builder.js';
import {
  SLOPE_CLASSES, slopeColor, deg, difficultyOf, groomingOf, pisteNumber, pisteName,
  stats, notes, fmt, LIFT_TYPES, isDrag, snowScore, areaWidth, SNOW_GOOD, UPHILL_COLOR, SLED } from './analysis.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
};

const WMTS = (layer, ext = 'jpeg') => `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
const ATTR = '© <a href="https://www.swisstopo.admin.ch">swisstopo</a> · pistes © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const OSM_ATTR = 'pistes and map © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
// Suíça: cartas da swisstopo. Outros países: OpenTopoMap, OpenStreetMap e foto aérea da Esri.
const BASE_SETS = {
  CH: {
    winter: ['Winter map', () => L.tileLayer(WMTS('ch.swisstopo.pixelkarte-farbe-winter'), { crossOrigin: 'anonymous', maxNativeZoom: 18, maxZoom: 19, attribution: ATTR })],
    color: ['National map', () => L.tileLayer(WMTS('ch.swisstopo.pixelkarte-farbe'), { crossOrigin: 'anonymous', maxNativeZoom: 18, maxZoom: 19, attribution: ATTR })],
    image: ['Aerial photo', () => L.tileLayer(WMTS('ch.swisstopo.swissimage'), { crossOrigin: 'anonymous', maxNativeZoom: 19, maxZoom: 19, attribution: ATTR })],
  },
  INT: {
    winter: ['Topographic map', () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, attribution: 'map © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA) · ' + OSM_ATTR })],
    color: ['OpenStreetMap', () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 19, attribution: OSM_ATTR })],
    image: ['Aerial photo', () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 19, attribution: 'imagery © Esri, Maxar, Earthstar Geographics · pistes © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' })],
  },
};
let BASES = {};
const STEEP = L.tileLayer(WMTS('ch.swisstopo.hangneigung-ueber_30', 'png'), { crossOrigin: 'anonymous', maxNativeZoom: 17, maxZoom: 19, opacity: 0.55 });

const state = {
  resort: null, pistes: [], groups: new Map(), lifts: [],
  color: store.get('snowview:color', 'difficulty'),
  favs: new Set(), sel: null, onlyFav: false, sleds: [], showSled: store.get('snowview:sled', false),
  filt: store.get('snowview:filters', { diffs: ['blue', 'red', 'black', 'yellow'], maxSlope: 50, snowOnly: false }),
};

window.snowState = state; // para inspeção
const map = L.map('map', { zoomControl: false, preferCanvas: true, attributionControl: true, zoomSnap: 0.5 });
L.control.zoom({ position: 'bottomright' }).addTo(map);
const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
const renderer = L.canvas({ tolerance: coarse ? 16 : 10 });
const layers = {
  areas: L.layerGroup().addTo(map), gold: L.layerGroup().addTo(map), pistes: L.layerGroup().addTo(map),
  lifts: L.layerGroup().addTo(map), sel: L.layerGroup().addTo(map), labels: L.layerGroup().addTo(map),
};
let base = store.get('snowview:base', 'winter');
let cursor = null;

// ---------- dados ----------
async function getData(resort, force) {
  if (!force) {
    try { // dados prontos no repositório (opcional), para abrir instantâneo
      const r = await fetch(`data/${resort.id}.json`, { cache: 'no-cache' });
      if (r.ok) { const d = await r.json(); if (d.version === DATA_VERSION) return d; }
    } catch { /* segue */ }
    const c = await loadCached(resort.id);
    if (c) return c;
  }
  const box = $('#loading'); box.hidden = false; $('#lname').textContent = resort.name;
  const d = await buildResort(resort, ({ stage, done, total }) => {
    const share = stage === 'osm' ? 0.2 * done / total : 0.2 + 0.8 * done / total;
    $('#lbar').style.width = (share * 100).toFixed(1) + '%';
    $('#lmsg').textContent = stage === 'osm' ? `Fetching pistes from OpenStreetMap…${total > 1 ? ` ${done}/${total}` : ''}` : `Calculating slope profiles… ${done}/${total} pistes`;
  });
  await saveCached(resort.id, d);
  box.hidden = true;
  return d;
}

function prepare(data) {
  state.dem = data.dem || 'swisstopo';
  const minGain = data.dem && data.dem !== 'swisstopo' ? 2 : 1;
  const raw = data.pistes.map((p) => {
    const sled = p.tags['piste:type'] === 'sled';
    const num = sled ? null : pisteNumber(p.tags);
    return { ...p, ids: [p.id], num, sled, name: pisteName(p.tags), diff: difficultyOf(p.tags), groom: groomingOf(p.tags),
      key: sled ? 's' + p.id : num ? 'n' + num.main : 'w' + p.id };
  });
  const all = mergeFragments(raw).map((p) => ({ ...p, st: stats(p.prof, { minGain }) }));
  state.pistes = all.filter((p) => !p.sled);
  state.sleds = all.filter((p) => p.sled);
  // trechos com o mesmo número só formam a mesma pista se estiverem ligados no mapa
  // (estações vizinhas, como Arosa e Lenzerheide, repetem números)
  const byNum = new Map();
  for (const p of all) { if (!byNum.has(p.key)) byNum.set(p.key, []); byNum.get(p.key).push(p); }
  const near = (a, b, lim = 150) => {
    const pa = a.prof.filter((_, i) => i % 3 === 0 || i === a.prof.length - 1), pb = b.prof.filter((_, i) => i % 3 === 0 || i === b.prof.length - 1);
    for (const q of pa) for (const r of pb) {
      const dy = (q[2] - r[2]) * 111320, dx = (q[3] - r[3]) * 111320 * Math.cos(q[2] * Math.PI / 180);
      if (dx * dx + dy * dy < lim * lim) return true;
    }
    return false;
  };
  state.groups = new Map();
  for (const [key, ways] of byNum) {
    const parent = ways.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    if (key.startsWith('n')) for (let i = 0; i < ways.length; i++) for (let j = i + 1; j < ways.length; j++) if (find(i) !== find(j) && near(ways[i], ways[j])) parent[find(i)] = find(j);
    const clusters = new Map();
    ways.forEach((w, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(w); });
    let list = [...clusters.values()];
    // pedaços da mesma pista separados por uma falha no mapa (mesmo nome, ou a menos de 600 m): continuam juntos
    const nm = (cl) => new Set(cl.map((w) => (w.name || '').toLowerCase()).filter(Boolean));
    const sameName = (A, B) => { const a = nm(A), b = nm(B); for (const x of a) { if (b.has(x)) return true; const f = x.split(/[\s-]/)[0]; if (f.length >= 6 && f !== 'piste' && [...b].some((y) => y.split(/[\s-]/)[0] === f)) return true; } return false; };
    let joined = key.startsWith('n');
    while (joined && list.length > 1) {
      joined = false;
      for (let i = 0; i < list.length && !joined; i++) for (let j = i + 1; j < list.length && !joined; j++)
        if (sameName(list[i], list[j]) || list[i].some((a) => list[j].some((b) => near(a, b, 600)))) { list[i] = list[i].concat(list[j]); list.splice(j, 1); joined = true; }
    }
    list = list.sort((a, b) => b.reduce((t, w) => t + w.st.L, 0) - a.reduce((t, w) => t + w.st.L, 0));
    list.forEach((cl, i) => {
      const k = i === 0 ? key : `${key}-${i + 1}`;
      for (const w of cl) w.key = k;
      state.groups.set(k, { key: k, num: cl[0].num?.main || null, ways: cl });
    });
  }
  assignLabels(data);
  for (const g of state.groups.values()) {
    const widths = g.ways.filter((w) => w.area).map((w) => areaWidth(w.geom, w.st.L)).filter((x) => x && x < 200);
    g.width = widths.length ? Math.max(...widths) : null;
    for (const w of g.ways) {
      const tw = parseFloat(w.tags.width);
      w.width = w.area ? areaWidth(w.geom, w.st.L) : (tw > 0 ? tw : g.width);
      // área desenhada de forma irregular: a linha central não segue a pista e o perfil não vale
      w.unreliable = w.area && (w.st.uphills.length >= 3 || w.st.max100.pct > 55 || (w.width != null && w.width > 120));
      w.snow = w.sled ? { score: null, reasons: ['Sled run: the snowboard rating does not apply.'] }
        : w.tags.highway
        ? { score: null, reasons: ['This is a road or path used as a ski way, not a piste.'] }
        : w.unreliable ? { score: null, reasons: ['Profile not reliable: this piste is mapped as an irregular area, and the centre line does not follow the descent.'] }
        : snowScore(w.st, w.width, !(w.groom.groomed === false || w.diff.key === 'yellow'));
    }
    g.ways.sort((a, b) => String(a.num?.sub || '').localeCompare(String(b.num?.sub || ''), 'en', { numeric: true }) || b.st.L - a.st.L);
    const lines = g.ways.filter((w) => !w.area);
    g.main = (lines.length ? lines : g.ways).reduce((a, b) => (b.st.L > a.st.L ? b : a));
    const cnt = {}; for (const w of g.ways) cnt[w.diff.key] = (cnt[w.diff.key] || 0) + w.st.L;
    g.diff = g.ways.find((w) => w.diff.key === Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0]).diff;
    // nome: o da área da pista (costuma ser o nome completo), senão o do trecho mais longo
    const byLen = [...g.ways].sort((a, b) => ((b.label === g.num) - (a.label === g.num)) || (b.area - a.area) || (b.st.L - a.st.L));
    g.name = byLen.find((w) => w.name)?.name || (g.num ? `Piste ${g.num}` : 'Unnumbered piste');
  }
  state.lifts = data.lifts;
}

// O OpenStreetMap costuma dividir uma mesma pista em vários pedaços seguidos.
// Junta os pedaços do mesmo trecho (mesmo número, ou mesmo nome e cor quando não há número)
// quando o fim de um coincide com o início do outro.
const dist2 = (a, b) => { const dy = (a[2] - b[2]) * 111320, dx = (a[3] - b[3]) * 111320 * Math.cos(a[2] * Math.PI / 180); return Math.sqrt(dx * dx + dy * dy); };
function mergeKey(p) {
  if (p.sled) return 'sled';
  if (p.area || p.tags.highway) return null;
  if (p.num) return 'n' + String(p.num.sub).toLowerCase() + '|' + p.diff.key;
  if (p.name) return 'm' + p.name.toLowerCase() + '|' + p.diff.key;
  return null;
}
function mergeFragments(list) {
  const buckets = new Map(), out = [];
  for (const p of list) { const k = mergeKey(p); if (!k) { out.push(p); continue; } if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(p); }
  for (const arr of buckets.values()) {
    let pieces = arr.slice(), merged = true;
    while (merged && pieces.length > 1) {
      merged = false;
      outer: for (let i = 0; i < pieces.length; i++) for (let j = 0; j < pieces.length; j++) {
        if (i === j) continue;
        const a = pieces[i], b = pieces[j], gap = dist2(a.prof.at(-1), b.prof[0]);
        if (gap > 40 || a.prof.at(-1)[1] < b.prof[0][1] - 15) continue;
        const off = a.prof.at(-1)[0] + gap;
        const bp = b.prof.map((q) => [q[0] + off, q[1], q[2], q[3]]);
        if (gap < 3) bp.shift();
        const prof = a.prof.concat(bp);
        const c = { ...a, ids: a.ids.concat(b.ids), prof, geom: prof.map((q) => [q[2], q[3]]),
          tags: { ...b.tags, ...a.tags }, name: a.name || b.name };
        pieces = pieces.filter((_, k) => k !== i && k !== j).concat(c);
        merged = true; break outer;
      }
    }
    out.push(...pieces);
  }
  return out;
}

// Cada número (5, 5a, 11h...) aparece numa só pista por estação. Se o OpenStreetMap usa o mesmo
// número em pistas diferentes (setores vizinhos, áreas dentro do recorte), ele fica com a pista que tem
// o número na etiqueta "ref" e que está mais perto do centro da estação; as outras ficam sem número.
function assignLabels() {
  const c = state.resort.center;
  const dC = (w) => { const m = w.prof[Math.floor(w.prof.length / 2)]; return dist2([0, 0, c[0], c[1]], m); };
  const byLab = new Map();
  for (const w of state.pistes) { w.label = null; w.dropped = null; if (w.num) { const k = w.num.sub; if (!byLab.has(k)) byLab.set(k, new Map()); const m = byLab.get(k); if (!m.has(w.key)) m.set(w.key, []); m.get(w.key).push(w); } }
  for (const [lab, groups] of byLab) {
    const cand = [...groups.entries()].map(([key, ws]) => ({ key, ws, ref: ws.some((w) => w.num.src === 'ref'), d: Math.min(...ws.map(dC)) }));
    cand.sort((a, b) => (b.ref - a.ref) || (a.d - b.d));
    cand.forEach((cd, i) => { for (const w of cd.ws) { if (i === 0) w.label = lab; else w.dropped = lab; } });
  }
  for (const g of state.groups.values()) {
    const main = g.ways.find((w) => w.label && w.label === w.num.main)?.label;
    const cnt = {}; for (const w of g.ways) if (w.label) cnt[w.label] = (cnt[w.label] || 0) + w.st.L;
    g.num = main || Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  // a chave "n4" (link #n4, favoritos) fica com a pista que realmente mostra o número 4
  const regs = new Map();
  for (const g of state.groups.values()) { const m = g.key.match(/^n(\d+)(-\d+)?$/); if (m) { if (!regs.has(m[1])) regs.set(m[1], []); regs.get(m[1]).push(g); } }
  let changed = false;
  for (const [n, gs] of regs) {
    const base = gs.find((g) => g.key === 'n' + n), owner = gs.find((g) => g.num === n);
    if (base && owner && base !== owner) { const k = owner.key; owner.key = base.key; base.key = k; changed = true; }
  }
  if (changed) {
    const m = new Map();
    for (const g of state.groups.values()) { for (const w of g.ways) w.key = g.key; m.set(g.key, g); }
    state.groups = m;
  }
}
// rótulo do trecho: 11a, 11b... (vazio quando não tem número próprio)
const secLabel = (p) => p.label || '';
// selo com o número, ou um círculo vazio quando a pista não tem número
const badge = (lab, diff, extra = '') => lab
  ? `<span class="badge ${diff.key === 'yellow' ? 'yellow' : ''} ${extra}" style="background:${diff.color}">${esc(lab)}</span>`
  : `<span class="badge nn ${extra}" style="border-color:${diff.color}" title="No number"></span>`;
const pieceTitle = (p) => {
  const g = state.groups.get(p.key);
  const lab = secLabel(p);
  return (lab ? lab + ' ' : '') + (p.name || g?.name || (lab ? '' : 'Unnumbered piste'));
};

// Ligações de um trecho: de onde ele parte e onde ele termina (outras pistas e lifts)
function connections(p) {
  const top = p.prof[0], bot = p.prof.at(-1), R = 45;
  const near = (pt, q) => { for (let i = 0; i < q.prof.length; i += 2) if (dist2(pt, q.prof[i]) < R) return q.prof[i]; return dist2(pt, q.prof.at(-1)) < R ? q.prof.at(-1) : null; };
  const from = [], to = [];
  for (const q of state.pistes) {
    if (q === p || q.tags.highway) continue;
    const a = near(top, q); if (a) from.push({ p: q, z: a[1] });
    const b = near(bot, q); if (b) to.push({ p: q, z: b[1] });
  }
  // dentro de "from": pistas que passam pelo início deste trecho (ou terminam nele)
  const lifts = { up: [], down: [] };
  for (const l of state.lifts) {
    if (['goods', 'station', 'pylon'].includes(l.tags.aerialway) || !l.geom?.length) continue;
    const ends = [l.geom[0], l.geom.at(-1)].map((g) => [0, 0, g[0], g[1]]);
    if (ends.some((e) => dist2(top, e) < 120)) lifts.up.push(l);
    if (ends.some((e) => dist2(bot, e) < 120)) lifts.down.push(l);
  }
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => { if (x.p.st.L < 20) return false; const k = secLabel(x.p) + '|' + (x.p.name || state.groups.get(x.p.key)?.name || ''); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6); };
  return { from: uniq(from), to: uniq(to), lifts };
}

// ---------- desenho ----------
const profLatLngs = (p, d0 = 0, d1 = Infinity) => {
  const out = [];
  for (const q of p.prof) if (q[0] >= d0 - 0.01 && q[0] <= d1 + 0.01) out.push([q[2], q[3]]);
  return out;
};
const filtersActive = () => state.filt.diffs.length < 4 || state.filt.maxSlope < 50 || state.filt.snowOnly;
const visible = (p) => {
  if (state.onlyFav && !state.favs.has(p.key)) return false;
  if (p.sled) return state.showSled;
  const f = state.filt;
  if (['blue', 'red', 'black', 'yellow'].includes(p.diff.key) && !f.diffs.includes(p.diff.key)) return false;
  if (f.maxSlope < 50 && (p.unreliable || p.st.max100.pct > f.maxSlope)) return false;
  if (f.snowOnly && !(p.snow.score >= SNOW_GOOD)) return false;
  return true;
};

function drawSlope(p, layer, weight, opts = {}) {
  for (const s of p.st.segs) {
    const ll = profLatLngs(p, s.d0, s.d1);
    if (ll.length < 2) continue;
    L.polyline(ll, { renderer, color: slopeColor(s.g), weight, lineCap: 'butt', interactive: !!opts.click, ...opts.style })
      .on('click', opts.click || (() => {})).addTo(layer);
  }
}

// subidas em preto, por cima de qualquer coloração
function drawRises(p, layer, weight) {
  if (p.unreliable) return;
  for (const r of p.st.uphills) {
    let ll = profLatLngs(p, r.d0, r.d1);
    if (ll.length < 2) { const q = p.prof.reduce((a, b) => (Math.abs(b[0] - r.d0) < Math.abs(a[0] - r.d0) ? b : a)); const i = p.prof.indexOf(q); ll = p.prof.slice(Math.max(0, i - 1), i + 2).map((x) => [x[2], x[3]]); }
    L.polyline(ll, { renderer, color: '#fff', weight: weight + 4, lineCap: 'round', interactive: false }).addTo(layer);
    L.polyline(ll, { renderer, color: UPHILL_COLOR, weight, lineCap: 'round', interactive: false }).addTo(layer);
  }
}

function draw() {
  for (const k of ['areas', 'gold', 'pistes', 'labels']) layers[k].clearLayers();
  const z = map.getZoom();
  const hits = [];
  for (const p of state.showSled ? state.pistes.concat(state.sleds) : state.pistes) {
    if (!visible(p)) continue;
    const click = (e) => { L.DomEvent.stop(e); select(p.key, p.id); };
    const yellow = p.diff.key === 'yellow';
    if (p.area) {
      L.polygon(p.geom, { renderer, color: p.diff.color, weight: 1, opacity: 0.7, fillColor: p.diff.color, fillOpacity: 0.16 })
        .on('click', click).addTo(layers.areas);
    }
    if (state.favs.has(p.key)) {
      if (p.area) L.polygon(p.geom, { renderer, color: '#d9a514', weight: 4, fill: false, interactive: false }).addTo(layers.gold);
      L.polyline(profLatLngs(p), { renderer, color: '#d9a514', weight: 12, opacity: 0.95, interactive: false }).addTo(layers.gold);
    }
    if (state.color === 'slope') {
      if (!p.area || !state.pistes.some((o) => !o.area && o.key === p.key)) {
        L.polyline(profLatLngs(p), { renderer, color: '#fff', weight: 7, interactive: false }).addTo(layers.pistes);
        drawSlope(p, layers.pistes, 4.5, { click });
      }
    } else if (!p.area) {
      L.polyline(p.geom, { renderer, color: yellow ? '#5a4a00' : '#fff', weight: yellow ? 5 : 7, opacity: yellow ? 0.6 : 0.9, interactive: false }).addTo(layers.pistes);
      L.polyline(p.geom, { renderer, color: p.diff.color, weight: 4, dashArray: yellow ? '8 6' : null }).on('click', click).addTo(layers.pistes);
    }
    if (!p.area || !state.pistes.some((o) => !o.area && o.key === p.key)) drawRises(p, layers.pistes, state.color === 'slope' ? 5 : 5.5);
    // faixa invisível e larga em volta do traçado: tocar em qualquer ponto abre a pista
    hits.push([p.area ? profLatLngs(p) : p.geom, click]);
  }
  for (const [ll, click] of hits)
    L.polyline(ll, { renderer, color: '#000', opacity: 0, weight: coarse ? 22 : 14, interactive: true }).on('click', click).addTo(layers.pistes);
  // rótulos com o número da pista
  if (z >= 13) {
    for (const g of state.groups.values()) {
      if (!g.num || !g.ways.some(visible)) continue;
      const own = g.ways.filter((w) => w.label === g.num && visible(w));
      const pool = own.length ? own : g.ways.filter(visible);
      const anchor = pool.reduce((a, b) => (b.st.L > a.st.L ? b : a));
      const pr = anchor.prof, mid = pr[Math.floor(pr.length / 2)];
      const cls = `pnum ${g.diff.key === 'yellow' ? 'yellow' : ''} ${state.favs.has(g.key) ? 'fav' : ''}`;
      const w = 10 + String(g.num).length * 8;
      L.marker([mid[2], mid[3]], {
        icon: L.divIcon({ className: '', html: `<div class="${cls}" style="background:${g.diff.color};width:${w}px">${esc(g.num)}</div>`, iconSize: [w, 18], iconAnchor: [w / 2, 9] }),
        keyboard: false,
      }).on('click', () => select(g.key)).addTo(layers.labels);
    }
  }
  if (z >= 15) {
    const done = new Set();
    const byLen = [...state.pistes].sort((a, b) => b.st.L - a.st.L);
    for (const p of byLen) {
      if (!p.label || p.st.L < 120 || !visible(p)) continue;
      const g = state.groups.get(p.key); if (p.label === g?.num || done.has(p.label)) continue;
      done.add(p.label);
      const mid = p.prof[Math.floor(p.prof.length / 2)];
      const lab = secLabel(p), w = 8 + lab.length * 7;
      L.marker([mid[2], mid[3]], {
        icon: L.divIcon({ className: '', html: `<div class="pnum sub ${p.diff.key === 'yellow' ? 'yellow' : ''}" style="background:${p.diff.color};width:${w}px">${esc(lab)}</div>`, iconSize: [w, 15], iconAnchor: [w / 2, 7] }),
        keyboard: false,
      }).on('click', () => select(p.key, p.id)).addTo(layers.labels);
    }
  }
  if (z >= 14) {
    for (const g of state.groups.values()) {
      if (g.num || g.main.st.L < 250 || g.main.tags.highway || !g.ways.some(visible)) continue;
      const pr = g.main.prof, mid = pr[Math.floor(pr.length / 2)];
      const cls = `pnum dot ${g.diff.key === 'yellow' ? 'yellow' : ''} ${state.favs.has(g.key) ? 'fav' : ''}`;
      L.marker([mid[2], mid[3]], {
        icon: L.divIcon({ className: '', html: `<div class="${cls}" style="border-color:${g.diff.color}" title="${esc(g.name)} (no number)"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
        keyboard: false, title: g.name,
      }).on('click', () => select(g.key)).addTo(layers.labels);
    }
  }
  drawSelection();
  legend();
  filterSummary();
}

function drawLifts() {
  layers.lifts.clearLayers();
  if (!$('#liftLayer').checked) return;
  for (const l of state.lifts) {
    const t = l.tags.aerialway;
    if (['goods', 'station', 'pylon'].includes(t)) continue;
    const drag = isDrag(t);
    L.polyline(l.geom, { renderer, color: '#fff', weight: 5, opacity: 0.8, interactive: false }).addTo(layers.lifts);
    L.polyline(l.geom, { renderer, color: '#1d1d1d', weight: 2.2, dashArray: drag ? '2 5' : null })
      .bindTooltip(`<b>${esc(l.tags.name || 'Lift')}</b><br>${esc(LIFT_TYPES[t] || t)}${drag ? ' — tricky on a snowboard' : ''}`, { className: 'lift', sticky: true })
      .addTo(layers.lifts);
  }
}

function drawSelection() {
  layers.sel.clearLayers();
  if (!state.sel) return;
  const g = state.groups.get(state.sel.key); if (!g) return;
  // a pista inteira (todos os trechos com o mesmo número) em destaque
  for (const w of g.ways) {
    if (w.area) L.polygon(w.geom, { renderer, color: '#14202c', weight: 2, fill: true, fillColor: w.diff.color, fillOpacity: 0.28, interactive: false }).addTo(layers.sel);
  }
  // os outros trechos da mesma pista: mais finos e tracejados, cada um com o seu rótulo
  const p = g.ways.find((w) => w.id === state.sel.id) || g.main;
  for (const w of g.ways) {
    if (w === p || (w.area && g.ways.some((o) => !o.area))) continue;
    const ll = profLatLngs(w);
    L.polyline(ll, { renderer, color: '#fff', weight: 7, opacity: 0.9, interactive: false }).addTo(layers.sel);
    L.polyline(ll, { renderer, color: w.diff.color, weight: 3.5, dashArray: '7 5', interactive: false }).addTo(layers.sel);
  }
  for (const w of g.ways) {
    if (w === p || w.area || w.st.L < 80) continue;
    const mid = w.prof[Math.floor(w.prof.length / 2)], lab = secLabel(w), wd = lab ? 10 + lab.length * 7 : 16;
    L.marker([mid[2], mid[3]], {
      icon: L.divIcon({ className: '', html: lab ? `<div class="pnum sec" style="background:${w.diff.color};width:${wd}px">${esc(lab)}</div>` : `<div class="pnum sec nn" style="border-color:${w.diff.color};width:${wd}px"></div>`, iconSize: [wd, 16], iconAnchor: [wd / 2, 8] }),
      keyboard: false, zIndexOffset: 500,
    }).on('click', () => select(g.key, w.id)).addTo(layers.sel);
  }
  L.polyline(profLatLngs(p), { renderer, color: '#14202c', weight: 11, opacity: 0.85, interactive: false }).addTo(layers.sel);
  drawSlope(p, layers.sel, 6.5);
  drawRises(p, layers.sel, 7);
  const a = p.prof[0], b = p.prof.at(-1);
  L.circleMarker([a[2], a[3]], { renderer, radius: 6, color: '#14202c', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('Top').addTo(layers.sel);
  L.circleMarker([b[2], b[3]], { renderer, radius: 6, color: '#fff', weight: 2, fillColor: '#14202c', fillOpacity: 1 }).bindTooltip('Bottom').addTo(layers.sel);
  const mid = p.prof[Math.floor(p.prof.length / 2)], lab = secLabel(p), wd = lab ? 14 + lab.length * 8 : 20;
  L.marker([mid[2], mid[3]], {
    icon: L.divIcon({ className: '', html: lab ? `<div class="pnum sec on" style="background:${p.diff.color};width:${wd}px">${esc(lab)}</div>` : `<div class="pnum sec on nn" style="border-color:${p.diff.color};width:${wd}px"></div>`, iconSize: [wd, 20], iconAnchor: [wd / 2, 10] }),
    keyboard: false, interactive: false, zIndexOffset: 600,
  }).addTo(layers.sel);
}

function legend() {
  const items = state.color === 'slope'
    ? SLOPE_CLASSES.map((c) => `<span><i style="background:${c.color}"></i>${c.short}</span>`)
    : [['#1f6fd1', 'Blue'], ['#d7262e', 'Red'], ['#151515', 'Black']].map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`)
      .concat('<span><i class="dash"></i>Yellow / freeride</span>', '<span><i style="background:#1d1d1d;height:2px"></i>Lift</span>');
  if (state.showSled && state.sleds.length) items.push(`<span><i style="background:${SLED.color}"></i>Sled run</span>`);
  items.push('<span><i style="background:#000;height:6px;box-shadow:0 0 0 2px #fff,0 0 0 3px #c9d3dc"></i>Uphill</span>', '<span><i class="gold"></i>Favourite</span>');
  $('#legend').innerHTML = items.join('');
}

// ---------- painel ----------
function select(key, id, opts = {}) {
  const g = state.groups.get(key); if (!g) return;
  const p = g.ways.find((w) => w.ids.includes(id)) || g.main;
  state.sel = { key, id: p.id };
  if (location.hash !== '#' + key) history.replaceState(null, '', '#' + key);
  drawSelection();
  renderPanel(g, p);
  const gb = L.latLngBounds(g.ways.flatMap((w) => profLatLngs(w)));
  if (opts.fly) map.flyToBounds(gb, { padding: [60, 60], maxZoom: 16, duration: 0.6 });
  else if (!map.getBounds().contains(gb)) map.flyToBounds(gb, { padding: [60, 60], maxZoom: map.getZoom(), duration: 0.5 });
}

function renderPanel(g, p) {
  const st = p.st, d = p.diff, fav = state.favs.has(g.key);
  const n = notes(st, p.tags);
  const lab = secLabel(p);
  const sub = p.sled ? '' : lab ? (g.ways.length > 1 || lab !== g.num ? ` · section <b>${esc(lab)}</b>` : '') : ' · no number';
  const tagBadge = (c, t) => `<span class="tag"><i style="background:${c}"></i>${t}</span>`;
  const secWays = g.ways.filter((w) => (!w.area || !g.ways.some((o) => !o.area)) && (w.st.L >= 20 || w === p));
  // o mesmo rótulo em vários pedaços separados: numera as partes (11a · part 2)
  const cntLab = {}, partOf = new Map();
  for (const w of secWays) { const k = secLabel(w) + '|' + (w.area ? 'a' : 'l'); cntLab[k] = (cntLab[k] || 0) + 1; partOf.set(w, cntLab[k]); }
  const partTxt = (w) => cntLab[secLabel(w) + '|' + (w.area ? 'a' : 'l')] > 1 ? ` · part ${partOf.get(w)}` : '';
  const secRow = (w) => {
    const c = connections(w);
    const same = (x) => x.p.key === g.key;
    const f = c.from.filter(same).map((x) => secLabel(x.p) || '○'), t = c.to.filter(same).map((x) => secLabel(x.p) || '○');
    const rel = [f.length ? `from ${[...new Set(f)].join(', ')}` : 'start', t.length ? `into ${[...new Set(t)].join(', ')}` : 'end'].join(' → ');
    return `<li><button data-id="${w.id}" class="${w === p ? 'on' : ''}">${badge(secLabel(w), w.diff)}
      <span><b>${esc(w.name || g.name)}</b>${w.area ? ' (area)' : ''}<small>${partTxt(w)}</small><br><small>${fmt.km(w.st.L)} · ${Math.round(w.st.zStart)}→${Math.round(w.st.zEnd)} m · max. ${fmt.pc(w.st.max100.pct)} · ${esc(rel)}</small></span></button></li>`;
  };
  const chips = secWays.length > 1 ? `<h3>Sections of ${g.num ? 'piste ' + esc(g.num) : 'this piste'} (${secWays.length})</h3>
    <p class="small muted">Each section is a separate stretch on the official map (e.g. 11, 11a, 11b). The numbers above are only for the section in bold. On the map it is the thick line; the others are dashed.</p>
    <ul class="sections">${secWays.map(secRow).join('')}</ul>` : '';
  const cn = connections(p);
  const link = (x) => `<button class="cx" data-k="${esc(x.p.key)}" data-id="${x.p.id}">${badge(secLabel(x.p), x.p.diff)}${esc(x.p.name || state.groups.get(x.p.key)?.name || '')} <small>· ${Math.round(x.z)} m</small></button>`;
  const liftTxt = (arr) => [...new Set(arr.map((l) => l.tags.name || LIFT_TYPES[l.tags.aerialway] || 'Lift'))].map((n) => `<span class="cx lift">🚡 ${esc(n)}</span>`).join('');
  const conn = `<div class="conn">
      <div><h4>At the top: connects with</h4>${cn.from.map(link).join('') || ''}${liftTxt(cn.lifts.up)}${!cn.from.length && !cn.lifts.up.length ? '<span class="muted small">no other piste or lift at the top</span>' : ''}</div>
      <div><h4>At the bottom: leads to</h4>${cn.to.map(link).join('') || ''}${liftTxt(cn.lifts.down)}${!cn.to.length && !cn.lifts.down.length ? '<span class="muted small">no other piste or lift at the bottom</span>' : ''}</div>
    </div>`;
  const distTotal = st.dist.reduce((a, b) => a + b, 0) || 1;
  $('#panelBody').innerHTML = `
    <div class="p-head">
      ${badge(lab, d)}
      <div class="p-title"><h2>${esc(g.name)}</h2><p>${esc(state.resort.name)}${sub}</p></div>
    </div>
    <div class="tags">
      ${tagBadge(d.color, `${d.name} · ${d.level}`)}
      ${tagBadge(p.groom.groomed ? '#2e7d32' : p.groom.groomed === false ? '#b3261e' : '#9aa6b2', esc(p.groom.label))}
      ${p.area ? tagBadge('#9aa6b2', 'piste area') : ''}
    </div>
    <button class="fav ${fav ? 'on' : ''}" id="favToggle" aria-pressed="${fav}">
      <svg viewBox="0 0 24 24"><path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.3l-5.6 2.9 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>
      ${fav ? 'Favourite — gold outline on the map' : 'Add to favourites'}
    </button>
    <div class="stats">
      <div class="stat"><b>${fmt.km(st.L)}</b><small>length</small></div>
      <div class="stat"><b>${Math.round(st.drop)} m</b><small>vertical drop</small></div>
      <div class="stat"><b>${Math.round(st.zStart)}→${Math.round(st.zEnd)}</b><small>altitude (m)</small></div>
      <div class="stat"><b>${fmt.pc(st.avg)}</b><small>average · ${fmt.dg(st.avg)}</small></div>
      <div class="stat"><b>${fmt.pc(st.max100.pct)}</b><small>max. 100 m · ${fmt.dg(st.max100.pct)}</small></div>
      <div class="stat"><b>${fmt.pc(st.max50.pct)}</b><small>max. 50 m · ${fmt.dg(st.max50.pct)}</small></div>
    </div>
    ${p.unreliable ? '<ul class="notes"><li class="warn">Profile not reliable: this piste is mapped as a large, irregular area, and the centre line used for measuring does not follow the descent. Treat these numbers with caution.</li></ul>' : ''}
    ${p.dropped ? `<ul class="notes"><li class="info">OpenStreetMap gives this stretch the number ${esc(p.dropped)}, but another piste in this area already uses ${esc(p.dropped)}. To avoid repeated numbers it is shown without a number here. Check the official piste map.</li></ul>` : ''}
    ${p.sled ? '' : conn}
    ${chips}
    ${p.sled ? sledBox(p) : snowBox(p)}
    <h3>Descent profile</h3>
    <div class="chart"><svg id="chart" role="img" aria-label="Altitude profile coloured by slope"></svg></div>
    <div class="readout" id="readout">Move your finger along the chart to see each stretch on the map.</div>
    <h3>Share of the piste at each slope</h3>
    <div class="distbar">${st.dist.map((v, i) => v > 0 ? `<i title="${SLOPE_CLASSES[i].label}: ${Math.round(v / distTotal * 100)}%" style="width:${v / distTotal * 100}%;background:${SLOPE_CLASSES[i].color}"></i>` : '').join('')}</div>
    <div class="distlegend">${st.dist.map((v, i) => v / distTotal >= 0.02 ? `<span><i style="background:${SLOPE_CLASSES[i].color}"></i>${SLOPE_CLASSES[i].short}: ${Math.round(v / distTotal * 100)}%</span>` : '').join('')}</div>
    <ul class="notes">${n.map((x) => `<li class="${x.kind}">${esc(x.text)}</li>`).join('')}</ul>
    <details class="explain"><summary>How pistes are classified</summary>
      <table>
        <tr><td><span class="badge" style="background:#1f6fd1">Blue</span></td><td>Easy. Up to 25% slope, except for short stretches.</td></tr>
        <tr><td><span class="badge" style="background:#d7262e">Red</span></td><td>Intermediate. Up to 40%, except for short stretches.</td></tr>
        <tr><td><span class="badge" style="background:#151515">Black</span></td><td>Difficult. Steeper than 40%.</td></tr>
        <tr><td><span class="badge yellow" style="background:#f0c419">Yellow</span></td><td>Freeride route (Abfahrtsroute): marked and protected against avalanches, but not groomed.</td></tr>
        <tr><td><b>Groomed</b></td><td>Prepared by a snow groomer: compact, smooth snow.</td></tr>
        <tr><td><b>Off-piste</b></td><td>Natural, ungroomed snow; may have moguls, rocks and deep snow.</td></tr>
        <tr><td><b>Graus</b></td><td>15% ≈ 8,5° · 20% ≈ 11° · 25% ≈ 14° · 30% ≈ 17° · 40% ≈ 22°</td></tr>
      </table>
      <p class="small muted">The colour is set by the piste's maximum slope, not its average.</p>
    </details>
    <p class="source">Route: OpenStreetMap (${p.area ? 'centre line of the piste area' : 'piste line'}). Altitudes: ${state.dem === 'swisstopo' ? 'swisstopo swissALTI3D (2 m), every 10 m' : 'EU-DEM 25 m via Open Topo Data, every 20 m (less precise than in Switzerland: uphills only from 2 m)'}; slope over 50 m stretches (20 m on short pistes). On a wide piste, your own line can change this by a few percentage points.</p>`;
  const panel = $('#panel'); panel.hidden = false;
  $('#favToggle').onclick = () => toggleFav(g.key);
  for (const b of panel.querySelectorAll('.sections button')) b.onclick = () => select(g.key, +b.dataset.id);
  for (const b of panel.querySelectorAll('button.cx')) b.onclick = () => select(b.dataset.k, +b.dataset.id);
  drawChart(p);
}

function drawChart(p) {
  const svg = $('#chart'), st = p.st;
  const paint = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
    const l = 40, r = 8, t = 8, b = 22;
    const z0 = Math.floor((st.zBot - 10) / 50) * 50, z1 = Math.ceil((st.zTop + 10) / 50) * 50;
    const X = (d) => l + d / st.L * (W - l - r), Y = (z) => t + (z1 - z) / (z1 - z0) * (H - t - b);
    let s = '';
    const step = (z1 - z0) > 600 ? 200 : (z1 - z0) > 250 ? 100 : 50;
    for (let z = Math.ceil(z0 / step) * step; z <= z1; z += step)
      s += `<line x1="${l}" x2="${W - r}" y1="${Y(z)}" y2="${Y(z)}" stroke="#e3e9ee"/><text x="${l - 5}" y="${Y(z) + 4}" text-anchor="end" font-size="11" fill="#5b6b7a">${z}</text>`;
    const dstep = st.L > 3000 ? 1000 : st.L > 1200 ? 500 : st.L > 500 ? 200 : 100;
    for (let d = 0; d <= st.L; d += dstep) s += `<text x="${X(d)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#5b6b7a">${d >= 1000 ? (d / 1000) + ' km' : d + ' m'}</text>`;
    for (const g of st.segs) s += `<polygon points="${X(g.d0)},${Y(z0)} ${X(g.d0)},${Y(st.at(g.d0))} ${X(g.d1)},${Y(st.at(g.d1))} ${X(g.d1)},${Y(z0)}" fill="${slopeColor(g.g)}"/>`;
    s += `<polyline points="${p.prof.map((q) => X(q[0]) + ',' + Y(q[1])).join(' ')}" fill="none" stroke="#14202c" stroke-width="1.5"/>`;
    for (const r of st.uphills) s += `<polygon points="${X(r.d0)},${Y(z0)} ${X(r.d0)},${Y(st.at(r.d0))} ${X(Math.max(r.d1, r.d0 + 10))},${Y(st.at(Math.max(r.d1, r.d0 + 10)))} ${X(Math.max(r.d1, r.d0 + 10))},${Y(z0)}" fill="#000"/>`;
    s += `<line id="cx" y1="${t}" y2="${H - b}" stroke="#14202c" stroke-width="1" visibility="hidden"/>`;
    svg.innerHTML = s;
    const move = (e) => {
      const rect = svg.getBoundingClientRect();
      const d = Math.max(0, Math.min(st.L, (e.clientX - rect.left - l) / (W - l - r) * st.L));
      const seg = st.segs.find((x) => d >= x.d0 && d <= x.d1) || st.segs.at(-1);
      const cx = svg.querySelector('#cx'); cx.setAttribute('x1', X(d)); cx.setAttribute('x2', X(d)); cx.setAttribute('visibility', 'visible');
      const q = p.prof.reduce((a, b2) => (Math.abs(b2[0] - d) < Math.abs(a[0] - d) ? b2 : a));
      if (!cursor) cursor = L.circleMarker([q[2], q[3]], { radius: 8, color: '#fff', weight: 3, fillColor: slopeColor(seg.g), fillOpacity: 1 }).addTo(map);
      cursor.setLatLng([q[2], q[3]]).setStyle({ fillColor: slopeColor(seg.g) });
      const up = st.uphills.find((r) => d >= r.d0 - 5 && d <= r.d1 + 5);
      const gtxt = up ? `<b>uphill</b> of ${up.gain.toLocaleString('en-GB', { maximumFractionDigits: 1 })} m` : `<b>${fmt.pc(seg.g)}</b> (${fmt.dg(Math.max(0, seg.g))})`;
      $('#readout').innerHTML = `${fmt.km(d)} from the top · ${Math.round(st.at(d))} m · ${gtxt}`;
    };
    svg.onpointermove = move; svg.onpointerdown = move;
  };
  paint();
  new ResizeObserver(paint).observe(svg);
}

function sledBox(p) {
  const st = p.st;
  const steep = st.max100.pct;
  const t = steep > 30 ? 'Has a steep stretch (over 30% on 100 m): take care, especially when icy.'
    : steep > 20 ? 'Moderate, with some faster stretches.' : 'Gentle overall.';
  return `<div class="snowbox"><div class="head"><b style="color:${SLED.color}">🛷</b><span><b style="font:600 15px var(--font)">Sled run</b></span></div>
    <ul><li class="u">${esc(t)}</li>${st.uphills.length ? `<li class="n">${st.uphills.length} uphill stretch${st.uphills.length > 1 ? 'es' : ''} (shown in black): you will have to push or walk.</li>` : ''}${st.flats?.length ? `<li class="u">Flat stretches where the sled may stop.</li>` : ''}</ul></div>`;
}
function renderSleds() {
  const ls = [...state.sleds].filter((p) => p.st.L >= 150).sort((a, b) => b.st.L - a.st.L);
  $('#sledCount').hidden = !ls.length; $('#sledCount').textContent = ls.length;
  $('#sledList').innerHTML = ls.map((p) => `<li><button data-k="${esc(p.key)}" data-id="${p.id}"><span>${esc(p.name || 'Sled run')}<br><small class="muted">${fmt.km(p.st.L)} · ${Math.round(p.st.zStart - p.st.zEnd)} m drop · avg ${fmt.pc(p.st.avg)}</small></span></button></li>`).join('')
    || '<li class="muted small">No sled runs mapped in this area.</li>';
  for (const b of document.querySelectorAll('#sledList button')) b.onclick = () => {
    if (!state.showSled) { state.showSled = true; $('#sledLayer').checked = true; store.set('snowview:sled', true); draw(); }
    select(b.dataset.k, +b.dataset.id, { fly: true });
  };
}
$('#sledLayer').checked = state.showSled;
$('#sledLayer').onchange = (e) => { state.showSled = e.target.checked; store.set('snowview:sled', state.showSled); draw(); };

function snowBox(p) {
  const sn = p.snow;
  if (sn.score == null) return `<div class="snowbox"><div class="head"><b>–</b><span>Snowboard</span></div><p class="small muted">${esc(sn.reasons[0])}</p></div>`;
  const label = sn.score >= 85 ? 'great for an easy ride' : sn.score >= SNOW_GOOD ? 'good for an easy ride' : sn.score >= 50 ? 'doable, with care' : 'not suited to taking it slow';
  const col = sn.score >= SNOW_GOOD ? '#2e7d32' : sn.score >= 50 ? '#e0a100' : '#b3261e';
  return `<div class="snowbox"><div class="head"><b style="color:${col}">${sn.score}</b><span>/100 · <b style="font:600 15px var(--font)">Snowboard</b>: ${label}</span></div>
    <div class="meter"><i style="width:${sn.score}%;background:${col}"></i></div>
    <ul>${sn.reasons.map((r) => `<li class="${r.ok === true ? 'y' : r.ok === false ? 'n' : 'u'}">${esc(r.t)}</li>`).join('')}</ul></div>`;
}

// ---------- filtros ----------
function filterSummary() {
  const vis = state.pistes.filter(visible);
  const groups = new Set(vis.map((p) => p.key));
  const nSki = [...state.groups.keys()].filter((k) => !k.startsWith('s')).length;
  $('#fsummary').textContent = filtersActive() ? `Showing ${groups.size} pistes (${vis.length} sections) of ${nSki}.` : `${nSki} pistes on the map.`;
  const b = $('#fbadge'); b.hidden = !filtersActive(); b.textContent = 'ativo';
}
function renderSnowTop() {
  const best = new Map();
  for (const p of state.pistes) if (p.snow.score != null && (!best.has(p.key) || best.get(p.key).snow.score < p.snow.score)) best.set(p.key, p);
  // prefere descidas de pelo menos 600 m; completa com as mais curtas se faltar
  const all = [...best.values()].sort((a, b) => b.snow.score - a.snow.score || b.st.L - a.st.L);
  const top = all.filter((p) => p.st.L >= 600).concat(all.filter((p) => p.st.L < 600)).slice(0, 10);
  $('#snowTop').innerHTML = top.map((p) => { const g = state.groups.get(p.key);
    return `<li><button data-k="${esc(p.key)}" data-id="${p.id}">${badge(secLabel(p), p.diff)}<span>${esc(g.name)}<br><small class="muted">${fmt.km(p.st.L)} · max. ${fmt.pc(p.st.max100.pct)}</small></span><span class="sc">${p.snow.score}</span></button></li>`; }).join('')
    || '<li class="muted">No piste long enough.</li>';
  for (const b of document.querySelectorAll('#snowTop button')) b.onclick = () => select(b.dataset.k, +b.dataset.id, { fly: true });
}
function syncFilterUI() {
  const f = state.filt;
  for (const c of document.querySelectorAll('[data-diff]')) c.checked = f.diffs.includes(c.dataset.diff);
  $('#slope').value = f.maxSlope; $('#slopeOut').textContent = f.maxSlope >= 50 ? 'no limit' : `up to ${f.maxSlope}% (${fmt.dg(f.maxSlope)})`;
  $('#snowOnly').checked = f.snowOnly;
}
function setFilt(ch) { Object.assign(state.filt, ch); store.set('snowview:filters', state.filt); syncFilterUI(); draw(); }
for (const c of document.querySelectorAll('[data-diff]')) c.onchange = () => setFilt({ diffs: [...document.querySelectorAll('[data-diff]')].filter((x) => x.checked).map((x) => x.dataset.diff) });
$('#slope').oninput = (e) => setFilt({ maxSlope: +e.target.value });
$('#snowOnly').onchange = (e) => setFilt({ snowOnly: e.target.checked });
$('#fclear').onclick = () => setFilt({ diffs: ['blue', 'red', 'black', 'yellow'], maxSlope: 50, snowOnly: false });
syncFilterUI();

// ---------- favoritos ----------
const favKey = () => `snowview:fav:${state.resort.id}`;
function toggleFav(key) {
  state.favs.has(key) ? state.favs.delete(key) : state.favs.add(key);
  store.set(favKey(), [...state.favs]);
  draw(); renderFavs();
  if (state.sel) { const g = state.groups.get(state.sel.key); renderPanel(g, g.ways.find((w) => w.id === state.sel.id) || g.main); }
}
function renderFavs() {
  $('#favCount').textContent = state.favs.size;
  const items = [...state.favs].map((k) => state.groups.get(k)).filter(Boolean);
  $('#favList').innerHTML = items.length ? items.map((g) => `<li><button class="go" data-k="${esc(g.key)}">${badge(g.num, g.diff)}<span>${esc(g.name)}<br><small class="muted">${fmt.km(g.main.st.L)} · max. ${fmt.pc(g.main.st.max100.pct)}</small></span></button><button class="rm" data-k="${esc(g.key)}" aria-label="Remove">×</button></li>`).join('')
    : '<li class="empty">None yet. Open a piste and tap “Add to favourites”.</li>';
  for (const b of document.querySelectorAll('#favList .go')) b.onclick = () => { $('#favs').hidden = true; select(b.dataset.k, null, { fly: true }); };
  for (const b of document.querySelectorAll('#favList .rm')) b.onclick = () => toggleFav(b.dataset.k);
}

// ---------- busca ----------
function search(q) {
  const ul = $('#results'); q = q.trim().toLowerCase();
  if (!q) { ul.hidden = true; return; }
  const hits = [...state.groups.values()].filter((g) => (g.num && g.num.startsWith(q)) || g.name.toLowerCase().includes(q) || g.ways.some((w) => (w.name || '').toLowerCase().includes(q)))
    .sort((a, b) => (+a.num || 999) - (+b.num || 999)).slice(0, 12);
  ul.innerHTML = hits.length ? hits.map((g) => `<li><button data-k="${esc(g.key)}">${badge(g.num, g.diff)}${esc(g.name)}</button></li>`).join('') : '<li class="muted" style="padding:10px">Nothing found.</li>';
  ul.hidden = false;
  for (const b of ul.querySelectorAll('button')) b.onclick = () => { ul.hidden = true; $('#q').value = ''; select(b.dataset.k, null, { fly: true }); };
}

// ---------- início ----------
// ---------- escolha da estação: lista em ordem alfabética com busca ----------
const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function resortPicker(resorts) {
  const btn = $('#resortBtn'), pop = $('#resortPop'), q = $('#resortQ'), list = $('#resortList');
  $('#resortName').textContent = state.resort.name;
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });
  const ski = resorts.filter((r) => r.kind !== 'sled').sort(byName), sled = resorts.filter((r) => r.kind === 'sled').sort(byName);
  let shown = [];
  const go = (id) => { store.set('snowview:resort', id); location.href = location.pathname + '?r=' + encodeURIComponent(id); };
  const render = () => {
    const words = norm(q.value).split(/\s+/).filter(Boolean);
    const hit = (r) => words.every((w) => norm(r.name + ' ' + r.id + ' ' + (r.country || '')).includes(w));
    const a = ski.filter(hit), b = sled.filter(hit);
    shown = a.concat(b);
    const li = (r) => `<li><button role="option" data-id="${esc(r.id)}" class="${r.id === state.resort.id ? 'cur' : ''}">${esc(r.name)}</button></li>`;
    list.innerHTML = (a.length ? `<li class="gh">Ski resorts</li>${a.map(li).join('')}` : '')
      + (b.length ? `<li class="gh">🛷 Sled runs</li>${b.map(li).join('')}` : '')
      || '<li class="gh">No resort found</li>';
    for (const x of list.querySelectorAll('button')) x.onclick = () => go(x.dataset.id);
  };
  const open = (on) => {
    pop.hidden = !on; btn.setAttribute('aria-expanded', on);
    if (on) { q.value = ''; render(); q.focus(); list.querySelector('.cur')?.scrollIntoView({ block: 'center' }); }
  };
  btn.onclick = (e) => { e.stopPropagation(); open(pop.hidden); };
  q.oninput = render;
  q.onkeydown = (e) => {
    if (e.key === 'Enter' && shown.length) go(shown[0].id);
    if (e.key === 'Escape') open(false);
  };
  pop.onclick = (e) => e.stopPropagation();
  document.addEventListener('click', () => open(false));
}

async function start(force = false) {
  const resorts = await (await fetch('resorts.json')).json();
  const want = new URLSearchParams(location.search).get('r') || store.get('snowview:resort', null);
  state.resort = resorts.find((r) => r.id === want) || resorts[0];
  store.set('snowview:resort', state.resort.id);
  resortPicker(resorts);
  const isSled = state.resort.kind === 'sled';
  if (isSled) { state.showSled = true; $('#sledLayer').checked = true; document.querySelector('details.sleds').open = true; }
  $('#sledAbout').hidden = !state.resort.about; $('#sledAbout').textContent = state.resort.about || '';
  $('#officialList').innerHTML = (state.resort.official || []).map((o) => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.label)}</a></li>`).join('')
    || '<li class="small muted">No link for this resort yet.</li>';
  document.title = `Snow View · ${state.resort.name}`;
  if (!map._loaded) map.setView(state.resort.center, state.resort.zoom);
  // mapa de fundo conforme o país
  for (const l of Object.values(BASES)) map.removeLayer(l);
  const set = BASE_SETS[state.resort.country === 'CH' ? 'CH' : 'INT'];
  BASES = Object.fromEntries(Object.entries(set).map(([k, [, f]]) => [k, f()]));
  for (const r of document.querySelectorAll('input[name=base]')) { r.nextSibling.textContent = ' ' + set[r.value][0]; r.checked = r.value === base; }
  BASES[base].addTo(map);
  $('#steepRow').hidden = state.resort.country !== 'CH';
  if (state.resort.country !== 'CH') map.removeLayer(STEEP);
  state.favs = new Set(store.get(favKey(), []));
  try {
    prepare(await getData(state.resort, force));
    $('#loading').hidden = true;
  } catch (e) {
    $('#loading').hidden = false;
    $('#lmsg').textContent = 'Could not download the data right now (no internet, or OpenStreetMap asked for a pause). Try again in a minute.';
    $('#retry').hidden = false; $('#retry').onclick = () => { $('#retry').hidden = true; start(true); };
    console.error(e); return;
  }
  drawLifts(); draw(); renderFavs(); renderSnowTop(); renderSleds();
  const h = location.hash.slice(1);
  if (h && state.groups.has(h)) select(h, null, { fly: true });
  else { // enquadra todas as pistas da estação
    // usa a faixa de 3% a 97% dos pontos, para rotas longas nas pontas não afastarem o zoom
    const pts = (state.resort.kind === 'sled' && state.sleds.length ? state.sleds : state.pistes).flatMap((p) => p.prof.map((q) => [q[2], q[3]]));
    const qt = (arr, f) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(f * a.length))]; };
    const la = pts.map((p) => p[0]), lo = pts.map((p) => p[1]);
    if (state.resort.view) map.fitBounds(state.resort.view, { padding: [20, 20] });
    else if (pts.length) map.fitBounds([[qt(la, 0.03), qt(lo, 0.03)], [qt(la, 0.97), qt(lo, 0.97)]], { padding: [20, 20], maxZoom: 15 });
  }
}

// eventos
for (const b of document.querySelectorAll('.seg button')) {
  b.classList.toggle('on', b.dataset.color === state.color);
  b.onclick = () => { state.color = b.dataset.color; store.set('snowview:color', state.color); for (const o of document.querySelectorAll('.seg button')) o.classList.toggle('on', o === b); draw(); };
}
for (const r of document.querySelectorAll('input[name=base]')) {
  r.checked = r.value === base;
  r.onchange = () => { map.removeLayer(BASES[base]); base = r.value; BASES[base].addTo(map); store.set('snowview:base', base); };
}
$('#steepLayer').onchange = (e) => (e.target.checked ? STEEP.addTo(map) : map.removeLayer(STEEP));
$('#liftLayer').onchange = drawLifts;
$('#onlyFav').onchange = (e) => { state.onlyFav = e.target.checked; draw(); };
$('#rebuild').onclick = () => start(true);
for (const d of document.querySelectorAll('.tools details')) d.addEventListener('toggle', () => { if (d.open) for (const o of document.querySelectorAll('.tools details')) if (o !== d) o.open = false; });
$('#q').oninput = (e) => search(e.target.value);
$('#favBtn').onclick = () => { $('#favs').hidden = !$('#favs').hidden; };
$('#favClose').onclick = () => { $('#favs').hidden = true; };
const closePanel = () => {
  $('#panel').hidden = true; state.sel = null; drawSelection();
  if (cursor) { map.removeLayer(cursor); cursor = null; }
  history.replaceState(null, '', location.pathname + location.search);
};
$('#close').onclick = closePanel;
$('#grip').onclick = () => $('#panel').classList.toggle('full');
map.on('click', () => { $('#results').hidden = true; });
map.on('zoomend', () => draw());
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (state.groups.has(h)) select(h, null, { fly: true }); });

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
start();
