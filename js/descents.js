// Snow View — descidas completas: de onde um teleférico deixa a pessoa até onde ela pega outro.
// Um trecho como a pista 11 raramente começa e termina num teleférico: aqui ele é encadeado com as
// pistas de cima e de baixo (10 + 11 + 30). Trecho sem ligação com teleférico nenhum fica sozinho.

const R = 111320;
const gap = (a, b) => { const dy = (a[2] - b[2]) * R, dx = (a[3] - b[3]) * R * Math.cos(a[2] * Math.PI / 180); return Math.hypot(dx, dy); };
// 29.1 e 29.2 são subtrechos da pista 29; 11a e 11b são pistas próprias
export const runNo = (p) => (p.label ? p.label.replace(/\.\d+$/, '') : '');
const pt = (g) => [0, 0, g[0], g[1]];

const NOT_LIFT = ['goods', 'station', 'pylon', 'zip_line', 'explosive', 'canopy'];
const MINOR = ['magic_carpet', 'rope_tow'];                       // esteiras de iniciante: só se não houver coisa melhor
const BOTH_WAYS = ['gondola', 'cable_car', 'mixed_lift', 'funicular']; // também dá para descer neles
const LEVEL = { blue: 1, unknown: 1.5, red: 2, black: 3, yellow: 3.5 };

const STATION_R = 110;   // pista a até 110 m da estação conta como ligada ao teleférico
const BIG_R = 220;       // estações grandes (gôndola, funicular): anda-se um pouco até a porta
const END_R = 45;        // ponta de pista a até 45 m de outra pista conta como ligada
const GAP_R = 400;       // falha no mapa entre dois pedaços da mesma pista
const CROSS_R = 12;      // pistas que se cruzam no meio
const MAX_CLIMB = 12;    // subida tolerada ao passar de uma pista para outra (m)

// pieces: [{ id, prof: [[d, z, lat, lon], ...] do topo para a base, nodes: [[lat, lon], ...], area, diff, label, tags }]
// lifts:  [{ id, tags, geom }]   stations: [[lat, lon], ...] (estações intermediárias)
export function buildNetwork(pieces, lifts, stations = []) {
  // --- índice espacial dos pontos das pistas ---
  const CELL = 0.0012, grid = new Map();
  const cell = (la, lo) => Math.floor(la / CELL) + ':' + Math.floor(lo / (CELL * 1.45));
  const put = (seg, i) => { const q = seg.prof[i], k = cell(q[2], q[3]); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push([seg, i]); };
  const nearest = (q, lim, skip) => { // ponto mais próximo de cada pista num raio "lim"
    const best = new Map(), a = Math.floor(q[2] / CELL), b = Math.floor(q[3] / (CELL * 1.45)), w = Math.ceil(lim / 125);
    for (let x = a - w; x <= a + w; x++) for (let y = b - w; y <= b + w; y++) for (const [seg, i] of grid.get(x + ':' + y) || []) {
      if (seg === skip) continue;
      const g = gap(q, seg.prof[i]);
      if (g <= lim && (!best.has(seg) || g < best.get(seg).g)) best.set(seg, { seg, i, g });
    }
    return [...best.values()];
  };

  // --- pistas que entram na rede: linhas; áreas só quando não há linha por cima ---
  const segOf = new Map(), proxy = new Map(), segs = [];
  const add = (p) => { const s = { p, prof: p.prof, rev: false, links: [], tops: [], bottoms: [] }; segOf.set(p, s); segs.push(s); p.prof.forEach((_, i) => put(s, i)); return s; };
  for (const p of pieces) if (!p.area) add(p);
  for (const p of pieces) if (p.area) {
    const hits = new Map();
    for (const q of p.prof) for (const h of nearest(q, 60)) if (!h.seg.p.area) hits.set(h.seg.p, (hits.get(h.seg.p) || 0) + 1);
    const best = [...hits].sort((a, b) => ((b[0].key === p.key) - (a[0].key === p.key)) || b[1] - a[1])[0];
    if (best && (best[0].key === p.key || best[1] > p.prof.length * 0.4)) proxy.set(p, best[0]);
    else add(p);
  }

  // --- ligações entre pistas ---
  const link = (a, i, b, j, g) => {
    if (a === b || a.links.some((l) => l.to === b && Math.abs(l.i - i) < 3 && Math.abs(l.j - j) < 3)) return;
    a.links.push({ i, to: b, j, g }); b.links.push({ i: j, to: a, j: i, g });
  };
  const idxOf = (s, g) => { let bi = 0, bd = Infinity; const q = pt(g); for (let i = 0; i < s.prof.length; i++) { const d = gap(q, s.prof[i]); if (d < bd) { bd = d; bi = i; } } return bi; };
  const shared = new Map(); // nós em comum no OpenStreetMap = junção exata
  for (const s of segs) if (!s.p.area) for (const g of s.p.nodes || s.p.geom) { const k = g[0] + ',' + g[1]; let a = shared.get(k); if (!a) shared.set(k, a = new Map()); a.set(s, g); }
  for (const m of shared.values()) if (m.size > 1) {
    const at = [...m].map(([s, g]) => [s, idxOf(s, g)]);
    for (let x = 0; x < at.length; x++) for (let y = x + 1; y < at.length; y++) link(at[x][0], at[x][1], at[y][0], at[y][1], 0);
  }
  for (const s of segs) {
    for (const i of [0, s.prof.length - 1]) for (const h of nearest(s.prof[i], END_R, s)) link(s, i, h.seg, h.i, h.g);
    for (let i = 0; i < s.prof.length; i++) for (const h of nearest(s.prof[i], CROSS_R, s))
      if (!s.links.some((l) => l.to === h.seg && Math.abs(l.i - i) < 12)) link(s, i, h.seg, h.i, h.g);
  }

  // a mesma pista (mesmo número) interrompida por uma falha no mapa: liga a ponta solta ao pedaço seguinte
  const bySame = new Map();
  for (const s of segs) if (s.p.label) { if (!bySame.has(s.p.label)) bySame.set(s.p.label, []); bySame.get(s.p.label).push(s); }
  for (const list of bySame.values()) for (const s of list) {
    const n = s.prof.length - 1;
    for (const i of [0, n]) {
      if (s.links.some((l) => l.to.p.label === s.p.label && (i ? l.i >= n - 1 : l.i <= 1))) continue;
      let b = null;
      for (const o of list) if (o !== s) for (let j = 0; j < o.prof.length; j++) {
        const g = gap(s.prof[i], o.prof[j]), dz = i ? s.prof[i][1] - o.prof[j][1] : o.prof[j][1] - s.prof[i][1];
        if (g < GAP_R && dz > -25 && (i ? j < o.prof.length - 1 : j > 0) && (!b || g < b.g)) b = { o, j, g };
      }
      if (b) link(s, i, b.o, b.j, b.g);
    }
  }

  // --- teleféricos ---
  const liftName = (l) => l.tags.name || null;
  const near = (g, kind) => nearest(pt(g), BOTH_WAYS.includes(kind) ? BIG_R : STATION_R);
  for (const l of lifts) {
    const kind = l.tags.aerialway || l.tags.railway;
    if (!l.geom || l.geom.length < 2 || NOT_LIFT.includes(kind)) continue;
    const a = l.geom[0], b = l.geom.at(-1), na = near(a, kind), nb = near(b, kind);
    // altitude da estação = a da pista mais próxima; sem pista por perto vale o sentido do desenho (de baixo para cima)
    const alt = (ns) => ns.length ? ns.reduce((x, y) => (y.g < x.g ? y : x)) : null;
    const za = alt(na), zb = alt(nb);
    const flip = za && zb && za.seg.prof[za.i][1] - zb.seg.prof[zb.i][1] > 8;
    const lift = { l, kind, name: liftName(l), minor: MINOR.includes(kind) ? 1500 : 0 };
    const mark = (ns, role, cost) => { for (const h of ns) h.seg[role].push({ i: h.i, lift, cost: lift.minor + h.g * 2 + cost }); };
    const [bot, top] = flip ? [nb, na] : [na, nb];
    mark(bot, 'bottoms', 0); mark(top, 'tops', 0);
    if (BOTH_WAYS.includes(kind)) mark(top, 'bottoms', 350); // terminar na estação de cima e descer de gôndola
    const mids = stations.filter((s) => gap(pt(s), pt(a)) > 150 && gap(pt(s), pt(b)) > 150 && onLine(pt(s), l.geom) < 25);
    for (const m of mids) { const n = near(m, kind); mark(n, 'bottoms', 0); mark(n, 'tops', 0); }
  }

  // --- travessias quase planas podem ser percorridas nos dois sentidos ---
  for (const s of [...segs]) {
    const L = s.prof.at(-1)[0], drop = s.prof[0][1] - s.prof.at(-1)[1], n = s.prof.length - 1;
    if (s.p.area || L < 30) continue;
    // trecho curto desenhado subindo: é mesmo para atravessar a pé ou no embalo
    const g0 = s.p.geom[0], q0 = s.prof[0], q1 = s.prof.at(-1), drawnUp = s.p.ids?.length === 1 && (s.p.tags.highway || gap(pt(g0), q1) < gap(pt(g0), q0));
    if (!(drop <= 10 && drop / L <= 0.03) && !(drawnUp && drop <= 25 && L <= 400)) continue;
    const r = { p: s.p, rev: true, prof: s.prof.slice().reverse().map((q) => [L - q[0], q[1], q[2], q[3]]), links: [], tops: [], bottoms: [] };
    r.tops = s.tops.map((t) => ({ ...t, i: n - t.i })); r.bottoms = s.bottoms.map((t) => ({ ...t, i: n - t.i }));
    for (const l of [...s.links]) { r.links.push({ i: n - l.i, to: l.to, j: l.j, g: l.g }); l.to.links.push({ i: l.j, to: r, j: n - l.i, g: l.g }); }
  }

  // --- busca dos melhores caminhos (menor custo primeiro) a partir de uma ponta do trecho ---
  function explore(start, i0, up, ref) {
    const role = up ? 'tops' : 'bottoms', found = [], pops = new Map(), seen = new Set();
    const level = LEVEL[ref.diff.key] ?? 2;
    const weight = (p) => 1 + Math.max(0, (LEVEL[p.diff.key] ?? 2) - level) * 1.2 + (p.area ? 0.5 : 0) + (p.tags.highway ? 1 : 0);
    let heap = [{ c: 0, seg: start, i: i0, path: [] }];
    while (heap.length && found.length < 10) {
      let m = 0; for (let k = 1; k < heap.length; k++) if (heap[k].c < heap[m].c) m = k;
      const cur = heap[m]; heap[m] = heap.at(-1); heap.pop();
      if (found.length && cur.c > found[0].c * 2 + 1800) break;
      if (cur.end) {
        const sig = cur.path.map((x) => x.seg.p.label || x.seg.p.id).join('+') + '|' + (cur.end.lift.name || cur.end.lift.l.id);
        if (!seen.has(sig)) { seen.add(sig); found.push(cur); }
        continue;
      }
      const key = cur.seg.p.id + (cur.seg.rev ? 'r' : '') + ':' + Math.round(cur.i / 4);
      const n = (pops.get(key) || 0) + 1; pops.set(key, n); if (n > 3) continue;
      const { seg, i } = cur, w = cur.path.length || seg !== start ? weight(seg.p) : 1;
      const part = (k) => (up ? { seg, a: k, b: i } : { seg, a: i, b: k });
      const ok = (k) => (up ? k <= i : k >= i);
      const run = (k) => Math.abs(seg.prof[k][0] - seg.prof[i][0]) * w * (seg.rev ? 1.5 : 1);
      for (const t of seg[role]) if (ok(t.i)) heap.push({ c: cur.c + run(t.i) + t.cost, path: cur.path.concat(part(t.i)), end: t });
      for (const l of seg.links) {
        if (!ok(l.i) || l.to.p === ref || cur.path.some((x) => x.seg.p === l.to.p)) continue;
        if (up ? l.j === 0 && !l.to.tops.some((t) => t.i === 0) && !l.to.links.some((x) => x.i === 0 && x.to !== seg) : l.j >= l.to.prof.length - 1 && !l.to.bottoms.some((t) => t.i >= l.j) && !l.to.links.some((x) => x.i >= l.j && x.to !== seg)) continue;
        const climb = up ? seg.prof[l.i][1] - l.to.prof[l.j][1] : l.to.prof[l.j][1] - seg.prof[l.i][1];
        if (climb > (l.g > END_R ? 25 : MAX_CLIMB)) continue;
        const same = l.to.p.label && l.to.p.label === seg.p.label;
        heap.push({ c: cur.c + run(l.i) + l.g * 4 + Math.max(0, climb) * 20 + (same ? 0 : 60) + (l.to.p.tags.highway ? 80 : 0), seg: l.to, i: l.j, path: cur.path.concat(part(l.i)) });
      }
    }
    return found;
  }

  // Caminhos de uma ponta do trecho até um teleférico. O primeiro pedaço é sempre o próprio trecho.
  function side(s, up) {
    const n = s.prof.length - 1, end = up ? 0 : n;
    let f = explore(s, end, up, s.p);
    if (f.length) return f;
    // o desenho às vezes passa um pouco da junção ou da estação: aceita sair (ou entrar) antes da ponta
    const pos = [...s.links.map((l) => l.i), ...s[up ? 'tops' : 'bottoms'].map((t) => t.i)].sort((a, b) => (up ? a - b : b - a));
    for (const i of [...new Set(pos)]) { if (i === end || i === (up ? n : 0)) continue; f = explore(s, i, up, s.p); if (f.length) return f; }
    return [];
  }

  const cache = new Map();
  // Todas as descidas completas que usam a pista p, a mais natural primeiro
  function descentsOf(p0) {
    const p = proxy.get(p0) || p0;
    if (cache.has(p)) return cache.get(p);
    const s = segOf.get(p);
    const ups = s ? side(s, true) : [], downs = s ? side(s, false) : [], n = s ? s.prof.length - 1 : p.prof.length - 1;
    const out = [], seen = new Set();
    const combos = [];
    // a mesma pista pode aparecer antes e depois (20 + 25 + 20), mas nunca o mesmo pedaço dela
    const clash = (x, y) => x.seg.p === y.seg.p && (x.seg !== y.seg || x.b > y.a);
    for (const u of ups.length ? ups : [null]) for (const d of downs.length ? downs : [null]) combos.push({ u, d, c: (u?.c || 0) + (d?.c || 0) });
    combos.sort((a, b) => a.c - b.c);
    if (ups.length && downs.length) combos.push({ u: ups[0], d: downs[0], c: Infinity });
    for (const { u, d, c } of combos) {
      if (c === Infinity && out.length) break; // último recurso: aceita repetir um pedaço
      const before = u ? u.path.slice(1).reverse() : [], after = d ? d.path.slice(1) : [];
      if (c !== Infinity && before.some((x) => after.some((y) => clash(x, y)))) continue;
      // o próprio trecho vai inteiro, salvo quando a ligação com o resto fica antes da ponta
      const own = { seg: s || { p, prof: p.prof }, a: u ? (u.path.length > 1 ? u.path[0].a : Math.min(u.path[0].a, u.path[0].b)) : 0, b: d ? (d.path.length > 1 ? d.path[0].b : Math.max(d.path[0].a, d.path[0].b)) : n };
      if (u && u.path.length === 1) own.a = 0; if (d && d.path.length === 1) own.b = n;
      if (own.b <= own.a) { if (c !== Infinity) continue; own.a = 0; own.b = n; }
      const parts = [...before, own, ...after].filter((x) => x.b > x.a);
      const steps = [], prof = []; let mine = null;
      for (const x of parts) {
        const slice = x.seg.prof.slice(x.a, x.b + 1);
        if (!slice.length) continue;
        const off = prof.length ? prof.at(-1)[0] + gap(prof.at(-1), slice[0]) : 0, d0 = slice[0][0];
        const start = prof.length ? prof.at(-1)[0] : 0;
        for (const q of slice) { const dd = off + q[0] - d0; if (!prof.length || dd - prof.at(-1)[0] > 2) prof.push([+dd.toFixed(1), q[1], q[2], q[3]]); }
        if (prof.length < 2 && slice.length > 1) continue;
        const last = steps.at(-1), p1 = x.seg.p;
        if (x === own) mine = { d0: start, d1: prof.at(-1)[0] };
        if (last && last.p.label && runNo(last.p) === runNo(p1) && last.p.diff.key === p1.diff.key) { last.d1 = prof.at(-1)[0]; last.ps.push(p1); if (p1 === p) last.p = p; }
        else steps.push({ p: p1, ps: [p1], no: runNo(p1), d0: start, d1: prof.at(-1)[0] });
      }
      if (prof.length < 2) continue;
      const from = u?.end.lift || null, to = d?.end.lift || null;
      const label = chain(steps);
      const sig = label.join('+') + '|' + (u ? '' : 'x') + (d ? '' : 'x');
      if (seen.has(sig)) continue; seen.add(sig);
      // variante que só difere num pedacinho: não vale mostrar
      const same = (o) => o.from?.l === from?.l && o.to?.l === to?.l;
      const fresh = (o) => parts.reduce((t, x) => t + (o.parts.some((y) => y.seg.p === x.seg.p) ? 0 : x.seg.prof[x.b][0] - x.seg.prof[x.a][0]), 0);
      if (out.some((o) => (same(o) && fresh(o) < 200) || (o.from?.name === from?.name && o.to?.name === to?.name && fresh(o) < 60))) continue;
      out.push({ p, steps, prof, from, to, label, own: mine, parts });
      if (out.length >= 6) break;
    }
    cache.set(p, out);
    return out;
  }
  return { descentsOf, segCount: segs.length };
}

// Sequência de números da descida: ['10', '11', '30']. Emendas curtas sem número não aparecem.
function chain(steps) {
  const out = [];
  for (const s of steps) {
    const t = s.no || (s.d1 - s.d0 >= (s.p.tags.highway ? 400 : 120) || steps.length === 1 ? '○' + (s.p.name || '') : null);
    if (t != null && out.at(-1) !== t) out.push(t);
  }
  return out;
}
// No OpenStreetMap um funicular vem em muitos pedaços: emenda tudo e despreza os curtos (elevadores, lagos)
export function joinFuniculars(list) {
  const segs = list.filter((f) => f.geom.length > 1 && f.tags.service !== 'siding').map((f) => ({ ...f, geom: f.geom.slice() }));
  const near = (a, b) => gap(pt(a), pt(b)) < 60;
  let grew = true;
  while (grew) {
    grew = false;
    outer: for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i].geom, b = segs[j].geom;
      if ((segs[i].tags.name || '') !== (segs[j].tags.name || '')) continue;
      const g = near(a.at(-1), b[0]) ? a.concat(b) : near(a.at(-1), b.at(-1)) ? a.concat(b.slice().reverse()) : near(a[0], b.at(-1)) ? b.concat(a) : near(a[0], b[0]) ? b.slice().reverse().concat(a) : null;
      if (g) { segs[i].geom = g; segs.splice(j, 1); grew = true; break outer; }
    }
  }
  return segs.filter((f) => gap(pt(f.geom[0]), pt(f.geom.at(-1))) > 250);
}
function onLine(q, geom) {
  let best = Infinity; const k = Math.cos(q[2] * Math.PI / 180);
  for (let i = 1; i < geom.length; i++) {
    const ax = (geom[i - 1][1] - q[3]) * R * k, ay = (geom[i - 1][0] - q[2]) * R, bx = (geom[i][1] - q[3]) * R * k, by = (geom[i][0] - q[2]) * R;
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
