import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { verifySentence } from '../src/engine/verifier';

const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const roots = validateAndImportBulkRootPack(
  readFileSync(fileURLToPath(new URL('../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'),
  seed,
).corpus!;

const all = JSON.parse(
  readFileSync(fileURLToPath(new URL('../public/data/v6-nouns.pack.json', import.meta.url)), 'utf8'),
).proper_nouns as Array<{ surface: string; category: string; root: string }>;

const sentences = [
  'كتب خالد الدرس',
  'شرب الطالب الماء',
  'كتبت الطالب الدرس',
  'كتب الطبيب درس',
  'كتب الطبيب الدرس',
  'ضرب موسى عيسى',
  'كتب الطالب الدرس',
  'قرأ الطالب الكتاب',
];

const counts = [1000, 2000, 5000, 10000, 20000, all.length];
for (const n of counts) {
  const pack = JSON.stringify({ schema: 'v1', roots: [], patterns: [], proper_nouns: all.slice(0, n) });
  const corpus = validateAndImportBulkRootPack(pack, roots).corpus!;
  let verified = 0;
  const halted: string[] = [];
  for (const s of sentences) {
    const r = verifySentence(s, corpus);
    if (r.status === 'VERIFIED') verified++;
    else halted.push(s);
  }
  console.log(`nouns=${String(n).padStart(5)} verified=${verified}/8 halted=${halted.length}`);
}