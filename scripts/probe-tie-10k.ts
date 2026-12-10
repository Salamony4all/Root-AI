import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { verifySentence } from '../src/engine/verifier';

const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const roots = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'), seed).corpus!;
const corpus = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-nouns-10k.pack.json', import.meta.url)), 'utf8'), roots).corpus!;

for (const s of ['كتب الطبيب درس', 'كتب الطبيب الدرس', 'ضرب موسى عيسى', 'فتح الباب']) {
  const r = verifySentence(s, corpus);
  console.log(s, '=>', r.status, r.disambiguation ?? '', r.tiedReadings ? `ties=${r.tiedReadings.length}` : '');
  if (r.tiedReadings) for (const t of r.tiedReadings) console.log('   ', t.order, '|', t.verb, '|', t.subject, '|', t.object);
}
