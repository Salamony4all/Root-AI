/**
 * Skeleton predicate/garbage repair — authored smoke tests (not sealed
 * validation). Sealed audit logged in results file.
 * كلما correlation, وهو nominal+relative, modal passive/garbage,
 * يؤدي masdar causation, ليس ل negated possession, تستعمل purpose,
 * بينما possessive-enclitic VSO subject, له attr entity/unit.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';

const atoms = (s: string) => parseDocumentClaims(s, 'smoke', 'WEB_PROSE');
const has = (s: string, pred: string, args: string[], pol = 'POSITIVE') =>
  atoms(s).some((a) => a.predicate === pred && JSON.stringify(a.args) === JSON.stringify(args) && a.polarity === pol);

test('كلما correlation keeps both subjects, no كلما garbage subject', () => {
  const s = 'كلما ازدادت الكثافة زاد معامل الانكسار للمادة.';
  assert.ok(has(s, 'ازدادت', ['الكثافة']));
  assert.ok(has(s, 'زاد', ['معامل_الانكسار']));
  assert.ok(!atoms(s).some((a) => a.args[0].includes('كلما')));
});

test('وهو nominal predicate + relative verb, not property garbage', () => {
  const s = 'معامل الانكسار نسبة مهمة. وهو معامل يبين مدى تاثر المادة.';
  assert.ok(has(s, 'is_a', ['معامل_الانكسار', 'معامل']));
  assert.ok(atoms(s).some((a) => a.predicate === 'يبين' && a.args[0] === 'معامل_الانكسار'));
});

test('modal passive subject; modal masdar+demonstrative mints nothing', () => {
  assert.ok(atoms('انتشار الضوء في مادة ممتصة له يمكن أن يوصف معامل انكساره كعدد مركب.')
    .some((a) => a.predicate === 'يوصف' && a.args[0] === 'انتشار_الضوء'));
  const s = 'معامل الانكسار يعتمد على طول الموجة، ويمكن مشاهدة ذلك في المنشور الزجاجي.';
  assert.ok(!atoms(s).some((a) => a.predicate === 'يمكن'));
});

test('يؤدي masdar causation and ليس ل negated possession', () => {
  assert.ok(has('زيادة معامل الانكسار يؤدي إلى نقصان سرعة الضوء في الوسط.', 'يؤدي',
    ['زيادة_معامل_الانكسار', 'نقصان_سرعة_الضوء']));
  assert.ok(has('ليس لمعامل الانكسار وحدة تميزه.', 'is_a', ['معامل_الانكسار', 'وحدة'], 'NEGATIVE'));
});

test('بينما possessive-enclitic NP is VSO subject; تستعمل purpose object', () => {
  const s = 'الجزء التخيلي يعبر عن توهين شعاع الضوء، بينما يعبر جزؤه الحقيقي عن انكسار الضوء.';
  assert.ok(has(s, 'يعبر', ['جزؤه_الحقيقي', 'انكسار_الضوء']));
  assert.ok(atoms('وتستعمل هذه المواد لتغيير اتجاه استقطاب تلك الأمواج.')
    .some((a) => a.predicate === 'تستعمل' && a.args[0] === 'المواد' && a.args[1]?.startsWith('تغيير')));
});

test('له attr entity is possessor NP, demonstrative is not a unit; verified false', () => {
  const a = atoms('الزجاج العادي له معامل انكسار يساوي 1.5، هذا يعني أن سرعة الضوء تنخفض.');
  const attr = a.find((x) => x.wazn === 'ATTR_VALUE');
  assert.ok(attr && attr.args[0] === 'الزجاج_العادي' && attr.attr?.unit !== 'هذا');
  assert.ok(a.every((x) => x.verified === false));
});
