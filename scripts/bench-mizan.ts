import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { disambiguateUnvoweledSentence } from '../src/engine/unvoweledBeam';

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

const configs: Array<[string, typeof seed]> = [
  ['seed', seed],
  ['+roots', roots],
  ['+nouns', nouns],
  ['+both', both],
  ['+filteredNouns', filtered],
  ['+bothFiltered', bothFiltered],
];

for (const [name, corpus] of configs) {
  const tally = { DISAMBIGUATED: 0, HALT: 0, AMBIGUOUS_TIE: 0 };
  const rows = sentences.map((s) => {
    const r = disambiguateUnvoweledSentence(s, corpus);
    tally[r.status]++;
    const w = r.winnerVerification?.winner;
    return `${s} -> ${r.status}${r.restoredVocalization ? ` [${r.restoredVocalization}]` : ''}${w ? ` (${w.verb.root}/${w.subject.surface}->${w.object.surface})` : ''}`;
  });
  console.log(`\n[${name}] DISAMBIGUATED=${tally.DISAMBIGUATED} HALT=${tally.HALT} TIE=${tally.AMBIGUOUS_TIE}`);
  for (const row of rows) console.log('  ' + row);
}