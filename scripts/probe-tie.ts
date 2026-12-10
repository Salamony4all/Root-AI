import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { verifySentence } from '../src/engine/verifier';

const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
for (const s of [
  'كتب الطبيب درس',
  'كتب الطبيب الدرس',
  'ضرب موسى عيسى',
  'فتح الباب',
  'كتب خالد الدرس',
]) {
  const r = verifySentence(s, corpus);
  console.log(
    s,
    '=>',
    r.status,
    r.disambiguation ?? '',
    r.tiedReadings ? `ties=${r.tiedReadings.length}` : '',
    r.winner ? `winner=${r.winner.order} ${r.winner.verb.surface} ${r.winner.subject.surface} -> ${r.winner.object.surface}` : '',
  );
}