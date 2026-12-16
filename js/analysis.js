// Snow View — cálculo do perfil, classificação e textos de cada pista.

export const SLOPE_CLASSES = [
  { max: 5, color: '#8fa7ba', label: 'flat (< 5%)', short: '< 5%' },
  { max: 10, color: '#f3e08b', label: '5–10%', short: '5–10%' },
  { max: 15, color: '#f2b84b', label: '10–15%', short: '10–15%' },
  { max: 20, color: '#ea7f32', label: '15–20%', short: '15–20%' },
  { max: 25, color: '#d2462b', label: '20–25%', short: '20–25%' },
  { max: 30, color: '#9c1d2c', label: '25–30%', short: '25–30%' },
  { max: 40, color: '#5c0f2b', label: '30–40%', short: '30–40%' },
  { max: Infinity, color: '#7b3fb8', label: '≥ 40%', short: '≥ 40%' },
];
export const UPHILL_COLOR = '#000000';
export const slopeClass = (g) => SLOPE_CLASSES.find((c) => g < c.max);
export const slopeColor = (g) => slopeClass(g).color;
export const deg = (pct) => Math.atan(pct / 100) * 180 / Math.PI;

// Dificuldade (tags do OpenStreetMap) -> sinalização suíça
export const DIFFICULTY = {
  novice: { key: 'blue', color: '#1f6fd1', name: 'Blue', level: 'easy', limit: 25 },
  easy: { key: 'blue', color: '#1f6fd1', name: 'Blue', level: 'easy', limit: 25 },
  intermediate: { key: 'red', color: '#d7262e', name: 'Red', level: 'intermediate', limit: 40 },
  advanced: { key: 'black', color: '#151515', name: 'Black', level: 'difficult', limit: null },
  expert: { key: 'black', color: '#151515', name: 'Black', level: 'very difficult', limit: null },
  freeride: { key: 'yellow', color: '#f0c419', name: 'Yellow', level: 'freeride route', limit: null },
  extreme: { key: 'yellow', color: '#f0c419', name: 'Yellow', level: 'extreme', limit: null },
};
export const SLED = { key: 'sled', color: '#8e3fb8', name: 'Sled run (Schlitten)', level: 'toboggan run', limit: null };
export function difficultyOf(tags) {
  if (tags['piste:type'] === 'sled') return SLED;
  const d = tags['piste:difficulty'];
  if (DIFFICULTY[d]) return DIFFICULTY[d];
  if (tags['piste:grooming'] === 'backcountry') return DIFFICULTY.freeride;
  return { key: 'unknown', color: '#6b7785', name: 'No colour', level: 'not specified', limit: null };
}
export function groomingOf(tags) {
  const g = tags['piste:grooming'] || '';
  if (g.includes('backcountry')) return { label: 'Not groomed (off-piste)', short: 'off-piste', groomed: false };
  if (g.includes('mogul')) return { label: 'Moguls', short: 'moguls', groomed: false };
  if (g.includes('classic') || g.includes('skating')) return { label: 'Groomed', short: 'groomed', groomed: true };
  const d = tags['piste:difficulty'];
  if (d === 'freeride' || d === 'extreme') return { label: 'Not groomed (freeride route)', short: 'off-piste', groomed: false };
  return { label: 'Grooming not specified', short: '—', groomed: null };
}

export const LIFT_TYPES = {
  cable_car: 'Cable car', gondola: 'Gondola', mixed_lift: 'Gondola + chairs',
  chair_lift: 'Chairlift', drag_lift: 'Drag lift (T-bar)', 't-bar': 'Drag lift (T-bar)',
  'j-bar': 'Drag lift', platter: 'Drag lift (button)', rope_tow: 'Rope tow',
  magic_carpet: 'Magic carpet', funicular: 'Funicular', zip_line: 'Zip line', goods: 'Goods',
};
export const isDrag = (t) => ['drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow'].includes(t);

// Número principal da pista: "52.5" -> "52"; "52 Crap Sogn Gion - Curnius" -> "52"
export function pisteNumber(tags) {
  // número duvidoso ou não oficial no OpenStreetMap ("80?", "Laax 62 (Unoffiziell)"): sem número
  const all = ['ref', 'piste:ref', 'name', 'piste:name'].map((k) => String(tags[k] || '')).join(' ');
  if (/\?|un-?offi[cz]i|inoffiz|inofficial/i.test(all)) return null;
  for (const k of ['ref', 'piste:ref']) {
    const v = String(tags[k] || '').split(/[;,/]/)[0].trim();
    const m = v.match(/^(\d+)([a-z]|\.\d+)?$/i);
    if (m) return { main: m[1], sub: (m[1] + (m[2] || '')).toLowerCase(), src: 'ref' };
  }
  for (const k of ['name', 'piste:name']) {
    const m = String(tags[k] || '').match(/^(?:Laax\s+)?(\d+)\b/);
    if (m) return { main: m[1], sub: m[1], src: 'name' };
  }
  return null;
}
export function pisteName(tags) {
  let n = tags['piste:name'] || tags.name || '';
  n = n.replace(/^(?:Laax\s+)?\d+(\.\d+)?\s*/, '').trim();
  return n || null;
}

// Estatísticas de um perfil [[d, z, lat, lon], ...] (do topo para a base, passo ~10 m)
export function stats(prof, opts = {}) {
  const d = prof.map((p) => p[0]), z = prof.map((p) => p[1]);
  const L = d.at(-1), n = prof.length;
  const zTop = Math.max(...z), zBot = Math.min(...z);
  const drop = z[0] - z.at(-1);
  const at = (x) => { // altitude interpolada na distância x
    let i = Math.min(n - 2, Math.max(0, Math.floor(x / (L / (n - 1)))));
    while (i > 0 && d[i] > x) i--; while (i < n - 2 && d[i + 1] < x) i++;
    const f = (x - d[i]) / ((d[i + 1] - d[i]) || 1);
    return z[i] + (z[i + 1] - z[i]) * Math.min(1, Math.max(0, f));
  };
  const maxOver = (w) => {
    if (L < w) return { pct: L > 0 ? (z[0] - z.at(-1)) / L * 100 : 0, at: 0 };
    let best = -Infinity, pos = 0;
    for (let x = 0; x + w <= L + 1e-6; x += 5) { const g = (at(x) - at(x + w)) / w * 100; if (g > best) { best = g; pos = x; } }
    return { pct: best, at: pos };
  };
  // segmentos de 20 m para colorir mapa e gráfico
  const segs = [], SEG = L >= 400 ? 50 : 20;
  for (let x = 0; x < L - 1e-6; x += SEG) {
    const x2 = Math.min(L, x + SEG);
    if (x2 - x < SEG / 3 && segs.length) { segs.at(-1).d1 = x2; continue; }
    segs.push({ d0: x, d1: x2, g: (at(x) - at(x2)) / (x2 - x) * 100 });
  }
  const dist = SLOPE_CLASSES.map(() => 0);
  for (const s of segs) dist[SLOPE_CLASSES.indexOf(slopeClass(s.g))] += s.d1 - s.d0;
  // trechos marcantes (agrupando segmentos vizinhos)
  const runs = (test, minLen) => {
    const out = []; let cur = null;
    for (const s of segs) {
      if (test(s.g)) { if (cur) cur.d1 = s.d1; else cur = { d0: s.d0, d1: s.d1 }; }
      else if (cur) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return out.filter((r) => r.d1 - r.d0 >= minLen).map((r) => ({ ...r, g: (at(r.d0) - at(r.d1)) / (r.d1 - r.d0) * 100 }));
  };
  // subidas: trechos em que o terreno sobe pelo menos 1 m (perfil ponto a ponto, a cada ~10 m)
  function rises(minGain = 1.0) {
    const out = []; let lo = 0, hi = -1;
    for (let i = 1; i < n; i++) {
      if (hi < 0) {
        if (z[i] < z[lo]) lo = i;
        else if (z[i] - z[lo] >= minGain) hi = i;
      } else if (z[i] > z[hi]) hi = i;
      else if (z[i] < z[hi] - minGain) {
        out.push({ d0: d[lo], d1: d[hi], gain: z[hi] - z[lo], g: -(z[hi] - z[lo]) / ((d[hi] - d[lo]) || 1) * 100 });
        lo = i; hi = -1;
      }
    }
    if (hi >= 0) out.push({ d0: d[lo], d1: d[hi], gain: z[hi] - z[lo], g: -(z[hi] - z[lo]) / ((d[hi] - d[lo]) || 1) * 100 });
    return out;
  }
  let len3d = 0;
  for (let i = 1; i < n; i++) len3d += Math.hypot(d[i] - d[i - 1], z[i] - z[i - 1]);
  return {
    L, len3d, zStart: z[0], zEnd: z.at(-1), zTop, zBot, drop,
    avg: L > 0 ? drop / L * 100 : 0,
    max50: maxOver(50), max100: maxOver(100), max200: maxOver(200),
    segs, dist,
    flats: runs((g) => g < 4, 60),
    uphills: rises(opts.minGain || 1.0),
    steep: runs((g) => g >= 30, 30),
    sweet: segs.reduce((s, x) => s + (x.g >= 10 && x.g < 18 ? x.d1 - x.d0 : 0), 0) / (L || 1),
    at,
  };
}

const km = (m) => (m >= 1000 ? (m / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + ' km' : Math.round(m) + ' m');
const pc = (x) => Math.round(x) + '%';
const dg = (x) => deg(x).toLocaleString('en-GB', { maximumFractionDigits: 0 }) + '°';

// Textos "o que esperar", em português
// full: descida completa com várias pistas (a cor de cada uma é diferente: fala-se da mais difícil)
export function notes(st, tags, full = null) {
  const diff = full ? { key: 'mixed', limit: null } : difficultyOf(tags), groom = full ? {} : groomingOf(tags), out = [];
  const m100 = st.max100.pct, m50 = st.max50.pct;
  const pl = (x) => (Math.abs(x - (diff.limit ?? 0)) < 1.5 ? x.toLocaleString('en-GB', { maximumFractionDigits: 1 }) + '%' : pc(x));
  if (diff.limit != null) {
    if (m100 > diff.limit) out.push({ kind: 'warn', text: `There are ~100 m at ${pl(m100)} (${dg(m100)}), above the ${diff.limit}% limit for a ${diff.name.toLowerCase()} piste. The Swiss standard allows short stretches like this; treat it as a harder section.` });
    else if (m50 > diff.limit) out.push({ kind: 'warn', text: `A short stretch (~50 m) reaches ${pl(m50)} (${dg(m50)}), above the ${diff.limit}% limit for this colour. The rest is within the standard.` });
    else out.push({ kind: 'ok', text: `Within the ${diff.name.toLowerCase()} piste limit (up to ${diff.limit}%): the steepest 100 m stretch is ${pl(m100)}.` });
  }
  if (full) {
    const h = full.hard, nm = (p, no) => (no ? `piste ${no}` : p.name || 'an unnumbered link'), x = full.steepOn;
    const mixed = new Set(full.ps.map((p) => p.diff.key)).size > 1;
    out.push({ kind: ['black', 'yellow'].includes(h.diff.key) ? 'warn' : 'info', text: `${mixed ? `Hardest colour on this descent: ${h.diff.name.toLowerCase()} (${nm(h, h.label)}). ` : ''}Steepest 100 m: ${pc(m100)} (${dg(m100)}), on ${nm(x.p, x.no)}.` });
    if (full.off) out.push({ kind: 'warn', text: 'Part of this descent is not groomed (freeride or off-piste).' });
  }
  if (diff.key === 'yellow') out.push({ kind: 'info', text: 'Yellow route: marked and protected against avalanches, but not groomed or swept at the end of the day like a piste. Natural snow; may have rocks and moguls.' });
  for (const r of st.steep.slice(0, 3)) out.push({ kind: 'warn', text: `Steep stretch of ${km(r.d1 - r.d0)} at ${pc(r.g)} (${dg(r.g)}), ${km(r.d0)}–${km(r.d1)} from the top.` });
  for (const r of st.flats.slice(0, 3)) out.push({ kind: 'board', text: `Flat stretch of ${km(r.d1 - r.d0)} (~${pc(Math.max(0, r.g))}) at ${km(r.d0)} from the top: carry some speed, especially on a snowboard.` });
  for (const r of st.uphills.slice(0, 4)) out.push({ kind: 'board', text: `Uphill (black on the map): ${r.gain < 2 ? r.gain.toLocaleString('en-GB', { maximumFractionDigits: 1 }) : Math.round(r.gain)} m of climb over ${km(Math.max(10, r.d1 - r.d0))}, at ${km(r.d0)} from the top.` });
  if (st.uphills.length > 4) out.push({ kind: 'board', text: `Plus ${st.uphills.length - 4} more small uphill(s), marked in black.` });
  const sw = Math.round(st.sweet * 100);
  if (st.L > 300) out.push({ kind: 'board', text: `${sw}% of the length is between 10 and 18%, the most relaxed range for easy carving and riding switch on a snowboard.` });
  if (groom.groomed === false && diff.key !== 'yellow') out.push({ kind: 'info', text: `${groom.label}.` });
  return out;
}

export const fmt = { km, pc, dg };

// Largura média (m) de uma pista desenhada como área: área do polígono / comprimento da linha central
export function areaWidth(geom, lengthM) {
  if (!geom || geom.length < 4 || !lengthM) return null;
  const lat0 = geom[0][0] * Math.PI / 180, R = 6371000;
  const xy = geom.map(([la, lo]) => [lo * Math.PI / 180 * R * Math.cos(lat0), la * Math.PI / 180 * R]);
  let a = 0;
  for (let i = 0; i < xy.length - 1; i++) a += xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
  return Math.abs(a / 2) / lengthM;
}

// Nota de 0 a 100 para snowboard tranquilo (carving leve, switch, sem pegar muita velocidade).
// Critérios: inclinação moderada (ideal 8–18% de média), sem rampas fortes, sem subidas,
// poucos trechos planos, descida constante (pouca variação entre trechos) e pista larga.
export function snowScore(st, widthM, groomed = true) {
  const reasons = [];
  if (st.L < 300) return { score: null, reasons: ['Too short to rate (under 300 m).'] };
  let s = 100;
  if (groomed === false) { s -= 40; reasons.push({ t: 'Not groomed (off-piste/freeride): uneven snow, not suited to an easy ride.', ok: false }); }
  const m100 = st.max100.pct;
  if (m100 > 30) { s -= 45; reasons.push({ t: `Steep pitch: ${Math.round(m100)}% over 100 m.`, ok: false }); }
  else if (m100 > 25) { s -= 25; reasons.push({ t: `Has a stretch of ${Math.round(m100)}% over 100 m.`, ok: false }); }
  else if (m100 > 20) { s -= 10; reasons.push({ t: `Steepest stretch: ${Math.round(m100)}% over 100 m (still easy).`, ok: true }); }
  else reasons.push({ t: `No stretch steeper than ${Math.round(m100)}% over 100 m.`, ok: true });
  if (st.avg < 8) { s -= (8 - st.avg) * 4; reasons.push({ t: `Low average (${Math.round(st.avg)}%): you may run out of speed.`, ok: false }); }
  else if (st.avg > 18) { s -= (st.avg - 18) * 3; reasons.push({ t: `Average of ${Math.round(st.avg)}%: a bit steep for taking it slow.`, ok: false }); }
  else reasons.push({ t: `Average of ${Math.round(st.avg)}%, in the ideal range (8–18%).`, ok: true });
  if (st.uphills.length) { s -= st.uphills.reduce((t, r) => t + Math.min(15, 5 + r.gain * 2), 0); reasons.push({ t: `${st.uphills.length === 1 ? 'One uphill' : `${st.uphills.length} uphills`}: you will need to unstrap or skate.`, ok: false }); }
  else reasons.push({ t: 'No uphills.', ok: true });
  const flatShare = st.dist[0] / (st.L || 1); // segmentos de 50 m abaixo de 5% (inclui subidas)
  if (st.flats.length) { s -= 8 * st.flats.length + flatShare * 60; reasons.push({ t: `${st.flats.length === 1 ? 'One flat stretch' : `${st.flats.length} flat stretches`} (${Math.round(flatShare * 100)}% of the length below 5%).`, ok: false }); }
  else if (flatShare > 0.05) { s -= flatShare * 60; reasons.push({ t: `${Math.round(flatShare * 100)}% of the length below 5%.`, ok: false }); }
  else reasons.push({ t: 'No long flat stretches.', ok: true });
  const g = st.segs.map((x) => x.g), mean = g.reduce((a, b) => a + b, 0) / (g.length || 1);
  const sd = Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / (g.length || 1));
  if (sd > 7) { s -= (sd - 7) * 2.5; reasons.push({ t: `Slope varies a lot along the way (±${Math.round(sd)} points).`, ok: false }); }
  else reasons.push({ t: `Steady descent (varies only ±${Math.round(sd)} points).`, ok: true });
  if (widthM != null) {
    if (widthM < 20) { s -= 10; reasons.push({ t: `Narrow piste (~${Math.round(widthM)} m).`, ok: false }); }
    else if (widthM >= 40) { s += 8; reasons.push({ t: `Wide piste (~${Math.round(widthM)} m).`, ok: true }); }
    else reasons.push({ t: `Medium width (~${Math.round(widthM)} m).`, ok: true });
  } else reasons.push({ t: 'Width not given on the map.', ok: null });
  return { score: Math.max(0, Math.min(100, Math.round(s))), sd, reasons };
}
export const SNOW_GOOD = 70;
