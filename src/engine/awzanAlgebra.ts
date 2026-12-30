import { resolveSoilAtoms, TIER_RANK, type SoilAtom, type ProvenanceTier } from './soilIr';

/**
 * Leaps #2-#5: Awzan as universal causal/state algebra, defeasible
 * revision load-bearing, active abduction, schema compression.
 * Finite operators; knowledge atoms carry provenance, verified:false.
 * Nothing here forges VERIFIED — conclusions are growth for Mohamed.
 */
export type VerbForm = 'I'|'II'|'III'|'IV'|'V'|'VI'|'VII'|'VIII'|'IX'|'X';
export interface AwzanOperator {
  form: VerbForm; pattern: string;
  role: 'ACTION'|'INTENSIVE'|'RECIPROCAL_ATTEMPT'|'CAUSATIVE'|'REFLEXIVE_RESULT'|'MUTUAL'|'RESULTANT'|'MIDDLE'|'STATE_QUALITY'|'REQUEST_BECOME';
  arity: 1|2; pre: string; effect: string; inverse?: VerbForm;
}
/** The finite operator table: morphology itself is the calculus. */
export const AWZAN: Record<VerbForm, AwzanOperator> = {
  I:{form:'I',pattern:'فَعَلَ',role:'ACTION',arity:2,pre:'agent capable',effect:'event occurs'},
  II:{form:'II',pattern:'فَعَّلَ',role:'INTENSIVE',arity:2,pre:'base action',effect:'intensified/repeated effect',inverse:'V'},
  III:{form:'III',pattern:'فَاعَلَ',role:'RECIPROCAL_ATTEMPT',arity:2,pre:'counterpart present',effect:'directed attempt toward counterpart',inverse:'VI'},
  IV:{form:'IV',pattern:'أَفْعَلَ',role:'CAUSATIVE',arity:2,pre:'precondition holds',effect:'effect state brought about',inverse:'VII'},
  V:{form:'V',pattern:'تَفَعَّلَ',role:'REFLEXIVE_RESULT',arity:1,pre:'Form II applied',effect:'subject bears result',inverse:'II'},
  VI:{form:'VI',pattern:'تَفَاعَلَ',role:'MUTUAL',arity:2,pre:'both parties present',effect:'symmetric interaction',inverse:'III'},
  VII:{form:'VII',pattern:'اِنْفَعَلَ',role:'RESULTANT',arity:1,pre:'causative applied',effect:'resultant state holds',inverse:'IV'},
  VIII:{form:'VIII',pattern:'اِفْتَعَلَ',role:'MIDDLE',arity:1,pre:'subject engaged',effect:'subject-affected event'},
  IX:{form:'IX',pattern:'اِفْعَلَّ',role:'STATE_QUALITY',arity:1,pre:'quality latent',effect:'quality state manifest'},
  X:{form:'X',pattern:'اِسْتَفْعَلَ',role:'REQUEST_BECOME',arity:2,pre:'goal desired',effect:'request/seeking or becoming'},
};
export function formOfWazn(wazn: string): VerbForm|null {
  const m = wazn.match(/FORM_(X|IX|VIII|VII|VI|V|IV|III|II|I)_/); return (m?.[1] as VerbForm) ?? null;
}

/** State = set of atom keys predicate(args). Operators transition it. */
export const atomKey = (a: Pick<SoilAtom,'predicate'|'args'|'polarity'>) =>
  `${a.polarity==='NEGATIVE'?'¬':''}${a.predicate}(${a.args.join(',')})`;

export interface Transition { form: VerbForm; root: string; from: string[]; to: string[]; explanation: string; verified:false }
/** Apply an awzan operator: IV adds effect, VII adds resultant of its
 *  causative, VI symmetrizes, V/VIII/IX add subject state, X adds goal. */
export function applyAwzan(state: readonly string[], form: VerbForm, root: string, args: string[]): Transition {
  const op = AWZAN[form]; const to = new Set(state);
  const [x, y] = args;
  if (form==='VI' && y) { to.add(`interacts_with(${x},${y})`); to.add(`interacts_with(${y},${x})`); }
  else if (form==='IV' && y) { to.add(`causes(${x},${y})`); to.add(`resultant(${y})`); }
  else if (form==='VII') to.add(`resultant(${x})`);
  else if (form==='X' && y) to.add(`seeks(${x},${y})`);
  else if (y) to.add(`${op.role.toLowerCase()}(${x},${y})`);
  else to.add(`${op.role.toLowerCase()}(${x})`);
  return { form, root, from:[...state], to:[...to], verified:false,
    explanation:`${op.pattern} ${root} [${op.role}]: ${op.pre} -> ${op.effect}` };
}

/** Counterfactual / planning: BFS over causative+mutual atoms to goal.
 *  Returns shortest operator path or null with missing links (abduction). */
export function planToGoal(atoms: readonly SoilAtom[], goalKey: string, maxDepth=6):
  { path: Transition[]; reached: boolean; missing: string[]; verified:false } {
  const { kept } = resolveSoilAtoms(atoms);
  const start = kept.filter(a=>a.polarity==='POSITIVE').map(atomKey);
  if (start.includes(goalKey)) return { path:[], reached:true, missing:[], verified:false };
  // edges from causative/mutual/action atoms
  type Node={state:string[];path:Transition[]};
  let frontier: Node[]=[{state:start,path:[]}]; const seen=new Set([start.sort().join('|')]);
  for(let d=0;d<maxDepth;d++){
    const next:Node[]=[];
    for(const node of frontier){
      for(const a of kept){
        const form=formOfWazn(a.wazn) ?? (a.predicate==='causes'?'IV':a.predicate==='interacts_with'?'VI':null);
        if(!form) continue;
        const t=applyAwzan(node.state,form,a.root,a.args);
        const key=[...t.to].sort().join('|');
        if(seen.has(key)) continue; seen.add(key);
        const cand={state:t.to,path:[...node.path,t]};
        if(t.to.includes(goalKey)) return {path:cand.path,reached:true,missing:[],verified:false};
        next.push(cand);
      }
    }
    frontier=next; if(!frontier.length) break;
  }
  const goalPred=goalKey.replace(/\(.*$/,'');
  const missing=[`No operator chain reaches ${goalKey}; missing a ${goalPred} premise (causative Form IV link into its arguments)`];
  return {path:[],reached:false,missing,verified:false};
}

/** #3 Defeasible revision: add/retract atoms, report exactly what
 *  changed and what was defeated, by precedence tier. */
export interface RevisionReport { kept:SoilAtom[]; defeated:SoilAtom[]; added:string[]; retracted:string[]; changed:string[]; verified:false }
export function reviseBeliefs(prior: readonly SoilAtom[], incoming: readonly SoilAtom[], retractIds: readonly string[]=[]): RevisionReport {
  const before=new Map(prior.map(a=>[atomKey(a),a]));
  const base=prior.filter(a=>!retractIds.includes(a.id));
  const {kept,defeated}=resolveSoilAtoms([...base,...incoming]);
  const after=new Map(kept.map(a=>[atomKey(a),a]));
  const added=[...after.keys()].filter(k=>!before.has(k));
  const retracted=[...before.keys()].filter(k=>!after.has(k));
  const changed=defeated.map(a=>`${atomKey(a)} defeated (${a.provenance.tier} ${a.provenance.source}) by higher/equal precedence`);
  return {kept,defeated,added,retracted,changed,verified:false};
}
export const precedenceNote=(t:ProvenanceTier)=>`${t} rank ${TIER_RANK[t]} (USER>AXIOM>STRUCTURED>WEB_PROSE)`;

/** #4 Active abduction: minimal missing premise for a goal. */
export function abduceMissing(atoms: readonly SoilAtom[], goal: SoilAtom):
  { missingPremise:string; lookupQuery:string; question:string; verified:false } {
  const plan=planToGoal(atoms,atomKey(goal));
  const missing=plan.missing[0] ?? `Missing premise ${atomKey(goal)}`;
  const lookup=`${goal.args.join(' ')} ${goal.predicate}`.replace(/_/g,' ');
  return {missingPremise:missing,lookupQuery:lookup,verified:false,
    question:`One premise closes this: does ${goal.args[0]} ${goal.predicate.replace(/_/g,' ')}${goal.args[1]?` ${goal.args[1]}`:''}? Assert it, or I fetch soil for "${lookup}".`};
}

/** #5 Schema compression: strip surface nouns -> invariant
 *  root+wazn schema with variables; transfer by re-binding. */
export interface Schema { id:string; steps:{root:string;wazn:string;predicate:string;vars:string[]}[]; verified:false }
export function compressSchema(atoms: readonly SoilAtom[]): Schema {
  const vars=new Map<string,string>(); const v=(a:string)=>{ if(!vars.has(a)) vars.set(a,`?x${vars.size+1}`); return vars.get(a)!; };
  const steps=atoms.map(a=>({root:a.root,wazn:a.wazn,predicate:a.predicate,vars:a.args.map(v)}));
  const id='SCHEMA-'+steps.map(s=>`${s.root}/${s.wazn}/${s.predicate}`).join('>');
  return {id,steps,verified:false};
}
export function instantiateSchema(schema: Schema, bindings: Record<string,string>, source='schema-transfer'): SoilAtom[] {
  return schema.steps.map((s,i)=>({ id:`${schema.id}-${i}`, root:s.root,
    wazn:s.wazn as SoilAtom['wazn'], predicate:s.predicate,
    args:s.vars.map(v=>bindings[v]??v), polarity:'POSITIVE' as const,
    provenance:{tier:'STRUCTURED' as const,source,claim:`instantiated ${schema.id}`}, verified:false as const }));
}

/** Sealed OOD benchmark: invented entities, multi-hop, revision,
 *  transfer, undecidable trap. Criteria registered in test file. */
export interface OodCase { id:string; kind:'multihop'|'revision'|'transfer'|'undecidable'|'counterfactual'; run:()=>boolean }
export function runOodBenchmark(cases: readonly OodCase[]): {passed:number;total:number;results:{id:string;kind:string;pass:boolean}[];verified:false} {
  const results=cases.map(c=>{ let pass=false; try{pass=c.run();}catch{pass=false;} return {id:c.id,kind:c.kind,pass}; });
  return {passed:results.filter(r=>r.pass).length,total:results.length,results,verified:false};
}
export function mkAtom(predicate:string,args:string[],wazn:SoilAtom['wazn'],root='ف-ع-ل',tier:ProvenanceTier='STRUCTURED',polarity:SoilAtom['polarity']='POSITIVE'):SoilAtom{
  return {id:`${predicate}-${args.join('-')}-${tier}-${polarity}`,root,wazn,predicate,args,polarity,
    provenance:{tier,source:'ood-benchmark',claim:`${predicate}(${args.join(',')})`},verified:false};
}
