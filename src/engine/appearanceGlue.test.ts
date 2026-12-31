import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { rhetoricVector } from './balagha';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');

test('appearance + kaanna enclitic is simile, never literal/is_a', () => {
  const a = atoms('تبدو الشمس وكأنها قرص مضيء في السماء.');
  assert.ok(a.some((x) => x.predicate === 'simile' && x.args[0] === 'الشمس' && x.args[1] === 'قرص_مضيء'));
  assert.ok(!a.some((x) => x.predicate === 'تبدو' || x.predicate === 'is_a'));
  assert.ok(a.every((x) => !x.verified && !x.args.join('_').includes('كأن')));
  const b = atoms('يبدو القمر كأنه مصباح في الليل.');
  assert.ok(b.some((x) => x.predicate === 'simile' && x.args[0] === 'القمر' && x.args[1] === 'مصباح'));
});

test('kaanna clause enclitic subject resolves to discourse topic', () => {
  const a = atoms('الشمس نجم قريب من الأرض. وكأنها مصباح يضيء السماء.');
  assert.ok(a.some((x) => x.predicate === 'simile' && x.args[0] === 'الشمس' && x.args[1] === 'مصباح'));
});

test('appearance property is hedged appears, not literal fact', () => {
  const a = atoms('يبدو الماء صافياً في البحيرة.');
  assert.ok(a.some((x) => x.predicate === 'appears' && x.args[0] === 'الماء'));
  assert.ok(!a.some((x) => x.predicate === 'is_a'));
});

test('negation scopes over appearance simile; question mints nothing', () => {
  const a = atoms('لا تبدو الشمس وكأنها قرص.');
  assert.ok(a.some((x) => x.predicate === 'simile' && x.polarity === 'NEGATIVE'));
  const q = atoms('هل تبدو الشمس وكأنها قرص؟');
  assert.ok(!q.some((x) => x.predicate === 'simile'));
});

test('evidential yazhar anna keeps inner atom once; bare kaanna unchanged', () => {
  const a = atoms('يظهر أن الضوء ينتشر في الفراغ.');
  assert.equal(a.filter((x) => x.predicate === 'ينتشر').length, 1);
  const b = atoms('كأن العلم نور.');
  assert.ok(b.some((x) => x.predicate === 'simile' && x.args[0] === 'العلم' && x.args[1] === 'نور'));
  assert.equal(b.filter((x) => x.predicate === 'simile').length, 1);
});

test('rhetoric vector sees enclitic simile; negatives hold', () => {
  assert.equal(rhetoricVector('تبدو الشمس وكأنها قرص').tashbih, true);
  const a = atoms('ضرب موسى عيسى');
  assert.ok(!a.some((x) => x.predicate === 'ضرب' && x.args.length === 2));
});
