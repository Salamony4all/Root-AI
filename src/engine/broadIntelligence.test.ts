import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';

function createHarness() {
  let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const store = new VerifiedFactStore();
  let rules: HornRule[] = [...DEFAULT_HORN_RULES];
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      facts: store.getAll(),
      rules,
      corpus,
      proofCache,
      onCommitVerifiedRun: (run, provenance) => {
        const res = store.commit(run, provenance);
        return {
          committedFact: res.fact,
          updatedFacts: store.getAll(),
          contradiction: res.contradiction,
        };
      },
      onCorpusUpdated: (nextCorpus) => {
        corpus = nextCorpus;
      },
      onRuleCompiled: (rule) => {
        if (!rules.some((r) => r.id === rule.id)) {
          rules = [...rules, rule];
        }
      },
    });
    state = out.nextState;
    return out;
  };

  return {
    send,
    getState: () => state,
    getRules: () => rules,
  };
}

test('BI-01: 1-hop Barbara syllogism + Why proof explanation + derived CONTRADICTION_HALT (no mutation)', async () => {
  const h = createHarness();

  const r1 = await h.send('All metals conduct electricity');
  assert.equal(r1.assistantMessage.status, 'VERIFIED');
  assert.equal(h.getState().situationState?.universalRules?.length, 1);

  const r2 = await h.send('Copper is a metal');
  assert.equal(r2.assistantMessage.status, 'VERIFIED');

  const q1 = await h.send('Does copper conduct electricity?');
  assert.equal(q1.assistantMessage.status, 'DEDUCED');
  assert.match(q1.assistantMessage.text, /^Yes,?\s+copper\s+conducts\s+electricity/i);

  const qWhy = await h.send('Why does copper conduct electricity?');
  assert.equal(qWhy.assistantMessage.status, 'DEDUCED');
  assert.match(qWhy.assistantMessage.text, /copper/i);
  assert.match(qWhy.assistantMessage.text, /metal/i);

  const factsBeforeHalt = h.getState().situationState?.conceptualRelations?.length ?? 0;
  const halt = await h.send('Copper does not conduct electricity');
  assert.equal(halt.assistantMessage.status, 'HALTED');
  assert.match(halt.assistantMessage.text, /CONTRADICTION_HALT/i);
  assert.equal(
    h.getState().situationState?.conceptualRelations?.length ?? 0,
    factsBeforeHalt,
    'Contradictory assertion must not mutate live conceptual relations'
  );
});

test('BI-02: 2-hop Barbara syllogism + class Skolemization', async () => {
  const h = createHarness();

  assert.equal((await h.send('All humans are mortal')).assistantMessage.status, 'VERIFIED');
  assert.equal((await h.send('All philosophers are humans')).assistantMessage.status, 'VERIFIED');
  assert.equal((await h.send('Socrates is a philosopher')).assistantMessage.status, 'VERIFIED');

  const q1 = await h.send('Is Socrates mortal?');
  assert.equal(q1.assistantMessage.status, 'DEDUCED');
  assert.match(q1.assistantMessage.text, /^Yes,?\s+Socrates\s+is\s+mortal/i);

  const qClass = await h.send('Are philosophers mortal?');
  assert.equal(qClass.assistantMessage.status, 'DEDUCED');
  assert.match(qClass.assistantMessage.text, /^Yes/i);
});

test('BI-03: Celarent universal negation + derived contradiction halt + conflicting universal rule halt', async () => {
  const h = createHarness();

  assert.equal((await h.send('No reptiles fly')).assistantMessage.status, 'VERIFIED');
  assert.equal((await h.send('A snake is a reptile')).assistantMessage.status, 'VERIFIED');

  const q1 = await h.send('Does a snake fly?');
  assert.equal(q1.assistantMessage.status, 'DEDUCED');
  assert.match(q1.assistantMessage.text, /^No/i);

  const contraFact = await h.send('A snake flies');
  assert.equal(contraFact.assistantMessage.status, 'HALTED');
  assert.match(contraFact.assistantMessage.text, /CONTRADICTION_HALT/i);

  const contraRule = await h.send('All reptiles fly');
  assert.equal(contraRule.assistantMessage.status, 'HALTED');
  assert.match(contraRule.assistantMessage.text, /CONTRADICTION_HALT/i);
});

test('BI-04: Arabic syllogism + Arabic Why proof + Arabic 2-hop Barbara', async () => {
  const h = createHarness();

  const r1 = await h.send('كل المعادن توصل الكهرباء');
  assert.equal(r1.assistantMessage.status, 'VERIFIED');

  const r2 = await h.send('النحاس معدن');
  assert.equal(r2.assistantMessage.status, 'VERIFIED');

  const q1 = await h.send('هل النحاس يوصل الكهرباء؟');
  assert.equal(q1.assistantMessage.status, 'DEDUCED');
  assert.match(q1.assistantMessage.text, /نعم/);

  const qWhy = await h.send('لماذا النحاس يوصل الكهرباء؟');
  assert.equal(qWhy.assistantMessage.status, 'DEDUCED');
  assert.match(qWhy.assistantMessage.text, /لأن/);

  assert.equal((await h.send('كل البشر فانون')).assistantMessage.status, 'VERIFIED');
  assert.equal((await h.send('سقراط بشر')).assistantMessage.status, 'VERIFIED');

  const qSoc = await h.send('هل سقراط فان؟');
  assert.equal(qSoc.assistantMessage.status, 'DEDUCED');
  assert.match(qSoc.assistantMessage.text, /نعم/);
});

test('BI-05: Single-paragraph syllogism + non-mutating Hypothetical What-If + honest ungrounded refusal', async () => {
  const h = createHarness();

  const para = await h.send(
    'All metals conduct electricity. Copper is a metal. Does copper conduct electricity?'
  );
  assert.equal(para.assistantMessage.status, 'VERIFIED');
  assert.match(para.assistantMessage.text, /Yes,?\s+copper\s+conducts\s+electricity/i);

  const rCond = await h.send('If a circuit is open, current stops');
  assert.equal(rCond.assistantMessage.status, 'VERIFIED');

  const stepBefore = h.getState().situationState?.stepCounter ?? 0;
  const relCountBefore = h.getState().situationState?.conceptualRelations?.length ?? 0;

  const whatIf = await h.send('What happens if the circuit is open?');
  assert.equal(whatIf.assistantMessage.status, 'DEDUCED');
  assert.match(whatIf.assistantMessage.text, /current\s+stops/i);

  // Strict non-mutation check on live state after What-If sandbox simulation
  assert.equal(h.getState().situationState?.stepCounter ?? 0, stepBefore);
  assert.equal(h.getState().situationState?.conceptualRelations?.length ?? 0, relCountBefore);

  // Ungrounded hypothetical MUST halt honestly with INSUFFICIENT_EVIDENCE (zero guessing, zero web fetch)
  const ungrounded = await h.send('If I leave ice cream on a sunny sidewalk, what happens?');
  assert.equal(ungrounded.assistantMessage.status, 'HALTED');
  assert.match(ungrounded.assistantMessage.text, /No causal rule|INSUFFICIENT_EVIDENCE|cannot predict/i);
});

test('BI-06: Compound multi-step quantitative word problem (paragraph + multi-turn + totals + comparatives)', async () => {
  // Single paragraph form
  const hPara = createHarness();
  const paraOut = await hPara.send(
    'Sara has 12 apples. She gives 4 to Ali and buys 7 more. How many apples does Sara have?'
  );
  assert.equal(paraOut.assistantMessage.status, 'VERIFIED');
  assert.match(paraOut.assistantMessage.text, /15\s+apples/i);

  const qAli = await hPara.send('How many apples does Ali have?');
  assert.equal(qAli.assistantMessage.status, 'DEDUCED');
  assert.match(qAli.assistantMessage.text, /4\s+apples/i);

  const qTotal = await hPara.send('How many apples do they have altogether?');
  assert.equal(qTotal.assistantMessage.status, 'DEDUCED');
  assert.match(qTotal.assistantMessage.text, /19\s+apples/i);

  // Comparative arithmetic extensions
  const rComp1 = await hPara.send('Omar has 5 more apples than Sara');
  assert.equal(rComp1.assistantMessage.status, 'VERIFIED');
  const qOmar = await hPara.send('How many apples does Omar have?');
  assert.equal(qOmar.assistantMessage.status, 'DEDUCED');
  assert.match(qOmar.assistantMessage.text, /20\s+apples/i);

  const rComp2 = await hPara.send('Layla has twice as many apples as Ali');
  assert.equal(rComp2.assistantMessage.status, 'VERIFIED');
  const qLayla = await hPara.send('How many apples does Layla have?');
  assert.equal(qLayla.assistantMessage.status, 'DEDUCED');
  assert.match(qLayla.assistantMessage.text, /8\s+apples/i);

  // Multi-turn form
  const hMulti = createHarness();
  assert.equal((await hMulti.send('Sara has 12 apples')).assistantMessage.status, 'VERIFIED');
  assert.equal(
    (await hMulti.send('She gives 4 to Ali and buys 7 more')).assistantMessage.status,
    'VERIFIED'
  );
  const qSaraMulti = await hMulti.send('How many apples does Sara have now?');
  assert.equal(qSaraMulti.assistantMessage.status, 'DEDUCED');
  assert.match(qSaraMulti.assistantMessage.text, /15\s+apples/i);
});

test('BI-07: Arabic compound quantitative word problem + implicit subject + altogether total', async () => {
  const h = createHarness();

  const para = await h.send('لدى سارة 12 تفاحة. أعطت 4 لعلي واشترت 7. كم تفاحة لدى سارة؟');
  assert.equal(para.assistantMessage.status, 'VERIFIED');
  assert.match(para.assistantMessage.text, /15/);

  const qAli = await h.send('كم تفاحة لدى علي؟');
  assert.equal(qAli.assistantMessage.status, 'DEDUCED');
  assert.match(qAli.assistantMessage.text, /4/);

  const qTotal = await h.send('كم تفاحة معهما معاً؟');
  assert.equal(qTotal.assistantMessage.status, 'DEDUCED');
  assert.match(qTotal.assistantMessage.text, /19/);
});

test('BI-08: Modus Tollens & Camestres universal contraposition (EN & AR) + Why proof + contradiction halt', async () => {
  // Grounded conditional Modus Tollens
  const h = createHarness();
  assert.equal((await h.send('If a circuit is open, current stops')).assistantMessage.status, 'VERIFIED');
  assert.equal((await h.send('Current does not stop')).assistantMessage.status, 'VERIFIED');

  const qOpen = await h.send('Is the circuit open?');
  assert.equal(qOpen.assistantMessage.status, 'DEDUCED');
  assert.match(qOpen.assistantMessage.text, /^No/i);

  const qWhyNot = await h.send('Why is the circuit not open?');
  assert.equal(qWhyNot.assistantMessage.status, 'DEDUCED');
  assert.match(qWhyNot.assistantMessage.text, /current/i);

  // Trying to assert the refuted antecedent MUST trigger zero-mutation CONTRADICTION_HALT
  const statesBefore = Object.keys(h.getState().situationState?.states ?? {}).length;
  const contra = await h.send('The circuit is open');
  assert.equal(contra.assistantMessage.status, 'HALTED');
  assert.match(contra.assistantMessage.text, /CONTRADICTION_HALT/i);
  assert.equal(Object.keys(h.getState().situationState?.states ?? {}).length, statesBefore);

  // Universal contraposition (Camestres): All metals conduct electricity + Wood does not conduct electricity |- Wood is not a metal
  const hCam = createHarness();
  assert.equal((await hCam.send('All metals conduct electricity')).assistantMessage.status, 'VERIFIED');
  assert.equal((await hCam.send('Wood does not conduct electricity')).assistantMessage.status, 'VERIFIED');

  const qWood = await hCam.send('Is wood a metal?');
  assert.equal(qWood.assistantMessage.status, 'DEDUCED');
  assert.match(qWood.assistantMessage.text, /^No/i);

  // Arabic Modus Tollens parity
  const hAr = createHarness();
  assert.equal(
    (await hAr.send('إذا كانت الدائرة مفتوحة فإن التيار يتوقف')).assistantMessage.status,
    'VERIFIED'
  );
  assert.equal((await hAr.send('التيار لا يتوقف')).assistantMessage.status, 'VERIFIED');

  const qArOpen = await hAr.send('هل الدائرة مفتوحة؟');
  assert.equal(qArOpen.assistantMessage.status, 'DEDUCED');
  assert.match(qArOpen.assistantMessage.text, /لا/);
});

test('BI-09: Disjunctive Syllogism elimination (EN & AR) + AMBIGUOUS_TIE + all-refuted halt + Modus Ponens chaining', async () => {
  const h = createHarness();
  assert.equal(
    (await h.send('Either Ali is in the kitchen or Ali is in the garden')).assistantMessage.status,
    'VERIFIED'
  );

  // Before elimination: honest AMBIGUOUS_TIE (zero guessing)
  const qTie = await h.send('Where is Ali?');
  assert.equal(qTie.assistantMessage.status, 'HALTED');
  assert.match(qTie.assistantMessage.text, /kitchen/i);
  assert.match(qTie.assistantMessage.text, /garden/i);

  // Eliminate first branch -> deduce second branch
  assert.equal((await h.send('Ali is not in the kitchen')).assistantMessage.status, 'VERIFIED');

  const qWhere = await h.send('Where is Ali?');
  assert.equal(qWhere.assistantMessage.status, 'DEDUCED');
  assert.match(qWhere.assistantMessage.text, /garden/i);

  const qYes = await h.send('Is Ali in the garden?');
  assert.equal(qYes.assistantMessage.status, 'DEDUCED');
  assert.match(qYes.assistantMessage.text, /^Yes/i);

  // Eliminating the remaining branch MUST trigger zero-mutation CONTRADICTION_HALT
  const negBefore = h.getState().situationState?.negatedLocations?.['ali']?.length ?? 0;
  const contra = await h.send('Ali is not in the garden');
  assert.equal(contra.assistantMessage.status, 'HALTED');
  assert.match(contra.assistantMessage.text, /CONTRADICTION_HALT/i);
  assert.equal(h.getState().situationState?.negatedLocations?.['ali']?.length ?? 0, negBefore);

  // Arabic Disjunctive Syllogism parity
  const hAr = createHarness();
  assert.equal(
    (await hAr.send('إما علي في المطبخ أو علي في الحديقة')).assistantMessage.status,
    'VERIFIED'
  );
  assert.equal((await hAr.send('علي ليس في المطبخ')).assistantMessage.status, 'VERIFIED');
  const qArWhere = await hAr.send('أين علي؟');
  assert.equal(qArWhere.assistantMessage.status, 'DEDUCED');
  assert.match(qArWhere.assistantMessage.text, /الحديقة/);

  // Chained Disjunctive Syllogism + Modus Ponens
  const hChain = createHarness();
  assert.equal(
    (await hChain.send('Either the switch is open or the fuse is blown')).assistantMessage.status,
    'VERIFIED'
  );
  assert.equal(
    (await hChain.send('If the fuse is blown, power stops')).assistantMessage.status,
    'VERIFIED'
  );
  assert.equal((await hChain.send('The switch is not open')).assistantMessage.status, 'VERIFIED');
  const qPower = await hChain.send('Does power stop?');
  assert.equal(qPower.assistantMessage.status, 'DEDUCED');
  assert.match(qPower.assistantMessage.text, /^Yes/i);
});

test('BI-10: Multiplicative container & unit-rate algebra (EN & AR) + nested containers + transfers + conflict halt', async () => {
  const h = createHarness();
  const para = await h.send('Each box has 6 pens. Sara has 4 boxes. How many pens does Sara have?');
  assert.equal(para.assistantMessage.status, 'VERIFIED');
  assert.match(para.assistantMessage.text, /24\s+pens/i);

  // Dynamic container transfer propagates exact BigInt rates
  assert.equal((await h.send('Sara gives 1 box to Ali')).assistantMessage.status, 'VERIFIED');
  const qSara = await h.send('How many pens does Sara have?');
  assert.equal(qSara.assistantMessage.status, 'DEDUCED');
  assert.match(qSara.assistantMessage.text, /18\s+pens/i);

  const qAli = await h.send('How many pens does Ali have?');
  assert.equal(qAli.assistantMessage.status, 'DEDUCED');
  assert.match(qAli.assistantMessage.text, /6\s+pens/i);

  const qTotal = await h.send('How many pens do they have altogether?');
  assert.equal(qTotal.assistantMessage.status, 'DEDUCED');
  assert.match(qTotal.assistantMessage.text, /24\s+pens/i);

  // Conflicting unit rate MUST trigger zero-mutation CONTRADICTION_HALT
  const ratesBefore = h.getState().situationState?.unitRates?.length ?? 0;
  const conflict = await h.send('Each box has 8 pens');
  assert.equal(conflict.assistantMessage.status, 'HALTED');
  assert.match(conflict.assistantMessage.text, /CONTRADICTION[_ ]HALT/i);
  assert.equal(h.getState().situationState?.unitRates?.length ?? 0, ratesBefore);

  // 2-level nested containers: pallet -> box -> pen
  const hNest = createHarness();
  const nestOut = await hNest.send(
    'Each pallet has 10 boxes. Each box has 6 pens. Omar has 2 pallets. How many pens does Omar have?'
  );
  assert.equal(nestOut.assistantMessage.status, 'VERIFIED');
  assert.match(nestOut.assistantMessage.text, /120\s+pens/i);

  // Arabic Awzan plural unification: صناديق == صندوق, أقلام == قلماً
  const hAr = createHarness();
  const arOut = await hAr.send('في كل صندوق 6 أقلام. لدى سارة 4 صناديق. كم قلماً لدى سارة؟');
  assert.equal(arOut.assistantMessage.status, 'VERIFIED');
  assert.match(arOut.assistantMessage.text, /24/);
});

test('BI-11: Compound definition + relation queries & intrasentential pronoun resolution (EN & AR)', async () => {
  const h = createHarness();
  await h.send('Hi');

  const qCompound = await h.send('What is love and how it relates to human');
  assert.equal(qCompound.assistantMessage.status, 'VERIFIED');
  assert.match(qCompound.assistantMessage.text, /love/i);
  assert.match(qCompound.assistantMessage.text, /human/i);
  assert.match(qCompound.assistantMessage.arabicText ?? '', /ح-ب-ب/);
  assert.match(qCompound.assistantMessage.arabicText ?? '', /أ-ن-س/);
  assert.doesNotMatch(qCompound.assistantMessage.arabicText ?? '', /ٌُ/);

  const qFollow = await h.send('Why is it important?');
  assert.match(qFollow.assistantMessage.text, /love/i);

  const hAr = createHarness();
  const qArCompound = await hAr.send('ما هو الحب وكيف يرتبط بالإنسان؟');
  assert.equal(qArCompound.assistantMessage.status, 'VERIFIED');
  assert.match(qArCompound.assistantMessage.arabicText ?? '', /ح-ب-ب/);
  assert.match(qArCompound.assistantMessage.arabicText ?? '', /أ-ن-س/);
  assert.doesNotMatch(qArCompound.assistantMessage.arabicText ?? '', /الْبالإنسان/);
});


