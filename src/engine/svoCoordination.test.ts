import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_LEXICON } from './lexicon';
import { createMizanEngineState, runMizan } from './mizanCore';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence, generateTokenVocalizations } from './unvoweledBeam';

const ENRICHED = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

// Track E corpus: enriched + v6 roots/nouns + v8 attestation packs.
let TRACK = ENRICHED;
for (const f of ['v6-roots.pack.json', 'v6-nouns-filtered.pack.json', 'v8-attestation-1.pack.json', 'v8-attestation-2.pack.json']) {
  TRACK = validateAndImportBulkRootPack(
    readFileSync(new URL(`../../public/data/${f}`, import.meta.url), 'utf8'),
    TRACK
  ).corpus ?? TRACK;
}

test('SVO verbal clause is not parsed as idafa role clause', async () => {
  let state = await createMizanEngineState(['general']);
  const fact = await runMizan('الطالب كتب الدرس', state);
  assert.equal(fact.status, 'VERIFIED');
  assert.match(fact.answer, /The student wrote the lesson/);
  assert.doesNotMatch(fact.answer, /book of/);

  // The committed fact must support Horn deduction (R1), like VSO does.
  state = fact.newState;
  const query = await runMizan('هل يعلم الطالب الدرس؟', state);
  assert.equal(query.status, 'DEDUCED');
});

test('Idafa role clause still verifies as ROLE_OF', async () => {
  const state = await createMizanEngineState(['general']);
  const res = await runMizan('الماء مصدر الحياة', state);
  assert.equal(res.status, 'VERIFIED');
  assert.match(res.answer, /Water is the source of life/);
});

test('Attached conjunction proclitic coordinates clauses (و / ف)', () => {
  for (const input of [
    'كتب الطالب الدرس وقرأ الكتاب',
    'كتب الطالب الدرس فقرأ الكتاب',
    'كتب الطالب الدرس وقرأ الكتاب وشرب الماء',
  ]) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'DISAMBIGUATED',
      `Expected DISAMBIGUATED for "${input}", got ${res.status} (${res.haltReason ?? ''})`
    );
    assert.match(res.restoredVocalization ?? '', /قَرَأَ/);
  }
});

test('Title/name apposition headline fragment disambiguates', () => {
  for (const input of [
    'السيد محمد وزيرا للصحة',
    'الدكتور محمد صلاح وزيرا للصحة',
  ]) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'DISAMBIGUATED',
      `Expected DISAMBIGUATED for "${input}", got ${res.status} (${res.haltReason ?? ''})`
    );
    assert.match(res.restoredVocalization ?? '', /وَزِيرًا لِلصِّحَّةِ/);
  }
});

test('Headline NP + PP adjunct sequence disambiguates (NP + PP + PP)', () => {
  for (const input of [
    'كتاب الطالب في المدرسة في المدينة',
    // Proclitic PP with naʿt inside (لِلطَّالِبِ الْجَدِيدِ) + second PP adjunct.
    'درس للطالب الجديد في المدرسة',
  ]) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'DISAMBIGUATED',
      `Expected DISAMBIGUATED for "${input}", got ${res.status} (${res.haltReason ?? ''})`
    );
  }
});

test('NP coordination inside PP reaches grammar (tie is lexical, not halt)', () => {
  const res = disambiguateUnvoweledSentence(
    'كتاب الطالب والمعلم في المدرسة',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.notEqual(res.status, 'HALT');
});

test('Headline PP sequence does not license repetition or case violations', () => {
  for (const input of [
    // Consecutive identical PPs are repetition, not adjunct stacking.
    'السيد محمد وزيرا للصحة للصحة',
    // Double nominative negative must stay HALT (fully voweled).
    'كَتَبَ الطَّبِيبُ الدَّرْسُ',
  ]) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'HALT',
      `Expected HALT for "${input}", got ${res.status} (${res.restoredVocalization ?? ''})`
    );
  }
});

test('Beam candidate generation keeps pattern-diverse stems (فِعْل/فِعَال not crowded out)', () => {
  // Cheapest-3-per-bucket retention used to drop whole stem patterns
  // behind فَعَل/فَعْل/فُعْل homographs before the grammar saw them.
  const hirs = generateTokenVocalizations('حرص', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(hirs.some((c) => c.surface === 'حِرْصَ' && c.isConstructBare));
  const khibrat = generateTokenVocalizations('خبراتها', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(khibrat.some((c) => c.surface === 'خِبْرَاتِهَا'));
});

test('Form II derivation reaches hamza-initial roots', () => {
  // Skeleton folding (أ->ا) used to make the root lookup miss أ-خ-ذ.
  const cands = generateTokenVocalizations('أخذ', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(cands.some((c) => c.pos === 'V' && c.pattern === 'فَعَّلَ' && c.root === 'أ-خ-ذ'));
});

test('فِعَال masdar construct head and hollow فَعَل noun candidates exist', () => {
  const bina = generateTokenVocalizations('بناء', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(bina.some((c) => c.surface === 'بِنَاءَ' && c.isConstructBare));
  const res = disambiguateUnvoweledSentence(
    'كتب الطالب بناء المدرسة',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(res.status, 'DISAMBIGUATED');
  assert.match(res.restoredVocalization ?? '', /بِنَاءَ الْمَدْرَسَةِ/);
  // Hollow medial weak radical vocalizes to alif: قَوَل -> قَال (noun).
  const qal = generateTokenVocalizations('قال', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(qal.some((c) => c.pos === 'N' && c.root === 'ق-و-ل' && c.surface === 'قَالٌ'));
});

test('Wider beam does not license case violations', () => {
  for (const input of ['الطالب إنسانا', 'كَتَبَ الطَّبِيبُ الدَّرْسُ']) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'HALT',
      `Expected HALT for "${input}", got ${res.status} (${res.restoredVocalization ?? ''})`
    );
  }
});

test('PP adjunct sequences in topic-comment clauses (V + PP + PP)', () => {
  const res = disambiguateUnvoweledSentence(
    'الطالب كتب الدرس في المدرسة في المدينة',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(res.status, 'DISAMBIGUATED', res.haltReason ?? '');
  // Identical PP repetition stays unlicensed even inside a clause.
  const dup = disambiguateUnvoweledSentence(
    'الطالب كتب الدرس في المدرسة في المدرسة',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(dup.status, 'HALT');
});

test('Non-human plural naʿt takes feminine singular adjective', () => {
  const res = disambiguateUnvoweledSentence(
    'الكتب الجديدة في المدرسة',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.notEqual(res.status, 'HALT', res.haltReason ?? '');
  // Human masculine plural + F SG adjective stays a violation.
  const bad = disambiguateUnvoweledSentence(
    'الْمُعَلِّمُونَ الْجَدِيدَةُ',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(bad.status, 'HALT');
});

test('Topic + negation particle + verb (الطالب لن يكتب الدرس)', () => {
  const res = disambiguateUnvoweledSentence(
    'الطالب لن يكتب الدرس',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(res.status, 'DISAMBIGUATED', res.haltReason ?? '');
  assert.match(res.restoredVocalization ?? '', /لَنْ يَكْتُبَ/);
});

test('Conjunction + particle and سـ-future proclitics peel (ولم / وسيكتب)', () => {
  const neg = disambiguateUnvoweledSentence(
    'ولم يكتب الطالب الدرس بها',
    ENRICHED,
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.equal(neg.status, 'DISAMBIGUATED', neg.haltReason ?? '');
  assert.match(neg.restoredVocalization ?? '', /بِهَا/);
  const fut = generateTokenVocalizations('سيكتب', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(fut.some((c) => c.pos === 'V' && c.surface.startsWith('سَ')));
});

test('Productive broken plural / فاعول candidates (الأجانب، قانون)', () => {
  const ajanib = generateTokenVocalizations('الاجانب', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(ajanib.some((c) => c.number === 'PL' && c.pattern === 'أَفَاعِل'));
  const qanun = generateTokenVocalizations('قانون', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(qanun.some((c) => c.pattern === 'فَاعُول' && c.isConstructBare));
  const didd = generateTokenVocalizations('ضد', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(didd.some((c) => c.pos === 'P'));
});

test('Headline constructions reach grammar (dateline/topic/fronted PP/kana/conditional)', () => {
  for (const input of [
    // SVO topic + PP adjunct with idafa inside PP
    'الحكومة تعترف بتدهور الاستثمارات الأجنبية',
    // Coordinated subject + dual verb + masdar object idafa
    'أمريكا وأوروبا تبحثان تقديم حوافز اقتصادية',
    // Headline NP + na't + PP idafa chain
    'خطط طموحة لصناعة بناء السفن الصينية',
    // Place topic + nominal predicate + verb-clause na't
    'سوريا تعديل وزاري واسع يشمل حقائب',
    // Dateline fragments: place + date NP
    'ماكاو أول مايو',
    'غزة اول مايو',
    'نيو دلهى مايو',
    // Kana with fronted Acc predicate + masdar subject + PP tail
    'وكان مقرراً صرفها في سبتمبر الماضي',
    // مما + verb + object NP with PP adjunct and verb-clause na't
    'مما أوجد فجوة في التمويل تعادل',
    // Fronted PP + nominal clause with quantity idafa
    'باعتراف الحكومة هروب مليار دولار من مصر',
    // ثم + verb + PP quantity + time adjunct
    'ثم ارتفعت إلى مليون دولار عام',
    // Construct plural subject + إذا conditional fragment
    'مرشحو الاخوان إذا لم يعتقلوا',
    // بن apposition inside title NP
    'الرئيس بن علي يوقع أمرا بتنظيم الحياة المدرسية',
    // Topic-colon headline: place + nominal clause
    'القاهرة ضرب الفساد يبدأ بمحاكمة وزير المال السابق',
    // Quantity NP + complex nominal predicate
    'مليارات دولار إجمالي أذون الخزانة المصرية',
  ]) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.notEqual(
      res.status,
      'HALT',
      `Expected grammar reach for "${input}", got HALT (${res.haltReason ?? ''})`
    );
  }
});

test('Headline rules do not license duplicated-PP artifacts or case violations', () => {
  for (const input of [
    'السيد محمد وزيرا للصحة للصحة',
    'أمريكا وأوروبا تبحثان تقديم حوافز اقتصادية لإيران لإيران',
    'كَتَبَ الطَّبِيبُ الدَّرْسُ',
    'الطالب إنسانا',
  ]) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'HALT',
      `Expected HALT for "${input}", got ${res.status} (${res.restoredVocalization ?? ''})`
    );
  }
  const tie = disambiguateUnvoweledSentence('ضرب موسى عيسى', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(tie.status, 'AMBIGUOUS_TIE');
});

test('Closed-class construct heads and syncretic وا mood candidates exist', () => {
  const ibn = generateTokenVocalizations('بن', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(ibn.some((c) => c.surface === 'بْنُ' && c.isConstructBare));
  const awwal = generateTokenVocalizations('أول', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(awwal.some((c) => c.surface === 'أَوَّلُ' && c.isConstructBare));
  const million = generateTokenVocalizations('مليون', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(million.some((c) => c.surface === 'مِلْيُونِ' && c.case === 'Gen'));
  const hawafiz = generateTokenVocalizations('حوافز', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(hawafiz.some((c) => c.case === 'Gen' && c.number === 'PL'));
  const ya3taqilu = generateTokenVocalizations('يعتقلوا', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(ya3taqilu.some((c) => c.pos === 'V' && c.mood === 'jussive'));
  const dual = generateTokenVocalizations('تبحثان', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.ok(dual.some((c) => c.pos === 'V' && c.number === 'DU'));
});

test('Grammar-wall: faail nominal not split, wafima clause, bare broken plural, orthographic rejoins', () => {
  for (const input of [
    'سوريا تعديل وزاري واسع يشمل حقائب',
    'وفيما يلي اسماء الوزراء الجدد',
    'على مسؤوليتي بدعة مآدب الإفطار الرمضانية',
    'سورية لن تضيق على قادة حماس و الجهاد',
    'المنتدى الدولي للاستثمار في دبي يباشر اعمال ه',
  ]) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.notEqual(res.status, 'HALT', `Expected grammar reach for "${input}", got HALT (${res.haltReason ?? ''})`);
  }
});

// Construction-inventory round (2026-12-29): authored SMOKE tests for
// general constructions — regression guards, not held-out validation.
test('Smoke: free relative NP as subject/topic/object/genitive', () => {
  for (const [input, pattern] of [
    ['الذي كتب الدرس نجح', /الَّذِي كَتَبَ الدَّرْسَ نَجَحَ/],
    ['التي كتبت الدرس نجحت', /الَّتِي كَتَبَتْ الدَّرْسَ نَجَحَتْ/],
    ['الذين كتبوا الدرس نجحوا', /الَّذِينَ كَتَبُوا الدَّرْسَ نَجَحُوا/],
    ['الذي في المدرسة طالب', /الَّذِي فِي الْمَدْرَسَةِ طَالِبٌ/],
    ['الطالب الذي هو مجتهد نجح', /هُوَ مُجْتَهِدٌ نَجَحَ/],
    ['الطالب الذي لم يكتب الدرس نجح', /لَمْ يَكْتُبْ الدَّرْسَ نَجَحَ/],
    ['جاء الذي كتب الدرس', /جَاءَ الَّذِي كَتَبَ الدَّرْسَ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  // Gender-mismatched sila and unlinked nominal sila stay HALT.
  for (const input of ['التي كتب الدرس نجحت', 'الذي الطالب مجتهد نجح']) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'HALT', `"${input}" -> ${res.status}`);
  }
});

test('Smoke: complement NP (أنْ/أنّ/ما) as argument', () => {
  for (const [input, pattern] of [
    ['أن يكتب الطالب الدرس مهم', /أَنْ يَكْتُبَ الطَّالِبُ الدَّرْسَ مُهِمٌّ/],
    ['قال المعلم أن الطالب نجح', /أَنَّ الطَّالِبَ نَجَحَ/],
    ['قرأت ما كتب الطالب', /مَا كَتَبَ الطَّالِبُ/],
    ['إن الطالب مجتهد', /إِنَّ الطَّالِبَ مُجْتَهِدٌ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  // أنْ + past verb and أنّ + nominative subject are case/mood violations.
  for (const input of ['يُرِيدُ الطَّالِبُ أَنْ كَتَبَ الدَّرْسَ', 'علمت أن الطالبُ مجتهد']) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'HALT', `"${input}" -> ${res.status} (${res.restoredVocalization ?? ''})`);
  }
  // Negation ما still wins over ما-clause fragment reading.
  const neg = disambiguateUnvoweledSentence('ما كتب الطالب الدرس', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(neg.status, 'DISAMBIGUATED');
  assert.match(neg.restoredVocalization ?? '', /مَا كَتَبَ الطَّالِبُ الدَّرْسَ/);
});

test('Smoke: name-sequence apposition variants (kunya, nisba, PP badal)', () => {
  for (const [input, pattern] of [
    ['أبو محمد قال', /أَبُو مُحَمَّدٍ قَالَ/],
    ['أم محمد قالت', /أُمُّ مُحَمَّدٍ قَالَتْ/],
    ['بنت محمد قالت', /بِنْتُ مُحَمَّدٍ قَالَتْ/],
    ['محمد المصري قال', /مُحَمَّدُ الْمِصْرِيُّ قَالَ/],
    ['ذهب الطالب مع محمد صلاح', /مَعَ مُحَمَّدٍ صَلَاحٍ/],
    ['الشيخ محمد بن عبد الله قال', /بْنُ عَبْدِ اللَّهِ قَالَ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
});

test('Smoke: conditional/temporal subordinate clauses', () => {
  for (const [input, pattern] of [
    ['إذا كتب الطالب الدرس نجح', /إِذَا كَتَبَ الطَّالِبُ الدَّرْسَ نَجَحَ/],
    ['لو كتب الطالب الدرس نجح', /لَوْ كَتَبَ الطَّالِبُ الدَّرْسَ نَجَحَ/],
    ['كلما كتب الطالب الدرس نجح', /كُلَّمَا كَتَبَ الطَّالِبُ الدَّرْسَ نَجَحَ/],
    ['كتب الطالب الدرس عندما وصل المعلم', /عِنْدَمَا وَصَلَ الْمُعَلِّمُ/],
    ['بينما كتب الطالب الدرس قرأ المعلم الكتاب', /بَيْنَمَا كَتَبَ الطَّالِبُ الدَّرْسَ قَرَأَ الْمُعَلِّمُ الْكِتَابَ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
});

test('Smoke: clausal predicates for كان/إنّ and number constructions', () => {
  for (const [input, pattern] of [
    ['كان الطالب يكتب الدرس', /كَانَ الطَّالِبُ يَكْتُبُ الدَّرْسَ/],
    ['إن الطالب كتب الدرس', /إِنَّ الطَّالِبَ كَتَبَ الدَّرْسَ/],
    ['قرأ الطالب ثلاثة كتب', /ثَلَاثَةَ كُتُبٍ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  // Negatives: double nominative and duplicated PP still HALT, tie stands.
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('السيد محمد وزيرا للصحة للصحة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
});

test('Smoke: number-subject agreement, purpose and exception adjuncts', () => {
  for (const [input, pattern] of [
    ['حضر خمسة طلاب', /حَضَرَ خَمْسَةُ طُلَّابٍ/],
    ['حضرت خمس طالبات', /حَضَرَتْ خَمْسُ طَالِبَاتٍ/],
    ['حضر مائة طالب', /حَضَرَ مِائَةُ طَالِبٍ/],
    ['درس الطالب لكي ينجح', /لِكَيْ يَنْجَحَ/],
    ['عمل الطالب حتى ينجح', /حَتَّى يَنْجَحَ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  // Exception adjunct resolves (stem tie on محمد is acceptable, HALT is not).
  const exc = disambiguateUnvoweledSentence('حضر الطلاب إلا محمدا', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.notEqual(exc.status, 'HALT');
  // Negatives: gender-mismatched number subject must not DIS with the
  // wrong reading; purpose particle + past verb HALTs; duplicated PP
  // and double nominative still HALT; ضرب موسى عيسى still TIE.
  assert.notEqual(disambiguateUnvoweledSentence('حضر خمس طالبات', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'DISAMBIGUATED');
  assert.equal(disambiguateUnvoweledSentence('درس الطالب لكي نجح', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('السيد محمد وزيرا للصحة للصحة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
});

test('Smoke: lam-purpose and hal clause adjuncts', () => {
  for (const [input, pattern] of [
    ['درس الطالب لينجح', /دَرَسَ الطَّالِبُ لِيَنْجَحَ/],
    ['جاء الطالب وهو مسرع', /هُوَ مُسْرِعٌ/],
    ['عادت الطالبة وهي مسرعة', /هِيَ مُسْرِعَةٌ/],
    ['جاء الطالب مسرعا', /مُسْرِعًا/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('السيد محمد وزيرا للصحة للصحة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
});

test('Smoke: time adjunct and duplicated-PP guard', () => {
  const res = disambiguateUnvoweledSentence('كتب الطالب الدرس اليوم', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.notEqual(res.status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('كتب الطالب الدرس في المدرسة في المدرسة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
});

test('Smoke: vocative, lawla, inna-nominal constructions', () => {
  for (const [input, pattern] of [
    ['يا طالب اجتهد', /يَا طَالِبٌ/],
    ['يا طالب العلم اجتهد', /يَا طَالِبَ الْعِلْمِ/],
    ['يا أيها الطالب اجتهد', /أَيُّهَا الطَّالِبُ/],
    ['لولا العلم لضاع الإنسان', /لَوْلَا الْعِلْمُ لَضَاعَ الْإِنْسَانُ/],
    ['إن العلم نافع', /إِنَّ الْعِلْمَ نَافِعٌ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern);
  }
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
});

test('Smoke: Classical/prose construction inventory batch', () => {
  // Authored smoke tests (labelled): ما الحجازية/حصر, لا النافية للجنس,
  // كان sisters, كأنّ, interrogatives, imperative, demonstrative,
  // idafa-adjective, pronoun suffixes, masdar object.
  for (const [input, pattern] of [
    ['ما الطالب حاضرا', /مَا الطَّالِبُ حَاضِرًا/],
    ['ما العلم إلا نور', /مَا الْعِلْمُ إِلَّا نُورٌ/],
    ['لا طالب في المدرسة', /لَا طَالِبَ فِي الْمَدْرَسَةِ/],
    ['لا كتاب على المكتب', /لَا كِتَابَ عَلَى الْمَكْتَبِ/],
    ['بات الجندي ساهرا', /بَاتَ/],
    ['كأن العلم نور', /كَأَنَّ الْعِلْمَ نُورٌ/],
    ['إن في المدرسة طالبا', /إِنَّ فِي الْمَدْرَسَةِ طَالِبًا/],
    ['أين الطالب', /أَيْنَ الطَّالِبُ/],
    ['متى يبدأ الدرس', /مَتَى يَبْدَأُ الدَّرْسُ/],
    ['كيف حال الطالب', /كَيْفَ حَالُ الطَّالِبِ/],
    ['ما اسم الطالب', /مَا اِسْمُ الطَّالِبِ/],
    ['اكتب الدرس', /اُكْتُبْ الدَّرْسَ/],
    ['اكتبوا الدرس', /اُكْتُبُوا الدَّرْسَ/],
    ['اجتهد في دروسك', /اِجْتَهِدْ فِي دُرُوسِكَ/],
    ['هذا كتاب جديد', /هَذَا كِتَابٌ جَدِيدٌ/],
    ['كتاب الطالبة الجديدة', /كِتَابُ الطَّالِبَةِ الْجَدِيدَةِ/],
    ['ساعدني المعلم', /سَاعَدَنِي الْمُعَلِّمُ/],
    ['أعجبني اجتهاد الطالب', /أَعْجَبَنِي اِجْتِهَادُ الطَّالِبِ/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern, `"${input}" -> ${res.restoredVocalization}`);
  }
  // Negatives hold.
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('السيد محمد وزيرا للصحة للصحة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
});

test('Smoke: prose adjunct clause embedding + coordination stacking', () => {
  // Authored smoke (labelled, not held-out): لأنّ causal, رغم أنّ
  // concessive, بعدما temporal, من أجل أنْ purpose, weak-final
  // verb+enclitic relative, adverb tail, triple coordination not
  // truncated when left clause ties.
  for (const [input, pattern] of [
    ['كتب الطالب الدرس لأن المعلم طلب ذلك منه', /لِأَنَّ الْمُعَلِّمَ طَلَبَ/],
    ['رغم أن الطالب اجتهد في دراسته لم ينجح في الامتحان', /رَغْمَ أَنَّ الطَّالِبَ/],
    ['حينما وصل الطالب وجد المعلم', /حِينَمَا وَصَلَ الطَّالِبُ/],
    ['قرأ الطالب الكتاب الذي اشتراه', /الَّذِي اِشْتَرَاهُ/],
    ['اجتهد الطالب في دراسته كثيرا', /كَثِيرًا/],
  ] as const) {
    const res = disambiguateUnvoweledSentence(input, TRACK, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(res.status, 'DISAMBIGUATED', `"${input}" -> ${res.status} (${res.haltReason ?? ''})`);
    assert.match(res.restoredVocalization ?? '', pattern, `"${input}" -> ${res.restoredVocalization}`);
  }
  // من أجل أنْ purpose adjunct resolves (أَجَلٍ stem variant wins
  // on cost over construct أَجْلِ — flagged stem error).
  const ajl = disambiguateUnvoweledSentence('من أجل أن ينجح الطالب اجتهد في دراسته كثيرا', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.notEqual(ajl.status, 'HALT');
  assert.match(ajl.restoredVocalization ?? ajl.tiedReadings.map((t) => t.vocalizedSentence).join(' '), /أَنْ يَنْجَحَ الطَّالِبُ/);
  // Coordinated clause whose left side ties must not return a
  // truncated left-only reading.
  const coord = disambiguateUnvoweledSentence('زار الرئيس المدينة والتقى بالوزير', TRACK, DEFAULT_ARABIC_ONTOLOGY);
  assert.notEqual(coord.status, 'HALT');
  const coordText = coord.restoredVocalization ?? coord.tiedReadings.map((t) => t.vocalizedSentence).join(' ');
  assert.match(coordText, /الْتَقَى|اِلْتَقَى/);
  // Negatives hold.
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('السيد محمد وزيرا للصحة للصحة', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
  assert.equal(disambiguateUnvoweledSentence('كتبت الطالب الدرس', TRACK, DEFAULT_ARABIC_ONTOLOGY).status, 'HALT');
});

// Authored SMOKE (labelled, not sealed): weak/doubled verb candidates
// + liaison + person agreement, general rules only.
test('weak verb candidates: VIII hollow, IV defective, doubled, liaison', () => {
  const dis = (s: string) => disambiguateUnvoweledSentence(s, TRACK, DEFAULT_ARABIC_ONTOLOGY);
  // Form VIII hollow present/past (اِحْتَاجَ/يَحْتَاجُ) — was zero-candidate.
  assert.match(dis('تحتاج الشركة إلى تمويل').restoredVocalization ?? '', /تَحْتَاجُ الشَّرِكَةُ/);
  assert.match(dis('يحتاج الطالب إلى كتاب').restoredVocalization ?? '', /يَحْتَاجُ الطَّالِبُ/);
  assert.match(dis('احتاج الطالب إلى كتاب').restoredVocalization ?? '', /اِحْتَاجَ الطَّالِبُ/);
  // Form IV defective past (أَجْرَى) — noun homograph shadowed verb.
  assert.match(dis('أجرى الوزير محادثات').restoredVocalization ?? '', /أَجْرَى الْوَزِيرُ/);
  assert.match(dis('أشار الوزير إلى القرار').restoredVocalization ?? '', /أَشَارَ الْوَزِيرُ/);
  // Doubled imperfect vowel is lexical: all licit variants generated,
  // sentence honestly ties instead of silently picking damma.
  const yatim = generateTokenVocalizations('يتم', TRACK).filter((c) => c.pos === 'V').map((c) => c.surface);
  assert.ok(yatim.includes('يَتِمُّ') && yatim.includes('يَتُمُّ'), yatim.join(' '));
  assert.equal(dis('يتم تنفيذ القرار').status, 'AMBIGUOUS_TIE');
  // Liaison 3fs (أَكَدَتِ الحكومة) beats 2fs + overt subject.
  const lia = dis('أكدتِ الحكومة القرار');
  assert.equal(lia.status, 'DISAMBIGUATED');
  assert.match(lia.restoredVocalization ?? '', /تِ الْحَكُومَةُ|تِ الْحُكُومَةُ/);
  assert.doesNotMatch(lia.restoredVocalization ?? '', /أَكَدْتِ/);
  // Person-marked verb + Acc object (implicit subject).
  assert.equal(dis('كَتَبْتُ الدَّرْسَ').status, 'DISAMBIGUATED');
  // Negatives hold.
  assert.equal(dis('ضرب موسى عيسى').status, 'AMBIGUOUS_TIE');
  assert.equal(dis('كتبت الطالب الدرس').status, 'HALT');
  assert.equal(dis('السيد محمد وزيرا للصحة للصحة').status, 'HALT');
});

// Covering rounds 2 (2026-12-30): authored SMOKE probe (labelled, not
// sealed) — core UNGRAM clusters + stem correctness, general rules.
test('Smoke: core constructions and stems (covering rounds 2)', () => {
  const dis = (s: string) => disambiguateUnvoweledSentence(s, TRACK, DEFAULT_ARABIC_ONTOLOGY);
  const text = (s: string) => {
    const r = dis(s);
    return r.restoredVocalization ?? r.tiedReadings.map((t) => t.vocalizedSentence).join(' ');
  };
  // Person-verb + idafa object + na't (was HALT: slot Nom invariant).
  assert.match(text('قرأت كتاب الطالب الجديد'), /كِتَابَ الطَّالِبِ الْجَدِيدَ/);
  // Vocative tail (was HALT).
  assert.match(text('اكتب الدرس يا طالب'), /اُكْتُبْ الدَّرْسَ يَا طَالِب/);
  assert.notEqual(dis('اكتب يا طالب الدرس').status, 'HALT');
  // Ditransitive implicit subject (ظنّ sisters, was HALT).
  assert.match(text('ظننت الطالب مجتهدا'), /الطَّالِبَ مُجْتَهِدًا/);
  // كاد approximation sister + verbal predicate.
  assert.match(text('كاد الطالب ينجح'), /كَادَ الطَّالِبُ يَنْجَحُ/);
  // قال + إنّ quotation complement (not قالُ الوزيرِ idafa fragment).
  assert.match(text('قال الوزير إن الحكومة تعمل'), /قَالَ الْوَزِيرُ إِنَّ/);
  // Stems: masdar fem-plural, nisba without stacked vowels, فُعُولَة.
  assert.match(text('المحادثات الأوروبية مهمة'), /الْمُحَادَثَاتُ الْأُورُوبِّيَّةُ/);
  assert.match(text('الحكومة جديدة'), /الْحُكُومَةُ/);
  assert.match(text('أجرى الوزير محادثات مع السفير'), /مُحَادَثَاتٍ/);
  // Fronted بسبب idafa adjunct (not broken بِسَبَبٍ الأمطارُ).
  assert.match(text('بسبب الأمطار تأخرت الرحلة'), /بِسَبَبِ الْأَمْطَارِ/);
  // Conditional apodosis is a verb, not Acc masdar حال.
  assert.match(text('إذا اجتهد الطالب نجح'), /نَجَحَ$/);
  // Negatives hold exactly.
  assert.equal(dis('ضرب موسى عيسى').status, 'AMBIGUOUS_TIE');
  assert.equal(dis('كتبت الطالب الدرس').status, 'HALT');
  assert.equal(dis('السيد محمد وزيرا للصحة للصحة').status, 'HALT');
  assert.equal(dis('كتب الطالب الدرس في المدرسة في المدرسة').status, 'HALT');
});
