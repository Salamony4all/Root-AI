import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { verifySentence } from '../src/engine/verifier';
const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const roots = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'), seed).corpus!;
const corpus = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-nouns-10k.pack.json', import.meta.url)), 'utf8'), roots).corpus!;
const r = verifySentence('كتب الطبيب درس', corpus);
for (const p of r.parses.slice(0, 12)) {
  console.log(p.order, '|', p.verb?.surface, p.verb?.root, '|', p.subject?.surface, p.subject?.root, p.subject?.case, '|', p.object?.surface, p.object?.root, p.object?.case, '| valid', p.valid, 'cost', p.cost);
  console.log('   ', (p.violations ?? []).slice(0, 3).join(' || '));
}
