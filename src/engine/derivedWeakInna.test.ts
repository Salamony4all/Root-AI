import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateDerivedWeakParadigm, analyzeDerivedWeakSurface, analyzeWeakSurface } from './weakSarf';
import { parseDocumentClaims, soilRootOf } from './clauseParser';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const roots = (w: string) => analyzeDerivedWeakSurface(w).map((a) => a.root);
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');

test('derived ajwaf paradigms IV/VII/VIII/X generation', () => {
  const iv = generateDerivedWeakParadigm('ق-و-م', 4)!;
  assert.deepEqual([iv.past, iv.imperfect, iv.masdar, iv.activeParticiple], ['أقام', 'يقيم', 'إقامة', 'مقيم']);
  const x = generateDerivedWeakParadigm('ق-ي-ل', 10)!;
  assert.deepEqual([x.past, x.imperfect, x.masdar], ['استقال', 'يستقيل', 'استقالة']);
  assert.equal(generateDerivedWeakParadigm('ق-و-د', 7)!.past, 'انقاد');
  assert.equal(generateDerivedWeakParadigm('خ-ي-ر', 8)!.past, 'اختار');
  assert.equal(generateDerivedWeakParadigm('ع-و-ن', 6)!.past, 'تعاون');
});
test('derived naqis/mithal paradigms IV/X generation', () => {
  const iv = generateDerivedWeakParadigm('ع-ط-ي', 4)!;
  assert.deepEqual([iv.past, iv.imperfect, iv.masdar], ['أعطى', 'يعطي', 'إعطاء']);
  assert.equal(generateDerivedWeakParadigm('د-ع-و', 10)!.past, 'استدعى');
  assert.equal(generateDerivedWeakParadigm('س-م-ي', 2)!.masdar, 'تسمية');
  const m = generateDerivedWeakParadigm('و-ق-ف', 4)!;
  assert.deepEqual([m.past, m.imperfect, m.masdar], ['أوقف', 'يوقف', 'إيقاف']);
  assert.equal(generateDerivedWeakParadigm('و-ق-ف', 10)!.past, 'استوقف');
});
test('derived inverse: roots recovered, و/ي ambiguity named', () => {
  assert.ok(roots('أقام').includes('ق-و-م') && roots('أقام').includes('ق-ي-م'));
  assert.ok(roots('يستقيل').includes('ق-ي-ل'));
  assert.ok(roots('انقاد').includes('ق-و-د'));
  assert.ok(roots('إقامة').includes('ق-و-م'));
  assert.ok(roots('أعطى').includes('ع-ط-ي'));
  assert.ok(roots('يستدعي').includes('د-ع-ي'));
  assert.ok(roots('أوقف').includes('و-ق-ف'));
  assert.ok(analyzeWeakSurface('استقال').some((a) => a.form === 'derived'));
  assert.equal(soilRootOf('يقيم'), 'ق-و-م');
});
test('inna sisters: emphasis/complement fact, wish/hope/simile no fact', () => {
  assert.ok(atoms('إن العلم نافع.').some((a) => (a.predicate === 'is_a' || a.predicate === 'نافع') && a.args[0] === 'العلم'));
  assert.ok(atoms('يعرف الضباب بأنه سحابة منخفضة.').every((a) => a.verified === false));
  assert.ok(atoms('علمت أن العلم نافع.').some((a) => (a.predicate === 'is_a' || a.predicate === 'نافع') && a.args[0] === 'العلم'));
  assert.ok(atoms('لكن الجو بارد.').some((a) => (a.predicate === 'is_a' || a.predicate === 'بارد') && a.args[0] === 'الجو'));
  const wish = atoms('ليت الشباب عائد.');
  assert.ok(wish.some((a) => a.predicate === 'wish'));
  assert.ok(!wish.some((a) => a.predicate === 'is_a'));
  const hope = atoms('لعل المطر قادم.');
  assert.ok(hope.some((a) => a.predicate === 'hope'));
  assert.ok(!hope.some((a) => a.predicate === 'is_a'));
  const sim = atoms('كأن العلم نور.');
  assert.ok(sim.some((a) => a.predicate === 'simile'));
  assert.ok(!sim.some((a) => a.predicate === 'is_a' && a.args[0] === 'العلم'));
  // conditional إن is not inna; tie mints no role pair
  assert.ok(atoms('إن تدرس تنجح.').some((a) => a.predicate === 'implies'));
  assert.ok(!atoms('ضرب موسى عيسى.').some((a) => a.args.includes('موسى') && a.args.includes('عيسى')));
});
