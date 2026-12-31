import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
// Smoke tests (authored, labelled smoke — not sealed validation).
const atoms=(s:string)=>parseDocumentClaims(s,'smoke','WEB_PROSE');
const has=(s:string,pred:string,args:string[])=>atoms(s).some(a=>a.predicate===pred&&JSON.stringify(a.args)===JSON.stringify(args)&&a.verified===false);
test('precision3: passive/negation/date/transliteration',()=>{
  assert.ok(atoms('لم يعرف العلماء الإلكترون قبل عام 1897.').some(a=>a.predicate==='يعرف'&&a.polarity==='NEGATIVE'));
  assert.ok(has('فعدت الإلكترونات جسيمات أولية.','is_a',['الإلكترونات','جسيمات_أولية']));
  assert.ok(has('وفي سنة 1897 اكتشف طومسون الإلكترون.','اكتشف',['طومسون','الإلكترون']));
  assert.ok(has('ينتمي الإلكترون إلى عائلة ليبتونات.','ينتمي',['الإلكترون','عائلة_ليبتونات']));
});
test('precision3: numeric fraction/magnitude/contains',()=>{
  const f=atoms('يبلغ قطر النواة نحو 1/100000 من قطر الذرة.');
  assert.ok(f.some(a=>a.wazn==='ATTR_VALUE'&&a.args[0]==='النواة'&&Math.abs((a.attr?.value??0)-0.00001)<1e-9));
  assert.ok(atoms('للبروتون شحنة موجبة مقدارها 1 كولوم.').some(a=>a.wazn==='ATTR_VALUE'&&a.args[0]==='البروتون'));
  assert.ok(has('تصنف البروتونات على أنها باريون وتتكون من 2 كوارك أعلى و 1 كوارك أسفل.','contains',['البروتونات','كوارك_أسفل']));
  assert.ok(has('جسيم لاصق يسمى غلوون.','is_a',['جسيم_لاصق','غلوون']));
  assert.ok(has('كما توجد مضاد للبروتون هو نقيض البروتون.','is_a',['مضاد_البروتون','نقيض_البروتون']));
});
test('precision3: growth never verified, tier preserved',()=>{
  const a=atoms('النيوترون جسيم متعادل الشحنة يوجد في نواة الذرة.');
  assert.ok(a.every(x=>x.verified===false&&x.provenance.tier==='WEB_PROSE'));
});
