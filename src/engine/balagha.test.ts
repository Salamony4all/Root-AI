import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { rhetoricVector, fasahaOf, coreKey } from './balagha';

// Authored SMOKE (labelled smoke, not sealed): balagha/fasaha operators.
// Rhetorical paraphrase must preserve the core atom; the vector changes.
const atoms = (s: string) => parseDocumentClaims(s, 'test', 'WEB_PROSE');

test('balagha: tashbih is simile, never is_a', () => {
  for (const s of ['العلم مثل النور يهدي الإنسان.', 'العلم كالنور في الهداية.', 'كأن العلم نور يضيء الطريق.', 'يشبه القلب المضخة في عمله.']) {
    const a = atoms(s);
    assert.ok(a.some((x) => x.predicate === 'simile'), s);
    assert.ok(!a.some((x) => x.predicate === 'is_a'), s);
    assert.ok(a.every((x) => x.verified === false), s);
  }
  assert.equal(rhetoricVector('العلم مثل النور').tashbih, true);
});

test('balagha: qasr ما/لا...إلا affirms the excepted term', () => {
  const a = atoms('ما كتب الدرس إلا الطالب المجتهد.');
  assert.ok(a.some((x) => x.predicate === 'كتب' && x.args[0].includes('الطالب') && x.polarity === 'POSITIVE'));
  const b = atoms('لا ينجح إلا المجتهد في عمله.');
  assert.ok(b.some((x) => x.predicate === 'ينجح' && x.polarity === 'POSITIVE' && !x.args.join().includes('إلا')));
  assert.equal(rhetoricVector('ما كتب إلا الطالب').qasr, true);
});

test('balagha: tawkeed particles are not arguments; core preserved', () => {
  const plain = atoms('كتب الطالب الدرس.');
  const emph = atoms('لقد كتب الطالب الدرس.');
  assert.ok(emph.length && emph.every((x) => !/^(إن|إنما|لقد)_/.test(x.args.join())));
  assert.ok(plain.some((p) => emph.some((e) => coreKey(e) === coreKey(p))));
  assert.equal(rhetoricVector('إن الطالب كتب الدرس').tawkeed, true);
  const innama = atoms('إنما العلم نور للإنسان.');
  assert.ok(innama.every((x) => !x.args.join().includes('إنما')));
});

test('balagha: taqdim canonicalizes fronted خبر and fronted object', () => {
  const fronted = atoms('في الدار رجل كريم.');
  const plain = atoms('الرجل في الدار.');
  assert.ok(fronted.some((x) => x.predicate === 'في' && x.args[1] === 'الدار'));
  assert.ok(plain.some((x) => x.predicate === 'في' && x.args[1] === 'الدار'));
  const obj = atoms('إياك نعبد.');
  assert.ok(obj.some((x) => x.predicate === 'نعبد' && x.args[0] === 'إياك'));
  assert.equal(rhetoricVector('إياك نعبد').taqdim, true);
});

test('balagha: istifham asserts no fact; fasaha floor', () => {
  assert.equal(atoms('هل العلم نور؟').length, 0);
  assert.equal(rhetoricVector('هل العلم نور؟').istifham, true);
  assert.ok(fasahaOf('العلم نور') > fasahaOf('إنما_العلم نور'));
  assert.ok(rhetoricVector('كتب الكاتب كتابا').jinas || rhetoricVector('العلم نور').fasaha > 0.5);
});

test('balagha: negatives hold, no role pair from tie', () => {
  const a = atoms('ضرب موسى عيسى.');
  assert.ok(!a.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')));
});
