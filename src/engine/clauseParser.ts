import type { SoilAtom, ProvenanceTier } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
const STOP=new Set(['the','a','an','is','are','was','were','be','been','about','approximately','it','its','this','that','of','on','in','to','than','because','due']);
export function normalizeSoilKey(s:string):string{return s.toLowerCase().replace(/[\u064b-\u0652\u0640]/g,'').replace(/[^a-z0-9\u0621-\u064a]+/g,'_').replace(/^_+|_+$/g,'').split('_').filter(w=>w&&!STOP.has(w)).join('_');}
export function soilRootOf(term:string):string{const ar=term.match(/[\u0621-\u064a]+/)?.[0];if(ar){const r=extractRootFromBareStem(ar,DEFAULT_LEXICON);if(r&&!r.includes('NON'))return r;}const skel=normalizeSoilKey(term).replace(/_/g,'').replace(/[aeiou]/g,'');return skel.slice(0,3).split('').join('-')||normalizeSoilKey(term);}
/**
 * Compositional clause parser (whole-document absorption).
 * Finite closed-class grammar (auxiliaries, negation, conditionals,
 * pronouns, prepositions) + open-class morphology (-s/-ed/-ing,
 * Arabic pattern extraction). No English verb lists: the verb slot is
 * found by position/morphology/agreement, its stem becomes predicate.
 * Messy-document hygiene is structural: citations, headings, tables,
 * URLs and equations are stripped before parsing; arguments are bounded
 * noun phrases (head + modifiers), never whole complements, so atoms
 * stay composable for turn-2 reasoning. Atoms are unverified growth
 * with provenance, never VERIFIED.
 */
let seq = 0;
const mk = (p: Omit<SoilAtom,'id'|'verified'>): SoilAtom => ({...p,id:`CLAUSE-${++seq}`,verified:false});
const AUX = new Set(['is','are','was','were','be','been','being','has','have','had','does','do','did','will','would','can','could','may','might','must','shall','should']);
const NEG = new Set(['not','never','no',"n't",'doesn','isn','aren','wasn','cannot']);
const PREP = new Set(['on','in','at','to','from','into','around','by','with','of','for','over','under','through','within','between','during','as','like','such']);
const PRON = new Set(['it','its','this','that','they','them','he','she','his','her','their','these','those']);
const REL = new Set(['which','that','who','whom','whose','where','when','while','whereas','although','though','because','since','unless','until','before','after']);
const stem = (w:string)=>w.toLowerCase().replace(/ies$/,'y').replace(/([zc])ed$/,'$1e').replace(/(ing|ed|es|s)$/,'').replace(/(.)\1$/,'$1');
const clean = (s:string)=>normalizeSoilKey(s.replace(/^(the|a|an)\s+/i,''));

/** Bounded noun phrase: content words until a clause boundary
 *  (relative/preposition/conjunction/auxiliary), max 4 words. */
function boundNP(s:string):string{
  const toks=s.replace(/[()[\]"“”]/g,' ').split(/\s+/).filter(Boolean);
  const out:string[]=[];
  for(const t of toks){
    const w=t.toLowerCase().replace(/[^a-z\u0621-\u064a0-9-]/g,'');
    if(!w) continue;
    if(out.length && (REL.has(w)||PREP.has(w)||AUX.has(w)||w==='and'||w==='or'||w==='but'||w===',')) break;
    if(!out.length && (PREP.has(w)||REL.has(w))) continue;
    out.push(t.replace(/[,;:]+$/,''));
    if(out.length>=4) break;
  }
  return clean(out.join(' '));
}
/** Subject NP: the bounded phrase immediately before the verb/copula —
 *  drop leading adverbial/PP material by taking the last comma segment. */
function boundSubject(s:string):string{
  const seg=s.split(/[,;]/).pop()??s;
  const toks=seg.trim().split(/\s+/).filter(Boolean);
  // strip leading prepositional/adverbial run
  let i=0; while(i<toks.length-1 && (PREP.has(toks[i].toLowerCase())||/ly$/i.test(toks[i]))) i++;
  return boundNP(toks.slice(i).join(' '));
}

export function preprocessDocument(text:string):string{
  return text
    .replace(/https?:\/\/\S+/g,' ')
    .replace(/\bdoi:\S+/gi,' ')
    .replace(/^\s*#{1,6}.*$/gm,' ')            // markdown headings
    .replace(/^\s*\|.*$/gm,' ')               // table rows
    .replace(/\[[0-9,\s–-]+\]/g,' ')          // citations [9][10]
    .replace(/\[edit\]/gi,' ')
    .replace(/[\u064b-\u0652\u0640]/g,'')     // Arabic diacritics/tatweel: strip, never split token
    .replace(/(\d)\.(\d)/g,'$1\u0001$2')      // protect decimals
    .replace(/\b(e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Fig|approx)\./gi,'$1')
    .replace(/\s+/g,' ');
}

export function parseDocumentClaims(text:string, source:string, tier:ProvenanceTier='WEB_PROSE'): SoilAtom[] {
  const out:SoilAtom[]=[]; let lastSubject='';
  const doc=preprocessDocument(text);
  const sentences=doc.split(/(?<=[.!?؟])\s+/).map(s=>s.replace(/\u0001/g,'.')).filter(s=>s.trim().length>2);
  for(const sentence of sentences){
    const clauses=sentence.split(/\s*;\s*|,\s+(?=(?:while|whereas)\s)|\s+(?=because\s)|\s*,\s*(?=which\s)|,\s+(?=and\s+(?:it|they|he|she)\s)|،\s*(?=(?:بينما|لكن|حيث)\s)/i);
    for(let clause of clauses){
      clause=clause.replace(/[.!?؟]+$/,'').trim().replace(/^(and|but|while|whereas)\s+/i,'');
      if(!clause || clause.split(/\s+/).length<2) continue;
      if(/^[0-9A-Za-z+\->= ]+$/.test(clause) && clause.includes('->')) continue; // equation line
      const prov={tier,source,claim:sentence.trim().slice(0,300)};
      let m=clause.match(/^إذا\s+(.+?)[،,]?\s*ف(?:إن\s*)?(.+)$/);
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[boundNP(m[1]),boundNP(m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      if(/[\u0621-\u064a]/.test(clause) && (clause.match(/[\u0621-\u064a]/g)!.length > (clause.match(/[a-z]/gi)?.length??0))){
        const arNeg=/(^|\s)(لا|لم|لن|ليس|ليست|غير)(\s|$)/.test(clause);
        const toks=clause.replace(/(^|\s)(لا|لم|لن|ليس|ليست)(\s|$)/g,' ').split(/\s+/).map(t=>t.replace(/[،؛:()«»"]/g,'')).filter(Boolean);
        const num=toks.findIndex(t=>/^-?\d+(\.\d+)?$/.test(t));
        if(num>=1 && toks[num+1]){
          const attrToks=toks.slice(Math.max(0,num-3),num).filter(t=>!/^(نحو|حوالي|يقارب|يبلغ)$/.test(t));
          if(attrToks.length) out.push(mk({root:soilRootOf(attrToks[attrToks.length-1]),wazn:'ATTR_VALUE',predicate:clean(attrToks.slice(-2).join(' ')),args:[boundNP(/^(بينما|في|على|من|إلى|عن)$/.test(lastSubject)?attrToks[0]:(lastSubject||attrToks[0]))],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:clean(attrToks.slice(-2).join(' ')),value:Number(toks[num]),unit:toks[num+1]}}));
          continue;
        }
        if(toks.length>=3){
          // Nominal sentence: definite subject + indefinite predicate NP -> IS_A
          const [a,b,...rest]=toks;
          const pred=boundNP([b,...rest].join(' '));
          const subjAr=/^(هذه|هذا|هو|هي)$/.test(b)&&lastSubject?boundNP(lastSubject):boundNP(b+' '+(rest[0]??'')); const objAr=boundNP(rest.slice(1).join(' ')); out.push(mk({root:soilRootOf(a),wazn:arNeg?'FORM_VII_RESULTANT':'FORM_I_ACTION',predicate:clean(a),args:[subjAr,...(objAr?[objAr]:[])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));
          if(!/^(بينما|في|على|من|إلى|عن|التي|الذي|هذه|هذا)$/.test(a)) lastSubject=a; continue;
        }
        continue;
      }
      m=clause.match(/^(?:if|when)\s+(.+?),\s*(?:then\s+)?(.+)$/i);
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[boundNP(m[1]),boundNP(m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      const words=clause.split(/\s+/);
      const lower=words.map(w=>w.toLowerCase().replace(/[^a-z']/g,''));
      const neg=lower.some(w=>NEG.has(w)||w.endsWith("n't"));
      const resolve=(s:string)=>{const k=boundNP(s); return PRON.has(s.trim().toLowerCase().replace(/[^a-z]/g,''))&&lastSubject?boundNP(lastSubject):k;};
      m=clause.match(/(?:the\s+)?([a-z][a-z ]*?)\s+of\s+([a-z][a-z ]*?)\s+(?:is|was|equals?)\s+(?:about\s+|approximately\s+)?(-?\d+(?:\.\d+)?)\s*([a-z0-9/%^]*)/i);
      if(m){ out.push(mk({root:soilRootOf(m[1]),wazn:'ATTR_VALUE',predicate:boundNP(m[1]),args:[resolve(m[2])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:boundNP(m[1]),value:Number(m[3]),unit:m[4]}})); lastSubject=m[2]; continue; }
      // numeric anywhere: "<subject> ... <num> <unit>" as attr of subject
      m=clause.match(/^(.+?)\s+(?:is|are|was|were|equals?|reaches?|totals?)\s+(?:about\s+|approximately\s+|around\s+)?(-?\d+(?:\.\d+)?)\s+([a-z][a-z0-9/%^]*)/i);
      if(m && !/^(it|this|that)$/i.test(m[1].trim())){ const subj=boundSubject(m[1]); out.push(mk({root:soilRootOf(subj),wazn:'ATTR_VALUE',predicate:'value',args:[subj],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:'value',value:Number(m[2]),unit:m[3]}})); lastSubject=m[1]; continue; }
      m=clause.match(/^(.+?)\s+(?:is|are|was|were|be|been)\s+(?:not\s+)?([a-z]+(?:ed|en))\s+by\s+(.+)$/i);
      if(m){ const v=stem(m[2]); out.push(mk({root:soilRootOf(v),wazn:'FORM_VII_RESULTANT',predicate:v,args:[resolve(m[3]),boundSubject(m[1])],polarity:/\bnot\b/.test(clause.split(/\sby\s/i)[0])?'NEGATIVE':'POSITIVE',provenance:prov})); lastSubject=m[1]; continue; }
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:(a|an|the)\s+)?(.+)$/i);
      if(m && !/^(less|more)\b/i.test(m[4])){
        const subj=resolve(m[1]); if(!PRON.has(m[1].trim().toLowerCase())) lastSubject=m[1];
        if(m[3]) out.push(mk({root:soilRootOf(m[4]),wazn:'IS_A',predicate:'is_a',args:[subj,boundNP(m[4])],polarity:m[2]?'NEGATIVE':'POSITIVE',provenance:prov}));
        else { const comp=m[4].replace(/^(largely|mostly|mainly|usually|always|also)\s+/i,''); const pred=boundNP(comp.split(/\s+/).slice(0,2).join(' '));
          out.push(mk({root:soilRootOf(pred),wazn:'PROPERTY',predicate:pred,args:[subj],polarity:m[2]?'NEGATIVE':'POSITIVE',provenance:prov})); }
        continue;
      }
      // Generic clause: verb slot by agreement morphology.
      // Plural subject head (-s noun) takes a bare verb next; singular
      // subject takes -s/-ed/-ing verb. A plural noun followed by a bare
      // verb is the subject, not the verb ("organisms store", "plants need").
      let vi=-1;
      for(let i=1;i<lower.length;i++){
        const w=lower[i]; if(!w||/,$/.test(words[i])||AUX.has(w)||NEG.has(w)||PREP.has(w)||REL.has(w)) continue;
        const next=lower[i+1]??'';
        if(/^(and|or|but)$/.test(w)) continue;
        if(/s$/.test(w)&&/^(also|usually|often|always|typically|mainly)$/.test(next)&&/^[a-z]+$/.test(lower[i+2]??'')){ vi=i+2; break; }
        if((AUX.has(lower[i-1])||NEG.has(lower[i-1]))&&/^[a-z]{3,}$/.test(w)&&!PREP.has(w)){ vi=i; break; }
        if(/s$/.test(w)&&w.length>3&&next&&/^[a-z]+$/.test(next)&&!/(s|ed|ing)$/.test(next)&&!AUX.has(next)&&!PREP.has(next)&&!REL.has(next)&&!PRON.has(next)&&!/ly$/.test(next)&&!/^(and|or|but)$/.test(lower[i+2]??'')){ vi=i+1; break; }
        if(/ly$/.test(next)&&/(s|ed)$/.test(lower[i+2]??'')){ vi=i+2; break; }
        if(/(s|ed|ing)$/.test(w)&&w.length>3){ vi=i; break; }
        if(i>=1&&/(ia|ae|people|men|women|children|data)$/.test(lower[i-1])&&/^[a-z]{3,}$/.test(w)&&next&&!PREP.has(next)&&!AUX.has(next)){ vi=i; break; }
      }
      if(vi>0){
        const subjRaw=words.slice(0,vi).filter(w=>!AUX.has(w.toLowerCase().replace(/[^a-z]/g,''))&&!NEG.has(w.toLowerCase().replace(/[^a-z]/g,''))).join(' ');
        let rest=words.slice(vi+1).join(' ');
        const prep=rest.match(new RegExp(`^(?:${[...PREP].join('|')})\\s+(.+)$`,'i'));
        if(prep) rest=prep[1];
        const v=stem(lower[vi]);
        const subj=resolve(subjRaw); if(!PRON.has(subjRaw.trim().toLowerCase())) lastSubject=subjRaw;
        const op = v==='contain' ? {p:'contains',w:'IS_A' as const} : ['prevent','increase','decrease'].includes(v) ? {p:`${v}s`,w:'FORM_IV_CAUSATIVE' as const} : v==='depend' ? {p:'depends_on',w:'FORM_I_ACTION' as const} : {p:v,w:'FORM_I_ACTION' as const};
        const obj=rest?resolve(rest):'';
        out.push(mk({root:soilRootOf(v),wazn:op.w,predicate:op.p,args:[subj,...(obj&&obj!==subj?[obj]:[])],polarity:lower.slice(Math.max(0,vi-3),vi).some(w=>NEG.has(w)||w.endsWith("n't"))?'NEGATIVE':'POSITIVE',provenance:prov}));
      }
    }
  }
  const seen=new Set<string>();
  return out.filter(a=>a.predicate&&a.args.every(Boolean)).filter(a=>{const k=`${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value??''}`; if(seen.has(k))return false; seen.add(k); return true;});
}
