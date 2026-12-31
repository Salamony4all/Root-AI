import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';

// Arabic document precision round (authored tuning sentences, labelled
// smoke — sealed claim needs a fresh untouched Arabic document).
// Finite algebra: NP = head + ال-modifier/idafa chain, conjunct
// subjects/objects each emit, adjunct PP is a boundary, kana/إنّ/
// يعتبر/يتم/يقوم بـ closed classes, ب-clitic only before ال/ة-masdar.
const DOC = [
  'الماء يتكون من الهيدروجين والأكسجين.',
  'تشمل الدورة التبخر والتكثيف والهطول.',
  'يضخ القلب الدم عبر الشرايين.',
  'يتحول الماء إلى بخار عند الغليان.',
  'كان الماء سائلا. أصبح البخار سائلا بعد التكثيف.',
  'إن الماء ضروري للحياة.',
  'ينتج عن الاحتراق حرارة.',
  'يتم امتصاص الماء في الجذور. يُمتص الماء بواسطة الجذور.',
  'يقوم العلماء بدراسة الظاهرة.',
  'يسبب الاحتراق انبعاث ثاني أكسيد الكربون.',
  'ازدادت درجة الحرارة في الصيف.',
  'لم يتجمد الماء في الشتاء.',
  'تقوم معظم النباتات والطحالب والبكتيريا الزرقاء بعملية التركيب الضوئي.',
  'يبلغ متوسط التقاط الطاقة العالمي نحو ١٣٠ تيراواط.',
].join(' ');
const atoms = parseDocumentClaims(DOC, 'probe');
const has = (pred: string, a0: string, a1?: string) =>
  atoms.some((a) => a.predicate === pred && a.args[0] === a0 && (a1 === undefined || a.args[1] === a1));

test('arabic conjunct objects/subjects each emit clean atoms', () => {
  assert.ok(has('contains', 'الماء', 'الهيدروجين') && has('contains', 'الماء', 'الأكسجين'));
  assert.ok(has('contains', 'الدورة', 'التبخر') && has('contains', 'الدورة', 'التكثيف') && has('contains', 'الدورة', 'الهطول'));
  assert.ok(has('عملية', 'معظم_النباتات', 'التركيب_الضوئي'));
  assert.ok(has('عملية', 'الطحالب', 'التركيب_الضوئي'));
  assert.ok(has('عملية', 'البكتيريا_الزرقاء', 'التركيب_الضوئي'));
});

test('arabic NP boundaries: adjunct PP and ب-initial nouns intact', () => {
  assert.ok(has('يضخ', 'القلب', 'الدم'));
  assert.ok(has('يتحول', 'الماء', 'بخار')); // بخار keeps ب, عند adjunct dropped
  assert.ok(has('يسبب', 'الاحتراق', 'انبعاث_ثاني_أكسيد_الكربون'));
  assert.ok(has('ازدادت', 'درجة_الحرارة', 'الصيف'));
  assert.ok(!atoms.some((a) => a.args.some((x) => /(^|_)خار(_|$)|القلب_الدم|الماء_في/.test(x))));
});

test('arabic closed classes: kana, inna, passive masdar, qama bi-, yantuj an', () => {
  assert.ok(has('is_a', 'الماء', 'سائل') && has('is_a', 'البخار', 'سائل'));
  assert.ok(has('ضروري', 'الماء', 'الحياة'));
  assert.ok(has('ينتج', 'حرارة', 'الاحتراق'));
  assert.ok(has('امتصاص', 'الماء'));
  assert.ok(has('يمتص', 'الجذور', 'الماء'));
  assert.ok(has('دراسة', 'العلماء', 'الظاهرة'));
  const neg = atoms.find((a) => a.predicate === 'يتجمد');
  assert.ok(neg && neg.polarity === 'NEGATIVE' && neg.args[0] === 'الماء');
});

test('arabic numeric attr with Arabic-Indic digits, unverified tier', () => {
  const attr = atoms.find((a) => a.wazn === 'ATTR_VALUE');
  assert.ok(attr && attr.attr?.value === 130 && attr.attr?.unit === 'تيراواط');
  assert.ok(atoms.every((a) => a.verified === false && a.provenance.tier === 'WEB_PROSE'));
});

test('arabic copula alternatives, relative composite, existential, naming', () => {
  const a = parseDocumentClaims(
    'المد والجزر هي ظاهرة طبيعية. تنتج الأحياء النشادر من مخلفات الأجسام التي تفرزها الحيوانات. هناك ثلاثة أصناف رئيسية للبروق. هذه الغازات تسمى بالغازات الدفيئة. تركز الدراسات على الفترة حتى عام 2100.',
    'probe');
  const has2 = (pred: string, a0: string, a1?: string) =>
    a.some((x) => x.predicate === pred && x.args[0] === a0 && (a1 === undefined || x.args[1] === a1));
  assert.ok(has2('is_a', 'المد', 'ظاهرة_طبيعية') && has2('is_a', 'الجزر', 'ظاهرة_طبيعية'));
  assert.ok(has2('تنتج', 'الأحياء', 'النشادر'));
  assert.ok(has2('تفرز', 'الحيوانات', 'مخلفات_الأجسام'));
  assert.ok(has2('يوجد', 'ثلاثة_أصناف_رئيسية', 'البروق'));
  assert.ok(has2('is_a', 'الغازات', 'الغازات_الدفيئة'));
  assert.ok(has2('تركز', 'الدراسات', 'الفترة'));
  assert.ok(!a.some((x) => x.wazn === 'ATTR_VALUE'), 'year is not an attribute');
  assert.ok(a.every((x) => x.verified === false));
});

test('arabic nominal definition, naming, conjunct nominal, mithl list (smoke)', () => {
  const a = parseDocumentClaims(
    'الماء مادة شفافة، وعادة ما يشار إليه على أنه مذيب عام. الريح انتقال أو تحرك للكتل الهوائية. وتعرف العلاقة بين الرياح والضغط الجوي بتأثير كوريوليس. النيتروجين والأكسجين من الغازات الرئيسية في الهواء. يحتوي الهواء على غيرهما من الغازات مثل بخار الماء والنيون. يقوم الغلاف الجوي بتشتيت اللونين الأزرق والبنفسجي.',
    'probe');
  const h = (pred: string, a0: string, a1?: string) =>
    a.some((x) => x.predicate === pred && x.args[0] === a0 && (a1 === undefined || x.args[1] === a1));
  assert.ok(h('is_a', 'الريح', 'انتقال_الكتل_الهوائية'));
  assert.ok(h('is_a', 'العلاقة', 'تأثير_كوريوليس'));
  assert.ok(h('part_of', 'النيتروجين', 'الغازات_الرئيسية') && h('part_of', 'الأكسجين', 'الغازات_الرئيسية'));
  assert.ok(h('contains', 'الهواء', 'بخار_الماء_والنيون'));
  assert.ok(h('تشتيت', 'الغلاف_الجوي'));
  assert.ok(h('is_a', 'الماء', 'مذيب_عام'));
  assert.ok(a.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});

test('arabic ou-definition, omitted subject, naming latin, numeric speed (smoke)', () => {
  const a = parseDocumentClaims('الخلية الشمسية أو الضوئية جهاز يحول الطاقة الشمسية إلى كهرباء، وتتكون من طبقة سيليكون. وتسمى هذه الطبقة بالطبقة N. الضوء هو إشعاع مرئي، بينما سرعته في الفراغ تقدر بـ 299792458 م/ث. تعرف الخلية بأنها أصغر وحدة حية، وأنها الوحدة الأساسية للكائنات.', 'probe');
  const h = (pred: string, a0: string, a1?: string) => a.some((x) => x.predicate === pred && x.args[0] === a0 && (a1 === undefined || x.args[1] === a1));
  assert.ok(h('is_a', 'الخلية_الشمسية', 'جهاز') && h('يحول', 'الخلية_الشمسية', 'الطاقة_الشمسية'));
  assert.ok(h('contains', 'الخلية_الشمسية', 'طبقة_سيليكون'));
  assert.ok(h('is_a', 'الطبقة', 'الطبقة_n'));
  assert.ok(a.some((x) => x.wazn === 'ATTR_VALUE' && x.attr?.value === 299792458));
  assert.ok(h('is_a', 'الخلية', 'أصغر_وحدة_حية'));
  assert.ok(a.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});

test('arabic coreference, laha, kana-min, haythu, ama (smoke)', () => {
  const a = parseDocumentClaims('البكتيريا كائنات حية، وهي تتجمع مع بعضها وتأخذ أشكالا متعددة. كانت البكتيريا من أولى أشكال الحياة التي ظهرت على سطح الأرض. كل الفيروسات لها مورثات مكونة من الدنا أو الرنا. للتربة دور حيوي حيث أن خطوات عديدة تعتمد على هذه الكائنات. التربة هي الطبقة السطحية أو المفتتة التي تغطي سطح الأرض، ومن بينها عوامل التجوية وعوامل التعرية. أن التربة تعد مزيجا من المكونات العضوية. يتشابه لون طبقات التربة في بعض المناطق بحيث تكون الطبقات العلوية داكنة اللون، أما طبقات التربة التي تلي الطبقة السطحية فيكون لونها مائل للاحمرار.', 'probe');
  const h = (pred: string, a0: string, a1?: string) => a.some((x) => x.predicate === pred && x.args[0] === a0 && (a1 === undefined || x.args[1] === a1));
  assert.ok(h('تتجمع', 'البكتيريا') && h('تأخذ', 'البكتيريا', 'أشكالا_متعددة'));
  assert.ok(h('part_of', 'البكتيريا', 'أولى_أشكال_الحياة') && h('ظهرت', 'الحياة', 'سطح_الأرض'));
  assert.ok(h('contains', 'كل_الفيروسات', 'مورثات') && h('contains', 'مورثات', 'الدنا'));
  assert.ok(h('تعتمد', 'خطوات_عديدة', 'الكائنات'));
  assert.ok(h('تغطي', 'الطبقة_السطحية', 'سطح_الأرض'));
  assert.ok(h('part_of', 'عوامل_التجوية', 'التربة') && h('part_of', 'عوامل_التعرية', 'التربة'));
  assert.ok(h('is_a', 'التربة', 'مزيج_المكونات_العضوية'));
  assert.ok(h('يتشابه', 'لون_طبقات_التربة', 'بعض_المناطق'));
  assert.ok(a.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});
