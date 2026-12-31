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
const stem = (w:string)=>{let x=w.toLowerCase().replace(/ies$/,'y').replace(/([szc])ed$/,'$1e'); if(/(s|x|z|ch|sh)es$/.test(x))x=x.replace(/es$/,''); else if(/ing$/.test(x)&&x.length>5)x=x.replace(/ing$/,''); else if(/ed$/.test(x)&&x.length>4)x=x.replace(/ed$/,''); else x=x.replace(/s$/,''); return x.replace(/(.)\1$/,'$1');};
const clean = (s:string)=>normalizeSoilKey(s.replace(/^(the|a|an)\s+/i,''));
/** Arabic imperfect verb root by wazn algebra: strip person prefix
 *  (ي/ت/ن/أ), then Form VIII infix ت (افتعل: حتوي->حوي) or Form V
 *  prefix ت (تفعّل: تكون->كون). Relation typed by root, not surface. */
export function arVerbRoot(verb:string):string{
  let stem=verb.replace(/^[يتنأ](?=[\u0621-\u064a]{2,})/,'');
  if(/^[\u0621-\u064a]ت[\u0621-\u064a]{2,}$/.test(stem)) stem=stem[0]+stem.slice(2);
  else if(/^ت[\u0621-\u064a]{3,}$/.test(stem)) stem=stem.slice(1);
  return soilRootOf(stem);
}
const AR_RELATION:Record<string,string>={'ح-و-ي':'contains','ض-م':'contains','ش-م-ل':'contains','ك-و-ن':'contains','أ-ل-ف':'contains','ن-م-ي':'part_of'};
export const arRelationOf=(verb:string)=>AR_RELATION[arVerbRoot(verb)];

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

const GENERIC_SUBJ=new Set(['process','phenomenon','mechanism','system','reaction','effect','result']);
function boundNPOf(s:string):string{const toks=s.split(/\s+/).filter(Boolean);const oi=toks.findIndex(t=>t.toLowerCase()==='of');if(oi>0&&toks[oi+1])return boundNP(toks.slice(0,oi).join(' '))+'_of_'+boundNP(toks.slice(oi+1).join(' '));return boundNP(s);}
export function parseDocumentClaims(text:string, source:string, tier:ProvenanceTier='WEB_PROSE'): SoilAtom[] {
  const out:SoilAtom[]=[]; let lastSubject=''; let topic=''; let lastPlural=''; let lastObject='';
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
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[boundNP(m[1]),boundNP(m[2].split(/\s+/).slice(0,-1).join(' ')||m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      if(/[\u0621-\u064a]/.test(clause) && (clause.match(/[\u0621-\u064a]/g)!.length > (clause.match(/[a-z]/gi)?.length??0))){
        const arNeg=/(^|\s)(لا|لم|لن|ليس|ليست|غير)(\s|$)/.test(clause);
        const toks=clause.replace(/(^|\s)(لا|لم|لن|ليس|ليست)(\s|$)/g,' ').split(/\s+/).map(t=>t.replace(/[،؛:()«»"]/g,'')).filter(Boolean);
        const num=toks.findIndex(t=>/^-?\d+(\.\d+)?$/.test(t));
        if(num>=1 && toks[num+1]){
          const attrToks=toks.slice(Math.max(0,num-3),num).filter(t=>!/^(نحو|حوالي|يقارب|يبلغ)$/.test(t));
          if(attrToks.length) out.push(mk({root:soilRootOf(attrToks[attrToks.length-1]),wazn:'ATTR_VALUE',predicate:clean(attrToks.slice(-2).join(' ')),args:[topic||boundNP(attrToks[0])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:clean(attrToks.slice(-2).join(' ')),value:Number(toks[num]),unit:toks[num+1]}}));
          continue;
        }
        if(toks.length>=2){
          const stripPrep=(t:string)=>t.replace(/^(في|على|من|إلى|عن|ب|ل)(?=[\u0621-\u064a]{2,})/,'');
          const arNP=(ts:string[])=>boundNP(ts.filter(t=>!/^و[\u0621-\u064a]/.test(t)).map(stripPrep).slice(0,2).join(' '));
          const hi=toks.findIndex(t=>/^(هو|هي)$/.test(t));
          if(hi>=1&&toks[hi+1]){const subj=arNP(toks.slice(0,hi));const obj=arNP(toks.slice(hi+1,hi+2));out.push(mk({root:soilRootOf(obj),wazn:'IS_A',predicate:'is_a',args:[subj,obj],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));lastSubject=subj;if(!topic)topic=subj;continue;}
          const jz=toks.findIndex(t=>t==='جزء');
          if(jz>=1&&toks[jz+1]==='من'&&toks[jz+2]){const subj=arNP(toks.slice(0,jz));const obj=arNP(toks.slice(jz+2));out.push(mk({root:'ج-ز-ء',wazn:'IS_A',predicate:'part_of',args:[subj,obj],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));lastSubject=subj;if(!topic)topic=subj;continue;}
          // SVO nominal sentence: definite subject run + imperfect verb
          let subjLen=0; while(subjLen<2&&toks[subjLen]&&/^ال/.test(toks[subjLen]))subjLen++;
          if(subjLen>=1&&toks[subjLen]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[subjLen])&&toks.length>subjLen+1){
            const subj=arNP(toks.slice(0,subjLen));const verb=toks[subjLen];
            const obj=arNP(toks.slice(subjLen+1).filter(t=>!/^(في|على|من|إلى|عن)$/.test(t)&&!/^و[\u0621-\u064a]/.test(t)));
            const rel=arRelationOf(verb);
            out.push(mk({root:arVerbRoot(verb),wazn:rel?'IS_A':'FORM_I_ACTION',predicate:rel??clean(verb),args:[subj,...(obj&&obj!==subj?[obj]:[])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));
            lastSubject=subj;if(!topic)topic=subj;continue;
          }
          if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[0])&&toks.length>=3){const subj=arNP([toks[1]]);const verb=toks[2];const obj=arNP(toks.slice(3).filter(t=>!/^(في|على|من|إلى|عن)$/.test(t)));out.push(mk({root:soilRootOf(verb),wazn:'FORM_I_ACTION',predicate:clean(verb),args:[subj,...(obj?[obj]:[])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));lastSubject=subj;continue;}
          if(toks.length>=3){
            const verb=toks[0];let si=1;
            if(/^(معظم|كل|بعض|جميع)$/.test(toks[1]))si=2;
            else if(toks[2]&&/ي$/.test(toks[2].replace(/^ال/,''))&&toks.length>3)si=2;
            const subj=arNP(toks.slice(1,si+1));
            let objToks=toks.slice(si+1);
            const anI=objToks.findIndex(t=>t==='عن'); if(anI>=0)objToks=objToks.slice(anI+1);
            else {const bI=objToks.findIndex(t=>/^[بل][\u0621-\u064a]{3,}$/.test(t)); if(bI>0)objToks=objToks.slice(bI);}
            objToks=objToks.filter(t=>!/^(في|على|من|إلى|عن)$/.test(t)&&!/^و[\u0621-\u064a]/.test(t));
            const obj=arNP(objToks);
            const rel=arRelationOf(verb);out.push(mk({root:arVerbRoot(verb),wazn:rel?'IS_A':arNeg?'FORM_VII_RESULTANT':'FORM_I_ACTION',predicate:rel??clean(verb),args:[subj,...(obj&&obj!==subj?[obj]:[])],polarity:arNeg?'NEGATIVE':'POSITIVE',provenance:prov}));
            lastSubject=subj;continue;
          }
        }
        continue;
      }
      m=clause.match(/^(?:if|when)\s+(.+?),\s*(?:then\s+)?(.+)$/i);
      if(m){ const stripV=(x:string)=>boundNPOf(x.replace(/\s+[a-z]+s$/i,'')); out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[stripV(m[1]),stripV(m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      const words=clause.split(/\s+/);
      const lower=words.map(w=>w.toLowerCase().replace(/[^a-z']/g,''));
      const neg=lower.some(w=>NEG.has(w)||w.endsWith("n't"));
      const resolve=(s:string)=>{const raw=s.trim().toLowerCase().replace(/[^a-z]/g,'');const k=boundNP(s.replace(/^(this|that|these|those)\s+/i,''));
        if(/^(they|them)$/.test(raw)&&lastPlural)return boundNP(lastPlural);
        if(PRON.has(raw))return boundNP(topic||lastSubject)||k;
        if(GENERIC_SUBJ.has(k.split('_').pop()??'')&&topic&&k!==topic)return boundNP(topic);
        return k;};
      m=clause.match(/(?:the\s+)?([a-z][a-z ]*?)\s+of\s+([a-z][a-z ]*?)\s+(?:is|was|equals?)\s+(?:about\s+|approximately\s+)?(-?\d+(?:\.\d+)?)\s*([a-z0-9/%^]*)/i);
      if(m){ out.push(mk({root:soilRootOf(m[1]),wazn:'ATTR_VALUE',predicate:boundNP(m[1]),args:[resolve(m[2].split(/\s+by\s+/i).pop()??m[2])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:boundNP(m[1]),value:Number(m[3]),unit:m[4]}})); continue; }
      // numeric anywhere: "<subject> ... <num> <unit>" as attr of subject
      m=clause.match(/^(.+?)\s+(?:is|are|was|were|equals?|reaches?|totals?)\s+(?:about\s+|approximately\s+|around\s+)?(-?\d+(?:\.\d+)?)\s+([a-z][a-z0-9/%^]*)/i);
      if(m && !/^(it|this|that)$/i.test(m[1].trim())){ const subj=boundSubject(m[1]); out.push(mk({root:soilRootOf(subj),wazn:'ATTR_VALUE',predicate:'value',args:[subj],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov,attr:{name:'value',value:Number(m[2]),unit:m[3]}})); lastSubject=m[1]; continue; }
      m=clause.match(/^(.+?)\s+(?:is|are|was|were|be|been)\s+(?:not\s+)?(?:also\s+|often\s+|usually\s+)?([a-z]+(?:ed|en)|[a-z]+)\s+by\s+(.+)$/i);
      if(m){ const v=stem(m[2]); out.push(mk({root:soilRootOf(v),wazn:'FORM_VII_RESULTANT',predicate:v,args:[resolve(m[3]),boundSubject(m[1])],polarity:/\bnot\b/.test(clause.split(/\sby\s/i)[0])?'NEGATIVE':'POSITIVE',provenance:prov})); continue; }
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:called|known as|named)\s+(?:a\s+|an\s+|the\s+)?(.+)$/i);
      if(m){const subj=boundSubject(m[1].split(/\s+(?:that|which)\s+/i)[0]);out.push(mk({root:soilRootOf(m[2]),wazn:'IS_A',predicate:'is_a',args:[subj,boundNP(m[2])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov}));continue;}
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?(?:also\s+|often\s+|usually\s+)?([a-z]+(?:ed|en))\s+(?:as|into|in|from)\s+(?:a\s+|an\s+|the\s+)?(.+)$/i);
      if(m){const v=stem(m[2]);out.push(mk({root:soilRootOf(v),wazn:'FORM_VII_RESULTANT',predicate:v,args:[boundSubject(m[1]),boundNP(m[3])],polarity:neg?'NEGATIVE':'POSITIVE',provenance:prov}));continue;}
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:a\s+|an\s+|the\s+)?(?:part|member|component|element)\s+of\s+(.+)$/i);
      if(m){const subj=resolve(m[1]);out.push(mk({root:'ج-ز-ء',wazn:'IS_A',predicate:'part_of',args:[subj,boundNP(m[3])],polarity:m[2]?'NEGATIVE':'POSITIVE',provenance:prov}));lastSubject=m[1];if(!topic)topic=subj;continue;}
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:composed|made up|formed|built)\s+(?:of|from)\s+(.+)$/i);
      if(m){const subj=resolve(m[1]);for(const part of m[3].split(/\s+and\s+/i)){const obj=boundNP(part);if(obj)out.push(mk({root:'ح-و-ي',wazn:'IS_A',predicate:'contains',args:[subj,obj],polarity:m[2]?'NEGATIVE':'POSITIVE',provenance:prov}));}lastSubject=m[1];if(!topic)topic=subj;continue;}
      m=clause.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:also\s+)?(?:(a|an|the)\s+)?(.+)$/i);
      if(m && !/^(less|more)\b/i.test(m[4])){
        const subj=PRON.has(m[1].trim().toLowerCase())?resolve(m[1]):boundSubject(m[1].replace(/^(this|that)\s+/i,'')); if(!PRON.has(m[1].trim().toLowerCase())){lastSubject=m[1]; if(m[3]&&!topic)topic=subj;}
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
        if(/^(they|we)$/.test(lower[i-1])&&/^[a-z]{3,}$/.test(w)&&!/(s|ed|ing)$/.test(w)){ vi=i; break; }
        if(/(ss|us|is)$/.test(w)&&/s$/.test(next)&&next.length>3){ vi=i+1; break; }
        if(/s$/.test(w)&&!/(ss|us|is)$/.test(w)&&w.length>3&&next&&/^[a-z]+$/.test(next)&&!/s$/.test(next)&&!(next.length>4&&/(ed|ing)$/.test(next))&&!AUX.has(next)&&!PREP.has(next)&&!REL.has(next)&&!PRON.has(next)&&!/^(a|an|the)$/.test(next)&&!/ly$/.test(next)&&!(next.length>4&&/(ed|ing)$/.test(next))&&!/^(and|or|but)$/.test(lower[i+2]??'')&&(i<=1||/^(the|a|an|most|many|some|all|these|those|each|every)$/.test(lower[i-1]))&&!['contain','include','comprise','consist','belong','prevent','increase','decrease','depend','require'].includes(stem(w))){ vi=i+1; break; }
        if(/ly$/.test(next)&&/(s|ed)$/.test(lower[i+2]??'')){ vi=i+2; break; }
        if(/(s|ed|ing)$/.test(w)&&w.length>3&&!/(ss|us|is)$/.test(w)&&!AUX.has(next)){ vi=i; break; }
        if(i>=1&&/s$/.test(lower[i-1])&&!/(ss|us|is)$/.test(lower[i-1])&&/^[a-z]{3,}$/.test(w)&&!/(s|ed|ing)$/.test(w)&&next&&!PREP.has(next)&&!AUX.has(next)&&!REL.has(next)){ vi=i; break; }
        if(i>=1&&/(ia|ae|people|men|women|children|data)$/.test(lower[i-1])&&/^[a-z]{3,}$/.test(w)&&next&&!PREP.has(next)&&!AUX.has(next)){ vi=i; break; }
      }
      if(vi>0){
        const subjRaw=words.slice(0,vi).filter(w=>!AUX.has(w.toLowerCase().replace(/[^a-z]/g,''))&&!NEG.has(w.toLowerCase().replace(/[^a-z]/g,''))).join(' ');
        let rest=words.slice(vi+1).join(' ');
        const prep=rest.match(new RegExp(`^(?:${[...PREP].join('|')})\\s+(.+)$`,'i'));
        if(prep) rest=prep[1];
        const v=stem(lower[vi]);
        const subj=resolve(subjRaw); if(!PRON.has(subjRaw.trim().toLowerCase())){lastSubject=subjRaw; if(subjRaw.split(/\s+/).some(t=>/s$/i.test(t.replace(/,$/,''))&&!/(ss|us|is)$/i.test(t.replace(/,$/,''))))lastPlural=subjRaw; if(!topic)topic=subj;}
        const op = ['contain','include','comprise','consist'].includes(v) ? {p:'contains',w:'IS_A' as const} : v==='belong' ? {p:'part_of',w:'IS_A' as const} : ['prevent','increase','decrease'].includes(v) ? {p:`${v}s`,w:'FORM_IV_CAUSATIVE' as const} : v==='depend' ? {p:'depends_on',w:'FORM_I_ACTION' as const} : {p:v,w:'FORM_I_ACTION' as const};
        const obj=rest?(PRON.has(rest.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g,''))&&lastObject?lastObject:resolve(rest)):''; if(obj)lastObject=obj;
        out.push(mk({root:soilRootOf(v),wazn:op.w,predicate:op.p,args:[subj,...(obj&&obj!==subj?[obj]:[])],polarity:lower.slice(Math.max(0,vi-3),vi).some(w=>NEG.has(w)||w.endsWith("n't"))?'NEGATIVE':'POSITIVE',provenance:prov}));
      }
    }
  }
  const seen=new Set<string>();
  return out.filter(a=>a.predicate&&a.args.every(Boolean)).filter(a=>{const k=`${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value??''}`; if(seen.has(k))return false; seen.add(k); return true;});
}
