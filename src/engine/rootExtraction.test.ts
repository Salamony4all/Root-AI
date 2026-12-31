import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { extractRootFromBareStem, unzipWord } from './unzipper';

// Authored SMOKE tests (written knowing the templates; not held-out
// validation). Root extraction for productive shapes that previously
// re-analyzed as NON-DERIVED, plus weak/hollow selection.

test('smoke: nisba stems recover root (عالمية/مصرية/إسلامية/دولية)', () => {
  assert.equal(extractRootFromBareStem('عالم', DEFAULT_LEXICON), 'ع-ل-م');
  assert.equal(extractRootFromBareStem('مصر', DEFAULT_LEXICON), 'م-ص-ر');
  assert.equal(extractRootFromBareStem('اسلام', DEFAULT_LEXICON), 'س-ل-م');
  assert.equal(extractRootFromBareStem('دول', DEFAULT_LEXICON), 'د-و-ل');
  assert.equal(unzipWord('الْعَالَمِيَّةُ', DEFAULT_LEXICON).candidates[0]?.root, 'ع-ل-م');
});

test('smoke: broken plurals recover root (ملاعب/مدارس/أراضي/قضايا/زعماء/حوافز)', () => {
  assert.equal(extractRootFromBareStem('ملاعب', DEFAULT_LEXICON), 'ل-ع-ب');
  assert.equal(extractRootFromBareStem('مدارس', DEFAULT_LEXICON), 'د-ر-س');
  assert.equal(extractRootFromBareStem('أراضي', DEFAULT_LEXICON), 'أ-ر-ض');
  assert.equal(extractRootFromBareStem('قضايا', DEFAULT_LEXICON), 'ق-ض-ي');
  assert.equal(extractRootFromBareStem('زعماء', DEFAULT_LEXICON), 'ز-ع-م');
  assert.equal(extractRootFromBareStem('حوافز', DEFAULT_LEXICON), 'ح-ف-ز');
  assert.equal(unzipWord('الْمَلَاعِبُ', DEFAULT_LEXICON).candidates[0]?.root, 'ل-ع-ب');
  assert.equal(unzipWord('الْأَرَاضِي', DEFAULT_LEXICON).candidates[0]?.root, 'أ-ر-ض');
  assert.equal(unzipWord('الْقَضَايَا', DEFAULT_LEXICON).candidates[0]?.root, 'ق-ض-ي');
});

test('smoke: weak/hollow selection (جيدة/حالة/وقال/قيام-shaped stems)', () => {
  assert.equal(unzipWord('جَيِّدَةٌ', DEFAULT_LEXICON).candidates[0]?.root, 'ج-و-د');
  assert.equal(unzipWord('حَالَةٌ', DEFAULT_LEXICON).candidates[0]?.root, 'ح-و-ل');
  const waqal = unzipWord('وَقَالَ', DEFAULT_LEXICON).candidates[0];
  assert.equal(waqal?.root, 'ق-و-ل');
  assert.equal(waqal?.pos, 'V');
  // وِصَال (kasra) stays nominal و-ص-ل, not peeled to a verb.
  const wisal = unzipWord('وِصَالٌ', DEFAULT_LEXICON).candidates[0];
  assert.equal(wisal?.pos, 'N');
});

test('smoke: sound plural / dual / imperative roots', () => {
  // Fem-plural candidate requires attested stem (full soil); stem algebra:
  assert.equal(extractRootFromBareStem('شرك', DEFAULT_LEXICON), 'ش-ر-ك');
  assert.equal(extractRootFromBareStem('حكوم', DEFAULT_LEXICON), 'ح-ك-م');
  assert.equal(unzipWord('ضَحِيَّتَانِ', DEFAULT_LEXICON).candidates[0]?.root, 'ض-ح-ي');
  assert.equal(unzipWord('اُكْتُبْ', DEFAULT_LEXICON).candidates[0]?.root, 'ك-ت-ب');
});

test('smoke: unlicensed shapes stay NON-DERIVED (no invented root)', () => {
  assert.equal(extractRootFromBareStem('زبرجد', DEFAULT_LEXICON), 'NON-DERIVED');
  assert.equal(extractRootFromBareStem('تلفزيون', DEFAULT_LEXICON), 'NON-DERIVED');
});

test('smoke: فاعلية peel guard + number stems (فاعلية/سنتين/الاثنين)', () => {
  assert.equal(unzipWord('فَاعِلِيَّةٍ', DEFAULT_LEXICON).candidates[0]?.root, 'ف-ع-ل');
  assert.equal(unzipWord('سَنَتَيْنِ', DEFAULT_LEXICON).candidates[0]?.root, 'س-ن-و');
  assert.equal(unzipWord('الِاثْنَيْنِ', DEFAULT_LEXICON).candidates[0]?.root, 'ث-ن-ي');
  // Real conjunction peel still works: وَأَكَّدَ = و + أكد.
  assert.ok(unzipWord('وَأَكَّدَ', DEFAULT_LEXICON).candidates.some((c) => c.root === 'أ-ك-د'));
});
