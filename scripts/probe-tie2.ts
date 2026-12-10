import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { verifySentence } from '../src/engine/verifier';
const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const r = verifySentence('كتب الطبيب درس', corpus);
console.log('status', r.status, 'ties', r.tiedReadings?.length);
for (const t of r.tiedReadings ?? []) console.log(t.order, '|', t.verb, '|', t.subject, '|', t.object, '| cost', t.cost);
