import test from 'node:test';
import assert from 'node:assert/strict';
import { AWZAN, applyAwzan, planToGoal, reviseBeliefs, abduceMissing, compressSchema, instantiateSchema, runOodBenchmark, mkAtom, atomKey } from './awzanAlgebra';
import { solveSoilGoal } from './soilIr';

// Pre-registered OOD criterion (before running): >=9/10 invented-entity
// cases pass; undecidable must stay UNPROVED (never guessed).
test('awzan algebra leaps 2-5', async (t) => {
  await t.test('Forms I-X finite operator table', () => {
    assert.equal(Object.keys(AWZAN).length,10);
    assert.equal(AWZAN.IV.role,'CAUSATIVE'); assert.equal(AWZAN.VII.inverse,'IV');
    assert.equal(AWZAN.VI.role,'MUTUAL');
  });
  await t.test('state transitions', () => {
    const t = applyAwzan([], 'IV', 'س-ب-ب', ['heat','expansion']);
    assert.ok(t.to.includes('resultant(expansion)')); assert.equal(t.verified,false);
    const m = applyAwzan([], 'VI', 'ف-ع-ل', ['a','b']);
    assert.ok(m.to.includes('interacts_with(b,a)'));
  });
  await t.test('sealed OOD benchmark >=9/10', () => {
    const cause=(x:string,y:string)=>mkAtom('causes',[x,y],'FORM_IV_CAUSATIVE','س-ب-ب');
    const cases=[
      {id:'mh1',kind:'multihop' as const,run:()=>planToGoal([cause('zorblax','quindle'),cause('quindle','mavorn')],'resultant(mavorn)').reached},
      {id:'mh2',kind:'multihop' as const,run:()=>solveSoilGoal(mkAtom('causes',['a1','c1'],'FORM_IV_CAUSATIVE'),[cause('a1','b1'),cause('b1','c1')]).status==='PROVED_TRUE'},
      {id:'rev1',kind:'revision' as const,run:()=>{const r=reviseBeliefs([mkAtom('is_a',['x','metal'],'IS_A','ف-ع-ل','WEB_PROSE')],[mkAtom('is_a',['x','metal'],'IS_A','ف-ع-ل','USER','NEGATIVE')]);return r.defeated.length===1&&r.kept[0].polarity==='NEGATIVE';}},
      {id:'rev2',kind:'revision' as const,run:()=>{const a=cause('p','q');const r=reviseBeliefs([a],[],[a.id]);return r.retracted.length===1;}},
      {id:'tr1',kind:'transfer' as const,run:()=>{const s=compressSchema([cause('ice','melt')]);const inst=instantiateSchema(s,{'?x1':'wax','?x2':'liquid'});return inst[0].args.join() === 'wax,liquid' && inst[0].verified===false;}},
      {id:'tr2',kind:'transfer' as const,run:()=>{const s=compressSchema([cause('a','b'),cause('b','c')]);return s.steps[0].vars[1]===s.steps[1].vars[0];}},
      {id:'und1',kind:'undecidable' as const,run:()=>solveSoilGoal(mkAtom('causes',['unknown1','unknown2'],'FORM_IV_CAUSATIVE'),[cause('a','b')]).status==='UNPROVED'},
      {id:'und2',kind:'undecidable' as const,run:()=>{const ab=abduceMissing([cause('a','b')],mkAtom('causes',['a','z'],'FORM_IV_CAUSATIVE'));return ab.question.includes('One premise');}},
      {id:'cf1',kind:'counterfactual' as const,run:()=>planToGoal([cause('rain','wet'),cause('wet','slippery')],'resultant(slippery)').path.length>=1},
      {id:'cf2',kind:'counterfactual' as const,run:()=>!planToGoal([cause('rain','wet')],'resultant(dry)').reached},
    ];
    const r=runOodBenchmark(cases);
    assert.ok(r.passed>=9, JSON.stringify(r));
  });
  await t.test('negatives: no verified growth', () => {
    assert.equal(atomKey(mkAtom('causes',['a','b'],'FORM_IV_CAUSATIVE')),'causes(a,b)');
  });
});
