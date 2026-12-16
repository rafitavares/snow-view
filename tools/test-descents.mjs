// Confere a regra das descidas completas num desenho simples.   Uso: node tools/test-descents.mjs
//   teleférico A (topo) ─ 10 ─┬─ 11 ─ 30 ─ teleférico B (base)
//                             └─ 12 ─ 35 ─ teleférico C (base)        50: longe de tudo
import assert from 'node:assert/strict';
import { buildNetwork } from '../js/descents.js';

const at = (x, y) => [46.8 + y / 111320, 9.2 + x / (111320 * Math.cos(46.8 * Math.PI / 180))];
const piste = (label, [x0, y0, z0], [x1, y1, z1]) => {
  const L = Math.hypot(x1 - x0, y1 - y0), n = Math.round(L / 10), prof = [];
  for (let i = 0; i <= n; i++) prof.push([L * i / n, z0 + (z1 - z0) * i / n, ...at(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)]);
  return { id: +label, ids: [+label], key: 'n' + label, label, tags: {}, diff: { key: 'blue' }, area: false, prof, geom: [at(x0, y0), at(x1, y1)] };
};
const lift = (id, name, a, b) => ({ id, tags: { aerialway: 'chair_lift', name }, geom: [at(...a), at(...b)] });

const P = Object.fromEntries([
  piste('10', [0, 3000, 2400], [0, 2000, 2200]),
  piste('11', [0, 2000, 2200], [-800, 1200, 2000]), piste('30', [-800, 1200, 2000], [-900, 0, 1800]),
  piste('12', [0, 2000, 2200], [800, 1200, 2000]), piste('35', [800, 1200, 2000], [900, 0, 1800]),
  piste('50', [5000, 3000, 2400], [5000, 2000, 2200]),
].map((p) => [p.label, p]));
const net = buildNetwork(Object.values(P), [lift(1, 'A', [2000, 1000], [0, 3030]), lift(2, 'B', [-900, -30], [-2500, 2500]), lift(3, 'C', [900, -30], [2500, 2500])]);
const show = (n) => net.descentsOf(P[n]).map((d) => `${d.from?.name ?? '-'}:${d.label.join('+')}:${d.to?.name ?? '-'}`);

assert.deepEqual(show('11'), ['A:10+11+30:B']);
assert.deepEqual(show('30'), ['A:10+11+30:B']);
assert.deepEqual(show('12'), ['A:10+12+35:C']);
assert.deepEqual(show('35'), ['A:10+12+35:C']);
assert.deepEqual(show('10').sort(), ['A:10+11+30:B', 'A:10+12+35:C']);
assert.deepEqual(show('50'), ['-:50:-']);
const d = net.descentsOf(P['11'])[0];
assert.equal(Math.round(d.prof[0][1]), 2400); assert.equal(Math.round(d.prof.at(-1)[1]), 1800);
console.log('ok — 11 =', show('11')[0], '| 10 =', show('10').join(' ou '), '| 50 =', show('50')[0]);
