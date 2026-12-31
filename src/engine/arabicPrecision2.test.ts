/**
 * Arabic precision continuation — authored smoke tests (not sealed
 * validation). Sealed audit logged in results file.
 * كان PP predicate, passive classification, negation scope ولا يعني,
 * quantifier object boundary يدخل كله, definition هو after naming list.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';

const atoms = (s: string) => parseDocumentClaims(s, 'smoke', 'WEB_PROSE');
const has = (s: string, pred: string, args: string[], pol = 'POSITIVE') =>
  atoms(s).some((a) => a.predicate === pred && JSON.stringify(a.args) === JSON.stringify(args) && a.polarity === pol);

test('kana PP and elative predicates are typed, not bare يكون', () => {
  assert.ok(has('كان المركز في وسط المدينة.', 'في', ['المركز', 'وسط_المدينة']));
  assert.ok(has('يكون دورانها ضد دوران عقارب الساعة.', 'ضد', ['دورانها', 'دوران_عقارب_الساعة']));
  const a = atoms('الأعاصير يكون مركزها أكثر دفئا من أطرافها.');
  assert.ok(a.some((x) => x.predicate.startsWith('أكثر') && x.args[0] === 'مركزها'));
});

test('passive classification is_a with classified subject', () => {
  assert.ok(has('يعد الهوريكين إعصارا استوائيا يحدث في المحيط الأطلسي.', 'is_a', ['الهوريكين', 'إعصار_استوائي']));
  assert.ok(has('تصنف العواصف ضمن الأعاصير المدارية.', 'is_a', ['العواصف', 'الأعاصير_المدارية']));
});

test('negation scope ولا يعني / لا يعني is NEGATIVE, never is_a لا', () => {
  assert.ok(has('ولا يعني ذلك أن الرياح تتوقف.', 'يعني', ['ذلك', 'الرياح'], 'NEGATIVE'));
  assert.ok(has('الماء لا يعني الحياة دائما.', 'يعني', ['الماء', 'الحياة'], 'NEGATIVE'));
  assert.ok(!atoms('الماء لا يعني الحياة دائما.').some((a) => a.args.includes('لا')));
});

test('quantifier enclitic is boundary, not argument', () => {
  assert.ok(has('يدخل الضوء كله إلى الغرفة.', 'يدخل', ['الضوء', 'الغرفة']));
  const a = atoms('الضوء مهم. يدخل كله في الحساب.');
  assert.ok(a.some((x) => x.predicate === 'يدخل' && x.args[1] === 'الحساب' && x.args[0] !== 'كله'));
});

test('definition هو after أو/naming list; لهذا adjunct mints nothing', () => {
  const s = 'الإعصار الاستوائي، أو الإعصار المداري ويعرف باسم النوجة هو عاصفة قوية.';
  assert.ok(atoms(s).some((a) => a.predicate === 'is_a' && a.args[0] === 'الإعصار_الاستوائي' && a.args[1].startsWith('عاصفة')));
  const b = atoms('مصطلح المدارية يشير إلى الأصل الجغرافي لهذا النوع.');
  assert.equal(b.length, 1);
  assert.ok(!b.some((a) => a.predicate === 'هذا'));
});

test('contains list subject is topic; all growth unverified', () => {
  const s = 'يشار إلى الإعصار الاستوائي بأسماء مختلفة، تشمل هوريكين، وتيفون، وعاصفة استوائية.';
  assert.ok(has(s, 'contains', ['الإعصار_الاستوائي', 'هوريكين']));
  assert.ok(has(s, 'contains', ['الإعصار_الاستوائي', 'عاصفة_استوائية']));
  for (const a of atoms(s)) {
    assert.equal(a.verified, false);
    assert.equal(a.provenance.tier, 'WEB_PROSE');
  }
});
