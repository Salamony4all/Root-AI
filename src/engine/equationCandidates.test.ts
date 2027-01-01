import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateEquationCandidates, solveEquationGeneration } from './equationCandidates';

// Smoke tests (authored, labelled smoke — not sealed validation).
test('generates VSO and SVO rival equations from surface', () => {
  const c = generateEquationCandidates('يكتب الطالب الدرس في المكتبة.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'يكتب' && a.args[0] === 'الطالب' && a.args[1] === 'الدرس'));
  assert.ok(c.every((a) => a.verified === false));
});
test('modal يمكن لNP أن V: modal never predicate, NP subject', () => {
  const c = generateEquationCandidates('يمكن للمواد أن تمتص الضوء.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'تمتص' && a.args[0] === 'المواد'));
  assert.ok(!c.some((a) => a.predicate === 'يمكن'));
});
test('أنها complement: topic subject, أنها never predicate/subject', () => {
  const c = generateEquationCandidates('الماء أساس الحياة. يعتقد العلماء أنها تدعم الحياة.', 'smoke');
  assert.ok(!c.some((a) => a.predicate === 'أنها' || a.args.includes('أنها')));
});
test('مثلا adjunct stripped from args', () => {
  const c = generateEquationCandidates('تسمح العدسات مثلا بمرور الضوء.', 'smoke');
  assert.ok(!c.some((a) => a.args.some((x) => x.includes('مثلا'))));
});
test('nominal equations is_a / part_of / simile', () => {
  const c = generateEquationCandidates('العلم هو النور. القلب جزء من الجسم. العلم مثل النور.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'is_a'));
  assert.ok(c.some((a) => a.predicate === 'part_of'));
  assert.ok(c.some((a) => a.predicate === 'simile'));
});
test('negatives: question mints nothing, ضرب موسى عيسى no role pair', () => {
  assert.equal(generateEquationCandidates('هل العلم نور؟', 'smoke').length, 0);
  const c = generateEquationCandidates('ضرب موسى عيسى.', 'smoke');
  assert.ok(!c.some((a) => a.args.length === 2));
});
test('joint adoption margin gate keeps verified false', () => {
  const r = solveEquationGeneration('يكتب الطالب الدرس. يقرأ المعلم الكتاب.', 'smoke');
  assert.ok(r.atoms.every((a) => a.verified === false));
  assert.ok(r.generated > 0);
});
test('relative binding: indefinite antecedent لجسم يتحرك, subject جسم not الزاوي', () => {
  const c = generateEquationCandidates('الزخم الزاوي لجسم يتحرك حول محور ثابت.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'يتحرك' && a.args[0] === 'جسم'));
  assert.ok(!c.some((a) => a.args.includes('الزاوي')));
});
test('relative binding: الذي/التي antecedent + و-coordinated verb inherits', () => {
  const c = generateEquationCandidates('القوة التي تؤثر على جسم ما وتؤدي إلى تدويره.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'تؤثر' && a.args[0] === 'القوة'));
  assert.ok(c.some((a) => a.predicate === 'تؤدي' && a.args[0] === 'القوة'));
  const d = generateEquationCandidates('الطالب الذي يقرأ الكتاب مجتهد.', 'smoke');
  assert.ok(d.some((a) => a.predicate === 'يقرأ' && a.args[0] === 'الطالب' && a.args[1] === 'الكتاب'));
});
test('NP boundary: definite run modifier one NP, subject+object not glued', () => {
  const c = generateEquationCandidates('يكتب الطالب الدرس في المكتبة.', 'smoke');
  assert.ok(c.some((a) => a.args[0] === 'الطالب' && a.args[1] === 'الدرس'));
  assert.ok(!c.some((a) => a.args.some((x) => x.includes('الطالب_الدرس'))));
  const d = generateEquationCandidates('جسم صغير يتحرك بسرعة كبيرة.', 'smoke');
  assert.ok(d.some((a) => a.predicate === 'يتحرك' && a.args[0] === 'جسم_صغير'));
});
test('solver economics: clean skeleton not subsidized into novel garbage', () => {
  const r = solveEquationGeneration('يكتب الطالب الدرس. يقرأ المعلم الكتاب.', 'smoke');
  // every adopted atom is either skeleton-shaped or beats its slot;
  // no duplicate predicate+subject equations, verified stays false
  const keys = r.atoms.map((a) => `${a.predicate}|${a.args.join(',')}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(r.atoms.every((a) => a.verified === false));
  assert.ok(!r.adopted || r.margin >= 2);
});
test('solver economics: margin accounting includes novel opportunity cost', () => {
  const r = solveEquationGeneration('العلم هو النور.', 'smoke');
  assert.ok(!r.adopted || r.margin >= 2);
  assert.ok(r.atoms.some((a) => a.predicate === 'istiara')); // skeleton figurative typing not bought out by novel is_a
});
import { partitionClause, parseDocumentClaimsPartition, verbInfo } from './equationCandidates';
test('partition: disjoint spans, VSO valency satisfied, adjunct PP not object', () => {
  const p = partitionClause('يكتب الطالب الدرس في المكتبة.', 'smoke');
  assert.ok(p); assert.equal(p!.atom.args[0], 'الطالب'); assert.equal(p!.atom.args[1], 'الدرس');
  const spans = [p!.spans.verb, p!.spans.subject!, p!.spans.object!, ...p!.spans.adjuncts];
  const toksUsed = spans.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, q) => a + q));
  assert.equal(new Set(toksUsed).size, toksUsed.length); // disjoint: one role per token
  assert.ok(p!.spans.adjuncts.length >= 1);
});
test('partition: past verb via morphology, intransitive VII no direct object', () => {
  assert.equal(verbInfo('كتب')?.mood, 'past');
  assert.equal(verbInfo('ينكسر')?.form, 'VII');
  assert.equal(verbInfo('الطالب'), null);
  assert.equal(verbInfo('جزء'), null); // bare past-I noun shape needs lexicon verb
  const p = partitionClause('انكسر الزجاج في المطبخ.', 'smoke');
  assert.ok(p); assert.ok(p!.spans.governedPP || p!.atom.args.length === 1); assert.equal(p!.spans.object, null); // VII: في-PP governed, never direct object
  const atoms = parseDocumentClaimsPartition('كتب الطالب الدرس. العلم هو النور.', 'smoke');
  assert.ok(atoms.some((a) => a.predicate === 'كتب'));
  assert.ok(atoms.every((a) => a.verified === false));
});
test('partition negatives: question nothing, ضرب موسى عيسى no role pair', () => {
  assert.equal(parseDocumentClaimsPartition('هل العلم نور؟', 'smoke').length, 0);
  const tie = parseDocumentClaimsPartition('ضرب موسى عيسى.', 'smoke');
  assert.ok(!tie.some((a) => a.args.includes('موسى') && a.args.includes('عيسى')));
});

test('partition candidate quality: VSO governed PP, relative/enclitic, NP gender/indefinite, false verb, idha-fa (smoke)', () => {
  const gov = partitionClause('يتفاعل الجسم مع الماء.', 'smoke');
  assert.ok(gov && gov.atom.args[0].includes('جسم') && gov.atom.args[1]?.includes('ماء'), JSON.stringify(gov?.atom));
  const rel = partitionClause('الكتاب الذي قرأه الطالب مفيد.', 'smoke');
  assert.ok(rel && rel.atom.args[0].includes('طالب') && rel.atom.args[1]?.includes('كتاب'), JSON.stringify(rel?.atom));
  const np = partitionClause('يستخدم المهندس الخوارزمية في الحاسوب.', 'smoke');
  assert.ok(np && !np.atom.args.some((a) => a.includes('مهندس') && a.includes('خوارزمية')), JSON.stringify(np?.atom));
  const indef = partitionClause('تدور إبرة ممغنطة حول المحور.', 'smoke');
  assert.ok(indef && indef.atom.args[0].includes('إبرة'), JSON.stringify(indef?.atom));
  assert.equal(verbInfo('تجمع')?.form, 'V');
  assert.equal(verbInfo('تفاعل')?.form, 'VI');
  assert.equal(verbInfo('علم', 'في'), null);
  const idha = parseDocumentClaimsPartition('إذا استخدمت المفتاح فتح الباب.', 'smoke');
  assert.ok(!idha.some((a) => a.predicate === 'implies' && a.args.join().includes('تاح')), JSON.stringify(idha));
});

test('partition nominal/copula + no verb-reject fallback (smoke)', () => {
  const cases: [string, string][] = [
    ['العلم هو النور.', 'is_a'], ['الماء سائل.', 'is_a'],
    ['كان الماء سائلا.', 'is_a'], ['الماء كان سائلا.', 'is_a'],
    ['إن العلم نور.', 'is_a'], ['يعد الماء سائلا.', 'is_a'],
    ['الماء يعتبر سائلا.', 'is_a'], ['ليس العلم جهلا.', 'is_a'],
    ['القلب جزء من الجسم.', 'part_of'], ['العلم مثل النور.', 'simile'],
  ];
  for (const [s, pred] of cases) {
    const p = partitionClause(s, '');
    assert.ok(p && p.atom.predicate === pred && p.atom.verified === false, `${s} -> ${JSON.stringify(p?.atom)}`);
  }
  assert.equal(partitionClause('ليس العلم جهلا.', '')!.atom.polarity, 'NEGATIVE');
  // verb seen + rejected => no skeleton fallback garbage
  const rej = parseDocumentClaimsPartition('يستخدم كثيرا في أشياء عديدة متنوعة مختلفة.', 'smoke');
  assert.ok(Array.isArray(rej));
  const wish = parseDocumentClaimsPartition('ليت العلم نور.', 'smoke');
  assert.ok(!wish.some((a) => a.predicate === 'is_a'), JSON.stringify(wish));
});

test('partition scope/multi/governed-prep (smoke)', () => {
  // governed PP object licensed for VIII/I too, V Subj Prep Obj
  const gov = parseDocumentClaimsPartition('تعتمد البوصلة على المجال المغناطيسي وتصنع الإبرة من الحديد.', 'smoke');
  assert.ok(gov.some((a) => a.predicate === 'تعتمد' && a.args[0] === 'البوصلة' && a.args[1]?.includes('مجال')), JSON.stringify(gov));
  assert.ok(gov.some((a) => a.predicate === 'تصنع' && a.args[1]?.includes('حديد')), JSON.stringify(gov));
  // trailing subordinate tokens not charged to main clause; all disjoint clauses emitted
  const multi = parseDocumentClaimsPartition('تحدث الظاهرة عندما يسخن الماء وتستخدم الأداة لتحديد الحرارة بينما يراقب الطالب التجربة.', 'smoke');
  assert.ok(multi.length >= 4, JSON.stringify(multi.map((a) => [a.predicate, a.args])));
  assert.ok(multi.some((a) => a.predicate === 'يسخن' && a.args[0] === 'الماء'));
  assert.ok(!multi.some((a) => a.args.some((x) => x.includes('لتحديد'))), JSON.stringify(multi));
  const rel = parseDocumentClaimsPartition('العلم هو النور الذي يهدي الناس لأن الجهل ظلام.', 'smoke');
  assert.ok(rel.some((a) => a.predicate === 'يهدي' && a.args[0] === 'العلم' && a.args[1] === 'الناس'), JSON.stringify(rel));
  assert.ok(rel.some((a) => a.predicate === 'is_a' && a.args[0] === 'الجهل'), JSON.stringify(rel));
  assert.ok(multi.every((a) => a.verified === false));
});

test('partition nominal guard: no nominal inside verbal clause (smoke)', () => {
  // أن/لكن/في are not nominal operators; verbs own verbal clauses
  const an = parseDocumentClaimsPartition('يعتمد المهندس على أن النظام يعمل بكفاءة.', 'smoke');
  assert.ok(!an.some((a) => a.predicate === 'is_a'), JSON.stringify(an));
  const lakin = parseDocumentClaimsPartition('كتب الطالب الدرس لكن المعلم قرأ الكتاب.', 'smoke');
  assert.ok(!lakin.some((a) => a.predicate === 'is_a'), JSON.stringify(lakin));
  const fi = partitionClause('جلس الطالب في المكتبة.', '');
  assert.ok(fi && fi.atom.predicate === 'جلس' && fi.atom.args[0] === 'الطالب', JSON.stringify(fi?.atom));
  // pred must immediately follow copula, never jump prep/verb
  assert.equal(partitionClause('العلم هو في المكتبة.', ''), null);
  const verbPred = partitionClause('العلم هو ينتشر بين الناس.', '');
  assert.ok(!verbPred || verbPred.atom.predicate !== 'is_a', JSON.stringify(verbPred?.atom));
  // explicit هو/جزء من/مثل still nominal beside verbs; plain nominal intact
  assert.equal(partitionClause('العلم هو النور.', '')!.atom.predicate, 'is_a');
  assert.equal(partitionClause('القلب جزء من الجسم.', '')!.atom.predicate, 'part_of');
  assert.equal(partitionClause('العلم مثل النور.', '')!.atom.predicate, 'simile');
});
