import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attachArabicDefiniteArticle,
  composeFluentTextFromRoot,
  composeFluentTextFromSoilAtoms,
  inflectArabicNoun,
  parseAlgebraicTextRequest,
  runAlgebraicTextGeneration,
} from './algebraicTextGenerator';
import { DEFAULT_LEXICON } from './lexicon';
import { compileSoilClaims } from './soilIr';
import { buildVerifierPacket } from './verifierLoop';

test('Nahw case inflection and sun/moon assimilation produce valid Classical Arabic', () => {
  const moon = attachArabicDefiniteArticle('كَاتِب');
  assert.ok(moon.startsWith('الْ'), `expected moon-letter sukun on ${moon}`);
  const sun = attachArabicDefiniteArticle('شَمْس');
  assert.ok(sun.startsWith('ال') && sun.includes('\u0651'), `expected sun-letter shadda on ${sun}`);

  const nomDef = inflectArabicNoun('كَاتِب', 'Nom', true);
  const accDef = inflectArabicNoun('كَاتِب', 'Acc', true);
  const genDef = inflectArabicNoun('كَاتِب', 'Gen', true);
  assert.ok(nomDef.endsWith('\u064F'));
  assert.ok(accDef.endsWith('\u064E'));
  assert.ok(genDef.endsWith('\u0650'));
});

test('composeFluentTextFromRoot synthesizes vocalized Arabic & English across sound, weak, doubled, and unseen roots', () => {
  const roots = ['ك-ت-ب', 'ق-و-ل', 'ب-ن-ي', 'م-د-د', 'ر-ق-م'];
  for (const root of roots) {
    const bundle = composeFluentTextFromRoot(root, DEFAULT_LEXICON);
    assert.equal(bundle.primaryRoot, root);
    assert.equal(bundle.verified, false);
    assert.ok(bundle.derivations.length >= 4, `expected live FST derivations for ${root}`);

    const registerKeys = ['neutral', 'emphatic', 'restrictive', 'causal', 'participial'] as const;
    const distinctAr = new Set<string>();
    const distinctEn = new Set<string>();
    for (const reg of registerKeys) {
      const r = bundle.registers[reg];
      assert.ok(r.arabicText.length > 20, `expected non-empty Arabic prose for ${root}/${reg}`);
      assert.ok(r.englishText.length > 20, `expected non-empty English prose for ${root}/${reg}`);
      assert.ok(r.fasahaScore >= 0 && r.fasahaScore <= 1);
      distinctAr.add(r.arabicText);
      distinctEn.add(r.englishText);
    }
    assert.ok(distinctAr.size >= 4, `expected Balagha registers to transform Arabic surface for ${root}`);
    assert.ok(distinctEn.size >= 4, `expected Balagha registers to transform English surface for ${root}`);
    assert.ok(
      bundle.registers.emphatic.arabicText.includes('لَقَدْ') ||
        bundle.registers.emphatic.arabicText.includes('إِنَّ'),
      `emphatic register must apply Classical Arabic tawkeed for ${root}`
    );
    assert.ok(
      bundle.registers.restrictive.arabicText.includes('إِنَّمَا') ||
        bundle.registers.restrictive.arabicText.includes('إِلَّا'),
      `restrictive register must apply Classical Arabic qasr for ${root}`
    );
  }
});

test('parseAlgebraicTextRequest & runAlgebraicTextGeneration handle root prose, explicit equations, and proposition graphs (EN & AR)', () => {
  const r1 = parseAlgebraicTextRequest('Compose fluent Arabic and English text from root ك-ت-ب');
  assert.ok(r1 && r1.kind === 'ROOT_COMPOSE' && r1.root === 'ك-ت-ب');
  assert.equal(r1.preferredLanguage, 'bilingual');

  const r2 = parseAlgebraicTextRequest('اكتب نصاً فصيحاً من الجذر ع-ل-م بأسلوب التوكيد');
  assert.ok(r2 && r2.kind === 'ROOT_COMPOSE' && r2.root === 'ع-ل-م');
  assert.equal(r2.preferredLanguage, 'ar');
  assert.equal(r2.preferredRegister, 'emphatic');

  const r3 = parseAlgebraicTextRequest('Compose root=ع-ل-م, agent=المعلم, patient=الطالب, form=II');
  assert.ok(r3 && r3.kind === 'EXPLICIT_EQUATION' && r3.form === 'II');
  const out3 = runAlgebraicTextGeneration(r3, DEFAULT_LEXICON);
  assert.ok(out3 && out3.bundle.registers.neutral.arabicText.includes('المعلم') || out3!.bundle.registers.neutral.arabicText.includes('الْمُعَلِّم') || out3!.bundle.registers.neutral.arabicText.includes('المعل'));

  const r4 = parseAlgebraicTextRequest('Express: sunlight causes evaporation; evaporation causes clouds; clouds cause rain');
  assert.ok(r4 && r4.kind === 'PROPOSITION_COMPOSE');
  const out4 = runAlgebraicTextGeneration(r4, DEFAULT_LEXICON);
  assert.ok(out4 && out4.atoms.length >= 3);
  assert.equal(out4.bundle.clauses.length, 3, 'Expected exactly 3 deduplicated causal clauses without fallback phantom clauses');
  assert.ok(out4.bundle.registers.neutral.englishText.includes('clouds cause rain'), `expected plural agreement in: ${out4.bundle.registers.neutral.englishText}`);
  assert.ok(!out4.bundle.registers.neutral.englishText.includes('clouds causes rain'));
  assert.ok(out4.bundle.registers.causal.englishText.toLowerCase().includes('cause'));
  assert.ok(/[\u0600-\u06FF]/.test(out4.bundle.registers.causal.arabicText));
});

test('composeFluentTextFromSoilAtoms and buildVerifierPacket attach algebraicText with strict verified:false contract', async () => {
  const atoms = compileSoilClaims(
    ['Ice is less dense than liquid water because freezing expands hydrogen bonds.'],
    'test-soil',
    'WEB_PROSE',
    DEFAULT_LEXICON
  );
  const soilBundle = composeFluentTextFromSoilAtoms(atoms, { corpus: DEFAULT_LEXICON });
  assert.ok(soilBundle);
  assert.equal(soilBundle.verified, false);
  assert.ok(soilBundle.registers.causal.arabicText.length > 10);
  assert.ok(soilBundle.registers.causal.englishText.length > 10);

  const pkt = await buildVerifierPacket('Compose fluent Arabic and English text from root ك-ت-ب', DEFAULT_LEXICON);
  assert.equal(pkt.verified, false);
  assert.ok(pkt.algebraicText);
  assert.equal(pkt.algebraicText.primaryRoot, 'ك-ت-ب');
  assert.ok(/[\u0600-\u06FF]/.test(pkt.prose));
  assert.ok(/[A-Za-z]/.test(pkt.prose));
});
