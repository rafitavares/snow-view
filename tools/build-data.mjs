// Monta data/<estação>.json para cada estação de resorts.json (roda no GitHub Actions).
// Uso: node tools/build-data.mjs [id ...]   (sem ids = todas)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { buildResort } from '../js/builder.js';

const resorts = JSON.parse(await readFile(new URL('../resorts.json', import.meta.url)));
const want = process.argv.slice(2);
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
let failed = 0;
for (const r of resorts) {
  if (want.length && !want.includes(r.id)) continue;
  const t0 = Date.now();
  let last = '';
  try {
    const d = await buildResort(r, ({ stage, done, total }) => {
      const s = `${stage} ${done}/${total}`;
      if (s !== last && (done === total || done % 25 === 0)) { console.log(`  ${r.id}: ${s}`); last = s; }
    });
    if (d.pistes.length === 0) throw new Error('nenhuma pista encontrada');
    await writeFile(new URL(`../data/${r.id}.json`, import.meta.url), JSON.stringify(d));
    console.log(`${r.id}: ${d.pistes.length} pistas, ${d.lifts.length} teleféricos (${Math.round((Date.now() - t0) / 1000)} s)`);
  } catch (e) {
    failed++; console.error(`${r.id}: FALHOU — ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
