/** Dimension integration — authored smoke (not sealed validation). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { parseDocumentClaimsMultiDim } from './multiDim';
const atoms=(s:string)=>parseDocumentClaims(s,'smoke','WEB_PROSE');
const has=(s:string,pred:string,args:string[],pol='POSITIVE')=>atoms(s).some(a=>a.predicate===pred&&JSON.stringify(a.args)===JSON.stringify(args)&&a.polarity===pol);
test('تشمل definite/dual object conjuncts',()=>{
  assert.ok(has('انتقال الحرارة بالحمل يشمل عمليتي التوصيل الحراري والإزاحة معا.','contains',['انتقال_الحرارة','التوصيل_الحراري']));
  assert.ok(has('انتقال الحرارة بالحمل يشمل عمليتي التوصيل الحراري والإزاحة معا.','contains',['انتقال_الحرارة','الإزاحة']));
  assert.ok(has('الدورة تشمل التبخر والتكاثف.','contains',['الدورة','التبخر']));
});
test('ينص على أن outer+inner, يتناسب مع',()=>{
  const s='ينص قانون نيوتن على أن معدل فقدان الحرارة لجسم ما يتناسب طرديا مع الفرق في درجات الحرارة.';
  assert.ok(has(s,'ينص',['قانون_نيوتن','معدل_فقدان_الحرارة']));
  assert.ok(has(s,'يتناسب',['معدل_فقدان_الحرارة','الفرق']));
});
test('ينطبق governing + تقاس بالنسبة + definition completion',()=>{
  assert.ok(has('هذا التعريف ينطبق فقط في سياقات انتقال الحرارة.','ينطبق',['التعريف','سياقات_انتقال_الحرارة']));
  assert.ok(has('ينطبق هذا القانون عندما يكون المعامل مستقلا.','ينطبق',['القانون']));
  assert.ok(has('تقاس الحرارة بالنسبة إلى درجة حرارة الجسم.','تقاس',['الحرارة','درجة_حرارة_الجسم']));
  assert.ok(has('التبخر هو تغير في حالة المادة.','is_a',['التبخر','تغير']));
});
test('يجب عدم negated identity, no يجب/يشار garbage; multidim keeps governing args',()=>{
  const s='الحمل الحراري هو انتقال الحرارة. ويجب عدم الخلط بينه وبين الظاهرة الديناميكية، والتي يشار إليها باسم الحمل الطبيعي لتمييزها عن المفهوم الحراري.';
  assert.ok(has(s,'is_a',['الحمل_الحراري','الظاهرة_الديناميكية'],'NEGATIVE'));
  assert.ok(!atoms(s).some(a=>/^(يجب|يشار|تمييزها)$/.test(a.predicate)));
  const md=parseDocumentClaimsMultiDim('تقاس الحرارة بالنسبة إلى درجة حرارة الجسم.','smoke','WEB_PROSE');
  assert.ok(md.some(a=>a.predicate==='تقاس'&&a.args.length===2&&a.verified===false));
});
test('يكون definite predicate + تؤدي إلى object',()=>{
  assert.ok(has('عادة ما يكون الحمل الحراري الشكل السائد لانتقال الحرارة.','is_a',['الحمل_الحراري','الشكل_السائد']));
  assert.ok(has('كما يمكن أن تؤدي التمددات الحرارية للسوائل أيضا إلى دفع حركة الحمل.','تؤدي',['التمددات_الحرارية','دفع_حركة_الحمل']));
});
