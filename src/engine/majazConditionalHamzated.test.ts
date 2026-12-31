import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWeakParadigm, generateDerivedWeakParadigm, analyzeWeakSurface, classifyRoot } from './weakSarf';
import { parseDocumentClaims, soilRootOf } from './clauseParser';
import { majazOf } from './ontology';
import { coverageSummary } from './coverageMatrix';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');
const roots = (w: string) => analyzeWeakSurface(w).map((a) => a.root);

test('hamzated/doubled paradigms generation + inverse', () => {
  assert.equal(classifyRoot('م-د-د'), 'doubled');
  assert.equal(classifyRoot('أ-ك-ل'), 'hamzated');
  const d = generateWeakParadigm('م-د-د');
  assert.deepEqual([d.past, d.imperfect, d.activeParticiple, d.passiveParticiple], ['مد', 'يمد', 'ماد', 'ممدود']);
  const h = generateWeakParadigm('أ-ك-ل');
  assert.deepEqual([h.past, h.imperfect, h.imperative], ['أكل', 'يأكل', 'كل']);
  assert.equal(generateWeakParadigm('س-أ-ل').imperfect, 'يسأل');
  assert.equal(generateWeakParadigm('ق-ر-أ').past, 'قرأ');
  assert.ok(roots('يمد').includes('م-د-د'));
  assert.ok(roots('يشد').includes('ش-د-د'));
  assert.ok(roots('ممدود').includes('م-د-د'));
  assert.ok(roots('يأكل').includes('أ-ك-ل'));
  assert.ok(roots('كل').includes('أ-ك-ل'));
  assert.equal(soilRootOf('يشد'), 'ش-د-د');
  // derived
  assert.equal(generateDerivedWeakParadigm('م-د-د', 8)!.past, 'امتد');
  assert.equal(generateDerivedWeakParadigm('م-د-د', 10)!.past, 'استمد');
  assert.equal(generateDerivedWeakParadigm('أ-م-ن', 4)!.past, 'آمن');
  assert.equal(generateDerivedWeakParadigm('أ-م-ن', 4)!.imperfect, 'يؤمن');
  assert.ok(roots('امتد').includes('م-د-د'));
  assert.ok(roots('يؤمن').includes('أ-م-ن'));
  assert.ok(roots('استأذن').includes('أ-ذ-ن'));
  // doubled VSO in document path, body-part noun head not a verb
  assert.ok(atoms('مد الطالب يده.').some((a) => a.predicate === 'مد' && a.args[0] === 'الطالب' && a.root === 'م-د-د'));
  assert.ok(!atoms('يد الطالب طويلة.').some((a) => a.predicate === 'يد' && a.args[0] === 'الطالب'));
});

test('conditional completion: لو/كلما/أي/ما/ف-result, guards hold', () => {
  for (const s of ['من يجتهد ينجح.', 'مهما تفعل تجد جزاءه.', 'لو درست لنجحت.', 'كلما زاد العلم زاد التواضع.',
    'أي كتاب تقرأ تستفد منه.', 'ما تفعل تجد.', 'حيثما تذهب أذهب معك.', 'إن تدرس فستنجح.', 'إذا زاد الضغط فالحرارة ترتفع.']) {
    assert.ok(atoms(s).some((a) => a.predicate === 'implies'), s);
  }
  assert.ok(atoms('لو درست لنجحت.')[0].args[0].startsWith('لو_')); // counterfactual marked
  // من PP is not conditional; question mints nothing; tie no role pair
  assert.ok(!atoms('من الغلاف الجوي يأتي المطر.').some((a) => a.predicate === 'implies'));
  assert.ok(!atoms('هل ينجح المجتهد؟').some((a) => a.predicate === 'implies'));
  assert.ok(!atoms('ضرب موسى عيسى.').some((a) => a.args.includes('موسى') && a.args.includes('عيسى')));
});

test('majaz mursal relation algebra, never literal/is_a', () => {
  assert.equal(majazOf('اسأل القرية عن الخبر')?.relation, 'place_for_inhabitants');
  assert.equal(majazOf('يجعلون أصابعهم في آذانهم')?.relation, 'whole_for_part');
  assert.equal(majazOf('العيون تراقب الطريق')?.relation, 'part_for_whole');
  assert.equal(majazOf('رعينا الغيث في الربيع')?.relation, 'cause_for_effect');
  const place = atoms('اسأل القرية عن الخبر.');
  assert.ok(place.some((a) => a.predicate === 'majaz' && a.args[0] === 'place_for_inhabitants'));
  assert.ok(!place.some((a) => a.predicate === 'istiara'));
  assert.ok(atoms('أرسلت العيون لتراقب الطريق.').some((a) => a.predicate === 'majaz' && a.args[0] === 'part_for_whole'));
  assert.ok(atoms('يجعلون أصابعهم في آذانهم.').some((a) => a.predicate === 'majaz' && a.args[0] === 'whole_for_part'));
  // literal animate subject and isti'ara stay distinct
  assert.ok(!atoms('سأل المعلم الطالب.').some((a) => a.predicate === 'majaz'));
  assert.ok(atoms('ابتسم الصباح.').some((a) => a.predicate === 'istiara'));
  assert.ok(atoms('اسأل القرية عن الخبر.').every((a) => a.verified === false));
});

test('coverage matrix counts after majaz/conditional/hamzated round', () => {
  const s = coverageSummary();
  assert.equal(s.total, 77);
  assert.equal(s.covered + s.partial + s.missing, 77);
  assert.ok(s.covered >= 54, `covered=${s.covered}`);
});
