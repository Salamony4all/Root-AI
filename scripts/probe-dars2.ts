import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { unzipSentence } from '../src/engine/unzipper';
const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const roots = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'), seed).corpus!;
const corpus = validateAndImportBulkRootPack(readFileSync(fileURLToPath(new URL('../public/data/v6-nouns-10k.pack.json', import.meta.url)), 'utf8'), roots).corpus!;
for (const s of ['درس', 'الدرس']) {
  console.log('---', s);
  for (const t of unzipSentence(s, corpus)) {
    console.log(t.surface, 'candidates:', t.candidates.length);
    for (const c of t.candidates.slice(0, 8)) console.log('   ', c.pos, c.root, c.pattern, 'case', c.case, 'gender', c.gender);
  }
}
