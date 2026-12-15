import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { HaltCategory, verifySentence } from './verifier';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadFullCorpus() {
  const rootsPackRaw = fs.readFileSync(
    path.join(ROOT_DIR, 'public/data/v6-roots.pack.json'),
    'utf8',
  );
  const nounsPackRaw = fs.readFileSync(
    path.join(ROOT_DIR, 'public/data/v6-nouns-10k.pack.json'),
    'utf8',
  );
  const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const rootsRes = validateAndImportBulkRootPack(rootsPackRaw, seed);
  assert.ok(rootsRes.corpus, 'Expected v6 roots pack to load cleanly');
  const res = validateAndImportBulkRootPack(nounsPackRaw, rootsRes.corpus);
  assert.ok(res.corpus, 'Expected v6 nouns pack to load cleanly');
  return res.corpus;
}

test('Held-out Arabic Generalization Benchmark: unseen clause grammar, bare tanwīn, lexical attestation, and calibrated HALT taxonomy', () => {
  const corpus = loadFullCorpus();

  // 1. Positive unseen + core constructions (56 sentences across 16 Classical Arabic families — must NEVER false-HALT)
  const positiveCases: Array<{ input: string; expectedVocalized: string; family: string }> = [
    // VSO, broken plurals, feminine, hollow, hamzated, common nouns
    { input: 'كتب الطالب الدرس', expectedVocalized: 'كَتَبَ الطَّالِبُ الدَّرْسَ', family: 'VSO' },
    { input: 'كتب الطلاب الدروس', expectedVocalized: 'كَتَبَ الطُّلَّابُ الدُّرُوسَ', family: 'VSO broken plural' },
    { input: 'فتح الولد الباب', expectedVocalized: 'فَتَحَ الْوَلَدُ الْبَابَ', family: 'VSO common noun + attestation' },
    { input: 'أكل الولد التفاحة', expectedVocalized: 'أَكَلَ الْوَلَدُ التُّفَّاحَةَ', family: 'VSO hamzated + fem obj' },
    { input: 'أكل الطفل الخبز', expectedVocalized: 'أَكَلَ الطِّفْلُ الْخُبْزَ', family: 'VSO hamzated common nouns' },
    { input: 'شرب الرجل الماء', expectedVocalized: 'شَرِبَ الرَّجُلُ الْمَاءَ', family: 'VSO fa3ila verb' },
    { input: 'سمع المعلم السؤال', expectedVocalized: 'سَمِعَ الْمُعَلِّمُ السُّؤَالَ', family: 'VSO فُعَال hamzated noun' },
    { input: 'قرأت الطالبة الكتاب', expectedVocalized: 'قَرَأَتْ الطَّالِبَةُ الْكِتَابَ', family: 'VSO feminine' },
    { input: 'فهمت الطالبة المجتهدة السؤال', expectedVocalized: 'فَهِمَتْ الطَّالِبَةُ الْمُجْتَهِدَةُ السُّؤَالَ', family: 'VSO feminine + NP_NAT' },
    { input: 'كتب طالب العلم الدرس', expectedVocalized: 'كَتَبَ طَالِبُ الْعِلْمِ الدَّرْسَ', family: 'VSO + NP_IDAFAH subject' },

    // Verbal + PP, VSO + PP, Maqṣūr (with & without الـ), Diptote, Hollow nominals
    { input: 'ذهب الطالب إلى المدرسة', expectedVocalized: 'ذَهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ', family: 'Verbal + PP' },
    { input: 'وصل الطالب إلى مسقط', expectedVocalized: 'وَصَلَ الطَّالِبُ إِلَى مَسْقَطَ', family: 'Verbal + PP diptote' },
    { input: 'قرأ الطالب الكتاب في المدرسة', expectedVocalized: 'قَرَأَ الطَّالِبُ الْكِتَابَ فِي الْمَدْرَسَةِ', family: 'VSO + PP' },
    { input: 'جلس الطبيب في المستشفى', expectedVocalized: 'جَلَسَ الطَّبِيبُ فِي الْمُسْتَشْفَى', family: 'Verbal + PP Maqṣūr with الـ' },
    { input: 'رأى الطالب المعلم في السوق', expectedVocalized: 'رَأَى الطَّالِبُ الْمُعَلِّمَ فِي السُّوقِ', family: 'VSO human entities + hollow PP' },
    { input: 'رأى الفتى المعنى', expectedVocalized: 'رَأَى الْفَتَى الْمَعْنَى', family: 'VSO asymmetric Maqṣūr' },

    // Jussive (لَمْ) & Subjunctive (لَنْ) verb mood inflection
    { input: 'لم يكتب الطالب الدرس', expectedVocalized: 'لَمْ يَكْتُبْ الطَّالِبُ الدَّرْسَ', family: 'Jussive لَمْ + Form I damma' },
    { input: 'لم يفهم الطالب السؤال', expectedVocalized: 'لَمْ يَفْهَمْ الطَّالِبُ السُّؤَالَ', family: 'Jussive لَمْ + Form I fatha' },
    { input: 'لم يصل المسافر', expectedVocalized: 'لَمْ يَصِلْ الْمُسَافِرُ', family: 'Jussive لَمْ + assimilated verb' },
    { input: 'لن يكتب الطالب الدرس', expectedVocalized: 'لَنْ يَكْتُبَ الطَّالِبُ الدَّرْسَ', family: 'Subjunctive لَنْ + VSO' },
    { input: 'لن يفتح الولد الباب', expectedVocalized: 'لَنْ يَفْتَحَ الْوَلَدُ الْبَابَ', family: 'Subjunctive لَنْ + fatha verb' },
    { input: 'لن يذهب الطالب إلى المدرسة', expectedVocalized: 'لَنْ يَذْهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ', family: 'Subjunctive لَنْ + PP' },

    // Ditransitive double-Accusative clauses
    { input: 'أعطى المعلم الطالب كتابا', expectedVocalized: 'أَعْطَى الْمُعَلِّمُ الطَّالِبَ كِتَابًا', family: 'Ditransitive Form IV hollow/defective' },
    { input: 'منح المدير الموظف جائزة', expectedVocalized: 'مَنَحَ الْمُدِيرُ الْمُوَظَّفَ جَائِزَةً', family: 'Ditransitive Form I double-Acc' },
    { input: 'سأل الطالب المعلم سؤالا', expectedVocalized: 'سَأَلَ الطَّالِبُ الْمُعَلِّمَ سُؤَالًا', family: 'Ditransitive hamzated double-Acc' },
    { input: 'علّم المعلم الطالب الدرس', expectedVocalized: 'عَلَّمَ الْمُعَلِّمُ الطَّالِبَ الدَّرْسَ', family: 'Ditransitive Form II double-Acc' },

    // Derived Forms III, IV, VII, VIII, X
    { input: 'سافر المسافر إلى القاهرة', expectedVocalized: 'سَافَرَ الْمُسَافِرُ إِلَى الْقَاهِرَةِ', family: 'Form III verb + active participle' },
    { input: 'أرسل المدير رسالة إلى الموظف', expectedVocalized: 'أَرْسَلَ الْمُدِيرُ رِسَالَةً إِلَى الْمُوَظَّفِ', family: 'Form IV VSO + PP' },
    { input: 'اجتهد الطالب في المدرسة', expectedVocalized: 'اِجْتَهَدَ الطَّالِبُ فِي الْمَدْرَسَةِ', family: 'Form VIII intransitive + PP' },
    { input: 'انكسر الزجاج في البيت', expectedVocalized: 'اِنْكَسَرَ الزُّجَاجُ فِي الْبَيْتِ', family: 'Form VII intransitive + PP' },
    { input: 'استخرج المهندس الماء من الأرض', expectedVocalized: 'اِسْتَخْرَجَ الْمُهَنْدِسُ الْمَاءَ مِنْ الْأَرْضِ', family: 'Form X VSO + PP' },

    // Attached preposition proclitics (بِـ)
    { input: 'زرع الفلاح الأرض بالقمح', expectedVocalized: 'زَرَعَ الْفَلَّاحُ الْأَرْضَ بِالْقَمْحِ', family: 'VSO + attached بِـ + فَعَّال' },
    { input: 'كتب الطالب الدرس بالقلم', expectedVocalized: 'كَتَبَ الطَّالِبُ الدَّرْسَ بِالْقَلَمِ', family: 'VSO + attached بِـ instrumental' },

    // Nominal IS_A, PP, Iḍāfah, Naʿt
    { input: 'الطالب في المدرسة', expectedVocalized: 'الطَّالِبُ فِي الْمَدْرَسَةِ', family: 'Nominal + PP' },
    { input: 'المدرسة كبيرة', expectedVocalized: 'الْمَدْرَسَةُ كَبِيرَةٌ', family: 'Nominal IS_A' },
    { input: 'كتاب الطالب جديد', expectedVocalized: 'كِتَابُ الطَّالِبِ جَدِيدٌ', family: 'Nominal + Iḍāfah subject' },
    { input: 'الطالب المجتهد ناجح', expectedVocalized: 'الطَّالِبُ الْمُجْتَهِدُ نَاجِحٌ', family: 'Nominal + Naʿt subject' },

    // Demonstratives (Nom, Acc, Gen)
    { input: 'هذا كتاب', expectedVocalized: 'هَذَا كِتَابٌ', family: 'Demonstrative bare nominal' },
    { input: 'هذا الطالب مجتهد', expectedVocalized: 'هَذَا الطَّالِبُ مُجْتَهِدٌ', family: 'Demonstrative NP_DEM masculine' },
    { input: 'هذه المدرسة كبيرة', expectedVocalized: 'هَذِهِ الْمَدْرَسَةُ كَبِيرَةٌ', family: 'Demonstrative NP_DEM feminine' },
    { input: 'قرأ الطالب هذا الكتاب', expectedVocalized: 'قَرَأَ الطَّالِبُ هَذَا الْكِتَابَ', family: 'Demonstrative Accusative object' },
    { input: 'جلس المعلم في هذه الحديقة', expectedVocalized: 'جَلَسَ الْمُعَلِّمُ فِي هَذِهِ الْحَدِيقَةِ', family: 'Demonstrative Genitive PP' },

    // Kāna & Inna sisters
    { input: 'كان الطالب مجتهدا', expectedVocalized: 'كَانَ الطَّالِبُ مُجْتَهِدًا', family: 'Kāna + bare acc tanwīn' },
    { input: 'أصبح الطالب مجتهدا', expectedVocalized: 'أَصْبَحَ الطَّالِبُ مُجْتَهِدًا', family: 'Kāna sister أَصْبَحَ' },
    { input: 'ليست المدرسة صغيرة', expectedVocalized: 'لَيْسَتْ الْمَدْرَسَةُ صَغِيرَةً', family: 'Kāna sister feminine لَيْسَتْ' },
    { input: 'صار الولد رجلا', expectedVocalized: 'صَارَ الْوَلَدُ رَجُلًا', family: 'Kāna sister صَارَ' },
    { input: 'إن الطالب مجتهد', expectedVocalized: 'إِنَّ الطَّالِبَ مُجْتَهِدٌ', family: 'Inna nominal' },
    { input: 'إن المعلم عالم', expectedVocalized: 'إِنَّ الْمُعَلِّمَ عَالِمٌ', family: 'Inna nominal #2' },
    { input: 'إن العلم نور', expectedVocalized: 'إِنَّ الْعِلْمَ نُورٌ', family: 'Inna + hollow فُعْل' },
    { input: 'لعل الطالب ناجح', expectedVocalized: 'لَعَلَّ الطَّالِبَ نَاجِحٌ', family: 'Inna sister لَعَلَّ' },

    // Relative clauses & Topic-Comment
    { input: 'الطالب الذي كتب الدرس نجح', expectedVocalized: 'الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ نَجَحَ', family: 'Relative clause + Verbal' },
    { input: 'الطالب الذي ذهب إلى المدرسة نجح', expectedVocalized: 'الطَّالِبُ الَّذِي ذَهَبَ إِلَى الْمَدْرَسَةِ نَجَحَ', family: 'Relative PP clause + Verbal' },
    { input: 'الطالبة التي قرأت الكتاب نجحت', expectedVocalized: 'الطَّالِبَةُ الَّتِي قَرَأَتْ الْكِتَابَ نَجَحَتْ', family: 'Feminine Relative clause + Verbal' },
    { input: 'الطالب الذي كتب الدرس مجتهد', expectedVocalized: 'الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ مُجْتَهِدٌ', family: 'Relative clause + Nominal' },
    { input: 'الطالب كتب الدرس في المدرسة', expectedVocalized: 'الطَّالِبُ كَتَبَ الدَّرْسَ فِي الْمَدْرَسَةِ', family: 'Topic-Comment V+O+PP' },

    // Clause Coordination (ثُمَّ / وَ) + shared pro-drop subjects
    { input: 'قرأ الطالب الدرس ثم نام', expectedVocalized: 'قَرَأَ الطَّالِبُ الدَّرْسَ ثُمَّ نَامَ', family: 'Coordination ثُمَّ + pro-drop masculine' },
    { input: 'قرأت الطالبة الدرس ثم نامت', expectedVocalized: 'قَرَأَتْ الطَّالِبَةُ الدَّرْسَ ثُمَّ نَامَتْ', family: 'Coordination ثُمَّ + pro-drop feminine' },
    { input: 'ذهب الطالب إلى المدرسة و كتب الدرس', expectedVocalized: 'ذَهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ وَ كَتَبَ الدَّرْسَ', family: 'Coordination وَ + pro-drop V+Obj' },
    { input: 'ذهب الطالب إلى المدرسة ثم جاء المعلم', expectedVocalized: 'ذَهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ ثُمَّ جَاءَ الْمُعَلِّمُ', family: 'Coordination ثُمَّ + new human subject' },
  ];

  let disambiguated = 0;
  let falseHalts = 0;

  for (const tc of positiveCases) {
    const out = disambiguateUnvoweledSentence(tc.input, corpus);
    if (out.status === 'HALT') {
      falseHalts++;
      assert.fail(
        `False HALT for [${tc.family}] "${tc.input}": haltCategory=${out.haltCategory}, reason="${out.haltReason}"`,
      );
    } else if (out.status === 'DISAMBIGUATED' && out.restoredVocalization === tc.expectedVocalized) {
      disambiguated++;
    } else {
      assert.fail(
        `Unexpected outcome for [${tc.family}] "${tc.input}": status=${out.status}, restored="${out.restoredVocalization}", expected="${tc.expectedVocalized}", reason="${out.haltReason}"`,
      );
    }
  }

  const falseHaltRate = falseHalts / positiveCases.length;
  const accuracy = disambiguated / positiveCases.length;
  assert.equal(falseHaltRate, 0, 'False HALT rate on positive benchmark sentences must be 0');
  assert.equal(accuracy, 1, `Expected 100% positive disambiguation accuracy across ${positiveCases.length} sentences, got ${(accuracy * 100).toFixed(1)}%`);

  // 2. Genuine ambiguities (must return AMBIGUOUS_TIE, never guess)
  const expectedTies = ['علم الطالب', 'ضرب موسى عيسى'];
  for (const tieInput of expectedTies) {
    const out = disambiguateUnvoweledSentence(tieInput, corpus);
    assert.equal(out.status, 'AMBIGUOUS_TIE', `Expected AMBIGUOUS_TIE for "${tieInput}", got ${out.status}`);
    assert.equal(out.haltCategory, 'AMBIGUOUS_TIE');
  }

  // 3. Calibrated HALT diagnostics taxonomy (UNGRAMMATICAL vs OOV_LEXICON vs UNSUPPORTED_CONSTRUCTION)
  const ungrammaticalCases = [
    'كتبت الطالب الدرس',
    'الطالب التي كتب الدرس نجح',
    'هذه الطالب مجتهد',
    'قرأ الطالب الدرس ثم نامت',
    'لَمْ يَكْتُبُ الطَّالِبُ الدَّرْسَ',
    'لَنْ يَكْتُبْ الطَّالِبُ الدَّرْسَ',
  ];
  for (const badInput of ungrammaticalCases) {
    const out = disambiguateUnvoweledSentence(badInput, corpus);
    assert.equal(out.status, 'HALT', `Expected HALT for "${badInput}", got ${out.status}`);
    assert.equal(out.haltCategory, 'UNGRAMMATICAL' satisfies HaltCategory, `Expected UNGRAMMATICAL HALT for "${badInput}", got ${out.haltCategory}`);
  }

  const oovOut = disambiguateUnvoweledSentence('كتب الطالب زبرجدات', corpus);
  assert.equal(oovOut.status, 'HALT');
  assert.equal(oovOut.haltCategory, 'OOV_LEXICON' satisfies HaltCategory);

  const unsupportedOut = disambiguateUnvoweledSentence('الطالب', corpus);
  assert.equal(unsupportedOut.status, 'HALT');
  assert.equal(unsupportedOut.haltCategory, 'UNSUPPORTED_CONSTRUCTION' satisfies HaltCategory);

  // Also check verifySentence exposes calibrated haltCategory directly
  const vUngrammatical = verifySentence('كَتَبَتْ الطَّالِبُ الدَّرْسَ', corpus);
  assert.equal(vUngrammatical.status, 'HALT');
  assert.equal(vUngrammatical.haltCategory, 'UNGRAMMATICAL');

  const vBadJussive = verifySentence('لَمْ يَكْتُبُ الطَّالِبُ الدَّرْسَ', corpus);
  assert.equal(vBadJussive.status, 'HALT');
  assert.equal(vBadJussive.haltCategory, 'UNGRAMMATICAL');

  const vOov = verifySentence('كَتَبَ الطَّالِبُ زَبَرْجَدَاتٍ', corpus);
  assert.equal(vOov.status, 'HALT');
  assert.equal(vOov.haltCategory, 'OOV_LEXICON');
});

test('KB Pack Integrity: enriched v6-roots.pack.json gloss coverage & v7/commonsense.json structure', () => {
  const rootsPack = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/data/v6-roots.pack.json'), 'utf8'),
  ) as { count: number; roots: Array<{ root: string; gloss: string; bitmask10: number }> };
  assert.equal(rootsPack.roots.length, 5421);
  const nonPlaceholder = rootsPack.roots.filter(
    (r) => typeof r.gloss === 'string' && r.gloss.trim().length > 0 && !r.gloss.startsWith('Arabic: '),
  ).length;
  assert.ok(
    nonPlaceholder / rootsPack.roots.length >= 0.55,
    `Expected >= 55% real semantic gloss coverage in v6-roots.pack.json, got ${nonPlaceholder}/${rootsPack.roots.length}`,
  );

  const cs = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/data/v7/commonsense.json'), 'utf8'),
  ) as { disjoint_places: Record<string, unknown>; partitions: Record<string, unknown> };
  assert.ok(Array.isArray(cs.disjoint_places.house_parts));
  assert.ok(Array.isArray(cs.disjoint_places.school_parts));
  assert.ok(Array.isArray(cs.partitions['طفل']));
  assert.ok(Array.isArray(cs.partitions['فصول']));
});
