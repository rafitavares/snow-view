// Snow View — trilhas de raquete de neve: seleção, emenda dos pedaços, nome, dificuldade, subida e tempo.
import { stats } from './analysis.js?v=20261216b';

export const TRAIL = { color: '#d6247f' };

// No OpenStreetMap, piste:type=hike mistura raquete de neve com caminho de inverno compactado para andar a pé
// (Winterwanderweg). Só entra o que é claramente de raquete.
export function isSnowshoe(t) {
  const txt = ['name', 'piste:name', 'description', 'website', 'operator'].map((k) => t[k] || '').join(' ');
  if (/schneeschuh|snow-?shoe|raquette|ciaspol/i.test(txt) || t['ref:svs'] || t.route === 'snowshoe' || t['piste:type'] === 'snowshoe') return true;
  const groom = t['piste:grooming'] || '';
  if (/backcountry/.test(groom)) return true;
  return /yes|designated/.test(t.snowshoe || '') && !/classic|skating/.test(groom);
}

const EMPTY = /no route info|keine routeninfo|pas d.info|non è disponibile/i;
const clean = (v) => { const t = String(v ?? '').trim(); return t && !EMPTY.test(t) ? t : null; };
const nameOf = (g) => clean(g.name_de) || clean(g.name) || clean(g['piste:name']);
const gap = (a, b) => Math.hypot(a[2] - b[2], (a[3] - b[3]) * Math.cos(a[2] * Math.PI / 180)) * 111320;
const len = (p) => p.at(-1)[0];
const flip = (p) => p.map((q) => [len(p) - q[0], q[1], q[2], q[3]]).reverse();
const join = (a, b) => { const off = len(a) + gap(a.at(-1), b[0]); return a.concat(b.slice(gap(a.at(-1), b[0]) < 3 ? 1 : 0).map((q) => [q[0] + off, q[1], q[2], q[3]])); };

// Trechos sem nome: emenda onde só dois se encontram (num cruzamento de três ou mais, cada um segue separado)
function chainUnnamed(list) {
  let segs = list.map((t) => ({ ...t, ends: t.ends || [null, null] })), grew = true;
  while (grew) {
    grew = false;
    outer: for (let i = 0; i < segs.length; i++) for (const e of [0, 1]) {
      const a = segs[i], q = e ? a.prof.at(-1) : a.prof[0], meet = [];
      segs.forEach((b, j) => { for (const f of [0, 1]) if (!(j === i && f === e) && gap(q, f ? b.prof.at(-1) : b.prof[0]) < 25) meet.push([j, f]); });
      if (meet.length !== 1 || meet[0][0] === i) continue;
      const [j, f] = meet[0], b = segs[j];
      const A = e ? a : { prof: flip(a.prof), ends: [a.ends[1], a.ends[0]] }, B = f ? { prof: flip(b.prof), ends: [b.ends[1], b.ends[0]] } : b;
      segs[i] = { ...a, prof: join(A.prof, B.prof), ends: [A.ends[0], B.ends[1]] };
      segs.splice(j, 1); grew = true; break outer;
    }
  }
  return segs;
}

// Subida e descida acumuladas, ignorando oscilações menores que 3 m (ruído do modelo de terreno)
function climb(prof, eps = 3) {
  let up = 0, down = 0, ref = prof[0][1];
  for (const q of prof) {
    const d = q[1] - ref;
    if (d >= eps) { up += d; ref = q[1]; } else if (d <= -eps) { down -= d; ref = q[1]; }
  }
  return { up, down };
}
const hm = (h) => { const m = Math.max(1, Math.round(h * 12)) * 5; return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
// Regra alpina usual: o maior entre tempo horizontal e vertical, mais metade do menor
function estimate(L, up, down) {
  const h = L / 3000, v = up / 300 + down / 500;
  return hm(Math.max(h, v) + Math.min(h, v) / 2);
}
const hours = (v) => { const m = String(v ?? '').match(/^(\d+):(\d+)/); return m ? +m[1] + m[2] / 60 : null; };

export function prepareTrails(raw) {
  const ok = raw.filter((t) => t.prof.length > 1 && (t.src === 'swisstopo' || isSnowshoe(t.tags)));
  const named = ok.filter((t) => nameOf(t.tags)), rest = ok.filter((t) => !nameOf(t.tags));
  // sem nome e quase todo em cima de uma rota com nome: é a mesma trilha repetida
  const cell = (la, lo) => Math.round(la / 0.0005) + ':' + Math.round(lo / 0.0007), cover = new Set();
  for (const t of named) for (const q of t.prof) for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) cover.add(cell(q[2] + a * 0.0005, q[3] + b * 0.0007));
  const fresh = rest.filter((t) => t.prof.filter((q) => cover.has(cell(q[2], q[3]))).length < t.prof.length * 0.75);
  const out = [...named, ...chainUnnamed(fresh)].map((t) => {
    const g = t.tags, num = (k) => (g[k] != null && g[k] !== '' && isFinite(+g[k]) ? +g[k] : null);
    let prof = t.prof, c = climb(prof);
    const oUp = num('ascent_altitude'), oDown = num('descent_altitude'), part = /\.\d+$/.test(t.id);
    // sentido do percurso: o que combina com a subida e a descida oficiais
    if (oUp != null && oDown != null && (oUp - oDown) * (c.up - c.down) < 0) { prof = flip(prof); c = climb(prof); }
    const st = stats(prof), back = stats(flip(prof));
    if (back.max100.pct > st.max100.pct) st.max100 = back.max100;
    for (const s of st.segs) s.g = Math.abs(s.g);
    st.uphills = [];
    const z = (v) => Math.round(v).toLocaleString('en-GB');
    const loop = gap(prof[0], prof.at(-1)) < 120 && st.L > 500, [e0, e1] = t.ends || [];
    const auto = loop || (e0 && e0 === e1) ? (e0 || e1 ? `Around ${e0 || e1}` : null) : e0 && e1 ? `${e0} – ${e1}` : e0 || e1 ? `Near ${e0 || e1}` : null;
    const official = nameOf(g), up = hours(g.ascent_time_label), down = hours(g.descent_time_label);
    const target = clean(g.target_name), title = official && target && !official.includes(target) ? `${target} · ${official}` : official;
    const useOfficial = !part && oUp != null && oDown != null;
    return { id: t.id, src: t.src, tags: g, prof, st, loop, part, trail: true, named: !!official,
      up: useOfficial ? oUp : c.up, down: useOfficial ? oDown : c.down, official: useOfficial,
      name: (title || auto || `Snowshoe route ${z(st.zBot)}–${z(st.zTop)} m`) + (part ? ' (variant)' : ''),
      target, targetAlt: num('target_altitude'), ref: clean(g.ref),
      diff: clean(g.difficulty_en) || clean(g.difficulty_de) || clean(g['piste:difficulty']),
      time: !part && up ? hm(up + (down || 0)) : estimate(st.L, c.up, c.down), timeOfficial: !part && !!up,
      url: clean(g.url_sac_de) && /^https:/.test(g.url_sac_en || g.url_sac_de) ? g.url_sac_en || g.url_sac_de : [g.source_url, g.website].find((u) => /^https?:\/\//.test(u || '')) || null };
  });
  return out.sort((x, y) => y.named - x.named || x.name.localeCompare(y.name, 'de'));
}
