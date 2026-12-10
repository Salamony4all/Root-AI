import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { verifySentence } from '../src/engine/verifier';

const rootPack = readFileSync(fileURLToPath(new URL('../public/data/v6-roots.pack.json', import.meta.url)), 'utf8');
const nounPack = readFileSync(fileURLToPath(new URL('../public/data/v6-nouns.pack.json', import.meta.url)), 'utf8');
const filteredPack = readFileSync(fileURLToPath(new URL('../public/data/v6-nouns-filtered.pack.json', import.meta.url)), 'utf8');

const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const roots = validateAndImportBulkRootPack(rootPack, seed).corpus!;
const nouns = validateAndImportBulkRootPack(nounPack, seed).corpus!;
const both = validateAndImportBulkRootPack(nounPack, roots).corpus!;
const filtered = validateAndImportBulkRootPack(filteredPack, seed).corpus!;
const bothFiltered = validateAndImportBulkRootPack(filteredPack, roots).corpus!;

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

const configs: Array<[string, any]> = [
  ['seed', seed],
  ['+roots', roots],
  ['+nouns', nouns],
  ['+both', both],
  ['+filteredNouns', filtered],
  ['+bothFiltered', bothFiltered],
];

for (const [name, corpus] of configs) {
  const tally = { VERIFIED: 0, HALT: 0, TIE: 0, OTHER: 0 };
  const rows = sentences.map((s) => {
    const r = verifySentence(s, corpus);
    const status = r.status === 'VERIFIED' ? 'VERIFIED' : r.status === 'HALT' ? 'HALT' : 'TIE';
    tally[status as keyof typeof tally]++;
    return `${s} -> ${status}${r.winner ? ` (${r.winner.verb.root}/${r.winner.subject.surface}->${r.winner.object.surface})` : ''}`;
  });
  console.log(`\n[${name}] VERIFIED=${tally.VERIFIED} HALT=${tally.HALT} TIE=${tally.TIE} OTHER=${tally.OTHER}`);
  for (const row of rows) console.log('  ' + row);
}