import type { SoilAtom, ProvenanceTier } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
const STOP=new Set(['the','a','an','is','are','was','were','be','been','about','approximately','it','its','this','that','of','on','in','to','than','because','due']);
export function normalizeSoilKey(s:string):string{return s.toLowerCase().replace(/[^a-z0-9\u0621-\u064a]+/g,'_').replace(/^_+|_+$/g,'').split('_').filter(w=>w&&!STOP.has(w)).join('_');}
export function soilRootOf(term:string):string{const ar=term.match(/[\u0621-\u064a]+/)?.[0];if(ar){const r=extractRootFromBareStem(ar,DEFAULT_LEXICON);if(r&&!r.includes('NON'))return r;}const skel=normalizeSoilKey(term).replace(/_/g,'').replace(/[aeiou]/g,'');return skel.slice(0,3).split('').join('-')||normalizeSoilKey(term);}
/**
 * Compositional clause parser (whole-document absorption).
 * Finite closed-class grammar (auxiliaries, negation, conditionals,
 * pronouns, prepositions) + open-class morphology (-s/-ed/-ing,
 * Arabic pattern extraction). No English verb lists: the verb slot is
 * found by position/morphology, its stem becomes the predicate/root.
 * Atoms are unverified growth with provenance, never VERIFIED.
 */
let seq = 0;
const mk = (p: Omit<SoilAtom,'id'|'verified'>): SoilAtom => ({...p,id:`CLAUSE-${++seq}`,verified:false});
const AUX = new Set(['is','are','was','were','be','been','being','has','have','had','does','do','did','will','would','can','could']);
const NEG = new Set(['not','never','no',"n't",'doesn','isn','aren','wasn']);
const PREP = new Set(['on','in','at','to','from','into','around','by','with','of','for','over','under','through']);
const PRON = new Set(['it','its','this','that','they','them','he','she','his','her','their']);
const stem = (w:string)=>w.toLowerCase().replace(/ies$/,'y').replace(/(ing|ed|es|s)$/,'').replace(/(.)\1$/,'$1');
const clean = (s:string)=>normalizeSoilKey(s.replace(/^(the|a|an)\s+/i,''));

export function parseDocumentClaims(text:string, source:string, tier:ProvenanceTier='WEB_PROSE'): SoilAtom[] {
  const out:SoilAtom[]=[]; let lastSubject='';
  const sentences=text.replace(/\s+/g,' ').split(/(?<=[.!?؟])\s+/).filter(Boolean);
  for(const sentence of sentences){
    // multi-clause: split coordination/subordination, keep marker
    const clauses=sentence.split(/\s*;\s*|,\s+(?=(?:and|but|while|whereas)\s)|\s+(?=because\s)|\s*,\s*(?=which\s)/i);
    for(let clause of clauses){
      clause=clause.replace(/[.!?؟]+$/,'').trim().replace(/^(and|but|while|whereas)\s+/i,'');
      if(!clause) continue;
      const prov={tier,source,claim:sentence};
      // Arabic conditional إذا ... فإن/فـ
      let m=clause.match(/^إذا\s+(.+?)[،,]?\s*ف(?:إن\s*)?(.+)$/);
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[clean(m[1]),clean(m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      // Arabic negation + generic clause: لا/لم/ليس + rest
      m=clause.match(/^(لا|لم|لن|ليس|ليست)\s+(.+)$/);
      const arNeg=!!m; const arBody=m?m[2]:clause;
      if(/[\u0621-\u064a]/.test(clause)){
        const toks=arBody.split(/\s+/).filter(Boolean);
        // numeric attribute Arabic: X Y رقم وحدة
        const num=toks.findIndex(t=>/^-?\d+(\.\d+)?$/.test(t));
        if(num>=2){ out.push(mk({root:soilRootOf(toks[0]),wazn:'ATTR_VALUE',predicate:clean(toks.slice(0,num-1).join(' ')),args:[clean(toks[num-1])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:clean(toks.slice(0,num-1).join(' ')),value:Number(toks[num]),unit:toks[num+1]??''}})); continue; }
        if(toks.length>=3){
          // VSO/SVO compositional: first token operator if verb-like pattern root extractable, else subject
          const [a,b,...rest]=toks;
          out.push(mk({root:soilRootOf(a),wazn:arNeg?'FORM_VII_RESULTANT':'FORM_I_ACTION',predicate:clean(a),args:[clean(b),...(rest.length?[clean(rest.join(' '))]:[])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));
          lastSubject=b; continue;
        }
        continue;
      }
      // English conditional
      m=clause.match(/^(?:if|when)\s+(.+?),\s*(?:then\s+)?(.+)$/i);
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[clean(m[1]),clean(m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      const words=clause.split(/\s+/);
      const lower=words.map(w=>w.toLowerCase().replace(/[^a-z']/g,''));
      const neg=lower.some(w=>NEG.has(w)||w.endsWith("n't"));
      const resolve=(s:string)=>{const k=clean(s); return PRON.has(s.trim().toLowerCase())&&lastSubject?clean(lastSubject):k;};
      // numeric attribute anywhere: "<attr> of <ent> is <num> <unit>" or "<ent> <attr> <num>"
      m=clause.match(/(?:the\s+)?([a-z][a-z ]*?)\s+of\s+([a-z][a-z ]*?)\s+(?:is|was|equals?)\s+(?:about\s+|approximately\s+)?(-?\d+(?:\.\d+)?)\s*([a-z0-9/%^]*)/i);
      if(m){ out.push(mk({root:soilRootOf(m[1]),wazn:'ATTR_VALUE',predicate:clean(m[1]),args:[resolve(m[2])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:clean(m[1]),value:Number(m[3]),unit:m[4]}})); lastSubject=m[2]; continue; }
      // passive: subject AUX (not) participle(-ed/-en) by agent -> agent verb subject (Form VII resultant on patient)
      m=clause.match(/^(.+?)\s+(?:is|are|was|were|be|been)\s+(?:not\s+)?([a-z]+(?:ed|en))\s+by\s+(.+)$/i);
      if(m){ const v=stem(m[2]); out.push(mk({root:soilRootOf(v),wazn:'FORM_VII_RESULTANT',predicate:v,args:[resolve(m[3]),resolve(m[1])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov})); lastSubject=m[1]; continue; }
      // copula IS_A / property, with negation + coreference
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:(a|an|the)\s+)?(.+)$/i);
      if(m && !/^(less|more)\b/i.test(m[4])){
        const subj=resolve(m[1]); lastSubject=PRON.has(m[1].trim().toLowerCase())?lastSubject:m[1];
        out.push(mk({root:soilRootOf(m[4]),wazn:m[3]?'IS_A':'PROPERTY',predicate:m[3]?'is_a':clean(m[4]),args:m[3]?[subj,clean(m[4])]:[subj],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov})); continue;
      }
      // generic clause by morphology: find first verb-slot token (-s/-ed/-ing or after aux/neg), subject before, object/prep-phrase after
      let vi=-1;
      for(let i=1;i<lower.length;i++){
        if(AUX.has(lower[i])||NEG.has(lower[i])) continue;
        if(/(s|ed|ing)$/.test(lower[i]) && lower[i].length>3 && !PREP.has(lower[i])){vi=i;break;}
      }
      if(vi>0){
        const subjRaw=words.slice(0,vi).filter(w=>!AUX.has(w.toLowerCase())&&!NEG.has(w.toLowerCase())).join(' ');
        let rest=words.slice(vi+1).join(' ');
        const prep=rest.match(new RegExp(`^(?:${[...PREP].join('|')})\\s+(.+)$`,'i'));
        if(prep) rest=prep[1];
        const v=stem(lower[vi]);
        const subj=resolve(subjRaw); if(!PRON.has(subjRaw.trim().toLowerCase())) lastSubject=subjRaw;
        const op = v==='contain' ? {p:'contains',w:'IS_A' as const} : ['prevent','increase','decrease'].includes(v) ? {p:`${v}s`,w:'FORM_IV_CAUSATIVE' as const} : v==='depend' ? {p:'depends_on',w:'FORM_I_ACTION' as const} : {p:v,w:'FORM_I_ACTION' as const};
        out.push(mk({root:soilRootOf(v),wazn:op.w,predicate:op.p,args:[subj,...(rest?[resolve(rest)]:[])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov}));
      }
    }
  }
  return out.filter(a=>a.args.every(Boolean));
}
