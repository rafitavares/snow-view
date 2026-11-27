// Snow View — cálculo do perfil, classificação e textos de cada pista.

export const SLOPE_CLASSES = [
  { max: 5, color: '#8fa7ba', label: 'plano / subida', short: '< 5%' },
  { max: 10, color: '#f3e08b', label: '5–10%', short: '5–10%' },
  { max: 15, color: '#f2b84b', label: '10–15%', short: '10–15%' },
  { max: 20, color: '#ea7f32', label: '15–20%', short: '15–20%' },
  { max: 25, color: '#d2462b', label: '20–25%', short: '20–25%' },
  { max: 30, color: '#9c1d2c', label: '25–30%', short: '25–30%' },
  { max: 40, color: '#5c0f2b', label: '30–40%', short: '30–40%' },
  { max: Infinity, color: '#1b0510', label: '≥ 40%', short: '≥ 40%' },
];
export const slopeClass = (g) => SLOPE_CLASSES.find((c) => g < c.max);
export const slopeColor = (g) => slopeClass(g).color;
export const deg = (pct) => Math.atan(pct / 100) * 180 / Math.PI;

// Dificuldade (tags do OpenStreetMap) -> sinalização suíça
export const DIFFICULTY = {
  novice: { key: 'blue', color: '#1f6fd1', name: 'Azul', level: 'fácil', limit: 25 },
  easy: { key: 'blue', color: '#1f6fd1', name: 'Azul', level: 'fácil', limit: 25 },
  intermediate: { key: 'red', color: '#d7262e', name: 'Vermelha', level: 'média', limit: 40 },
  advanced: { key: 'black', color: '#151515', name: 'Preta', level: 'difícil', limit: null },
  expert: { key: 'black', color: '#151515', name: 'Preta', level: 'muito difícil', limit: null },
  freeride: { key: 'yellow', color: '#f0c419', name: 'Amarela', level: 'rota freeride', limit: null },
  extreme: { key: 'yellow', color: '#f0c419', name: 'Amarela', level: 'extrema', limit: null },
};
export function difficultyOf(tags) {
  const d = tags['piste:difficulty'];
  if (DIFFICULTY[d]) return DIFFICULTY[d];
  if (tags['piste:grooming'] === 'backcountry') return DIFFICULTY.freeride;
  return { key: 'unknown', color: '#6b7785', name: 'Sem cor', level: 'não informada', limit: null };
}
export function groomingOf(tags) {
  const g = tags['piste:grooming'] || '';
  if (g.includes('backcountry')) return { label: 'Não preparada (off-piste)', short: 'off-piste', groomed: false };
  if (g.includes('mogul')) return { label: 'Com bossas (moguls)', short: 'moguls', groomed: false };
  if (g.includes('classic') || g.includes('skating')) return { label: 'Preparada com ratrac (groomed)', short: 'groomed', groomed: true };
  const d = tags['piste:difficulty'];
  if (d === 'freeride' || d === 'extreme') return { label: 'Não preparada (rota freeride)', short: 'off-piste', groomed: false };
  return { label: 'Preparação não informada', short: '—', groomed: null };
}

export const LIFT_TYPES = {
  cable_car: 'Teleférico (cabine grande)', gondola: 'Gôndola', mixed_lift: 'Gôndola + cadeiras',
  chair_lift: 'Teleférico de cadeiras', drag_lift: 'Skilift de arrasto (T-bar)', 't-bar': 'Skilift de arrasto (T-bar)',
  'j-bar': 'Skilift de arrasto', platter: 'Skilift de arrasto (prato)', rope_tow: 'Corda de reboque',
  magic_carpet: 'Esteira (magic carpet)', zip_line: 'Tirolesa', goods: 'Carga',
};
export const isDrag = (t) => ['drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow'].includes(t);

// Número principal da pista: "52.5" -> "52"; "52 Crap Sogn Gion - Curnius" -> "52"
export function pisteNumber(tags) {
  for (const k of ['ref', 'piste:ref']) {
    const m = String(tags[k] || '').match(/^(\d+)/);
    if (m) return { main: m[1], sub: String(tags[k]) };
  }
  for (const k of ['name', 'piste:name']) {
    const m = String(tags[k] || '').match(/^(?:Laax\s+)?(\d+)\b/);
    if (m) return { main: m[1], sub: m[1] };
  }
  return null;
}
export function pisteName(tags) {
  let n = tags['piste:name'] || tags.name || '';
  n = n.replace(/^(?:Laax\s+)?\d+(\.\d+)?\s*/, '').trim();
  return n || null;
}

// Estatísticas de um perfil [[d, z, lat, lon], ...] (do topo para a base, passo ~10 m)
export function stats(prof) {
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
  let len3d = 0;
  for (let i = 1; i < n; i++) len3d += Math.hypot(d[i] - d[i - 1], z[i] - z[i - 1]);
  return {
    L, len3d, zStart: z[0], zEnd: z.at(-1), zTop, zBot, drop,
    avg: L > 0 ? drop / L * 100 : 0,
    max50: maxOver(50), max100: maxOver(100), max200: maxOver(200),
    segs, dist,
    flats: runs((g) => g < 4, 60),
    uphills: runs((g) => g < -1.5, 30),
    steep: runs((g) => g >= 30, 30),
    sweet: segs.reduce((s, x) => s + (x.g >= 10 && x.g < 18 ? x.d1 - x.d0 : 0), 0) / (L || 1),
    at,
  };
}

const km = (m) => (m >= 1000 ? (m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' km' : Math.round(m) + ' m');
const pc = (x) => Math.round(x) + '%';
const dg = (x) => deg(x).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '°';

// Textos "o que esperar", em português
export function notes(st, tags) {
  const diff = difficultyOf(tags), groom = groomingOf(tags), out = [];
  const m100 = st.max100.pct, m50 = st.max50.pct;
  const pl = (x) => (Math.abs(x - (diff.limit ?? 0)) < 1.5 ? x.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : pc(x));
  if (diff.limit != null) {
    if (m100 > diff.limit) out.push({ kind: 'warn', text: `Tem ~100 m a ${pl(m100)} (${dg(m100)}), acima do limite de ${diff.limit}% da pista ${diff.name.toLowerCase()}. A norma suíça tolera trechos curtos assim; trate como um pedaço de pista mais difícil.` });
    else if (m50 > diff.limit) out.push({ kind: 'warn', text: `Um trecho curto (~50 m) chega a ${pl(m50)} (${dg(m50)}), acima do limite de ${diff.limit}% da cor. O resto fica dentro da norma.` });
    else out.push({ kind: 'ok', text: `Dentro do limite da pista ${diff.name.toLowerCase()} (até ${diff.limit}%): o trecho mais forte de 100 m tem ${pl(m100)}.` });
  }
  if (diff.key === 'yellow') out.push({ kind: 'info', text: 'Rota amarela: marcada e protegida contra avalanches, mas não é preparada nem patrulhada no fim do dia como uma pista. Neve natural, pode ter pedras e bossas.' });
  for (const r of st.steep.slice(0, 3)) out.push({ kind: 'warn', text: `Trecho íngreme de ${km(r.d1 - r.d0)} a ${pc(r.g)} (${dg(r.g)}) entre ${km(r.d0)} e ${km(r.d1)} do topo.` });
  for (const r of st.flats.slice(0, 3)) out.push({ kind: 'board', text: `Trecho plano de ${km(r.d1 - r.d0)} (~${pc(Math.max(0, r.g))}) a ${km(r.d0)} do topo: chegue com velocidade, sobretudo de snowboard.` });
  for (const r of st.uphills.slice(0, 2)) out.push({ kind: 'board', text: `Pequena subida de ~${Math.round(-r.g * (r.d1 - r.d0) / 100)} m de altura a ${km(r.d0)} do topo.` });
  const sw = Math.round(st.sweet * 100);
  if (st.L > 300) out.push({ kind: 'board', text: `${sw}% do comprimento fica entre 10 e 18%, a faixa mais tranquila para carving leve e switch de snowboard.` });
  if (groom.groomed === false && diff.key !== 'yellow') out.push({ kind: 'info', text: `${groom.label}.` });
  return out;
}

export const fmt = { km, pc, dg };
