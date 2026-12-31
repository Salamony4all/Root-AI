import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { composeClauseProof, segmentClauses } from './clauseProof';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';

// Authored SMOKE tests (not held-out validation): clause-composition
// proof — split long sentence, prove each clause, compose honestly.
// Composition never mints whole-sentence VERIFIED.

const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

test('smoke: segmentation at coordination/adjunct boundaries, short unchanged', () => {
  const segs = segmentClauses(
    'كتب الطالب الدرس في المدرسة ثم قرأ الكتاب الجديد في المكتبة لأن المعلم طلب ذلك منه',
  );
  assert.deepEqual(segs.map((s) => s.boundary), ['START', 'COORDINATION', 'ADJUNCT']);
  assert.equal(segmentClauses('كتب الطالب الدرس').length, 1);
  // 3-token relative tail is not manufactured into its own clause.
  const rel = segmentClauses('قرأ الطالب الكتاب الجديد في المكتبة ثم كتب الدرس الطويل في الدفتر الذي اشتراه أمس');
  assert.ok(rel.every((s) => s.tokens.length >= 3)); // finer PP chunks are 3
  // Attached و+verb splits; و+noun coordination does not.
  assert.ok(
    segmentClauses('كتب الطالب الدرس في المدرسة وقرأ الكتاب الجديد في المكتبة الكبيرة أمس', corpus)
      .some((s) => s.boundary === 'COORDINATION'),
  );
  // و+noun is not a clause boundary (finer PP splits may still fire).
  assert.ok(
    segmentClauses('ذهب الطالب والمعلم إلى المدرسة الكبيرة في الصباح الباكر جدا اليوم', corpus)
      .every((s) => s.boundary !== 'COORDINATION'),
  );
});

test('smoke: whole HALT long sentence yields PARTIAL_PROOF with named unresolved', () => {
  const s = 'كتب الطالب الدرس في المدرسة الكبيرة ثم قرأ الكتاب الذي اشتراه من المكتبة القريبة أمس';
  assert.equal(disambiguateUnvoweledSentence(s, corpus).status, 'HALT');
  const r = composeClauseProof(s, corpus);
  assert.equal(r.status, 'PARTIAL_PROOF');
  assert.equal(r.wholeSentenceVerified, false);
  assert.ok(r.provenClauses >= 1); // finer PP chunk also proven
  assert.ok(r.unresolvedClauses.length >= 1);
  assert.ok(r.composedReading.includes('كَتَبَ'));
  assert.ok(r.composedReading.includes('[')); // growth bracketed, not claimed
  assert.ok(r.tokenCoverageDis > 0 && r.tokenCoverageDis < 1);
});

test('smoke: all clauses DIS composes without forging VERIFIED', () => {
  const r = composeClauseProof(
    'كتب الطالب الدرس في المدرسة ثم قرأ الكتاب الجديد في المكتبة لأن المعلم طلب ذلك منه',
    corpus,
  );
  assert.equal(r.status, 'COMPOSED_DISAMBIGUATED');
  assert.equal(r.wholeSentenceVerified, false);
  assert.equal(r.tokenCoverageDis, 1);
});

test('smoke: negatives hold through composition', () => {
  assert.equal(composeClauseProof('ضرب موسى عيسى', corpus).status, 'COMPOSED_TIE');
  assert.equal(composeClauseProof('كتبت الطالب الدرس', corpus).status, 'HALT_GROWTH');
  assert.equal(
    composeClauseProof('كتب الطالب الدرس في المدرسة في المدرسة', corpus).status,
    'HALT_GROWTH',
  );
});

test('smoke: finer PP/masdar segmentation, dup-PP not split into proven copies', () => {
  const segs = segmentClauses(
    'كتب الطالب الدرس الطويل في المدرسة الكبيرة ثم قرأ الكتاب الجديد في المكتبة القريبة أمس',
    corpus,
  );
  assert.ok(segs.some((s) => s.boundary === 'PP_ADJUNCT'));
  assert.ok(segs.every((s) => s.tokens.length >= 2));
  const r = composeClauseProof(
    'كتب الطالب الدرس الطويل في المدرسة الكبيرة ثم قرأ الكتاب الجديد في المكتبة القريبة أمس',
    corpus,
  );
  assert.equal(r.wholeSentenceVerified, false);
  assert.ok(r.provenClauses + r.tiedClauses >= 2, JSON.stringify(r.clauses.map((c) => [c.text, c.status])));
  // Masdar phrase chunk.
  const m = segmentClauses(
    'عمل الطالب بجد كبير على تحقيق السلام العادل في المنطقة العربية الواسعة اليوم',
    corpus,
  );
  assert.ok(m.length >= 2, JSON.stringify(m.map((s) => s.text)));
  // Duplicated PP stays HALT, never composed from proven copies.
  const dup = composeClauseProof(
    'كتب الطالب الدرس في المدرسة الكبيرة في المدرسة الكبيرة',
    corpus,
  );
  assert.notEqual(dup.status, 'COMPOSED_DISAMBIGUATED');
  assert.ok(dup.unresolvedClauses.length >= 1);
});

test('smoke: clause-internal prose constructions (fronted adjunct, kama, tamma, hal)', () => {
  // Authored smoke, seed corpus: fronted adjunct phrase + main,
  // كما + clause, في حين clause+clause, تمت + masdar subject,
  // يمكن + masdar (tie honest), لم + verb + بعدُ + PP, حال participle
  // + object. Negatives unchanged below.
  const dis = [
    'وفقا للمعلم كتب الطالب الدرس في المدرسة',
    'كما كتب الطالب الدرس في المدرسة',
    'في حين كتب الطالب الدرس قرأ المعلم الكتاب في المكتبة',
    'تمت كتابة الدرس في المدرسة أمس',
    'لم يكتب الطالب بعد عن الدرس في المدرسة',
    'عاد الطالب إلى المدرسة حاملا الكتاب أمس',
  ];
  for (const s of dis) {
    assert.equal(disambiguateUnvoweledSentence(s, corpus).status, 'DISAMBIGUATED', s);
    assert.equal(composeClauseProof(s, corpus).wholeSentenceVerified, false, s);
  }
  assert.ok(
    disambiguateUnvoweledSentence(dis[0], corpus).restoredVocalization?.startsWith('وَفْقًا'),
  );
  assert.notEqual(
    disambiguateUnvoweledSentence('يمكن للطالب قراءة الكتاب في المكتبة', corpus).status,
    'HALT',
  );
  // Adjunct segmentation: على الرغم من NP splits as its own chunk,
  // core clause still proven (chunk itself OOV in seed soil).
  const segs = segmentClauses(
    'على الرغم من الصعوبات كتب الطالب الدرس في المدرسة الكبيرة أمس',
    corpus,
  );
  assert.ok(segs.length >= 2 && segs[0].text.startsWith('على الرغم من'), JSON.stringify(segs.map((x) => x.text)));
  // Negatives: double object without participle حال stays HALT.
  assert.equal(
    disambiguateUnvoweledSentence('كتب الطالب درسا الكتاب في المدرسة', corpus).status,
    'HALT',
  );
});

test('smoke: discourse adjuncts, bima-anna, prep-anna, min al-mutawaqqa', () => {
  // Authored smoke (not held-out): vocalized grammar for بما أنّ /
  // مع ذلك / على العكس من ذلك fronted adjuncts; unvoweled بناء على
  // ذلك + main and من المتوقع أنْ resolve; بما is a closed candidate
  // (was zero-candidate OOV). Negatives unchanged.
  for (const s of [
    'بِمَا أَنَّ الطَّالِبَ دَرَسَ فَقَدْ نَجَحَ فِي الْمَدْرَسَةِ',
  ]) assert.equal(verifySentence(s, corpus).status, 'VERIFIED', s);
  for (const s of [
    'بناء على ذلك كتب الطالب الدرس في المدرسة',
    'مع ذلك كتب الطالب الدرس في المدرسة',
  ]) assert.notEqual(disambiguateUnvoweledSentence(s, corpus).status, 'HALT', s);
  assert.equal(composeClauseProof('ضرب موسى عيسى', corpus).status, 'COMPOSED_TIE');
  assert.equal(
    composeClauseProof('كتب الطالب الدرس في المدرسة في المدرسة', corpus).status,
    'HALT_GROWTH',
  );
});

test('smoke: composition honesty guards (empty, partition, tie count, equivalence)', () => {
  // Empty/whitespace composes nothing — never vacuous COMPOSED_*.
  for (const s of ['', '   ']) {
    const r = composeClauseProof(s, corpus);
    assert.equal(r.status, 'HALT_GROWTH', JSON.stringify(s));
    assert.equal(r.wholeSentenceVerified, false);
    assert.equal(r.tokenCoverageDis, 0);
    assert.equal(r.clauses.length, 0);
  }
  // Tie is named with its alternative count, first reading braced only.
  const tie = composeClauseProof('ضرب موسى عيسى', corpus);
  assert.equal(tie.status, 'COMPOSED_TIE');
  assert.ok(tie.clauses[0].tiedReadings >= 2, JSON.stringify(tie.clauses[0]));
  assert.ok(tie.composedReading.startsWith('{') && tie.composedReading.endsWith('}'));
  assert.equal(tie.tokenCoverageDis, 0);
  assert.equal(tie.tokenCoverageResolved, 1);
  // Exact verdict equivalence spot: per-clause status equals the beam
  // run directly on that clause (dup-PP guard excepted), partition
  // holds, coverage recomputes against the input token count, and
  // wholeSentenceVerified is false in every case — including the
  // all-DIS and legitimately-repeated-coordination cases.
  const cases = [
    'ضرب موسى عيسى',
    'كتبت الطالب الدرس',
    'كتب الطالب الدرس في المدرسة ثم قرأ الكتاب الجديد في المكتبة لأن المعلم طلب ذلك منه',
    'كتب الطالب الدرس في المدرسة الكبيرة ثم كتب الطالب الدرس في المدرسة الكبيرة',
    'كتب الطالب الدرس في المدرسة في المدرسة',
    'على الرغم من الصعوبات كتب الطالب الدرس في المدرسة الكبيرة أمس',
    'كتب الطالب الدرس الطويل في المدرسة الكبيرة ثم قرأ الكتاب الجديد في المكتبة القريبة أمس',
  ];
  for (const s of cases) {
    const r = composeClauseProof(s, corpus);
    assert.equal(r.wholeSentenceVerified, false, s);
    assert.equal(r.partitionOk, true, s);
    assert.deepEqual(r.clauses.flatMap((c) => c.tokens), s.trim().split(/\s+/), s);
    const disTok = r.clauses
      .filter((c) => c.status === 'DISAMBIGUATED' && c.reading)
      .reduce((a, c) => a + c.tokens.length, 0);
    assert.equal(r.tokenCoverageDis, disTok / s.trim().split(/\s+/).length, s);
    for (const c of r.clauses) {
      if (c.haltCategory === 'DUPLICATED_PP') continue;
      assert.equal(c.status, disambiguateUnvoweledSentence(c.text, corpus).status, c.text);
      if (c.status === 'DISAMBIGUATED') assert.ok(c.reading, c.text);
      if (c.status === 'AMBIGUOUS_TIE') assert.ok(c.tiedReadings >= 2, c.text);
    }
    // Status mapping recomputed independently from clause verdicts.
    const unresolved = r.clauses.filter((c) => c.status === 'HALT' || !c.reading).length;
    const expected =
      unresolved === 0 && r.tiedClauses === 0 ? 'COMPOSED_DISAMBIGUATED'
      : unresolved === 0 ? 'COMPOSED_TIE'
      : r.provenClauses + r.tiedClauses > 0 ? 'PARTIAL_PROOF' : 'HALT_GROWTH';
    assert.equal(r.status, expected, s);
    assert.ok(Number.isFinite(r.latencyMs) && r.latencyMs >= 0, s);
  }
  // Non-adjacent repeated clause text reuses the beam verdict
  // exactly (cache): identical status/reading, latency reported 0
  // for the cache hit. (Adjacent identical chunks stay HALT-guarded.)
  const rep = composeClauseProof(
    'كتب الطالب الدرس في المدرسة ثم قرأ الكتاب الجديد في المكتبة لأن المعلم طلب ذلك منه ثم قرأ الكتاب الجديد في المكتبة',
    corpus,
  );
  const dup = rep.clauses.filter((c) => c.text === 'ثم قرأ الكتاب الجديد في المكتبة');
  assert.equal(dup.length, 2, JSON.stringify(rep.clauses.map((c) => c.text)));
  assert.equal(dup[1].status, dup[0].status);
  assert.equal(dup[1].reading, dup[0].reading);
  assert.equal(dup[1].latencyMs, 0);
  assert.equal(rep.wholeSentenceVerified, false);
});
