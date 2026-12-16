// Monta data/<estação>.json para cada estação de resorts.json (roda no GitHub Actions).
// Uso: node tools/build-data.mjs [--extras] [id ...]   (sem ids = todas)
// --extras: só atualiza trilhas de raquete de neve, funiculares e estações, sem refazer as pistas
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { buildResort, buildExtras } from '../js/builder.js';

const resorts = JSON.parse(await readFile(new URL('../resorts.json', import.meta.url)));
const args = process.argv.slice(2), only = args.includes('--extras');
const want = args.filter((a) => !a.startsWith('--'));
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
let failed = 0;
for (const r of resorts) {
  if (want.length && !want.includes(r.id)) continue;
  const t0 = Date.now();
  let last = '';
  const file = new URL(`../data/${r.id}.json`, import.meta.url);
  const old = await readFile(file).then(JSON.parse).catch(() => null);
  try {
    const build = only && old ? async (x, cb) => ({ ...old, ...(await buildExtras(x, cb)) }) : buildResort;
    const d = await build(r, ({ stage, done, total }) => {
      const s = `${stage} ${done}/${total}`;
      if (s !== last && (done === total || done % 25 === 0)) { console.log(`  ${r.id}: ${s}`); last = s; }
    });
    if (d.pistes.length === 0) throw new Error('nenhuma pista encontrada');
    // a busca dos extras falhou desta vez: mantém os que já existiam
    if (!d.snowshoe && old?.snowshoe) for (const k of ['extrasBuilt', 'funiculars', 'stations', 'snowshoe']) d[k] = old[k];
    await writeFile(file, JSON.stringify(d));
    console.log(`${r.id}: ${d.pistes.length} pistas, ${d.lifts.length} teleféricos, ${d.funiculars?.length ?? '?'} funiculares, ${d.snowshoe?.length ?? '?'} trilhas de raquete (${Math.round((Date.now() - t0) / 1000)} s)`);
  } catch (e) {
    failed++; console.error(`${r.id}: FALHOU — ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
