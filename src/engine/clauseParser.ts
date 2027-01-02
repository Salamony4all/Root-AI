import type { SoilAtom, ProvenanceTier } from './soilIr';
import { extractRootFromBareStem, unzipWord } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
import { resolveDiscourse, isEntityLike } from './discourseGraph';
import { applySkeletonGrammar } from './skeletonGrammar';
import { applyBalagha } from './balagha';
import { applyOntology } from './ontology';
import { applyGrammarEquations } from './grammarEquations';
import { applyRemainingRules } from './remainingRules';
import { applyPartialRules } from './partialRules';
import { applyCompositionGlue } from './compositionGlue';
import { applyAppearanceGlue } from './appearanceGlue';
import { applyRelativeBinding } from './relativeBinding';
import { applyPredicateTyping } from './predicateTyping';
import { analyzeWeakSurface } from './weakSarf';
const STOP=new Set(['the','a','an','is','are','was','were','be','been','about','approximately','it','its','this','that','of','on','in','to','than','because','due']);
export function normalizeSoilKey(s:string):string{return s.toLowerCase().replace(/[\u064b-\u0652\u0640]/g,'').replace(/[^a-z0-9\u0621-\u064a]+/g,'_').replace(/^_+|_+$/g,'').split('_').filter(w=>w&&!STOP.has(w)).join('_');}
const SEED_ROOTS=new Set(DEFAULT_LEXICON.roots.map(r=>r.root));
export function soilRootOf(term:string):string{const ar=term.match(/[\u0621-\u064a]+/)?.[0];if(ar){const analyses=analyzeWeakSurface(ar);const weak=[...new Set(analyses.map(a=>a.root))].filter(r=>SEED_ROOTS.has(r));if(weak.length===1)return weak[0];const r=extractRootFromBareStem(ar,DEFAULT_LEXICON);const doubled=analyses.find(a=>a.cls==='doubled'||a.cls==='hamzated');const personRadical=r&&r.split('-')[0]===ar[0]&&'يتنأ'.includes(ar[0])&&ar.length===3;if(personRadical&&weak.length)return weak[0];if(doubled&&(!r||r.includes('NON')||r.split('-').length<3||personRadical))return doubled.root;if(r&&!r.includes('NON'))return r;if(weak.length>1)return weak[0];}const skel=normalizeSoilKey(term).replace(/_/g,'').replace(/[aeiou]/g,'');return skel.slice(0,3).split('').join('-')||normalizeSoilKey(term);}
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
  let stem=verb.replace(/^[يتنأ](?=[\u0621-\u064a]{2,})/,'').replace(/(ها|ه)$/,'');
  if(/^ن[\u0621-\u064a]{3}$/.test(stem)) stem=stem.slice(1); // VII ينفعل: نكسف->كسف
  else if(/^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(stem)) stem=stem[1]+stem.slice(3); // VI تفاعل: تواجد->وجد
  else if(/^[\u0621-\u064a]ت[\u0621-\u064a]{2,}$/.test(stem)) stem=stem[0]+stem.slice(2);
  else if(/^ت[\u0621-\u064a]{3,}$/.test(stem)) stem=stem.slice(1);
  return soilRootOf(stem);
}
const AR_RELATION:Record<string,string>={'ح-و-ي':'contains','ض-م':'contains','ش-م-ل':'contains','ك-و-ن':'contains','أ-ل-ف':'contains','ن-م-ي':'part_of'};
export const arRelationOf=(verb:string)=>AR_RELATION[arVerbRoot(verb)];
/** Verb valency by wazn algebra (no verb lists): Form VII انفعل is a
 *  resultant intransitive (ينكسف قرص الشمس, no direct object), Form VI
 *  تفاعل mutual (يتواجد/يتقاطع, governing مع/على/بين only), Form V
 *  تفعّل middle (يتعرض لـ, governing PP only). Causative IV / II and
 *  Form I stay transitive. Enclitic ه/ها saturates the object slot. */
export function arFormOf(verb:string):string{
  let v=verb.replace(/^و(?=[يتنأ])/,'').replace(/(ها|ه)$/,'').replace(/(ان|ون|ين)$/,'');
  const stem=v.replace(/^[يتنأ](?=[ء-ي]{2,})/,'');
  if(/^ان[ء-ي]{3}$/.test(v)||/^ن[ء-ي]{3}$/.test(stem)&&/^[يتنأ]ن/.test(v)) return 'VII';
  if(/^ت[ء-ي]ا[ء-ي]{2}$/.test(stem)) return 'VI';
  if(/^است[ء-ي]{3}$/.test(stem)) return 'X';
  if(/^[ء-ي]ت[ء-ي]{2}$/.test(stem)) return 'VIII';
  if(/^ت[ء-ي]{3}$/.test(stem)) return 'V';
  return 'I';
}
export const arEncliticObject=(verb:string):boolean=>/^[يتنأ][ء-ي]{2,}(ها|ه)$/.test(verb)&&!/^[يت]ت[ء-ي]ا/.test(verb);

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
    .replace(/\([^)]{0,60}\)/g,' ')           // parenthetical asides (الجمع: بروق)
    .replace(/\[edit\]/gi,' ')
    .replace(/[\u064b-\u0652\u0640]/g,'')     // Arabic diacritics/tatweel: strip, never split token
    .replace(/[٠-٩]/g,(d)=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) // Arabic-Indic digits
    .replace(/٪/g,' % ').replace(/(\d)%/g,'$1 %')
    .replace(/(\d)\.000\b/g,'$1000')          // thousands separator 20.000
    .replace(/(\d)\.(\d)/g,'$1\u0001$2')      // protect decimals
    .replace(/\b(e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Fig|approx)\./gi,'$1')
    .replace(/\s+/g,' ');
}

/**
 * Arabic compositional clause algebra. Finite closed classes only
 * (prepositions, kana sisters, quantifiers, demonstratives, negation);
 * open class by morphology: definite NP = head + ال-modifiers/idafa
 * chain, imperfect verb = person-prefix wazn, past verb = bare stem
 * in verb slot, tanwin-alif stripped in predicate slot, ب/ل clitic
 * stripped only before ال or ة-masdar (بخار/بعد keep their ب).
 * Conjunct subjects/objects (و+NP) each emit an atom; adjunct PPs
 * after the object NP are boundaries, never glued into arguments.
 */
const AR_PREP=new Set(['في','على','من','إلى','إلي','عن','عند','بعد','قبل','بين','لدى','نحو','عبر','خلال','ضد','دون','حول','أمام','خلف','فوق','تحت','منذ','حتى','بواسطة','بوساطة','ضمن','وفق','مع','رغم','نتيجة','بسبب','بفعل','بفضل','أثناء','لدى','لدى']);
const AR_KANA=new Set(['كان','كانت','أصبح','أصبحت','صار','صارت','ظل','ظلت','بات','أمسى','أضحى','ليس','ليست','مازال','يزال','تزال']);
const AR_QUANT=new Set(['معظم','كل','بعض','جميع','أغلب','عدة','كثير','قليل','ثلاثة','أربعة','خمسة','ستة','سبعة','ثمانية','تسعة','عشرة','ثلاث','أربع','خمس','إحدى','أحد','مليون','مليار','ألف','مليوني']);
const arStripClitic=(t:string):string=>{ if(/^كال[\u0621-\u064a]{2,}$/.test(t)) return t.slice(1);
  if(/^لل[\u0621-\u064a]{2,}$/.test(t)) return 'ال'+t.slice(2); // للحياة = ل+الحياة
  if(/^[بل]ال[\u0621-\u064a]{2,}$/.test(t)) return t.slice(1); // بالطاقة/للماء
  if(/^ب[\u0621-\u064a]{3}ية$/.test(t)||/^ب[\u0621-\u064a]{2}ا[\u0621-\u064a]ة$/.test(t)) return t.slice(1); // بعملية/بدراسة masdar, not بسيطة/بخار
  if(/^بت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(t)) return t.slice(1); // بتأثير/بتشتيت tafil masdar, not بسيطة
  return t;
};
const arTanwin=(t:string):string=>t.length>=4&&/[^اوي]ا$/.test(t)?t.slice(0,-1):t;
/** Purpose ل-clitic by wazn: ل+imperfect (ليصل), ل+masdar pattern
 *  (لتحقيق تفعيل, لحماية فعالة, للحصول فعول), or ل+فعل whose full
 *  form has no lexicon root while the stem does (لصنع/لرصد, not لحم). */
const AR_MASDAR=/^(ت[\u0621-\u064a]{2}ي[\u0621-\u064a]|إ[\u0621-\u064a]{2}ا[\u0621-\u064a]|است[\u0621-\u064a]{3}ا[\u0621-\u064a]|ا[\u0621-\u064a]ت[\u0621-\u064a]{2}ا[\u0621-\u064a]|ان[\u0621-\u064a]{3}ا[\u0621-\u064a]|م[\u0621-\u064a]{2}ا[\u0621-\u064a]{2}ة|م[\u0621-\u064a]ا[\u0621-\u064a]{2}ة|[\u0621-\u064a]{2}ا[\u0621-\u064a]ة|[\u0621-\u064a]{2}و[\u0621-\u064a])$/;
function arPurposeStem(t:string):string|null{
  if(/^لل[\u0621-\u064a]{3,}$/.test(t)){const stem=t.slice(2);return AR_MASDAR.test(stem)?stem:null;}
  if(!/^ل[\u0621-\u064a]{3,}$/.test(t)||/^لل/.test(t)) return null;
  const stem=t.slice(1);
  if(/^(هذا|هذه|ذلك|تلك|هؤلاء)$/.test(stem)) return null; // لهذا demonstrative adjunct
  if(AR_MASDAR.test(stem)) return stem;
  if(/(ونات|ون)$/.test(stem)&&/[يو]/.test(stem.slice(1,-2))) return null; // transliteration ليبتونات, not ل+verb
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(stem)) return stem;
  if(AR_QUANT.has(stem)||/^(مئات|آلاف|سنين|أيام|أعوام)$/.test(stem)) return null;
  if(/^[\u0621-\u064a]{3,4}$/.test(stem)&&extractRootFromBareStem(t,DEFAULT_LEXICON).includes('NON')&&!extractRootFromBareStem(stem,DEFAULT_LEXICON).includes('NON')) return stem;
  return null;
}
/** Grammatical gender by form: ة/ات/اء feminine, small closed class of
 *  unmarked feminines (شمس/أرض/نار/ريح/نفس), else masculine. */
const AR_FEM_UNMARKED=new Set(['الشمس','الأرض','النار','الريح','النفس','الحرب','الدار','العين','اليد','الروح','السماء','الصحراء']);
const arFem=(w:string):boolean=>/(ة|ات)$/.test(w.replace(/^ال/,''))||AR_FEM_UNMARKED.has(w);
interface ArNP{text:string;end:number}
function arNPAt(toks:string[],i:number,mode:'subject'|'object'='object'):ArNP|null{
  if(i>=toks.length) return null;
  let j=i; const parts:string[]=[];
  if(AR_QUANT.has(toks[j])&&toks[j+1]){parts.push(toks[j]);j++;}
  const head=toks[j];
  if(mode==='subject'&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(head??'')&&!/^أ[\u0621-\u064a]{2}ا/.test(head)&&/^ال/.test(toks[j+1]??'')) return null;
  if(!head||AR_PREP.has(head)||/^(الذي|التي|أن|إن|هو|هي|ما|لا|لم|لن|قد|سوف)$/.test(head)) return null;
  parts.push(arStripClitic(head)); j++;
  // modifiers: ال-adjective / idafa genitive chain, max 4 tokens total;
  // indefinite ة-adjective agrees with ة-head (عملية كيميائية);
  // ordinal idafa (ثاني أكسيد الكربون) allows one indefinite link.
  while(parts.length<4&&j<toks.length){
    const t=toks[j];
    if(/^(الذي|التي|هو|هي)$/.test(t)) break;
    if(/^كال[\u0621-\u064a]{2,}$/.test(t)) break;
    if(/^ال[\u0621-\u064a]{2,}$/.test(t)){
      // definite head + definite noun: adjective/idafa only if nisba/اء
      // form, or boundary follows; otherwise it is the object NP
      // (يضخ القلب الدم, تشمل الدورة التبخر).
      const definiteHead=/^ال/.test(parts[parts.length-1])||AR_QUANT.has(parts[0]);
      const adjForm=/(ي|ية|اء|ة|ات)$/.test(t.replace(/^ال/,''))||/^[\u0621-\u064a]{1,2}ي[\u0621-\u064a]$/.test(t.replace(/^ال/,''))||/^(الأول|الثاني|الثالث|الرابع|الخامس|الأخير|الرئيسي|الأساسي|الواحد|الواحدة)$/.test(t);
      const after=toks[j+1];
      const boundary=(adjForm&&AR_PREP.has(after??''))||/^(هو|هي|الذي|التي|هما)$/.test(after??'')||(adjForm&&/^[بل][\u0621-\u064a]{2,}$/.test(after??''))||(/^[يتنأ][\u0621-\u064a]{2,}$/.test(after??'')&&!/^ال/.test(after??''))||(mode==='object'&&(!after||AR_PREP.has(after)||/^و[\u0621-\u064a]{2,}$/.test(after)));
      if(mode==='subject'&&definiteHead&&parts.length===1&&(/ة$/.test(t)&&!/ية$/.test(t)||/(ات|ون|ين)$/.test(t))&&!/^(الثلاثة|الأربعة|الخمسة|الستة|السبعة|الثمانية|التسعة|العشرة|الاثنان|الاثنتان)$/.test(t)) break;
      if(mode==='subject'&&definiteHead&&!adjForm&&!boundary&&parts.length===1) break;
      if(definiteHead&&!adjForm&&!boundary&&parts.length>=2) break;
      parts.push(t);j++;continue;
    }
    // indefinite idafa chain: انبعاث ثاني أكسيد الكربون
    if(!/^ال/.test(parts[0])&&!parts.some(x=>/^ال/.test(x))&&!AR_QUANT.has(parts[0])&&!/^و/.test(t)&&!(/^[يتن][\u0621-\u064a]{2,}$/.test(t)&&!/^ت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(t))&&!(parts.length===1&&!/ة$/.test(parts[0])&&/^أ[\u0621-\u064a]{3,}$/.test(t))&&!/^[بل][\u0621-\u064a]{3,}$/.test(t)&&!/^[بل]ال/.test(t)&&!/^(ذلك|هذا|هذه|تلك)$/.test(t)&&!/^(تقريبا|أيضا|عادة|غالبا|دائما|أحيانا|هو|هي|هما|أن|إن|الذي|التي|ما|لا|أو|مثل|مما|حيث|وذلك|ذلك|مستعينة|مستعينا|كانت|كان|يعرف|تعرف|مكونة|مكون|محاطة|محاط|تنوعا|انتشارا|المشتقة|المشتق|كله|كلها|جميعها|جميعا|بعضها|هذا|هذه)$/.test(t)&&!AR_PREP.has(t)&&parts.length<3&&(!toks[j+1]||/^ال/.test(toks[j+1])||/^(هو|هي)$/.test(toks[j+1])||/^[\u0621-\u064a]{3,}$/.test(toks[j+1]))){parts.push(t);j++;continue;}
    if(mode==='object'&&!/^ال/.test(parts[0])&&!/^(مكونة|مكون|محاطة|محاط|مستعينة)$/.test(t)&&(/ة$/.test(parts[0])||/ات$/.test(parts[0])||/^(وهي|وهو|التي|الذي)$/.test(toks[j+1]??''))&&/ة$/.test(t)&&(!/^[بلو]/.test(t)||/ية$/.test(t))&&!AR_PREP.has(t)){parts.push(t);j++;continue;}
    if(parts.length===2&&AR_QUANT.has(parts[0])&&/ية$/.test(t)){parts.push(t);j++;continue;}
    if(parts.length>=1&&/(ي|ية)$/.test(t)&&!/^ال/.test(parts[0])&&AR_PREP.has(toks[j+1]??'')){parts.push(t);j++;continue;}
    if(parts.length>=2&&/(ي|ية)$/.test(t)&&j===toks.length-1&&!AR_PREP.has(t)){parts.push(t);j++;continue;}
    if(parts.length===1&&/^أ[\u0621-\u064a]{2,3}$/.test(parts[0])&&!AR_PREP.has(t)&&!/^(هو|هي|أن)$/.test(t)){parts.push(t);j++;continue;} // elative NP أهم عامل
    if(parts.length===1&&!/^ال/.test(parts[0])&&/^[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(t)&&/^(يسمى|تسمى|يدعى|تدعى)$/.test(toks[j+1]??'')){parts.push(t);j++;continue;} // جسيم لاصق يسمى
    if(parts.length===1&&/ة$/.test(parts[0])&&/(ونات|ون)$/.test(t)&&/[يو]/.test(t.slice(0,-2))){parts.push(t);j++;continue;} // transliteration idafa عائلة ليبتونات
    if(parts.length===1&&/^(ثاني|أول|آخر|أكسيد)$/.test(parts[0])&&!AR_PREP.has(t)&&!/^[يتنأ][\u0621-\u064a]{3,}$/.test(t)){parts.push(t);j++;continue;}
    break;
  }
  return {text:clean(parts.join(' ')),end:j};
}
/** Object region: optional governing prep, NP, then و-conjunct NPs.
 *  Adjunct PP after first NP ends the region. */
function arObjects(toks:string[],i:number):string[]{
  let j=i;
  if(/^(بعد|قبل|عند|دون)$/.test(toks[j]??'')&&toks[j+1]&&!/^(ذلك|هذا)$/.test(toks[j+1])) return [];
  // manner adjunct ب+masdar/فعل + indefinite adj (بشكل كبير، ببطء شديد)
  // or ب+masdar alone (باستمرار): not an object, skip it.
  if(/^و?ب[\u0621-\u064a]{2,4}$/.test(toks[j]??'')&&!/^و?بال/.test(toks[j])&&toks[j+1]&&!/^ال/.test(toks[j+1])&&!AR_PREP.has(toks[j+1])){
    if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[j+1])) return [];
    return arObjects(toks,j+2);
  }
  if(/^ب[\u0621-\u064a]{3,}$/.test(toks[j]??'')&&AR_MASDAR.test(toks[j].slice(1))&&!toks[j+1]) return [];
  if(/^(هذا|هذه|ذلك|تلك|إلا)$/.test(toks[j]??'')) j++;
  if(/^ل(هذا|هذه|ذلك|تلك)$/.test(toks[j]??'')) return arObjects(toks,j+2); // لهذا النوع adjunct, never predicate/object
  if(toks[j]==='ما'&&/^(يقارب|يزيد|يناهز)$/.test(toks[j+1]??'')){j+=2;if(/^\d/.test(toks[j]??''))j+=2;}
  if(/^(نحو|حوالي|قرابة)$/.test(toks[j]??'')&&/^\d/.test(toks[j+1]??'')) j+=3;
  if(AR_PREP.has(toks[j]??'')&&/^(بعضها|بعضه|بعضهم|نفسها|نفسه|ذاتها|ذاته)$/.test(toks[j+1]??'')) return [];
  if(/^(بعضها|بعضه|بعضهم|كله|كلها|كلهم|جميعها|جميعه|جميعهم|جميعا)$/.test(toks[j]??'')) return arObjects(toks,j+1); // quantifier-enclitic boundary: يدخل الضوء كله إلى... / يدخل كله في...
  if(toks[j]==='بعد'&&/^(ذلك|هذا)$/.test(toks[j+1]??'')) return arObjects(toks,j+2);
  if(toks[j]==='من'&&toks[j+1]==='أجل') return arObjects(toks,j+2);
  if(toks[j]==='وفق'){const ii=toks.findIndex((t,idx)=>idx>j&&t==='إلى');if(ii>0)j=ii;}
  if(/^(العديد|الكثير|عديد)$/.test(toks[j]??'')&&toks[j+1]==='من') j+=2;
  if(toks[j]==='مثل') return arObjects(toks,j+1);
  if(toks[j]==='باسم') j++;
  else if(/^بت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(toks[j]??'')&&toks[j+1]&&!/^ال/.test(toks[j+1])&&!/^[يتنأ]/.test(toks[j+1])){const nm=arNPAt([toks[j].slice(1),...toks.slice(j+1)],0);if(nm)return[nm.text];}
  if(j<toks.length&&AR_PREP.has(toks[j])){j++;if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[j]??''))j++;}
  else if(j<toks.length&&/^[بل]ال/.test(toks[j])){ /* clitic PP is the object: بالطاقة */ }
  else if(j<toks.length&&/^ب[\u0621-\u064a]{2,}ة$/.test(toks[j])&&j+1<toks.length&&/^ال/.test(toks[j+1])){ /* بعملية التركيب: masdar object */ }
  if(/^و[يتنأ][\u0621-\u064a]{2,}$/.test(toks[j]??'')||/^(ولا|ولم|ولن|عندما|حينما|إذا|بسبب|نتيجة|كلما|قريبا|لكنها|لكنه|لكن|فيما|فيه|فيها)$/.test(toks[j]??'')) return arObjects(toks,j+1).slice(0,1);
  const out:string[]=[];
  if(/^ب[\u0621-\u064a]{3,}$/.test(toks[j]??'')&&!/^ب(سيطة|عيدة|طيئة|خار|نية|رية)$/.test(toks[j])&&toks[j+1]&&(/^ال/.test(toks[j+1])||/ة$/.test(toks[j+1]))) toks=[...toks.slice(0,j),toks[j].slice(1),...toks.slice(j+1)];
  let np=arNPAt(toks,j); if(!np) return out;
  out.push(np.text); j=np.end;
  const idafaHead=!/^ال/.test(toks[j-(np.end-(j)) ]??'')&&np.text.includes('_')&&!/^ال/.test(np.text);
  while(j<toks.length&&/^و[\u0621-\u064a]{2,}$/.test(toks[j])&&!/^(وحدة|وحدتها|وحدات|وجود|وفق|وزن|وجه)$/.test(toks[j])){
    const conj=toks[j].slice(1);
    if(/^(كله|كلها|جميعها|جميعا|بعضها)$/.test(conj)) break;
    if(AR_PREP.has(conj)||/^[يتنأ][\u0621-\u064a]{2,}$/.test(conj)||/^(ذلك|هذا|هذه|كذلك)$/.test(conj)) break;
    if(conj.length<=3&&/ة$/.test(conj)&&/^(الأكثر|الأقل|الأكبر|الأصغر)$/.test(toks[j-1]??'')) break;
    const sub=[conj,...toks.slice(j+1)];
    const n2=arNPAt(sub,0); if(!n2) break;
    if(!/^ال/.test(conj)&&!/^ال/.test(out[out.length-1])&&conj!==out[out.length-1].split('_')[0]&&n2.end===1){out[out.length-1]=out[out.length-1]+'_'+clean([toks[j],...toks.slice(j+1,j+n2.end)].join(' '));j=j+n2.end;continue;}
    // idafa-internal conjunct (جاذبية الشمس والقمر) merges into the NP;
    // definite-head conjuncts (الهيدروجين والأكسجين) emit separately.
    if(idafaHead&&out.length===1&&/^ال/.test(conj)&&conj!==out[0].split('_')[0]) out[0]=out[0]+'_و'+n2.text;
    else out.push(n2.text);
    j=j+n2.end;
  }
  return out;
}
function arSubjects(toks:string[],i:number):{subjects:string[];end:number}|null{
  if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[i]??'')) i++;
  const first=arNPAt(toks,i,'subject'); if(!first) return null;
  const subjects=[first.text]; let j=first.end;
  while(j<toks.length&&/^و[\u0621-\u064a]{2,}$/.test(toks[j])&&!/^(وفق|وجود|وحدة)$/.test(toks[j])){
    const conj=toks[j].slice(1); if(AR_PREP.has(conj)||/^[يتنأ][\u0621-\u064a]{2,}$/.test(conj)) break;
    if(/^(وفق|حسب|نتيجة|بسبب)$/.test(toks[j])) break;
    const sub=[conj,...toks.slice(j+1)]; const n2=arNPAt(sub,0,'subject'); if(!n2) break;
    // idafa-internal conjunct (حركة المد والجزر) merges; definite/
    // quantifier conjunct subjects (النباتات والطحالب) emit separately.
    const last=subjects[subjects.length-1];
    if(last.includes('_')&&!/^ال/.test(last)&&!AR_QUANT.has(last.split('_')[0])&&/^ال/.test(conj)) subjects[subjects.length-1]=last+'_و'+n2.text;
    else subjects.push(n2.text);
    j=j+n2.end;
  }
  return {subjects,end:j};
}
function verbAtomEarly(toks:string[],topic:string,prov:SoilAtom['provenance'],pol:'POSITIVE'|'NEGATIVE',atoms:SoilAtom[]){
  const verb=toks[1]; if(!verb) return;
  const rel=arRelationOf(verb); const objs=arObjects(toks,2);
  for(const o of objs) atoms.push(mk({root:arVerbRoot(verb),wazn:rel?'IS_A':'FORM_I_ACTION',predicate:rel??clean(verb),args:[topic,o],polarity:pol,provenance:prov}));
}
export function parseArabicClause(clause:string,prov:SoilAtom['provenance'],topic:string):{atoms:SoilAtom[];topic:string}|null{
  const _nt=clause.split(/\s+/); const _ni=_nt.findIndex(t=>/^(لا|ولا|لم|ولم|لن|ولن|ليس|ليست|فلا)$/.test(t.replace(/[،؛:]/g,'')));
  const arNeg=(_ni>=0&&_ni<=4&&!/^(يمكنه|يمكنها|يمكن|يستطيع|تستطيع)$/.test(_nt[_ni+1]??'')&&!_nt.slice(0,_ni).some(t=>/^(هو|هي)$/.test(t)))||/^ما\s+[يتنأ][\u0621-\u064a]{2,}/.test(clause.trim());
  let toks=clause.split(/\s+/).map(t=>t.replace(/[،؛:()«»"«»]/g,'')).filter(Boolean);
  toks=toks.filter(t=>!/^(دائما|أيضا|غالبا|عادة|تقريبا|كثيرا|أحيانا|جدا|نموذجيا|تاريخيا|أساسا|بحيث|فحيث|مباشرة|تماما|أيضاً|كهربائيا|عادة|عموما|لذا|لذلك|كما)$/.test(t));
  // strip discourse/aux heads: اليوم، / قد / سوف / لا يزال / ما زال
  while(toks.length>2&&/^(اليوم|أيضا|كذلك|قد|سوف|لقد)$/.test(toks[0])) toks=toks.slice(1);
  if(/^(لا|ما)$/.test(toks[0])&&/^(يزال|تزال|زال)$/.test(toks[1]??'')) toks=toks.slice(2);
  toks=toks.filter((t,idx)=>!(idx===0&&/^(لا|ولا|لم|ولم|لن|ولن|فلا)$/.test(t)));
  {const ni=toks.findIndex((t,idx)=>idx>=1&&idx<=4&&/^(لا|ولا|لم|لن)$/.test(t)&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[idx+1]??''));if(ni>0)toks.splice(ni,1);}
  // sentence-initial conjunction و: وتنجم / ومرحلة الجزر يحدث
  if(toks.length>2&&/^و[\u0621-\u064a]{3,}$/.test(toks[0])&&(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0].slice(1))||/ت$/.test(toks[0])||/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[2]??'')||/^(هو|هي)$/.test(toks[2]??''))) toks[0]=toks[0].slice(1);
  while(toks.length>2&&/^(غالبا|عادة|كثيرا|أحيانا)$/.test(toks[0])&&toks[1]==='ما') toks=toks.slice(2);
  while(toks.length>2&&/^(إذ|وكذلك|كذلك|أيضا|لكي|كي|ثم|فمثلا|مثلا|ولكن|لكن|بينما|وذلك)$/.test(toks[0])) toks=toks.slice(1);
  if(toks[0]==='خلافا'){const vi=toks.findIndex((t,idx)=>idx>=2&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));if(vi>0)toks=toks.slice(vi);else return null;}
  if(toks[0]==='بحسب'){const vi=toks.findIndex((t,idx)=>idx>=2&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));if(vi>0)toks=toks.slice(vi);}
  if(toks[0]==='من'&&toks[1]==='حيث') return null;
  if(toks.length>2&&/^و?(الأول|الثاني|الثالث|الرابع|الخامس):?$/.test(toks[0])) toks=toks.slice(1);
  if(/^فال[\u0621-\u064a]{2,}$/.test(toks[0])) toks[0]=toks[0].slice(1);
  if(/^و[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])) toks[0]=toks[0].slice(1);
  if(/^وال[\u0621-\u064a]{2,}$/.test(toks[0])) toks[0]=toks[0].slice(1);
  if(/^ف(هو|هي)$/.test(toks[0])) toks[0]=toks[0].slice(1);
  if(toks[0]==='من'&&toks[1]==='منظور') toks=toks.slice(4); // من منظور علم الأحياء
  if(toks.length<2) return null;
  const pol=arNeg?'NEGATIVE' as const:'POSITIVE' as const;
  const atoms:SoilAtom[]=[];
  const emit=(root:string,wazn:SoilAtom['wazn'],predicate:string,args:string[],attr?:SoilAtom['attr'])=>{
    if(args.every(Boolean)) atoms.push(mk({root,wazn,predicate,args,polarity:pol,provenance:prov,...(attr?{attr}:{})}));
  };
  // date-head adjunct: وفي سنة 1897 اكتشف طومسون الإلكترون (date is
  // place/time dimension, never subject/predicate; strip and parse rest)
  if(/^(وفي|في)$/.test(toks[0])&&/^(سنة|عام)$/.test(toks[1]??'')&&/^\d{3,4}$/.test(toks[2]??'')) toks=toks.slice(3);
  if(/^(عام|سنة)$/.test(toks[0])&&/^\d{3,4}$/.test(toks[1]??'')) toks=toks.slice(2);
  // ---- Fronting / taqdim: roles by case, preposition, voice and
  // agreement, never by token position alone. PP-fronted adjunct
  // (في المدينة تسبب الرياح...), agent-fronted passive (بواسطة
  // الطالب كُتِب الدرس), causal-fronted (بسبب الرياح ترتفع
  // الأمواج), object-fronted with resumptive enclitic (الدرس
  // كتبه الطالب / ارتفاع الأمواج في المدينة تسببه الرياح),
  // case-marked OVS (الدرسَ كتب الطالبُ), and subject/object
  // fronting disambiguated by verb-subject gender agreement
  // (الرسالة كتب الطالب: masc verb cannot agree with fem الرسالة,
  // so الرسالة is the fronted object). Ambiguous unvocalized order
  // with matching agreement everywhere is NOT guessed.
  {
    const bareTok=(t:string)=>t.replace(/[\u064b-\u0652\u0640]/g,'');
    const verbGender=(t:string):'M'|'F'|null=>{
      const w=bareTok(t);
      if(/^ي[\u0621-\u064a]{2,}$/.test(w))return 'M'; // imperfect 3ms
      if(/^(تت|تن|تست)[\u0621-\u064a]{2,}$/.test(w))return 'F'; // imperfect 3fs derived stem
      if(/[\u0621-\u064a]ت$/.test(w)&&!/^ت/.test(w)&&w.length>=4)return 'F'; // past 3fs كتبت/قرأت
      if(/^ت[\u0621-\u064a]{3}$/.test(w)||/^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(w))return null; // V/VI past masc vs imperfect fem: ambiguous
      if(/^[\u0621-\u064a]{3}$/.test(w)||/^أ[\u0621-\u064a]{3}$/.test(w)||/^(است|ان)[\u0621-\u064a]{3}$/.test(w)||/^ا[\u0621-\u064a]ت[\u0621-\u064a]{2}$/.test(w))return 'M'; // past 3ms (incl. hollow قال/جاء)
      return null;
    };
    const verbLike=(t:string):boolean=>{
      const w=bareTok(t);
      if(!w||/^ال/.test(w)||/ة$/.test(w)||AR_PREP.has(w))return false;
      if(/^(يمكن|يجب|ينبغي|يجوز|يحظر|يمنع|يلزم|يتعين|يسمح|يكون|تكون)$/.test(w))return false; // modal/copula closed class, never lexical verb slot
      if(/^(است|ان)[\u0621-\u064a]{3}ت?$/.test(w)||/^ا[\u0621-\u064a]ت[\u0621-\u064a]{2}ت?$/.test(w))return true; // distinctive derived past
      if(/^[يتنأ][\u0621-\u064a]{3,}$/.test(w)&&!/^أ[\u0621-\u064a]{2}ا[\u0621-\u064a]$/.test(w))return true; // imperfect (not أفعال noun)
      // Bare past triliteral / أفعل: verb only if the lexicon algebra
      // knows a verb candidate (كتب V) — noun predicates (سبب/نوع)
      // with no verb candidate stay nominal, never minted as verbs.
      // Hollow past CاC (قال/جاء/زاد: weak middle radical surfaces
      // as ا) is a verb shape in verb slot.
      if(/^[\u0621-\u064a]ا[\u0621-\u064a]$/.test(w))return true;
      if(w.length===4&&w[1]===w[2]&&w[3]==='ت')return true; // doubled past 3fs سبّبت (shadda stripped)
      if(/^[\u0621-\u064a]{3}ت?$/.test(w)||/^أ[\u0621-\u064a]{3}ت?$/.test(w))
        return unzipWord(w,DEFAULT_LEXICON).candidates.some(c=>c.pos==='V');
      return false;
    };
    const npGender=(np:ArNP):boolean=>arFem(np.text.split('_')[0]); // true = feminine
    const adjunctOnly=(rest:string[]):boolean=>rest.length===0||AR_PREP.has(rest[0])||/^[بل]ال/.test(rest[0]??'');
    // Case-marked roles (vocalized surface reaching the parser):
    // nominative NP = subject, accusative NP = object, any order.
    {
      const caseOf=(t:string):'Nom'|'Acc'|null=>/[ٌُ]$/.test(t)?'Nom':/[ًَ]ا?$/.test(t)?'Acc':null;
      const vi=toks.findIndex((t,i)=>i<=3&&verbLike(t)&&!caseOf(t));
      if(vi>=0&&toks.length>=3){
        const before=toks.slice(0,vi),after=toks.slice(vi+1);
        const npAt=(ts:string[])=>ts.length?arNPAt(ts.map(bareTok),0,'subject'):null;
        const headCase=(ts:string[],np:ArNP|null)=>np?caseOf(ts[np.end-1]):null;
        let subj:ArNP|null=null,obj:ArNP|null=null;
        const b=npAt(before),a=npAt(after);
        if(b&&a&&before.length===b.end&&adjunctOnly(after.slice(a.end).map(bareTok))){
          const cb=headCase(before,b),ca=headCase(after,a);
          if(cb==='Nom'&&ca==='Acc'){subj=b;obj=a;}
          else if(cb==='Acc'&&ca==='Nom'){subj=a;obj=b;}
        }else if(!before.length&&a){
          const rest=after.slice(a.end);const a2=npAt(rest);
          if(a2&&adjunctOnly(rest.slice(a2.end).map(bareTok))){
            const ca=headCase(after,a),ca2=headCase(rest,a2);
            if(ca==='Nom'&&ca2==='Acc'){subj=a;obj=a2;}
            else if(ca==='Acc'&&ca2==='Nom'){subj=a2;obj=a;}
          }
        }
        if(subj&&obj){const verb=bareTok(toks[vi]);emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[subj.text,obj.text]);return{atoms,topic:topic||subj.text};}
      }
    }
    // Object fronting with resumptive enclitic: NP (PP adjunct)?
    // verb+ه/ها subjectNP — the enclitic saturates the object slot
    // and corefers with the fronted NP (gender must agree).
    {
      for(let i=1;i<toks.length-1;i++){
        const em=bareTok(toks[i]).match(/^([\u0621-\u064a]{3,}?)(ها|ه)$/);
        if(!em||!verbLike(em[1]))continue;
        const front=arNPAt(toks.map(bareTok),0,'subject');
        if(!front||front.end>i)continue;
        const between=toks.slice(front.end,i).map(bareTok);
        const betweenOk=between.length===0||(AR_PREP.has(between[0])&&(()=>{const pp=arNPAt(between,1,'subject');return pp&&pp.end===between.length;})());
        if(!betweenOk)continue;
        if((em[2]==='ها')!==npGender(front))continue;
        const subj=arNPAt(toks.map(bareTok),i+1,'subject');
        if(subj&&adjunctOnly(toks.slice(subj.end).map(bareTok))){
          emit(arVerbRoot(em[1]),'FORM_I_ACTION',clean(em[1]),[subj.text,front.text]);
          return{atoms,topic:topic||subj.text};
        }
      }
    }
    // Agent-fronted passive (voice by بواسطة/من قبل preposition):
    // بواسطة الطالب كتب الدرس / بواسطة الطالب الدرس كتب.
    if(toks[0]==='بواسطة'||toks[0]==='بوساطة'||(toks[0]==='من'&&toks[1]==='قبل')){
      const ai=toks[0]==='من'?2:1;
      const agent=arNPAt(toks.map(bareTok),ai,'subject');
      if(agent){
        const rest=toks.slice(agent.end).map(bareTok);
        if(rest.length>=2&&verbLike(rest[0])){
          const patient=arNPAt(rest,1,'subject');
          if(patient){emit(arVerbRoot(rest[0]),'FORM_I_ACTION',clean(rest[0]),[agent.text,patient.text]);return{atoms,topic:topic||agent.text};}
        }
        const patient=arNPAt(rest,0,'subject');
        if(patient&&verbLike(rest[patient.end]??'')){
          const verb=rest[patient.end];
          emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[agent.text,patient.text]);
          return{atoms,topic:topic||agent.text};
        }
      }
    }
    // PP-fronted adjunct / causal: prep NP + verbal clause. The PP
    // is place/time/causal dimension, never subject or predicate;
    // roles come from the remainder clause. Nominal remainders
    // (في المدينة مدرسة) fall through untouched.
    if(AR_PREP.has(toks[0])&&toks[0]!=='بواسطة'&&toks[0]!=='بوساطة'){
      const ppNP=arNPAt(toks.map(bareTok),1,'subject');
      if(ppNP&&ppNP.end<toks.length){
        // The PP complement may over-consume the following subject
        // NP (في المدرسة الطالب يقرأ: المدرسة_الطالب); backtrack the
        // complement boundary and keep the parse whose remainder
        // clause carries the most grounded arguments.
        let best:{inner:{atoms:SoilAtom[];topic:string};ppText:string;restBare:string[];score:number}|null=null;
        for(let end=ppNP.end;end>=2;end--){
          const rest=toks.slice(end);
          const restBare=rest.map(bareTok);
          const subjNP=arNPAt(restBare,0,'subject');
          // Kana-headed remainder (قبل وصول الماء كان الجو باردا) is
          // a nominal-predicate clause owned by existing zarf/kana
          // handling; PP-stripping it would lose the predicate.
          const verbal=!AR_KANA.has(restBare[0])&&(verbLike(restBare[0])||AR_PREP.has(restBare[0])||(subjNP!==null&&verbLike(restBare[subjNP.end]??'')));
          if(!verbal)continue;
          const inner=parseArabicClause(rest.join(' '),prov,topic);
          if(!inner||!inner.atoms.length)continue;
          const ppText=end===ppNP.end?ppNP.text:clean(toks.slice(1,end).map(bareTok).join(' '));
          const score=inner.atoms.reduce((n,a)=>n+a.args.length,0);
          if(!best||score>best.score)best={inner,ppText,restBare,score};
        }
        if(best){
          const causal=/^(بسبب|بفعل|بفضل|نتيجة)$/.test(toks[0]);
          for(const at of best.inner.atoms){
            // Causal PP governing an intransitive resultant is its
            // cause argument (بسبب الرياح ترتفع الأمواج ==
            // ترتفع(الأمواج, الرياح), as in non-fronted order); a
            // locative adjunct PP inside the remainder (في المدينة)
            // never outranks the fronted cause for that slot.
            if(causal&&at.args.length===1)atoms.push({...at,args:[at.args[0],best.ppText]});
            else if(causal&&at.args.length===2&&best.restBare.some((t,i)=>/^(في|على|عند)$/.test(t)&&best!.restBare[i+1]===at.args[1].split('_')[0]))
              atoms.push({...at,args:[at.args[0],best.ppText]});
            else atoms.push(at);
          }
          return{atoms,topic:best.inner.topic};
        }
      }
    }
    // Subject/object fronting around a verb (SVO past, OVS by
    // agreement): NP verb NP — verb gender picks the subject when
    // the two NPs differ in gender; matching subject agreement is
    // plain SVO. Both-match ambiguity keeps SVO (topic first).
    {
      const first=arNPAt(toks.map(bareTok),0,'subject');
      if(first&&first.end>=1&&first.end<toks.length-1){
        const verb=bareTok(toks[first.end]);
        const second=arNPAt(toks.map(bareTok),first.end+1,'subject');
        if(second&&verbLike(verb)&&adjunctOnly(toks.slice(second.end).map(bareTok))){
          const g=verbGender(verb);
          const firstFem=npGender(first),secondFem=npGender(second);
          if(g&&((g==='F')!==firstFem)&&((g==='F')===secondFem)){
            emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[second.text,first.text]);
            return{atoms,topic:topic||second.text};
          }
          if(!g||((g==='F')===firstFem)){
            // SVO only for past verbs here; imperfect SVO is handled
            // by the existing nominal-sentence path below.
            if(!/^[يتنأ]/.test(verb)||/^ت[\u0621-\u064a]{3}$/.test(verb)){
              emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[first.text,second.text]);
              return{atoms,topic:topic||first.text};
            }
          }
        }
      }
    }
    // Verb + fronted PP adjunct + subject + object (تسبب في المدينة
    // الرياح القوية ارتفاع الأمواج): the PP is place dimension
    // between verb and subject, never the subject itself.
    if(toks.length>=5&&verbLike(toks[0])&&AR_PREP.has(bareTok(toks[1]))){
      const ppNP=arNPAt(toks.map(bareTok),2,'subject');
      if(ppNP){
        const subj=arNPAt(toks.map(bareTok),ppNP.end,'subject');
        const obj=subj?arNPAt(toks.map(bareTok),subj.end,'subject'):null;
        if(subj&&obj&&adjunctOnly(toks.slice(obj.end).map(bareTok))){
          const verb=bareTok(toks[0]);
          emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[subj.text,obj.text]);
          return{atoms,topic:topic||subj.text};
        }
      }
    }
    // VSO with fronted object by agreement: verb NP1 NP2 where the
    // verb cannot agree with NP1 but agrees with NP2 (كتب الرسالة
    // الطالب) — NP1 is the object, NP2 the subject.
    if(toks.length>=3&&verbLike(toks[0])){
      const verb=bareTok(toks[0]);const g=verbGender(verb);
      const np1=arNPAt(toks.map(bareTok),1,'subject');
      if(g&&np1&&np1.end<toks.length){
        const np2=arNPAt(toks.map(bareTok),np1.end,'subject');
        if(np2&&adjunctOnly(toks.slice(np2.end).map(bareTok))
          &&((g==='F')!==npGender(np1))&&((g==='F')===npGender(np2))){
          emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[np2.text,np1.text]);
          return{atoms,topic:topic||np2.text};
        }
      }
    }
  }
  // passive classification على أنها/أنه: تصنف البروتونات على أنها باريون
  {const ci=toks.findIndex(t=>/^(أنها|أنه)$/.test(t));
   if(ci>=2&&toks[ci-1]==='على'&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&arVerbRoot(toks[0])==='ص-ن-ف'){
     const subj=arNPAt(toks,1,'subject');const pred=arNPAt(toks,ci+1);
     if(subj&&pred){emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);
       const rest=parseArabicClause(toks.slice(pred.end).join(' '),prov,subj.text);if(rest)atoms.push(...rest.atoms);
       return{atoms,topic:subj.text};}}}
  // عدّ classification past: فعدت الإلكترونات جسيمات أولية (root ع-د-د)
  if(/^ف?عدت$/.test(toks[0])||/^ف?عد$/.test(toks[0])){
    const subj=arNPAt(toks,1,'subject');const pred=subj?arNPAt(toks,subj.end):null;
    if(subj&&pred){emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);return{atoms,topic:subj.text};}
  }
  // existential + هو definition: توجد مضاد للبروتون هو نقيض البروتون
  if(/^(توجد|يوجد)$/.test(toks[0])){
    const hi=toks.findIndex(t=>/^(هو|هي)$/.test(t));
    if(hi>=2){const subjToks=toks.slice(1,hi).map(t=>/^لل/.test(t)?'ال'+t.slice(2):t);
      const subj=arNPAt(subjToks,0,'subject');const pred=arNPAt(toks,hi+1);
      if(subj&&pred){emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);return{atoms,topic:subj.text};}}
  }
  // indefinite NP + يسمى NP: جسيم لاصق يسمى غلوون (subject is the NP
  // immediately before naming verb, not topic/head alone)
  {const ni=toks.findIndex((t,idx)=>idx>=1&&/^(يسمى|تسمى|يدعى|تدعى)$/.test(t));
   if(ni>=2&&!/^ال/.test(toks[0])&&!/^(هذا|هذه|ذلك|تلك)$/.test(toks[0])&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])){
     const subj=arNPAt(toks,0,'subject');const nm=arNPAt(toks,ni+1);
     if(subj&&subj.end===ni&&nm){emit(soilRootOf(nm.text),'IS_A','is_a',[subj.text,nm.text]);return{atoms,topic:topic||subj.text};}}}
  // enclitic-object VSO: واستعملها الهنود الحمر / نشرها المستعمرون
  // verb+ها/ه saturates object=topic, following definite NP is subject.
  {const em=toks[0].match(/^و?([\u0621-\u064a]{3,}?)(ها|ه)$/);
   if(em&&topic&&/^ال/.test(toks[1]??'')&&!/^ال/.test(em[1])&&!/^م/.test(em[1])&&!/ي$/.test(toks[1])){
     const subj=arNPAt(toks,1,'subject');
     if(subj){emit(arVerbRoot(em[1]),'FORM_I_ACTION',clean(em[1]),[subj.text,topic]);return{atoms,topic};}}}
  if(toks[0]==='حيث') toks=toks.slice(toks[1]==='أن'?2:1);
  // بينما contrast split: each side its own subject (يعبر جزؤه الحقيقي عن...)
  {const bi=toks.findIndex((t,idx)=>idx>=2&&t==='بينما');
   if(bi>0){const l=parseArabicClause(toks.slice(0,bi).join(' '),prov,topic);const r=parseArabicClause(toks.slice(bi+1).join(' '),prov,topic);
     if(l)atoms.push(...l.atoms);if(r)atoms.push(...r.atoms);if(atoms.length)return{atoms,topic};}}
  // كلما conditional correlation: كلما ازدادت الكثافة زاد معامل الانكسار
  if(toks[0]==='كلما'&&toks[1]&&!/^ال/.test(toks[1])&&toks[1].length>=3){
    const s1=arNPAt(toks,2,'subject');
    if(s1&&toks[s1.end]&&!/^ال/.test(toks[s1.end])&&!AR_PREP.has(toks[s1.end])){
      const v2=toks[s1.end];const s2=arNPAt(toks,s1.end+1,'subject');
      emit(arVerbRoot(toks[1]),'FORM_I_ACTION',clean(toks[1]),[s1.text]);
      if(s2)emit(arVerbRoot(v2),'FORM_I_ACTION',clean(v2),[s2.text]);
      if(atoms.length)return{atoms,topic:topic||s1.text};
    }
  }
  // وهو/وهي + nominal predicate + relative verb: وهو معامل يبين مدى...
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&toks[1]&&!/^ال/.test(toks[1])&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[2]??'')){
    emit(soilRootOf(toks[1]),'IS_A','is_a',[topic,clean(toks[1])]);
    const objs=arObjects(toks,3);
    for(const o of objs)emit(arVerbRoot(toks[2]),'FORM_I_ACTION',clean(toks[2]),[topic,o]);
    return{atoms,topic};
  }
  // modal garbage suppression: ويمكن مشاهدة ذلك (masdar+demonstrative, no claim)
  if(/^(و?يمكن)$/.test(toks[0])&&toks[1]&&AR_MASDAR.test(toks[1])&&/^(ذلك|هذا|هذه)$/.test(toks[2]??'')) return null;
  // NP يمكن أن يوصف NP كNP: modal passive, subject is initial NP
  {const mi=toks.findIndex(t=>t==='يمكن');
   if(mi>=1&&toks[mi+1]==='أن'&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[mi+2]??'')){
     const subj=arNPAt(toks,0,'subject');const verb=toks[mi+2];
     if(subj){const objs=arObjects(toks,mi+3);
       if(objs.length)for(const o of objs)emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[subj.text,o]);
       else emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[subj.text]);
       return{atoms,topic:topic||subj.text};}}}
  // masdar subject + يؤدي إلى masdar: زيادة معامل الانكسار يؤدي إلى نقصان سرعة الضوء
  {const yi=toks.findIndex((t,idx)=>idx>=1&&/^(يؤدي|تؤدي|يؤديان)$/.test(t)&&toks[idx+1]==='إلى');
   if(yi>0){const subj=arNPAt(toks,0,'subject');
     if(subj&&subj.end>=yi){subj.text=clean(toks.slice(0,yi).join(' '));const objs=arObjects(toks,yi+2);
       for(const o of objs)emit('أ-د-ي','FORM_I_ACTION','يؤدي',[subj.text,o]);
       if(atoms.length)return{atoms,topic:topic||subj.text};}}}
  // ليس لNP NP: ليس لمعامل الانكسار وحدة (negated possession, ل stripped)
  if(/^(ليس|ليست)$/.test(toks[0])&&/^ل[\u0621-\u064a]{2,}$/.test(toks[1]??'')){
    const subj=arNPAt([/^لل/.test(toks[1])?'ال'+toks[1].slice(2):toks[1].slice(1),...toks.slice(2)],0,'subject');
    if(subj){const pred=arNPAt(toks,1+subj.end);
      if(pred){emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);return{atoms,topic:subj.text};}}
  }
  // passive تستعمل هذه NP لmasdar NP: subject after demonstrative, purpose object
  if(/^(تستعمل|يستعمل|تستخدم|يستخدم)$/.test(toks[0])&&/^(هذا|هذه|ذلك|تلك)$/.test(toks[1]??'')){
    const subj=arNPAt(toks,2,'subject');
    if(subj){const stem=arPurposeStem(toks[subj.end]??'');
      if(stem){const objs=arObjects(toks,subj.end+1);
        const obj=objs[0]?clean(stem)+'_'+objs[0]:clean(stem);
        emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,obj]);
        return{atoms,topic:subj.text};}}
  }
  if(/^(فهي|فهو|وهي|وهو)$/.test(toks[0])&&topic&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[1]??'')){const rel=arRelationOf(toks[1]);let objs=arObjects(toks,2);if(toks[2]==='ما')objs=arObjects(toks,4);for(const o of objs)emit(arVerbRoot(toks[1]),rel?'IS_A':'FORM_I_ACTION',rel??clean(toks[1]),[topic,o]);if(atoms.length)return{atoms,topic};}
  if(/^(لكنها|لكنه|لكنهم)$/.test(toks[0])&&topic&&toks[1]){verbAtomEarly(toks,topic,prov,pol,atoms);if(atoms.length)return{atoms,topic};}
  if(toks[0]==='أما'){
    const fi=toks.findIndex((t,idx)=>idx>=2&&/^ف[يتنأ][\u0621-\u064a]{2,}$/.test(t));
    if(fi>1){const subj=arNPAt(toks,1,'subject');const verb=toks[fi].slice(1);
      if(subj&&/^(يكون|تكون)$/.test(verb)){const pred=arNPAt(toks,fi+1);
        if(pred){const objs=arObjects(toks,pred.end);emit(soilRootOf(pred.text),'PROPERTY',pred.text,[subj.text,...objs.slice(0,1)]);return{atoms,topic:subj.text};}}
      if(subj){const objs=arObjects(toks,fi+1);const rel=arRelationOf(verb);
        for(const o of objs)emit(arVerbRoot(verb),rel?'IS_A':'FORM_I_ACTION',rel??clean(verb),[subj.text,o]);
        const yi=toks.findIndex(t=>/^(يعرف|تعرف)$/.test(t));
        if(yi>0&&/^[بل]ال/.test(toks[yi+1]??'')){const nm=arNPAt(toks,yi+1);const ant=arNPAt(toks,yi-2,'subject');if(nm&&ant)emit(soilRootOf(nm.text),'IS_A','is_a',[ant.text,nm.text]);}
        if(atoms.length)return{atoms,topic:subj.text};}}
  }
  // عبارة عن definition: NP عبارة عن NP (relative verb after object kept);
  // antecedent is the NP ending at عبارة, main clause before it kept.
  {
    const ai=toks.findIndex((t,idx)=>t==='عبارة'&&toks[idx+1]==='عن');
    if(ai>=0&&toks[ai+2]){
      let ant:ArNP|null=null;
      for(const st of [ai-3,ai-2,ai-1]){if(st<0)continue;const cand=arNPAt(toks,st,'subject');if(cand&&cand.end===ai){ant=cand;break;}}
      if(ai>0&&(!ant||ant.end!==ai||ai>3)){const left=parseArabicClause(toks.slice(0,ai).join(' '),prov,topic);if(left)atoms.push(...left.atoms);}
      const subj=ant?.text||topic;
      const obj=arNPAt(toks,ai+2);
      if(subj&&obj){emit(soilRootOf(obj.text),'IS_A','is_a',[subj,obj.text]);
        const vi=toks.findIndex((t,idx)=>idx>=obj.end&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));
        if(vi>0){const vt=toks[vi];
          if(/^(منها|منه|فيها|فيه|بها|به)$/.test(toks[vi+1]??'')){const inner=arNPAt(toks,vi+2,'subject');if(inner)emit(arVerbRoot(vt),'FORM_I_ACTION',clean(vt),[inner.text,obj.text]);}
          else{const objs=arObjects(toks,vi+1);for(const o of objs)emit(arVerbRoot(vt),'FORM_I_ACTION',clean(vt),[obj.text,o]);}
        }
        return{atoms,topic:subj};}
    }
  }
  // standalone purpose clause (، لصنع الغذاء / ليصل إلى الجذور): subject=topic
  {
    const stem=arPurposeStem(toks[0]);
    if(stem&&topic&&toks[1]){
      const objs=arObjects(toks,1);
      for(const o of objs)emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[topic,o]);
      if(atoms.length)return{atoms,topic};
    }
  }
  // discourse head: وبالرغم من أن NP verb... -> inner clause valency
  if(/^(وبالرغم|بالرغم)$/.test(toks[0])&&toks[1]==='من'&&toks[2]==='أن') toks=toks.slice(3);
  if(toks[0]==='على'&&toks[1]==='الرغم'&&toks[2]==='من'&&/^(أن|أنه|أنها)$/.test(toks[3]??'')) toks=toks.slice(3);
  if(/^(لافتا|مشيرا)$/.test(toks[0])&&toks[1]==='إلى'&&toks[2]==='أن') toks=toks.slice(3);
  if(/^(عادة|غالبا)$/.test(toks[0])&&toks[1]==='ما') toks=toks.slice(2);
  if(toks[0]==='إلا'&&toks[1]==='أن') toks=toks.slice(2);
  if(toks[0]==='من'&&toks[1]==='الملاحظ'&&toks[2]==='أن') toks=toks.slice(3);
  if(toks[0]==='كما') toks=toks.slice(1);
  if(toks[0]==='بوجه'&&toks[1]==='عام') toks=toks.slice(2);
  if(toks[0]==='بشكل'&&toks[1]==='عام') toks=toks.slice(2);
  // أي أنها/أنه + verb: explanatory coreference, subject = topic
  // (أي أنها تقاس بالمقدار والاتجاه -> تقاس(السرعة, المقدار/الاتجاه))
  if(toks[0]==='أي'&&/^(أنها|أنه)$/.test(toks[1]??'')) toks=toks.slice(2);
  // قانون حساب NP ... هو: equation head, formula is not a claim atom
  if(toks[0]==='قانون'&&toks.some(t=>t==='='||t==='هو')) return null;
  if(toks.includes('=')) return null; // formula, not a prose claim
  // ومن أنواع NP NP: enumeration, contained type (ومن أنواع السرعة
  // سرعة ثابتة -> contains(السرعة, سرعة_ثابتة)); head alone mints nothing
  if(/^(ومن|من)$/.test(toks[0])&&toks[1]==='أنواع'){
    const whole=arNPAt(toks,2,'subject');
    if(whole){const rest=arObjects(toks,whole.end);
      for(const o of rest)emit('ن-و-ع','IS_A','contains',[whole.text,o]);
      return{atoms,topic:whole.text};}
    return null;
  }
  // يرمز لها/له بـNP, يرمز إلى NP بالرمز NP: symbol naming dimension
  {
    const vi=toks.findIndex(t=>/^(يرمز|ترمز)$/.test(t));
    if(vi>=0){
      const bi=toks.findIndex((t,idx)=>idx>vi&&(/^[ب][\u0621-\u064a]{2,}$/.test(t)&&!AR_PREP.has(t)||t==='بالرمز'));
      if(bi>vi){
        const sym=arNPAt(toks,toks[bi]==='بالرمز'?bi+1:bi);
        const subj=vi>0?arNPAt(toks,0,'subject')?.text:topic;
        if(sym&&subj){emit('ر-م-ز','FORM_I_ACTION','يرمز',[subj,clean(sym.text.replace(/^ب/,''))]);return{atoms,topic:subj};}
      }
      if(vi===0||/^(لها|له)$/.test(toks[vi+1]??'')) return null; // symbol alone, no garbage
    }
  }
  // وحدتها/وحدته NP: unit dimension of topic (وحدتها المتر بالثانية)
  if(/^(وحدتها|وحدته)$/.test(toks[0])&&topic){
    const unit=arNPAt(toks,1,'subject');
    if(unit){emit('و-ح-د','IS_A','وحدة',[topic,unit.text]);return{atoms,topic};}
  }
  // تساوي/يساوي equality: NP تساوي NP / تساوي NUM NP (subject topic)
  {
    const vi=toks.findIndex(t=>/^(تساوي|يساوي|تعادل|يعادل)$/.test(t));
    if(vi>=0&&!/^\d/.test(toks[vi+1]??'')){ // numeric يساوي = attr value, handled below
      const subj=vi>0?arNPAt(toks,0,'subject')?.text:topic;
      const objs=arObjects(toks,vi+1);
      if(subj&&objs.length){for(const o of objs)emit('س-و-ي','IS_A','equals',[subj,o]);return{atoms,topic:subj};}
      if(subj){emit('س-و-ي','IS_A','equals',[subj]);return{atoms,topic:subj};}
    }
  }
  // relative فيها/فيه verb: NP التي يقطع فيها الجسم إزاحات ->
  // يقطع(الجسم, إزاحات), antecedent is place dimension not object
  {
    const vi=toks.findIndex((t,idx)=>idx>=1&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t)&&!/^(تقاس|يقاس|تسمى|يسمى)$/.test(t)&&/^(فيها|فيه)$/.test(toks[idx+1]??''));
    if(vi>0){
      const subj=arNPAt(toks,vi+2,'subject');
      if(subj){const objs=arObjects(toks,subj.end);
        for(const o of objs)emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,o]);
        if(atoms.length)return{atoms,topic};}}
  }
  // يشار إليها (pronoun object, naming elsewhere) / لتمييزها عن NP
  // purpose masdar+enclitic: adjuncts, mint nothing.
  if(toks.some((t,i)=>/^(يشار|تشار)$/.test(t)&&/^(إليها|إليه|إليهما)$/.test(toks[i+1]??''))){
    const ai=toks.findIndex(t=>/^(أنه|أنها)$/.test(t));
    if(ai>0&&topic){const o=arNPAt(toks,ai+1);if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);return{atoms,topic};}}
    return null;}
  if(/^ل[\u0621-\u064a]{3,}ها$/.test(toks[0])&&toks[1]==='عن') return null;
  // يمكن أن verb NP إلى NP (modal causative): subject after verb
  if(toks[0]==='يمكن'&&toks[1]==='أن'&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[2]??'')&&!/^(يكون|تكون)$/.test(toks[2])){
    const subj=arNPAt(toks,3,'subject');
    if(subj){const ii=toks.findIndex((t,idx)=>idx>=subj.end&&/^(إلى|على|في|من)$/.test(t));
      const objs=ii>0?arObjects(toks,ii+1):arObjects(toks,subj.end);
      if(objs.length)for(const o of objs)emit(arVerbRoot(toks[2]),'FORM_I_ACTION',clean(toks[2]),[subj.text,o]);
      else emit(arVerbRoot(toks[2]),'FORM_I_ACTION',clean(toks[2]),[subj.text]);
      return{atoms,topic:topic||subj.text};}
  }
  // Form VI mutual governing مع: معدل فقدان الحرارة لجسم ما يتناسب مع الفرق
  {
    const vi=toks.findIndex((t,idx)=>idx>=1&&idx<=7&&arFormOf(t)==='VI'&&toks[idx+1]!==undefined&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0]));
    const mi=toks.findIndex((t,idx)=>idx>vi&&t==='مع');
    if(vi>0&&mi>vi){
      let subj:ArNP|null=null;
      for(const st of [0,1,2]){const cand=arNPAt(toks,st,'subject');if(cand&&cand.end<=vi&&(!subj||cand.text.length>subj.text.length))subj=cand;}
      const objs=arObjects(toks,mi+1);
      if(subj&&objs.length){for(const o of objs)emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,o]);return{atoms,topic:topic||subj.text};}
    }
  }
  {const ei=toks.findIndex((t,idx)=>idx>=2&&t==='إلا'&&toks[idx+1]==='أن');
   if(ei>0){const l=parseArabicClause(toks.slice(0,ei).join(' '),prov,topic);const r=parseArabicClause(toks.slice(ei+2).join(' '),prov,topic);
     if(l)atoms.push(...l.atoms);if(r)atoms.push(...r.atoms);if(atoms.length)return{atoms,topic};}}
  // أنه/أنها + passive/imperfect verb: subject is topic (أنه يناقش كطريقة)
  if(/^(أنه|أنها|بأنه|بأنها)$/.test(toks[0])&&!topic) return null;
  if(/^(أنه|أنها|بأنه|بأنها)$/.test(toks[0])&&topic&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[1]??'')){
    emit(arVerbRoot(toks[1]),'FORM_I_ACTION',clean(toks[1]),[topic]);
    return {atoms,topic};
  }
  // modal يجب/ينبغي عدم الخلط بينه وبين NP: negated identity, not a
  // يجب predicate; يشار إليها باسم NP naming in same clause kept.
  if(/^(يجب|ينبغي|وجب)$/.test(toks[0])){
    const bi=toks.findIndex(t=>/^(بينه|بينها|بينهما)$/.test(t));
    if(toks[1]==='عدم'&&bi>0&&toks[bi+1]==='وبين'){
      const other=arNPAt(toks,bi+2,'subject');
      if(other&&topic) atoms.push(mk({root:soilRootOf(other.text),wazn:'IS_A',predicate:'is_a',args:[topic,other.text],polarity:'NEGATIVE',provenance:prov}));
      const ni=toks.findIndex(t=>t==='باسم');
      if(ni>0){const nm=arNPAt(toks,ni+1);if(nm&&other)emit(soilRootOf(nm.text),'IS_A','is_a',[other.text,nm.text]);}
      if(atoms.length)return{atoms,topic};
    }
    if(toks[1]==='أن'&&toks[2]){const inner=parseArabicClause(toks.slice(2).join(' '),prov,topic);if(inner)return inner;}
    return null; // modality dimension only, never core predicate يجب
  }
  // ينص/تنص NP على أن clause: outer statement atom + inner clause atoms
  {
    const vi=toks.findIndex(t=>/^(ينص|تنص|نص|نصت)$/.test(t));
    if(vi>=0&&toks[vi+1]&&!/^(على|أن)$/.test(toks[vi+1])||vi===0){
      const ai=toks.findIndex((t,idx)=>idx>vi&&t==='أن'&&toks[idx-1]==='على');
      if(ai>vi){
        let subj=vi>0?arNPAt(toks,0,'subject'):arNPAt(toks,vi+1,'subject');
        if(subj&&toks[subj.end]&&!/^ال/.test(toks[subj.end])&&!AR_PREP.has(toks[subj.end])&&toks[subj.end+1]==='على')subj={text:clean(subj.text+' '+toks[subj.end]),end:subj.end+1};
        const inner=parseArabicClause(toks.slice(ai+1).join(' '),prov,topic);
        const innerSubj=inner?.atoms[0]?.args[0];
        if(subj&&innerSubj)emit('ن-ص-ص','FORM_I_ACTION','ينص',[subj.text,innerSubj]);
        if(inner)atoms.push(...inner.atoms);
        if(atoms.length)return{atoms,topic:topic||subj?.text||''};
      }
    }
  }
  // ينطبق/تنطبق governing على/في: SVO (التعريف ينطبق في سياقات) and
  // VSO (ينطبق هذا القانون عندما...) — place dimension is the object.
  {
    const vi=toks.findIndex(t=>/^(ينطبق|تنطبق|ينطبقان|تنطبقان)$/.test(t));
    if(vi>=0){
      let subj:ArNP|null=null;
      if(vi>0){for(const st of [vi-3,vi-2,vi-1]){if(st<0)continue;let s0=st;if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[s0]))s0++;const cand=arNPAt(toks,s0,'subject');if(!subj&&cand&&(cand.end===vi||(/^ل[\u0621-\u064a]{2,}$/.test(toks[cand.end]??'')&&cand.end+1<=vi)))subj={text:cand.text,end:vi};}
        if(!subj){const s=arNPAt(toks,0,'subject');if(s&&s.end<=vi)subj={text:s.text,end:vi};}}
      if(!subj&&toks[vi+1]){let si=vi+1;if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[si]))si++;subj=arNPAt(toks,si,'subject');}
      let oi=vi+1; while(oi<toks.length&&/^(فقط|أيضا|عادة|غالبا)$/.test(toks[oi]))oi++;
      if(subj&&oi===vi+1&&subj.end>vi)oi=subj.end;
      while(oi<toks.length&&/^(فقط|أيضا|عادة|غالبا)$/.test(toks[oi]))oi++;
      if(subj&&/^(على|في)$/.test(toks[oi]??'')){
        const objs=arObjects(toks,oi);
        for(const o of objs)emit('ط-ب-ق','FORM_I_ACTION','ينطبق',[subj.text,o]);
        if(atoms.length)return{atoms,topic:topic||subj.text};
      }
      if(subj&&vi===0){emit('ط-ب-ق','FORM_I_ACTION','ينطبق',[subj.text]);return{atoms,topic:topic||subj.text};}
    }
  }
  // تقاس/يقاس بالنسبة إلى NP, بـNP, منها/منه: measured subject is
  // topic/antecedent or preceding NP; reference is place dimension.
  {
    const vi=toks.findIndex(t=>/^(تقاس|يقاس|تقاسان|يقاسان)$/.test(t));
    if(vi>=0&&!toks.some(t=>/^(تسمى|يسمى|تدعى|يدعى)$/.test(t)||/^\d/.test(t))){
      let subj:ArNP|null=null;
      if(vi>0){const s=arNPAt(toks,0,'subject');if(s&&s.end<=vi)subj=s;}
      let oi=vi+1;
      if(!subj&&toks[oi]&&/^ال/.test(toks[oi])){const s=arNPAt(toks,oi,'subject');if(s&&(toks[s.end]==='بالنسبة'||/^ب/.test(toks[s.end]??''))){subj=s;oi=s.end;}}
      if(toks[oi]==='بالنسبة'&&toks[oi+1]==='إلى')oi+=2;
      else if(/^(بها|به|منها|منه|عليها|عليه)$/.test(toks[oi]??'')){const inner=arNPAt(toks,oi+1,'subject');if(inner&&topic){emit('ق-ي-س','FORM_I_ACTION','تقاس',[inner.text,topic]);return{atoms,topic};}oi++;}
      const ui=toks.findIndex((t,idx)=>idx>vi&&/^(بوحدة|بمقياس|بوحدات)$/.test(t));
      const objs=ui>0?arObjects(toks,ui):(oi<toks.length?arObjects(toks,oi):[]);
      const subjText=subj?.text||topic;
      if(subjText&&objs.length){for(const o of objs)emit('ق-ي-س','FORM_I_ACTION','تقاس',[subjText,o]);return{atoms,topic:topic||subjText};}
      if(subjText){emit('ق-ي-س','FORM_I_ACTION','تقاس',[subjText]);return{atoms,topic:topic||subjText};}
    }
  }
  // SVO contains definite/dual object: انتقال الحرارة يشمل عمليتي
  // التوصيل الحراري والإزاحة — dual idafa head drops, annexes contained.
  {
    const vi=toks.findIndex((t,idx)=>idx>=1&&/^(يشمل|تشمل|يضم|تضم|يتضمن|تتضمن|يحتوي|تحتوي)$/.test(t));
    if(vi>0&&toks[vi+1]){
      const subj=arNPAt(toks,0,'subject');
      if(subj&&subj.end<=vi){
        let objs=arObjects(toks,vi+1);
        objs=objs.flatMap(o=>o.split(/_و(?=ال)/)).map(o=>{const p=o.split('_');return p.length>1&&/(تي|تا|ي)$/.test(p[0])&&!/^ال/.test(p[0])?p.slice(1).join('_'):o;});
        if(objs.length){for(const o of objs)emit(arVerbRoot(toks[vi]),'IS_A','contains',[subj.text,o]);return{atoms,topic:subj.text};}
      }
    }
  }
  // VSO تؤدي NP إلى masdar-NP: causative object after إلى
  if(/^(يؤدي|تؤدي)$/.test(toks[0])){
    const subj=arNPAt(toks,1,'subject');
    if(subj){const ii=toks.findIndex((t,idx)=>idx>=subj.end&&t==='إلى');
      if(ii>0){const objs=arObjects(toks,ii+1);for(const o of objs)emit('أ-د-ي','FORM_I_ACTION','يؤدي',[subj.text,o]);if(atoms.length)return{atoms,topic:topic||subj.text};}}
  }
  // dual naming valency: ... في موضعين يسميان X وY (subject = dual NP,
  // names are objects; main clause atom kept by recursion on the left)
  {
    const di=toks.findIndex(t=>/^(يسميان|تسميان|يدعيان|تدعيان|يعرفان|تعرفان)$/.test(t));
    if(di>=0){
      let dualSubj=topic;
      for(let k=di-1;k>=Math.max(0,di-4);k--){ if(/[ء-ي]{3,}(ين|ان)$/.test(toks[k])&&!/^(بين|حين|أين)$/.test(toks[k])){dualSubj=clean(toks[k]);break;} }
      if(di>1){const left=parseArabicClause(toks.slice(0,di).join(' '),prov,topic);if(left)atoms.push(...left.atoms);}
      const names=arObjects(toks,di+1);
      if(dualSubj) for(const nm of names) emit(soilRootOf(nm),'IS_A','is_a',[dualSubj,nm]);
      if(atoms.length) return {atoms,topic:topic||dualSubj};
    }
  }
  // يمكن لNP (التي verb) أن verb: subject is the ل-NP, main verb after أن
  if(toks[0]==='يمكن'&&/^لل/.test(toks[1]??'')){
    const subj=arNPAt(toks,1,'subject');
    const ai=toks.findIndex(t=>t==='أن');
    if(subj&&ai>0&&toks[ai+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ai+1])){
      const objs=arObjects(toks,ai+2);
      if(objs.length)for(const o of objs)emit(arVerbRoot(toks[ai+1]),'FORM_I_ACTION',clean(toks[ai+1]),[subj.text,o]);
      else emit(arVerbRoot(toks[ai+1]),'FORM_I_ACTION',clean(toks[ai+1]),[subj.text]);
      const ri2=toks.findIndex(t=>/^(الذي|التي)$/.test(t));
      if(ri2>0&&toks[ri2+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ri2+1]))emit(arVerbRoot(toks[ri2+1]),'FORM_I_ACTION',clean(toks[ri2+1]),[subj.text]);
      return{atoms,topic:topic||subj.text};
    }
  }
  // contains-list: تشمل/تضم + indefinite list, subject is topic
  // (تشمل هوريكين، وتيفون، وعاصفة استوائية) each item contained.
  if(topic&&/^(تشمل|يشمل|تضم|يضم|تحتوي|يحتوي)$/.test(toks[0])&&toks[1]&&!/^ال/.test(toks[1])){
    const items:string[]=[];let seg:string[]=[];
    const flush=()=>{if(seg.length){const np=arNPAt(seg,0);if(np)items.push(np.text);seg=[];}};
    for(const t of toks.slice(1)){if(t==='أو'){flush();continue;}if(/^و[\u0621-\u064a]{2,}$/.test(t)&&seg.length){flush();seg=[t.slice(1)];}else seg.push(t);}
    flush();
    if(items.length>=2){for(const it of items)emit('ش-م-ل','IS_A','contains',[topic,it]);return{atoms,topic};}
  }
  // quantifier-pronoun subject boundary: يدخل كله في الحساب (subject
  // omitted/topic, كله is boundary not an argument).
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&/^(كله|كلها|كلهم|جميعها|جميعه|بعضها|بعضه)$/.test(toks[1]??'')){
    const objs=arObjects(toks,2);
    const subj=topic||clean(toks[1]);
    if(objs.length)for(const o of objs)emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj,o]);
    else emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj]);
    return{atoms,topic};
  }
  // negation scope ولا يعني/لا تعني أن...: negated implication, subject
  // is topic/ذلك antecedent, object is the أن-clause subject NP.
  if(/^(يعني|تعني|يعنى)$/.test(toks[0])&&pol==='NEGATIVE'){
    const ai=toks.findIndex(t=>t==='أن'||t==='بأن');
    const obj=ai>0?arNPAt(toks,ai+1,'subject'):arNPAt(toks,1);
    const subj=topic||'ذلك';
    if(obj) emit('ع-ن-ي','FORM_I_ACTION','يعني',[subj,obj.text]);
    else emit('ع-ن-ي','FORM_I_ACTION','يعني',[subj]);
    if(atoms.length) return {atoms,topic};
  }
  // passive classification verb-initial: يعد/تصنف/يعتبر NP (ضمن|إلى|من)? NP
  // (يعد الهوريكين إعصارا استوائيا، تصنف العواصف ضمن الأعاصير) is_a,
  // following relative/verb clause kept with classified subject.
  if(/^(يعد|تعد|يعتبر|تعتبر|يصنف|تصنف|يُصنف|تُصنف)$/.test(toks[0])&&toks[1]&&/^ال/.test(toks[1])){
    const subj=arNPAt(toks,1,'subject');
    if(subj&&toks[subj.end]){
      let pi=subj.end; if(/^(ضمن|إلى|من|ك)$/.test(toks[pi])) pi++;
      const pred=arNPAt(toks,pi);
      if(pred&&pred.text!==subj.text){
        emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,clean(pred.text.replace(/ا(?=_|$)/g,''))]);
        const vi=toks.findIndex((t,idx)=>idx>=pred.end&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));
        if(vi>0){const objs=arObjects(toks,vi+1);for(const o of objs)emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,o]);}
        return {atoms,topic:subj.text};
      }
    }
  }
  // passive يشار إلى NP بأسماء/باسم NP: subject is the إلى-NP, then
  // تشمل list items are contained names of that subject.
  if(/^(يشار|تشار)$/.test(toks[0])&&toks[1]==='إلى'){
    const subj=arNPAt(toks,2,'subject');
    if(subj){
      const bi=toks.findIndex((t,idx)=>idx>=subj.end&&/^[بل][\u0621-\u064a]{2,}$/.test(t));
      const nm=bi>0?arNPAt(toks,bi):null;
      emit('ش-و-ر','FORM_VII_RESULTANT','يشار',[subj.text,...(nm?[nm.text]:[])]);
      const ci=toks.findIndex(t=>/^(تشمل|يشمل|تضم|يضم)$/.test(t));
      if(ci>0){const items=arObjects(toks,ci+1);for(const it of items)emit('ش-م-ل','IS_A','contains',[subj.text,it]);}
      return {atoms,topic:subj.text};
    }
  }
  // كان/يكون PP or elative predicate: كان المركز في الوسط، يكون دورانها
  // ضد عقارب الساعة، NP يكون مركزها أكثر دفئا من أطرافها.
  {
    const ki=toks.findIndex((t,idx)=>(AR_KANA.has(t)||/^(يكون|تكون)$/.test(t))&&(!/^(ظل|ظلت|بات|أمسى|أضحى)$/.test(t)||idx===0||/^ال/.test(toks[idx-1]??''))&&(idx<=8||toks.slice(Math.max(0,idx-4),idx).includes('أن'))); // ظل noun (ظل القمر) is not kana
    if(ki>=0){
      const subj=arNPAt(toks,ki+1,'subject');
      if(subj&&toks[subj.end]){
        const rest=subj.end;
        if(AR_PREP.has(toks[rest])&&toks[rest]!=='من'){
          const objs=arObjects(toks,rest);
          for(const o of objs) emit('ك-و-ن','PROPERTY',clean(toks[rest]),[subj.text,o]);
          if(atoms.length) return {atoms,topic:topic||subj.text};
        }
        if(/^(أكثر|أقل|أكبر|أصغر|أشد|أقوى|أضعف)$/.test(toks[rest])&&toks[rest+1]){
          const pred=clean(toks[rest]+' '+arTanwin(toks[rest+1]));
          const objs=toks[rest+2]==='من'?arObjects(toks,rest+2):[];
          emit(soilRootOf(toks[rest+1]),'PROPERTY',pred,[subj.text,...objs.slice(0,1)]);
          return {atoms,topic:topic||subj.text};
        }
        if(/^ال/.test(toks[rest])){ // يكون الحمل الشكل السائد: definite predicate is_a
          const pred=arNPAt(toks,rest);
          if(pred&&pred.text!==subj.text){emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);return {atoms,topic:subj.text};}
        }
        if(ki>0&&ki<=4&&!/^ال/.test(toks[rest])&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[rest])){
          const pred=arTanwin(toks[rest]); const objs=arObjects(toks,rest+1);
          emit(soilRootOf(pred),'PROPERTY',clean(pred),[subj.text,...objs.slice(0,1)]);
          return {atoms,topic:topic||subj.text};
        }
      }
    }
  }
  // definition هو after أو-alternatives / naming list:
  // الإعصار، أو المداري ويعرف باسم النوجة هو عاصفة تتميز...
  {
    const hi=toks.findIndex(t=>/^(هو|هي)$/.test(t));
    if(hi>=3&&toks[hi+1]&&!/^ال/.test(toks[hi+1])){
      const subj=toks[0]==='أو'?(topic?{text:topic,end:1}:arNPAt(toks,1,'subject')):arNPAt(toks,0,'subject');
      const pred=arNPAt(toks,hi+1);
      if(subj&&pred&&pred.text!==subj.text){
        emit(soilRootOf(pred.text),'IS_A','is_a',[subj.text,pred.text]);
        const yi=toks.findIndex(t=>/^(يعرف|تعرف|يسمى|تسمى)$/.test(t));
        if(yi>0&&yi<hi){const bi=toks.findIndex((t,idx)=>idx>yi&&idx<hi&&(t==='باسم'||/^[بل][\u0621-\u064a]{2,}$/.test(t)));const nm=bi>0?arNPAt(toks,toks[bi]==='باسم'?bi+1:bi):null;if(nm)emit(soilRootOf(nm.text),'IS_A','is_a',[subj.text,nm.text]);}
        const vi=toks.findIndex((t,idx)=>idx>=pred.end&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));
        if(vi>0){const objs=arObjects(toks,vi+1);for(const o of objs)emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,o]);}
        return {atoms,topic:subj.text};
      }
    }
  }
  // وهي ظاهرة تعرف باسم NP: property noun + naming, subject topic.
  if(/^(وهي|وهو)$/.test(toks[0])&&topic&&toks[1]&&!/^ال/.test(toks[1])&&/^(تعرف|يعرف|تسمى|يسمى)$/.test(toks[2]??'')){
    emit(soilRootOf(toks[1]),'PROPERTY',clean(toks[1]),[topic]);
    const bi=toks.findIndex((t,idx)=>idx>=3&&(t==='باسم'||/^[بل][\u0621-\u064a]{2,}$/.test(t)));
    const nm=bi>0?arNPAt(toks,toks[bi]==='باسم'?bi+1:bi):null;
    if(nm) emit(soilRootOf(nm.text),'IS_A','is_a',[topic,nm.text]);
    return {atoms,topic};
  }
  // fraction نحو a/b من NP: ratio attr, نحو is approximator not predicate
  {const fi=toks.findIndex(t=>/^\d+\/\d+$/.test(t));
   if(fi>=1){const [fa,fb]=toks[fi].split('/').map(Number);
     let end=fi; while(end>0&&/^(نحو|حوالي|قرابة|زهاء)$/.test(toks[end-1]))end--;
     const np=arNPAt(toks,Math.max(0,end-2),'subject');
     const name=np?np.text:'نسبة';
     const entity=name.includes('_ال')?name.split('_').slice(1).join('_'):(topic||name);
     const unit=toks[fi+1]==='من'?(arNPAt(toks,fi+2)?.text??'من'):(toks[fi+1]??'');
     emit(soilRootOf(name),'ATTR_VALUE',name,[entity],{name,value:fa/fb,unit});
     return{atoms,topic:topic||entity};}}
  // تتكون/تحتوي من NUM NP و NUM NP: numeric-counted contains, no attr garbage
  {const vi=toks.findIndex(t=>/^(تتكون|يتكون|تحتوي|يحتوي|تشمل|يشمل)$/.test(t));
   if(vi>=0&&toks.some(t=>/^\d+$/.test(t))){
     const subj=vi>0?arNPAt(toks,0,'subject'):arNPAt(toks,vi+1,'subject');
     const subjText=subj&&vi>0?subj.text:(subj?subj.text:topic);
     let emitted=false;
     for(let i=vi+1;i<toks.length;i++){if(/^\d+$/.test(toks[i])&&toks[i+1]){const obj=arNPAt(toks,i+1);if(obj&&subjText){const adj=toks[obj.end];const objText=adj&&!/^و/.test(adj)&&!/^ال/.test(adj)&&adj.length>=3?obj.text+'_'+clean(adj):obj.text;emit('ح-و-ي','IS_A','contains',[subjText,objText]);emitted=true;}}}
     if(emitted)return{atoms,topic:subjText};}}
  // numeric attribute: NP نحو/حوالي NUM UNIT, or يبلغ NP NUM UNIT
  const numI=toks.findIndex(t=>/^-?\d+(\.\d+)?(-\d+(\.\d+)?)?$/.test(t));
  const isYear=numI>=1&&/^(عام|سنة|العام)$/.test(toks[numI-1])&&Number(toks[numI])>=1000;
  if(numI>=1&&toks[numI+1]&&!isYear&&(!AR_PREP.has(toks[numI+1])||/^(تحت|فوق|على)$/.test(toks[numI+1]))){
    let end=numI; while(end>0&&/^(نحو|حوالي|قرابة|زهاء|بمقدار|بما|أكثر|أقل|أزيد|من|ب|بين|عند|إلى|على|منذ|قبل|بعد|مقدارها|مقداره|قيمتها|قيمته|يقارب|تقارب|أو|ما)$/.test(toks[end-1])) end--;
    if(/^(بمقدار|نحو|حوالي)$/.test(toks[end-1]??'')) end--;
    if(/^(ازداد|زادت|ازدادت|يبلغ|تبلغ|يصل|تصل|بلغ)$/.test(toks[end-1]??'')) end--;
    let start=end; while(start>0&&end-start<3&&!AR_PREP.has(toks[start-1])&&!/^(يبلغ|يصل|تصل|تقدر|يقدر|تبلغ|هو|هي|في|إلى|عند|بين|نحو|حوالي|ب|تكون|يكون|كان|كانت|أن|إن|كما)$/.test(toks[start-1])) start--; if(toks[start]==='ب')start++;
    if(/^لل[\u0621-\u064a]{2,}$/.test(toks[0])&&start===0)start=1; // للبروتون شحنة موجبة مقدارها
    let name=toks[numI+1]==='%'?'نسبة':clean(toks.slice(start,end).join(' ').replace(/\s+ما$/,'').replace(/^(تقدر|يقدر|يبلغ|تبلغ|يصل|تصل)\s+/,'').replace(/^(وهو|وهي)\s+ما\s+/,'').replace(/^(كما\s+)?(أن|إن)\s+/,''));
    if(/^(أضعاف|ضعف)$/.test(toks[numI+1])){const np=arNPAt(toks,numI+2);if(np)name=np.text;}
    if(/^ب[ء-ي]{2,}ة$/.test(toks[numI-1]??'')) name=clean(toks[numI-1].slice(1)); // measure PP: بزاوية 5 درجات
    if(/يعادل|يقابل/.test(name))name=toks[numI+1]==='%'?'نسبة':(topic||'قيمة');
    if(/^(عمر|طول|عرض|ارتفاع|مساحة|حجم|وزن|قطر|سرعة|عدد|نسبة|معدل|درجة)$/.test(toks[0])&&numI>2){const np0=arNPAt(toks,0,'subject');if(np0)name=np0.text;}
    if(start>=4&&/^(تتم|يتم|يحدث|تحدث)$/.test(toks[0])){const left=parseArabicClause(toks.slice(0,start).join(' '),prov,topic);if(left)atoms.push(...left.atoms);}
    const hi2=toks.findIndex(t=>/^(هو|هي)$/.test(t));
    if(hi2>0&&hi2<numI){const left=parseArabicClause(toks.slice(0,Math.max(hi2+2,toks.findIndex((t,idx)=>idx>hi2&&/^و[يتنأ]/.test(t))>0?toks.findIndex((t,idx)=>idx>hi2&&/^و[يتنأ]/.test(t)):hi2+2)).join(' '),prov,topic);if(left)atoms.push(...left.atoms);}
    const ri=toks.findIndex(t=>/^(الذي|التي|والذي|والتي)$/.test(t));
    if(ri>0&&ri<numI){const left=parseArabicClause(toks.slice(0,ri).join(' '),prov,topic);if(left)atoms.push(...left.atoms);}
    if(/^(توجد|يوجد|هناك)$/.test(toks[0])){const es=arNPAt(toks,1,'subject');if(es){const eo=arObjects(toks,es.end);emit('و-ج-د','FORM_I_ACTION','يوجد',[es.text,...eo.slice(0,1)]);}}
    if(/^(يتراوح|تتراوح|يبلغ|تبلغ)$/.test(toks[0])){const np0=arNPAt(toks,1,'subject');if(np0)name=np0.text;}
    if(toks[0]==='يقدر'||toks[0]==='تقدر'){const np0=arNPAt(toks,1,'subject');if(np0)name=np0.text;}
    if(toks[numI+1]==='%'){const np1=arObjects(toks,numI+2);if(np1[0])name=np1[0];}
    if(toks.some(t=>t==='بمعدل'))name='معدل_ضربات_'+(topic||'القلب');
    if(/^(وصف|وصفت)$/.test(toks[0])){const np1=arObjects(toks,numI+2);name='نوع'+(np1[0]?'_'+np1[0]:'');}
    if(/^(يعرف|تعرف)$/.test(toks[0])){const np1=arObjects(toks,numI+2);name='نوع'+(np1[0]?'_'+np1[0]:'');}
    if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&toks[1]&&/(ها|ه)$/.test(toks[1])){const subj=arNPAt(toks,1,'subject');const objs=arObjects(toks,numI+2);if(subj)for(const o of objs)atoms.unshift(mk({root:arVerbRoot(toks[0]),wazn:'FORM_I_ACTION',predicate:clean(toks[0]),args:[subj.text,o],polarity:pol,provenance:prov}));}
    if(/^(ما_يقارب|يقارب|نحو|حوالي)$/.test(name)){const np1=arNPAt(toks,numI+2);if(np1)name=np1.text;}
    if(/^(يحتوي|تحتوي|تشمل|يشمل|تضم|يضم)$/.test(toks[0])){const subj=arNPAt(toks,1,'subject');const obj=arNPAt(toks,numI+2);if(subj&&obj)atoms.unshift(mk({root:arVerbRoot(toks[0]),wazn:'IS_A',predicate:'contains',args:[subj.text,obj.text],polarity:pol,provenance:prov}));}
    if(!name||/^(تقدر|يقدر|ب)$/.test(name)){const np0=arNPAt(toks,0,'subject');if(np0)name=np0.text;}
    name=name.replace(/_(قد|للغاية|جدا|نحو|حوالي)$/,'').replace(/^(قد|للغاية)_/,'');
    let modalSubj='';{const mi3=toks.findIndex(t=>t==='يمكن');const ai3=toks.findIndex((t,idx)=>idx>mi3&&t==='أن');
     if(mi3>0&&ai3>mi3&&toks[ai3+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ai3+1])){
       const subj=arNPAt(toks,Math.max(0,mi3-2),'subject')||arNPAt(toks,0,'subject');
       const objs=arObjects(toks,ai3+2);
       if(subj){modalSubj=subj.text;for(const o of objs) atoms.unshift(mk({root:arVerbRoot(toks[ai3+1]),wazn:'FORM_I_ACTION',predicate:clean(toks[ai3+1]),args:[subj.text,o],polarity:pol,provenance:prov}));}
     }}
    let lahuEntity='';{const li=toks.findIndex((t,idx)=>idx<numI&&/^(له|لها|لهم)$/.test(t));
      if(li>0){for(const st of [li-3,li-2,li-1]){if(st<0)continue;const cand=arNPAt(toks,st,'subject');if(cand&&cand.end===li){lahuEntity=cand.text;break;}}}}
    if(/بنسبة/.test(name))name='نسبة';
    {const nt=name.split('_');if(nt.length>2&&!nt.some(x=>/^ال/.test(x)))name=nt[0];} // شحنة كهربية موجبة مقدارها -> شحنة
    if(!lahuEntity&&/^لل[\u0621-\u064a]{2,}$/.test(toks[0]))lahuEntity=clean('ال'+toks[0].slice(2)); // للبروتون شحنة مقدارها
    if(!lahuEntity&&toks.some((t,idx)=>idx<numI&&/^(له|لها|لهم)$/.test(t)))lahuEntity=topic||'';
    const attrEntity=lahuEntity||(/^(طول|عرض|ارتفاع|قطر|محيط|سرعة|عمق|مسافة)_ال/.test(name)?name.split('_').slice(1).join('_'):(modalSubj||topic||name));
    if(name) emit(soilRootOf(name),'ATTR_VALUE',name,[attrEntity],{name,value:parseFloat(toks[numI]),unit:/^و\d+$/.test(toks[numI+1])?(toks[numI+2]??''): (/^(منها|منه|فيها|فيه|هذا|هذه|ذلك|تلك|عنها|عنه|عليها|عليه)$/.test(toks[numI+1])?'':toks[numI+1])});
    const num2=toks.findIndex((t,idx)=>idx>numI+2&&/^-?\d+(\.\d+)?(-\d+(\.\d+)?)?$/.test(t));
    if(num2>0&&toks[num2+1]){let st2=num2;while(st2>0&&/^(نحو|حوالي|في|من|بين)$/.test(toks[st2-1]))st2--;let nm2=clean(toks.slice(Math.max(numI+2,st2-3),st2).join(' ').replace(/^و(?=ال)/,''));if(/يعادل|يقابل/.test(nm2))nm2=toks[num2+1]==='%'?'نسبة':(topic||'قيمة');if(/^(يتراوح|تتراوح)$/.test(toks[0]))nm2=name;if(nm2)emit(soilRootOf(nm2),'ATTR_VALUE',nm2,[topic||nm2],{name:nm2,value:parseFloat(toks[num2]),unit:toks[num2+1]});}
    const vhi=toks.findIndex((t,idx)=>idx>numI&&/^[يتنأ][\u0621-\u064a]{2,}(ها|ه)$/.test(t));
    if(vhi>0){const subj=arNPAt(toks,/^(جميعا|كلها)$/.test(toks[vhi+1]??'')?vhi+2:vhi+1,'subject');if(subj)emit(arVerbRoot(toks[vhi].replace(/(ها|ه)$/,'')),'FORM_I_ACTION',clean(toks[vhi].replace(/(ها|ه)$/,'')),[subj.text,topic||name]);}
    // numeric + naming in one clause (تسمى المرحلة الأولى بالطور الأول
    // وتستمر 10 أيام / الوحدة التي تقاس بها القوة تسمى النيوتن وتساوي 1):
    // name must not swallow the naming verb; emit is_a + relative atom.
    {
      const ni=toks.findIndex(t=>/^و?(يسمى|تسمى|يعرف|تعرف|يدعى|تدعى)$/.test(t));
      if(ni>=0){
        const bi=toks.findIndex((t,idx)=>idx>ni&&((/^[بل][\u0621-\u064a]{2,}$/.test(t)&&!AR_PREP.has(t))||t==='باسم'));
        const nm=bi>ni?arNPAt(toks,toks[bi]==='باسم'?bi+1:bi):arNPAt(toks,ni+1);
        let subj=''; const sNp=bi>ni+1?arNPAt(toks,ni+1,'subject'):null;
        if(sNp&&!/^(هذا|هذه|ذلك|تلك)$/.test(toks[ni+1]))subj=sNp.text;
        else if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[ni+1]??''))subj=name; // ويسمى هذا القطر: demonstrative = attr NP
        else if(ni>0){const pre=arNPAt(toks,0,'subject');if(pre)subj=pre.text;}
        if(!subj)subj=topic||name;
        if(nm&&subj&&nm.text!==subj)atoms.push(mk({root:soilRootOf(nm.text),wazn:'IS_A',predicate:'is_a',args:[subj,nm.text],polarity:pol,provenance:prov}));
        if(/^(يسمى|تسمى|يعرف|تعرف|يدعى|تدعى|وتساوي|يساوي|تساوي|تستمر|يستمر)/.test(name)||name.includes('_و'))name=subj||name;
        const attrAtom=atoms.find(a=>a.wazn==='ATTR_VALUE');if(attrAtom&&attrAtom.predicate!==name){attrAtom.predicate=name;attrAtom.args=[subj||name];if(attrAtom.attr)attrAtom.attr.name=name;}
      }
      const ri3=toks.findIndex(t=>/^(الذي|التي)$/.test(t));
      if(ri3>0&&toks[ri3+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ri3+1])){
        const ant=arNPAt(toks,0,'subject');
        if(ant&&/^(فيها|فيه|بها|به|عليها|عليه|منها|منه)$/.test(toks[ri3+2]??'')){const inner=arNPAt(toks,ri3+3,'subject');if(inner)atoms.push(mk({root:arVerbRoot(toks[ri3+1]),wazn:'FORM_I_ACTION',predicate:clean(toks[ri3+1]),args:[inner.text,ant.text],polarity:pol,provenance:prov}));}
        else if(ant){const objs=arObjects(toks,ri3+2);for(const o of objs)atoms.push(mk({root:arVerbRoot(toks[ri3+1]),wazn:'FORM_I_ACTION',predicate:clean(toks[ri3+1]),args:[ant.text,o],polarity:pol,provenance:prov}));}
      }
    }
    const wi3=toks.findIndex((t,idx)=>idx>numI&&/^و(يجب|ينبغي|يتم|تتم)$/.test(t));
    if(wi3>0){const rest=parseArabicClause(toks.slice(wi3).join(' '),prov,topic);if(rest)atoms.push(...rest.atoms);}
    return atoms.length?{atoms,topic:topic||(name.includes('_ال')?name:attrEntity)}:null;
  }
  // أن + NP هي NP (فنستنتج أن جاذبية القمر هي أهم عامل)
  {
    const ai=toks.findIndex(t=>t==='أن'||t==='بأن');
    if(ai>=0&&ai<=3){
      const s=arNPAt(toks,ai+1,'subject');
      if(s&&/^(هو|هي)$/.test(toks[s.end]??'')){const o=arNPAt(toks,s.end+1);if(o){emit(soilRootOf(o.text),'IS_A','is_a',[s.text,o.text]);return{atoms,topic:topic||s.text};}}
    }
  }
  if(/^(لأن|ولأن|فلأن)$/.test(toks[0])) toks=toks.slice(1);
  if(toks[0]==='أما'){
    const fi=toks.findIndex(t=>/^ف[يتنأ][\u0621-\u064a]{2,}$/.test(t));
    if(fi>0){toks=toks.slice(fi);toks[0]=toks[0].slice(1);}
  }
  if(toks[0]==='إلا'&&toks[1]==='أن') toks=toks.slice(2);
  // أن + verb + NP (أن يستمر الاحترار) / المتوقع أن يستمر الاحترار
  {
    const ai=toks.findIndex(t=>t==='أن'||t==='بأن');
    if(toks[0]!=='دون'&&ai>=0&&ai<=3&&toks[ai+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ai+1])){
      const s=arNPAt(toks,ai+2,'subject');
      if(s){emit(arVerbRoot(toks[ai+1]),'FORM_I_ACTION',clean(toks[ai+1]),[s.text]);return{atoms,topic:topic||s.text};}
    }
  }
  {
    const ei=toks.findIndex((t,idx)=>idx>=2&&/^(عندما|حينما)$/.test(t));
    if(ei>0&&toks[ei+1]){
      const left=parseArabicClause(toks.slice(0,ei).join(' '),prov,topic);
      const right=parseArabicClause(toks.slice(ei+1).join(' '),prov,topic);
      if(left)atoms.push(...left.atoms); if(right)atoms.push(...right.atoms);
      if(atoms.length)return{atoms,topic};
    }
  }
  if(toks[0]==='يمكن'&&/^لل/.test(toks[1]??'')&&toks[2]==='أن'&&toks[3]){
    const subj=arNPAt(toks,1,'subject');
    if(subj){const objs=arObjects(toks,4);emit(arVerbRoot(toks[3]),'FORM_I_ACTION',clean(toks[3]),[subj.text,...objs.slice(0,1)]);return{atoms,topic:topic||subj.text};}
  }
  {
    const wi=toks.findIndex(t=>/^(وهي|وهو)$/.test(t));
    if(wi>=2&&/^(التي|الذي)$/.test(toks[wi+1]??'')&&toks[wi+2]){
      const subj=arNPAt(toks,Math.max(0,wi-2),'subject');
      if(subj){const objs=arObjects(toks,wi+3);emit(arVerbRoot(toks[wi+2]),'FORM_I_ACTION',clean(toks[wi+2]),[subj.text,...objs.slice(0,1)]);return{atoms,topic:topic||subj.text};}
    }
  }
  if(/^(يشار|يشير|تشار)$/.test(toks[0])||(/^(ما)$/.test(toks[0])&&/^(يشار|يشير)$/.test(toks[1]??''))){
    const bi=toks.findIndex(t=>/^(أنه|أنها|بأنه|بأنها)$/.test(t));
    if(bi>0){const o=arNPAt(toks,bi+1);if(o&&topic){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);return{atoms,topic};}}
  }
  if(toks[0]==='يمكن'){
    const bi=toks.findIndex(t=>/^(بأنها|بأنه|بأن)$/.test(t));
    if(bi>0){const o=arNPAt(toks,bi+1);if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic||clean(toks[1]??'تعريف'),o.text]);return{atoms,topic};}}
  }
  {
    const bi=toks.findIndex(t=>/^(بأنها|بأنه)$/.test(t));
    if(bi>=2){const subj=arNPAt(toks,/^(تعرف|يعرف|يوصف|توصف|وصف|يتصف|يتسم|تتصف|تتسم)$/.test(toks[0])?1:0,'subject');const o=arNPAt(toks,bi+1);
      if(subj&&o){emit(soilRootOf(o.text),'IS_A','is_a',[subj.text,o.text]);return{atoms,topic:subj.text};}}
    if(/^(وأنها|وأنه|أنها|أنه)$/.test(toks[0])&&topic){const o=arNPAt(toks,1);if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);return{atoms,topic};}}
  }
  if(/^(يتصف|يتسم|تتصف|تتسم)$/.test(toks[0])){
    const bi=toks.findIndex(t=>/^(بأنه|بأنها|بكونه|بكونها)$/.test(t));
    const subj=arNPAt(toks,1,'subject');
    if(subj&&bi>0&&toks[bi+1]){emit(soilRootOf(toks[bi+1]),'PROPERTY',clean(toks[bi+1]),[subj.text]);
      if(/^و[\u0621-\u064a]{2,}$/.test(toks[bi+2]??''))emit(soilRootOf(toks[bi+2].slice(1)),'PROPERTY',clean(toks[bi+2].slice(1)),[subj.text]);
      return{atoms,topic:subj.text};}
  }
  if(toks[0]==='بشكل'&&toks[1]==='عام') toks=toks.slice(2);
  if(toks[0]==='حيث'&&toks[1]==='أن') toks=toks.slice(2);
  {
    const mi=toks.findIndex(t=>t==='ما');
    if(mi>=2&&/^(يدعى|يسمى|تدعى|تسمى)$/.test(toks[mi+1]??'')){
      const subj=arNPAt(toks,1,'subject'); const nm=arNPAt(toks,mi+2);
      if(subj&&nm){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,nm.text]);
        const ri2=toks.findIndex(t=>/^(الذي|التي)$/.test(t));
        if(ri2>0&&/^(يعتبر|تعتبر|يعد|تعد)$/.test(toks[ri2+1]??'')){const objs=arObjects(toks,ri2+2);for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[nm.text,o]);}
        return{atoms,topic:topic||subj.text};}
    }
  }
  if(/^لل[\u0621-\u064a]{2,}$/.test(toks[0])&&toks[1]){
    const subj=clean('ال'+toks[0].slice(2)); const pred=arNPAt(toks,1);
    if(pred){const objs=arObjects(toks,pred.end);emit(soilRootOf(pred.text),'PROPERTY',pred.text,[subj,...objs.slice(0,1)]);return{atoms,topic:subj};}
  }
  // subject NP + PP + verb + object (خطوات عديدة في عملية الدورة تعتمد على الكائنات)
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&AR_PREP.has(toks[s.end]??'')){
      const pp=arNPAt(toks,s.end+1);
      if(pp&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[pp.end]??'')){
        const objs=arObjects(toks,pp.end+1);
        for(const o of objs) emit(arVerbRoot(toks[pp.end]),'FORM_I_ACTION',clean(toks[pp.end]),[s.text,o]);
        if(atoms.length) return {atoms,topic:topic||s.text};
      }
    }
  }
  // أو-alternatives definition: الخلية الشمسية أو الضوئية جهاز يحول الطاقة
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&toks[s.end]==='أو'&&!toks.some(t=>/^(هو|هي)$/.test(t))){
      let j=s.end;
      while(toks[j]==='أو'&&toks[j+1]){const alt=arNPAt(toks,j+1,'subject');if(!alt)break;j=alt.end;}
      const pred=arNPAt(toks,j);
      if(pred&&!/^ال/.test(toks[j])&&!/^(مفردها|مفرده)$/.test(toks[j])){
        emit(soilRootOf(pred.text),'IS_A','is_a',[s.text,pred.text]);
        if(toks[pred.end]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[pred.end])){
          const objs=arObjects(toks,pred.end+1);
          for(const o of objs) emit(arVerbRoot(toks[pred.end]),'FORM_I_ACTION',clean(toks[pred.end]),[s.text,o]);
        }
        return {atoms,topic:s.text};
      }
    }
  }
  // nominal definition with أو: الريح انتقال أو تحرك للكتل الهوائية
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&toks[s.end+1]==='أو'&&toks[s.end]){
      const li=toks.findIndex((t,idx)=>idx>s.end&&(/^[بل]ال/.test(t)||/^لل[\u0621-\u064a]{2,}$/.test(t)));
      const o=li>0?arNPAt(toks,li):null;
      emit(soilRootOf(toks[s.end]),'IS_A','is_a',[s.text,clean(toks[s.end]+(o?'_'+o.text:''))]);
      return {atoms,topic:topic||s.text};
    }
  }
  // إنّ/أنّ + NP + predicate
  if(/^(إن|أن)$/.test(toks[0])){
    const s=arNPAt(toks,1,'subject'); if(s&&toks[s.end]&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end])){
      if(/^(هو|هي)$/.test(toks[s.end])){const o=arNPAt(toks,s.end+1);if(o){emit(soilRootOf(o.text),'IS_A','is_a',[s.text,o.text]);return{atoms,topic:topic||s.text};}}
      const pred=arTanwin(toks[s.end]);
      const objs=arObjects(toks,s.end+1);
      emit(soilRootOf(pred),'PROPERTY',clean(pred),[s.text,...objs.slice(0,1)]);
      return {atoms,topic:topic||s.text};
    }
  }
  if(/^(يكون|تكون)$/.test(toks[0])){
    const s=arNPAt(toks,1,'subject');
    if(s){
      const adj=toks.slice(s.end).find(t=>/ا$/.test(t)&&t.length>=4&&!AR_PREP.has(t));
      if(adj){emit(soilRootOf(adj),'PROPERTY',clean(arTanwin(adj)),[s.text]);return{atoms,topic:topic||s.text};}
    }
  }
  // kana sisters: كان NP predicate | أصبح NP predicate
  if(AR_KANA.has(toks[0])){
    const s=arNPAt(toks,1,'subject'); if(s&&toks[s.end]){
      if(toks[s.end]==='من'){const objs=arObjects(toks,s.end);for(const o of objs)emit(soilRootOf(o),'IS_A','part_of',[s.text,o]);
        const ri2=toks.findIndex(t=>/^(الذي|التي)$/.test(t));
        if(ri2>0&&toks[ri2+1]&&objs[0]){const o2=arObjects(toks,ri2+2);emit(arVerbRoot(toks[ri2+1]),'FORM_I_ACTION',clean(toks[ri2+1]),[objs[0].split('_').pop()!, ...o2.slice(0,1)]);}
        return{atoms,topic:topic||s.text};}
      const pred=arTanwin(toks[s.end]);
      emit(soilRootOf(pred),'IS_A','is_a',[s.text,clean(pred)]);
      return {atoms,topic:topic||s.text};
    }
    return null;
  }
  if(/^(يتم|تم|تتم)$/.test(toks[0])&&/^(هذا|هذه|ذلك|تلك)$/.test(toks[1]??'')){
    const subj=arNPAt(toks,2,'subject');
    if(subj){const objs=arObjects(toks,subj.end);emit(soilRootOf(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,...objs.slice(0,1)]);return{atoms,topic:topic||subj.text};}
  }
  // يتم/تم + masdar + NP (passive resultant)
  if(/^(يتم|تم|تتم)$/.test(toks[0])&&toks[1]){
    const s=arNPAt(toks,2);
    if(s) emit(soilRootOf(toks[1]),'FORM_VII_RESULTANT',clean(toks[1]),[s.text]);
    return atoms.length?{atoms,topic}:null;
  }
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&toks[1]==='من'){
    const src=arNPAt(toks,2); const subj=src?arNPAt(toks,src.end,'subject'):null;
    if(src&&subj){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,src.text]);return{atoms,topic:topic||subj.text};}
  }
  // ينتج عن X Y / ينشأ عن X Y: subject is final NP
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&toks[1]==='عن'){
    const src=arNPAt(toks,2); const subj=src?arNPAt(toks,src.end):null;
    if(src&&subj){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,src.text]);return{atoms,topic:topic||subj.text};}
  }
  {
    const mi=toks.findIndex(t=>/^(مفردها|مفرده)$/.test(t));
    if(mi>=0&&toks[mi+1]){const subj=mi===0?(topic?{text:topic,end:0}:null):arNPAt(toks,0,'subject');const nm=arNPAt(toks,mi+1);if(subj&&nm){emit(soilRootOf(nm.text),'IS_A','مفرد',[subj.text,nm.text]);return{atoms,topic:subj.text};}}
  }
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&toks[1]&&!/^ال/.test(toks[1])&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[1])&&toks[2]&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[2])){
    const o=arNPAt(toks,1);
    if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);
      const li=toks.findIndex(t=>t==='لا');
      if(li>0&&/^(يمكنه|يمكنها|يستطيع|تستطيع)$/.test(toks[li+1]??'')&&toks[li+2]){const objs=arObjects(toks,li+3);atoms.push(mk({root:soilRootOf(toks[li+2]),wazn:'FORM_I_ACTION',predicate:clean(toks[li+2]),args:[topic,...objs.slice(0,1)],polarity:'NEGATIVE',provenance:prov}));}
      const pi=toks.findIndex((t,idx)=>idx>=o.end&&AR_PREP.has(t));
      if(pi>0&&li<0&&/(عضو|فرعي|جزء|مكون)/.test(o.text)){const objs=arObjects(toks,pi);if(objs[0])emit(soilRootOf(objs[0]),'IS_A','part_of',[topic,objs[0]]);}
      return{atoms,topic};}
  }
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&toks[1]&&/^و[يتنأ][\u0621-\u064a]{2,}$/.test(toks[2]??'')){
    emit(soilRootOf(toks[1]),'PROPERTY',clean(toks[1]),[topic]);
    const objs=arObjects(toks,3); const verb=toks[2].slice(1); const rel=arRelationOf(verb);
    for(const o of objs) emit(arVerbRoot(verb),rel?'IS_A':'FORM_I_ACTION',rel??clean(verb),[topic,o]);
    return {atoms,topic};
  }
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[1]??'')){
    const objs=arObjects(toks,2); const rel=arRelationOf(toks[1]);
    if(objs.length) for(const o of objs) emit(arVerbRoot(toks[1]),rel?'IS_A':'FORM_I_ACTION',rel??clean(toks[1]),[topic,o]);
    else emit(arVerbRoot(toks[1]),'FORM_I_ACTION',clean(toks[1]),[topic]);
    const ci=toks.findIndex((t,idx)=>idx>=3&&/^و[يتنأ][\u0621-\u064a]{2,}$/.test(t));
    if(ci>0){const v=toks[ci].slice(1);const o2=arObjects(toks,ci+1);for(const o of o2)emit(arVerbRoot(v),'FORM_I_ACTION',clean(v),[topic,o]);}
    const fi=toks.findIndex(t=>/^(فتسمى|فيسمى|فتدعى|فيدعى)$/.test(t));
    if(fi>0){const nm=arNPAt(toks,fi+1);if(nm)emit(soilRootOf(nm.text),'IS_A','is_a',[topic,nm.text]);}
    return {atoms,topic};
  }
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&/^ال/.test(toks[1]??'')){
    const o=arNPAt(toks,1,'subject'); if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);return{atoms,topic};}
  }
  if(/^(وهو|وهي)$/.test(toks[0])&&topic&&toks[1]){
    const o=arNPAt(toks,2);
    emit(soilRootOf(toks[1]),'PROPERTY',clean(toks[1]),[topic,...(o?[o.text]:[])]);
    return {atoms,topic};
  }
  {
    const li=toks.findIndex(t=>/^(لها|له|لهم)$/.test(t));
    if(li>=0&&li<=3&&toks[li+1]){
      const subj=li===0?(topic||''):arNPAt(toks,0,'subject')?.text;
      const obj=arNPAt(toks,li+1);
      if(subj&&obj){emit(soilRootOf(obj.text),'IS_A','contains',[subj,obj.text]);
        if(/^(مكونة|مكون|محاطة|محاط)$/.test(toks[obj.end]??'')){const objs=arObjects(toks,obj.end+1);for(const o of objs)emit(soilRootOf(o),'IS_A','contains',[obj.text,o]);}
        else if(toks[obj.end]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[obj.end])){const objs=arObjects(toks,obj.end+1);for(const o of objs)emit(arVerbRoot(toks[obj.end]),'FORM_I_ACTION',clean(toks[obj.end]),[obj.text,o]);}
        return{atoms,topic:subj};}
    }
  }
  if(/^وبعضها$|^بعضها$/.test(toks[0])&&toks[1]){
    const subj=topic||'بعضها'; const pred=toks[1]; const objs=arObjects(toks,2);
    emit(soilRootOf(pred),'PROPERTY',clean(pred),[subj,...objs.slice(0,1)]);
    const vi=toks.findIndex((t,idx)=>idx>=3&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t)&&!/^(تكون|يكون)$/.test(t));
    if(vi>0&&objs[0])emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[objs[0],subj]);
    return{atoms,topic:subj};
  }
  // nominal معروفة/معروف بـ NP
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&/^(معروفة|معروف|مشهورة|مشهور)$/.test(toks[s.end]??'')){
      const objs=arObjects(toks,s.end+1);
      for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[s.text,o]);
      if(atoms.length)return{atoms,topic:s.text};
    }
    if(s&&/^ال/.test(toks[0])&&/^(موجودة|موجود|صغيرة|صغير|كبيرة|كبير)$/.test(toks[s.end]??'')){
      const objs=arObjects(toks,s.end+1);
      emit(soilRootOf(toks[s.end]),'PROPERTY',clean(toks[s.end]),[s.text,...(/^(ولا|لا|و|يمكن|يمكنه|يمكنها)(_|$)/.test(objs[0]??'')?[]:objs.slice(0,1))]);
      const li=toks.findIndex(t=>t==='لا');
      if(li>0&&/^(يمكن|يستطيع|تستطيع)$/.test(toks[li+1]??'')&&toks[li+2]){const o2=arObjects(toks,li+3);atoms.push(mk({root:soilRootOf(toks[li+2]),wazn:'FORM_I_ACTION',predicate:clean(toks[li+2].replace(/(ها|ه)$/,'')),args:[s.text,...o2.slice(0,1)],polarity:'NEGATIVE',provenance:prov}));}
      return{atoms,topic:s.text};
    }
  }
  if(/^(ومن|من)$/.test(toks[0])&&/^(بينها|بينه|بينهم)$/.test(toks[1]??'')&&topic){
    const objs=arObjects(toks,2);for(const o of objs)emit(soilRootOf(o),'IS_A','part_of',[o,topic]);return{atoms,topic};
  }
  if(toks[0]==='أما'){
    const fi=toks.findIndex(t=>/^ف(يكون|تكون|هو|هي)$/.test(t));
    if(fi>1){const subj=arNPAt(toks,1,'subject');const pred=arNPAt(toks,fi+1);
      if(subj&&pred){const objs=arObjects(toks,pred.end);emit(soilRootOf(pred.text),'PROPERTY',pred.text,[subj.text,...objs.slice(0,1)]);return{atoms,topic:subj.text};}}
  }
  if(/^(تستمد|يستمد|تستخلص|يستخلص)$/.test(toks[0])&&topic){
    const mi=toks.findIndex(t=>t==='من'); const objs=mi>0?arObjects(toks,mi):[];
    for(const o of objs)emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[topic,o]);
    const si=toks.findIndex(t=>/^(مستعينة|مستعينا|مستخدمة|مستخدما)$/.test(t));
    if(si>0){const o2=arObjects(toks,si+1);for(const o of o2)emit(soilRootOf(toks[si]),'PROPERTY',clean(toks[si]),[topic,o]);}
    if(atoms.length)return{atoms,topic};
  }
  // أما NP ف+verb objects
  if(toks[0]==='أما'){
    const fi=toks.findIndex((t,idx)=>idx>=2&&/^ف[يتنأ][\u0621-\u064a]{2,}$/.test(t));
    if(fi>1){const subj=arNPAt(toks,1,'subject');const verb=toks[fi].slice(1);
      if(subj){const objs=arObjects(toks,fi+1);const rel=arRelationOf(verb);
        for(const o of objs)emit(arVerbRoot(verb),rel?'IS_A':'FORM_I_ACTION',rel??clean(verb),[subj.text,o]);
        const yi=toks.findIndex(t=>/^(يعرف|تعرف)$/.test(t));
        if(yi>0&&/^[بل]ال/.test(toks[yi+1]??'')){const nm=arNPAt(toks,yi+1);const ant=arNPAt(toks,yi-2,'subject');if(nm&&ant)emit(soilRootOf(nm.text),'IS_A','is_a',[ant.text,nm.text]);}
        if(atoms.length)return{atoms,topic:subj.text};}}
  }
  if(/^(يساعد|تساعد)$/.test(toks[0])&&topic&&toks[1]==='في'&&toks[2]){
    const objs=arObjects(toks,3);for(const o of objs)emit(soilRootOf(toks[2]),'FORM_I_ACTION',clean(toks[2]),[topic,o]);return{atoms,topic};
  }
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&topic&&/^ال/.test(toks[1]??'')&&/^(عبر|إلى|من|في)$/.test(toks[2]??'')&&/^(ض-خ|د-ف-ع|ن-ق-ل|ح-م-ل)$/.test(arVerbRoot(toks[0]))){
    const obj=arNPAt(toks,1);if(obj&&obj.text!==topic){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[topic,obj.text]);return{atoms,topic};}
  }
  // dual copula علويتان هما الأذينان
  {
    const hi=toks.findIndex(t=>/^(هما)$/.test(t));
    if(hi>=1){const subj=arNPAt(toks,0,'subject');const o=arNPAt(toks,hi+1);
      if(subj&&o){emit(soilRootOf(o.text),'IS_A','is_a',[subj.text,o.text]);
        const wi=toks.findIndex((t,idx)=>idx>hi&&/^و[\u0621-\u064a]{2,}تان$/.test(t));
        if(wi>0&&/^(هما)$/.test(toks[wi+1]??'')){const o2=arNPAt(toks,wi+2);if(o2)emit(soilRootOf(o2.text),'IS_A','is_a',[clean(toks[wi].slice(1)),o2.text]);}
        return{atoms,topic};}}
  }
  if(topic&&/^ال/.test(toks[0])&&toks.some(t=>/^و[\u0621-\u064a]{2,}$/.test(t))&&!toks.some(t=>/^[يتنأ][\u0621-\u064a]{2,}$/.test(t)&&!/^ال/.test(t))){
    const subs=arSubjects(toks,0);
    if(subs&&subs.subjects.length>=2&&subs.end>=toks.length-1){for(const o of subs.subjects)emit(soilRootOf(o),'IS_A','contains',[topic,o]);return{atoms,topic};}
  }
  {
    const qi=toks.findIndex(t=>t==='قد');
    if(qi>=1&&/^(يكون|تكون)$/.test(toks[qi+1]??'')){
      const subj=arNPAt(toks,0,'subject');const objs=arObjects(toks,qi+2);
      if(subj){for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[subj.text,o]);return{atoms,topic:subj.text};}
    }
  }
  // existential: هناك/توجد/يوجد NP لNP
  if(/^(هناك|توجد|يوجد|توجدت)$/.test(toks[0])){
    const s=arNPAt(toks,/^(نحو|حوالي|قرابة|تقريبا)$/.test(toks[1]??'')?2:1,'subject');
    if(s){const subs=arSubjects(toks,/^(نحو|حوالي|قرابة|تقريبا)$/.test(toks[1]??'')?2:1);
      if(subs&&subs.subjects.length>=2){for(const sub of subs.subjects)emit('و-ج-د','FORM_I_ACTION','يوجد',[sub]);return{atoms,topic:topic||s.text};}
      let objs=arObjects(toks,s.end);const mi2=toks.findIndex((t,idx)=>idx>=s.end&&t==='من');if(mi2>0&&toks.slice(s.end,mi2).some(t=>/(لتر|متر|غرام|جرام)$/.test(t)))objs=arObjects(toks,mi2);emit('و-ج-د','FORM_I_ACTION','يوجد',[s.text,...objs.slice(0,1)]);return{atoms,topic:topic||objs[0]||s.text};}
  }
  // عندما يكون NP adj ... يسمى X بY
  if(/^(عندما|حينما|حين)$/.test(toks[0])){
    const ki=toks.findIndex(t=>/^(يكون|تكون|كان)$/.test(t));
    if(ki>0){const s=arNPAt(toks,ki+1,'subject');if(s&&toks[s.end])emit(soilRootOf(toks[s.end]),'PROPERTY',clean(arTanwin(toks[s.end])),[s.text]);}
    const yi=toks.findIndex(t=>/^(يسمى|تسمى|يسمي)$/.test(t));
    if(yi>0){const s=arNPAt(toks,yi+1,'subject');const bi=toks.findIndex((t,idx)=>idx>yi&&/^[بل]ال/.test(t));if(s&&bi>0){const o=arNPAt(toks,bi);if(o)emit(soilRootOf(o.text),'IS_A','is_a',[s.text,o.text]);}}
    if(atoms.length) return {atoms,topic};
  }
  // naming: يسمى/تسمى X بY (also ذلك بالمد)
  if(/^(يسمى|تسمى)$/.test(toks[0])||(/^(يسمى|تسمى)$/.test(toks[1]??'')&&/^(ذلك|هذا|هذه)$/.test(toks[0]))||(/^(يعرف|تعرف|يدعى|تدعى)$/.test(toks[0])&&(/^(باسم|هذا|هذه|ذلك|تلك)$/.test(toks[1]??'')||/^[بل]ال/.test(toks[1]??'')))){
    const start=/^(يسمى|تسمى|يعرف|تعرف|يدعى|تدعى)$/.test(toks[0])?1:2;
    const s=/^(ذلك|هذا|هذه)$/.test(toks[start]??'')?arNPAt(toks,start+1,'subject'):arNPAt(toks,start,'subject');
    const bi=toks.findIndex((t,idx)=>idx>=start&&((/^[بل][\u0621-\u064a]{2,}$/.test(t)&&!/^(بدايته|بدايتها|بها|به)$/.test(t))||t==='باسم'));
    if(bi>0){const o=arNPAt(toks,toks[bi]==='باسم'?bi+1:bi);if(o){const lat=/^[A-Za-z]$/.test(toks[o.end]??'')?'_'+toks[o.end].toLowerCase():'';
      // وتسمى بالسرعة القصوى: ب-name in subject slot, subject is topic;
      // وتسمى نقطة بدايته بالبؤرة: subject NP ends at the ب-name.
      let subj=bi===start?(topic||o.text):(s?s.text:(topic||o.text));
      if(s&&bi===s.end+1&&(/^[\u0621-\u064a]{3,}(ه|ها)$/.test(toks[s.end])||/^ال[\u0621-\u064a]+(ة|ي|ى|اء)$/.test(toks[s.end])))subj=subj+'_'+clean(toks[s.end]);
      if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[start])&&topic&&topic.split('_').some(w=>w.replace(/^ال/,'')===subj.replace(/^ال/,'')))subj=topic;
      emit(soilRootOf(o.text),'IS_A','is_a',[subj,o.text+lat]);
      const ri2=toks.findIndex((t,idx)=>idx>=start&&idx<bi&&/^(الذي|التي)$/.test(t));
      if(ri2>0&&toks[ri2+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[ri2+1])){
        if(/^(فيها|فيه|بها|به|منها|منه)$/.test(toks[ri2+2]??'')){const inner=arNPAt(toks,ri2+3,'subject');if(inner)emit(arVerbRoot(toks[ri2+1]),'FORM_I_ACTION',clean(toks[ri2+1]),[inner.text,subj]);}
        else{const objs=arObjects(toks,ri2+2);for(const oo of objs)emit(arVerbRoot(toks[ri2+1]),'FORM_I_ACTION',clean(toks[ri2+1]),[subj,oo]);}
      }}}
    if(!atoms.length&&s){const o=arNPAt(toks,s.end);const lat=/^[A-Za-z]$/.test(toks[s.end]??'')?toks[s.end].toLowerCase():'';if(lat)emit(soilRootOf(s.text),'IS_A','is_a',[s.text,s.text+'_'+lat]);else if(o)emit(soilRootOf(o.text),'IS_A','is_a',[s.text,o.text]);}
    if(atoms.length) return {atoms,topic};
  }
  const verbAtom=(verb:string,subjects:string[],objStart:number)=>{
    const rel=/^(تكون|يكون|كان|كانت)$/.test(verb)&&toks[objStart]!=='من'?undefined:arRelationOf(verb);
    // بواسطة agent: passive surface, agent is subject
    const bi=toks.findIndex((t,idx)=>idx>=objStart&&(t==='بواسطة'||t==='بوساطة'));
    if(bi>0&&!/^ل/.test(toks[objStart]??'')){const agent=arNPAt(toks,bi+1);if(agent){emit(arVerbRoot(verb),'FORM_VII_RESULTANT',clean(verb),[agent.text,subjects[0]]);return;}}
    // يقوم/تقوم ب+masdar: masdar is predicate, its idafa is object
    if(/^(يقوم|تقوم|قام|قامت)$/.test(verb)&&objStart<toks.length&&(/^ب[\u0621-\u064a]{2,}ة$/.test(toks[objStart])||/^بت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(toks[objStart]))){
      const masdar=arStripClitic(toks[objStart]);
      const objs=arObjects(toks,objStart+1);
      for(const s of subjects) emit(soilRootOf(masdar),'FORM_I_ACTION',clean(masdar),[s,...objs.slice(0,1)]);
      return;
    }
    if(/^(تسمى|يسمى)$/.test(verb)||(/^(تعرف|يعرف)$/.test(verb)&&toks.slice(objStart).some(t=>/^(باسم|بأنها|بأنه)$/.test(t)||/^[بل][\u0621-\u064a]{2,}$/.test(t)))){ // يعرف NP NP = know (لم يعرف العلماء الإلكترون), naming only with ب/باسم
      const bi2=toks.findIndex((t,idx)=>idx>=objStart&&((/^[بل][\u0621-\u064a]{2,}$/.test(t)&&!AR_PREP.has(t))||t==='باسم'||/^(بأنها|بأنه)$/.test(t)));
      const objs=/^(بأنها|بأنه)$/.test(toks[bi2]??'')?arObjects(toks,bi2+1):arObjects(toks,bi2>=objStart?bi2:objStart);
      for(const s of subjects) for(const o of objs) emit(soilRootOf(o),'IS_A','is_a',[s,o]);
      return;
    }
    if(/^(تعد|يعد|تعتبر|يعتبر)$/.test(verb)){const o=arNPAt(toks,objStart);if(o){let obj=o.text;if(toks[o.end]==='من'){const o2=arObjects(toks,o.end);if(o2[0])obj=obj.replace(/ا$/,'')+'_'+o2[0];}for(const s2 of subjects)emit(soilRootOf(obj),'IS_A','is_a',[s2,obj]);
      const ri2=toks.findIndex(t=>/^(التي|الذي)$/.test(t));
      if(ri2>0&&/^(تتألف|يتألف|تتكون|يتكون)$/.test(toks[ri2+1]??'')&&/^(منها|منه)$/.test(toks[ri2+2]??'')){const subj=arNPAt(toks,ri2+3,'subject');if(subj)emit(soilRootOf(obj),'IS_A','contains',[subj.text,obj]);}
      return;}}
    let objs=arObjects(toks,objStart);
    objs=objs.filter(o=>{const head=o.split('_')[0];return arPurposeStem(head)===null;});
    if(rel==='contains'){const ai2=toks.findIndex((t,idx)=>idx>=objStart&&t==='على');if(ai2>objStart)objs=arObjects(toks,ai2);}
    if(/^(تتميز|يتميز|يتصف|تتصف|يتسم|تتسم)$/.test(verb)&&/^ب[\u0621-\u064a]{2,}$/.test(toks[objStart]??'')){const np=arNPAt([toks[objStart].slice(1),...toks.slice(objStart+1)],0);if(np)objs=[np.text];}
    const mi=toks.findIndex((t,idx)=>idx>=objStart&&t==='مثل');
    if(mi>objStart) objs=arObjects(toks,mi+1);
    const bI=toks.findIndex((t,idx)=>idx>=objStart&&/^[بل]ال[\u0621-\u064a]{2,}$/.test(t));
    if(bI>objStart&&AR_PREP.has(toks[objStart])) objs=arObjects(toks,bI);
    if(/^(تشكل|يشكل)$/.test(verb)&&/^(جزءا|جزء)$/.test(toks[objStart]??'')&&toks[objStart+1]==='من'){objs=arObjects(toks,objStart+1);for(const s2 of subjects)for(const o of objs)emit(soilRootOf(o),'IS_A','part_of',[s2,o]);return;}
    if(/^(يخضع|تخضع)$/.test(verb)){const gi=toks.findIndex((t,idx)=>idx>=objStart&&/^لل[\u0621-\u064a]{2,}$/.test(t));if(gi>objStart)objs=arObjects(toks,gi);}
    if(/^(يقع|تقع|ينقسم|تنقسم|يوجد|توجد)$/.test(verb)){const gi=toks.findIndex((t,idx)=>idx>=objStart&&/^(بين|إلى|في)$/.test(t));if(gi>objStart)objs=arObjects(toks,gi);}
    if(/^(تعتمد|يعتمد|اعتمد)$/.test(verb)){const ai2=toks.findIndex((t,idx)=>idx>=objStart&&t==='على');if(ai2>objStart)objs=arObjects(toks,ai2);}
    // valency by wazn: VII resultant intransitive (PP adjunct only),
    // VI mutual / V middle take governing PP, never a bare object;
    // enclitic object saturates the slot (adjunct PP is not object).
    const form=arFormOf(verb);
    if(!rel&&(form==='VII'||form==='VI'||form==='V')){
      const govPreps=form==='VI'?/^(مع|على|بين)$/:form==='VII'?/^(إلى|في|على)$/:null;
      let gov=govPreps?govPreps.test(toks[objStart]??''):AR_PREP.has(toks[objStart]??'')||/^[بل]ال/.test(toks[objStart]??'');
      if(form==='VI'&&!gov){const gi=toks.findIndex((t,idx)=>idx>=objStart&&/^(مع|بين)$/.test(t));if(gi>objStart){objs=arObjects(toks,gi);gov=true;}}
      const wazn=form==='VII'?'FORM_VII_RESULTANT':form==='VI'?'FORM_VI_MUTUAL':'FORM_I_ACTION';
      for(const s of subjects){
        if(gov&&objs.length){for(const o of objs) if(o!==s) emit(arVerbRoot(verb),wazn as SoilAtom['wazn'],clean(verb),[s,o]);}
        else emit(arVerbRoot(verb),wazn as SoilAtom['wazn'],clean(verb),[s]);
      }
      const ppi=toks.findIndex((t,idx)=>idx>=objStart&&arPurposeStem(t)!==null&&(!toks[idx+1]||/^ال/.test(toks[idx+1])||AR_PREP.has(toks[idx+1])));
      if(ppi>=objStart){const stem=arPurposeStem(toks[ppi])!;const o2=arObjects(toks,ppi+1);for(const s2 of subjects){if(o2.length)for(const o of o2)emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[s2,o]);else emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[s2]);}}
      return;
    }
    if(arEncliticObject(verb)&&(AR_PREP.has(toks[objStart]??'')||/^(أثناء|خلال|بعد|قبل|عند)$/.test(toks[objStart]??''))){
      const stem=verb.replace(/(ها|ه)$/,'');
      for(const s of subjects) emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),topic&&topic!==s?[s,topic]:[s]);
      return;
    }
    for(const s of subjects){
      if(objs.length){for(const o of objs) if(o!==s) emit(arVerbRoot(verb),rel?'IS_A':'FORM_I_ACTION',rel??clean(verb),[s,o]);}
      else emit(arVerbRoot(verb),rel?'IS_A':'FORM_I_ACTION',rel??clean(verb),[s]);
    }
    const oi=toks.findIndex((t,idx)=>idx>=objStart&&t==='أو'&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[idx+1]??''));
    if(oi>0){const o2=arObjects(toks,oi+2);for(const s of subjects)for(const o of o2)emit(arVerbRoot(toks[oi+1]),'FORM_I_ACTION',clean(toks[oi+1]),[s,o]);}
    if(rel==='contains'){const li=toks.findIndex((t,idx)=>idx>=objStart&&/^(طبقات|أجزاء|أنواع|حجرات)$/.test(t));if(li>0&&toks[li+1]){const list=arObjects(toks,li+1);if(list.length)objs=list;}}
    const bi3=toks.findIndex((t,idx)=>idx>=objStart&&/^بال[\u0621-\u064a]{2,}$/.test(t));
    if(bi3>objStart){const o2=arObjects(toks,bi3);for(const s2 of subjects)for(const o of o2)emit(arVerbRoot(verb),'FORM_I_ACTION',clean(verb),[s2,o]);}
    const si2=toks.findIndex((t,idx)=>idx>=objStart&&/^(يساعد|تساعد)$/.test(t)&&toks[idx+1]==='في');
    if(si2>0&&toks[si2+2]){const o2=arObjects(toks,si2+3);for(const s2 of subjects)for(const o of o2)emit(soilRootOf(toks[si2+2]),'FORM_I_ACTION',clean(toks[si2+2]),[s2,o]);}
    const fi2=toks.findIndex((t,idx)=>idx>=objStart&&/^(فهي|فهو|وهي|وهو)$/.test(t)&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[idx+1]??''));
    if(fi2>0){const v=toks[fi2+1];const rel2=arRelationOf(v);let o2=arObjects(toks,fi2+2);if(toks[fi2+2]==='ما')o2=arObjects(toks,fi2+4);for(const s2 of subjects)for(const o of o2)emit(arVerbRoot(v),rel2?'IS_A':'FORM_I_ACTION',rel2??clean(v),[s2,o]);}
    // purpose ل+verb/masdar after main clause: subject carries over
    const pi=toks.findIndex((t,idx)=>idx>=objStart&&arPurposeStem(t)!==null&&(!toks[idx+1]||/^ال/.test(toks[idx+1])||AR_PREP.has(toks[idx+1])||/^(هذا|هذه)$/.test(toks[idx+1])||/^و[يتنأ][\u0621-\u064a]{2,}$/.test(toks[idx+1])));
    if(pi>=objStart){const stem=arPurposeStem(toks[pi])!;const o2=arObjects(toks,pi+1);for(const s2 of subjects){if(o2.length)for(const o of o2)emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[s2,o]);else emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[s2]);}}
    const mi2=toks.findIndex(t=>/^(المعروف|المعروفة)$/.test(t));
    if(mi2>0&&/^[بل]ال/.test(toks[mi2+1]??'')){const nm=arNPAt(toks,mi2+1);if(nm&&objs[0])emit(soilRootOf(nm.text),'IS_A','is_a',[objs[0],nm.text]);}
  };
  {
    const ai=toks.findIndex(t=>t==='أن'||t==='بأن');
    if(ai>=0&&ai<=3){
      const s=arNPAt(toks,ai+1,'subject');
      if(s&&toks[s.end]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end])){
        verbAtom(toks[s.end],[s.text],s.end+1);
        if(atoms.length) return {atoms,topic:topic||s.text};
      }
    }
  }
  {
    const ai=toks.findIndex(t=>t==='أن');
    if(ai>=0&&ai<=10){const s=arNPAt(toks,ai+1,'subject');
      if(s&&toks[s.end]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end])){
        emit(arVerbRoot(toks[s.end]),'FORM_I_ACTION',clean(toks[s.end]),[s.text]);
        if(/^و[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end+1]??'')) emit(arVerbRoot(toks[s.end+1].slice(1)),'FORM_I_ACTION',clean(toks[s.end+1].slice(1)),[s.text]);
        const di=toks.findIndex(t=>/^(تدعى|يدعى|تسمى|يسمى)$/.test(t));
        if(di>0){const name=arNPAt(toks,di+1);const ant=arNPAt(toks,di-1,'subject');if(name&&ant)emit(soilRootOf(name.text),'IS_A','is_a',[ant.text,name.text]);}
        return {atoms,topic:topic||s.text};
      }}
  }
  // split relative clause: والذي/والتي + verb, subject = topic
  if(/^(والذي|والتي|الذي|التي)$/.test(toks[0])&&toks[1]&&topic){
    verbAtom(toks[1].replace(/^و/,''),[topic],2);
    if(atoms.length) return {atoms,topic};
  }
  // relative composite: main clause + الذي/التي + verb; antecedent is
  // NP ending at the relative pronoun, main atoms kept, enclitic swap.
  {
    const ri=toks.findIndex(t=>/^(الذي|التي|والذي|والتي)$/.test(t));
    if(ri>=1&&toks[ri+1]){
      let ant:ArNP|null=null;
      for(const st of [ri-3,ri-2,ri-1]){ if(st<0) continue; if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[st].replace(/^و/,''))&&!/^ال/.test(toks[st])) continue; if(/^(لها|له|لهم|أو)$/.test(toks[st])) continue; if(/^و(في|من|على|إلى)$/.test(toks[st])||/^و[^ا]/.test(toks[st])) continue; const cand=arNPAt(toks,st,'subject'); if(cand&&cand.end===ri){ant=cand;break;} }
      if(ant&&toks[ri-2]==='أو'){const pre=arNPAt(toks,Math.max(0,ri-5),'subject');if(pre&&pre.end===ri-2)ant=pre;else{for(const st of [ri-5,ri-4,ri-3]){if(st<0)continue;const c=arNPAt(toks,st,'subject');if(c&&c.end===ri-2){ant=c;break;}}}}
      const left=parseArabicClause(toks.slice(0,ri).join(' '),prov,topic);
      if(left) atoms.push(...left.atoms);
      let verb=toks[ri+1].replace(/^و/,'');
      const ni2=toks.findIndex((t,idx)=>idx>ri+1&&/^(يسمى|تسمى|يدعى|تدعى)$/.test(t));
      if(ant&&ni2>0&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(verb)){const nm=arNPAt(toks,ni2+1);if(nm)atoms.push(mk({root:soilRootOf(nm.text),wazn:'IS_A',predicate:'is_a',args:[ant.text,nm.text],polarity:pol,provenance:prov}));}
      const negRel=/^لا[يتنأ]/.test(verb);
      if(negRel) verb=verb.slice(2);
      if(ant&&/^(يعتبر|تعتبر|يعد|تعد)$/.test(verb)){
        const objs=arObjects(toks,ri+2);
        for(const o of objs) atoms.push(mk({root:soilRootOf(o),wazn:'IS_A',predicate:'is_a',args:[ant.text,o],polarity:pol,provenance:prov}));
      }else if(ant&&/^[\u0621-\u064a]{3,}$/.test(verb)&&!/^ال/.test(verb)){
        if(/^[يتنأ]/.test(verb)||/ت$/.test(verb)){
        const before=atoms.length;
        if(/^(فيها|فيه|بها|به|عليها|عليه|منها|منه)$/.test(toks[ri+2]??'')&&toks[ri+3]){
          const subj=arNPAt(toks,ri+3,'subject');
          if(subj) atoms.push(mk({root:arVerbRoot(verb),wazn:'FORM_I_ACTION',predicate:clean(verb),args:[subj.text,ant.text],polarity:pol,provenance:prov}));
        }else if(/(ه|ها)$/.test(verb)&&topic&&toks[ri+2]&&(/^لل/.test(toks[ri+2])||AR_PREP.has(toks[ri+2]))){
          atoms.push(mk({root:arVerbRoot(verb.replace(/(ه|ها)$/,'')),wazn:'FORM_I_ACTION',predicate:clean(verb.replace(/(ه|ها)$/,'')),args:[topic,ant.text],polarity:pol,provenance:prov}));
        }else if(/(ه|ها)$/.test(verb)&&toks[ri+2]&&/^ال/.test(toks[ri+2])){
          const subj=arNPAt(toks,ri+2,'subject');
          if(subj) atoms.push(mk({root:arVerbRoot(verb.replace(/(ه|ها)$/,'')),wazn:'FORM_I_ACTION',predicate:clean(verb.replace(/(ه|ها)$/,'')),args:[subj.text,ant.text],polarity:negRel?'NEGATIVE':pol,provenance:prov}));
          // main object after relative clause: يتحول النشادر الذي... إلى نترات
          const rest=toks.slice(subj?subj.end:ri+3);
          if(rest[0]==='إلى'&&atoms.length>before){const o=arNPAt(rest,1);const main=atoms.find(a=>a.args.length===1);if(o&&main)main.args.push(o.text);}
        }else if(toks[ri+2]&&/(ه|ها)$/.test(toks[ri+2])&&!/^ال/.test(toks[ri+2])){
          const objs=arObjects(toks,ri+3);
          atoms.push(mk({root:arVerbRoot(verb),wazn:'FORM_I_ACTION',predicate:clean(verb),args:[clean(toks[ri+2]),...objs.slice(0,1)],polarity:pol,provenance:prov}));
        }else{
          const saved=atoms.length;
          verbAtom(verb,[ant.text],ri+2);
          if(negRel) for(let k=saved;k<atoms.length;k++) atoms[k].polarity='NEGATIVE';
        }
        }
      }
      if(ant){
        const ri2=toks.findIndex((t,idx)=>idx>ri+1&&/^(والذي|والتي|والذين|واللاتي)$/.test(t));
        if(ri2>0&&toks[ri2+1])verbAtom(toks[ri2+1].replace(/^و/,''),[ant.text],ri2+2);
        const hi2=toks.findIndex((t,idx)=>idx>ri+1&&/^(هو|هي)$/.test(t));
        if(hi2>0){const o=arNPAt(toks,hi2+1);if(o)atoms.push(mk({root:soilRootOf(o.text),wazn:'IS_A',predicate:'is_a',args:[ant.text,o.text],polarity:pol,provenance:prov}));}
      }
      if(atoms.length) return {atoms,topic:left?.topic||topic||ant?.text||''};
    }
  }
  // وجود NP + verb (وجود وسط عازل يحول دون معادلة الشحنة)
  if(toks[0]==='وجود'){
    const s=arNPAt(toks,1,'subject');
    if(s&&toks[s.end]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end])){
      verbAtom(toks[s.end],[s.text],s.end+1);
      if(atoms.length) return {atoms,topic};
    }
    if(s){const objs=arObjects(toks,s.end);emit('و-ج-د','FORM_I_ACTION','وجود',[s.text,...objs.slice(0,1)]);return{atoms,topic};}
  }
  // بعد/قبل NP verb: بعد موت النباتات والحيوانات تتعرض للتحلل
  if(/^(بعد|قبل)$/.test(toks[0])){
    const vi=toks.findIndex((t,idx)=>idx>=2&&/^[يتنأ][\u0621-\u064a]{3,}$/.test(t));
    if(vi>1){
      const subjToks=toks.slice(2,vi); // skip موت/حدوث masdar head
      const subs=arSubjects(subjToks,0);
      if(subs){verbAtom(toks[vi],subs.subjects,vi+1);if(atoms.length)return{atoms,topic};}
    }
  }
  // verb NP تدعى/تسمى NP rest: تضع عملية تدعى تثبيت النيتروجين مزيدا
  {
    const di=toks.findIndex(t=>/^(تدعى|يدعى|تسمى|يسمى)$/.test(t));
    if(di>=2&&toks[di+1]){
      const name=arNPAt(toks,di+1);
      const subj=arNPAt(toks,1,'subject');
      if(name&&subj){
        emit(soilRootOf(name.text),'IS_A','is_a',[subj.text,name.text]);
        const objs=arObjects(toks,name.end);
        for(const o of objs) emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,o]);
        return {atoms,topic:topic||subj.text};
      }
    }
  }
  // demonstrative subject: هذا الأكسجين يأتي من الماء
  if(/^(هذا|هذه|ذلك|تلك)$/.test(toks[0])&&toks.length>=3){
    const s=arNPAt(toks,1,'subject');
    if(s&&toks[s.end]){verbAtom(toks[s.end],[s.text],s.end+1);return{atoms,topic:topic||s.text};}
  }
  if(/^(هو|هي)$/.test(toks[0])&&/^(يعد|تعد|يعتبر|تعتبر)$/.test(toks[1]??'')&&topic){
    const o=arNPAt(toks,2); if(o){emit(soilRootOf(o.text),'IS_A','is_a',[topic,o.text]);return{atoms,topic};}
  }
  // هو/هي copula: NP هو NP/adj
  const hi=toks.findIndex(t=>/^(هو|هي)$/.test(t));
  if(hi>=1&&toks[hi+1]){
    const subs=arSubjects(toks,0);
    if(subs&&(subs.end===hi||toks[subs.end]==='أو'||(hi>subs.end&&(/^[بل]/.test(toks[subs.end])||AR_PREP.has(toks[subs.end]))))){
      if(toks[subs.end]==='أو'){const alt=arNPAt(toks,subs.end+1,'subject');if(alt)subs.subjects.push(alt.text);}
      const objs=arObjects(toks,hi+1);
      if(objs.length){let finalObjs=objs;const o0=arNPAt(toks,hi+1);if(o0&&toks[o0.end]==='أو'){const alt=arNPAt(toks,o0.end+1);if(alt)finalObjs=[o0.text+'_'+alt.text.split('_').slice(1).join('_')];}
        for(const s of subs.subjects)for(const obj of finalObjs)emit(soilRootOf(obj),'IS_A','is_a',[s,obj]);return{atoms,topic:subs.subjects[0]};}
    }
  }
  // topic NP + يحدث فيها/فيه/بها + NP (مرحلة المد يحدث فيها ارتفاع)
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end]??'')&&/^(فيها|فيه|بها|به)$/.test(toks[s.end+1]??'')){
      const inner=arNPAt(toks,s.end+2);
      if(inner){emit(arVerbRoot(toks[s.end]),'FORM_I_ACTION',clean(toks[s.end]),[inner.text,s.text]);return{atoms,topic:topic||s.text};}
    }
  }
  {
    const subs=arSubjects(toks,0);
    if(subs&&subs.subjects.length>=2&&toks[subs.end]==='من'){
      const objs=arObjects(toks,subs.end);
      for(const sub of subs.subjects) for(const o of objs) emit('ج-ز-ء','IS_A','part_of',[sub,o]);
      if(atoms.length) return {atoms,topic:topic||subs.subjects[0]};
    }
  }
  // جزء من nominal
  const jz=toks.findIndex(t=>t==='جزء');
  if(jz>=1&&toks[jz+1]==='من'){
    const s=arNPAt(toks,0,'subject'); const objs=arObjects(toks,jz+1);
    if(s) for(const o of objs) emit('ج-ز-ء','IS_A','part_of',[s.text,o]);
    if(atoms.length) return {atoms,topic:topic||s!.text};
  }
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&/^ال/.test(toks[0])&&toks[s.end]&&!/^ال/.test(toks[s.end])&&toks[s.end+1]&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end+1])){
      emit(soilRootOf(toks[s.end]),'IS_A','is_a',[s.text,clean(toks[s.end])]);
      const objs=arObjects(toks,s.end+2);
      for(const o of objs) emit(arVerbRoot(toks[s.end+1]),'FORM_I_ACTION',clean(toks[s.end+1]),[s.text,o]);
      return {atoms,topic:s.text};
    }
  }
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&/^ال/.test(toks[0])&&toks[s.end]&&!/^ال/.test(toks[s.end])&&!AR_PREP.has(toks[s.end])&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end])){
      const pred=arNPAt(toks,s.end);
      if(pred&&pred.end>s.end+1&&!/^(وكذلك|كذلك|وذلك)$/.test(toks[s.end])&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[pred.end]??'')){
        emit(soilRootOf(pred.text),'IS_A','is_a',[s.text,pred.text]);return{atoms,topic:s.text};
      }
    }
  }
  // يقال لها/له NP naming (relative antecedent = name)
  if(/^(يقال|تقال)$/.test(toks[0])&&/^(لها|له|لهم)$/.test(toks[1]??'')){
    const nm=arNPAt(toks,2); if(nm&&topic){emit(soilRootOf(nm.text),'IS_A','is_a',[topic,nm.text]);return{atoms,topic:nm.text};}
  }
  // verb+ها جميعا NP subject (تربطها جميعا المشابك)
  if(/^[يتنأ][\u0621-\u064a]{2,}(ها|ه)$/.test(toks[0])&&!/^[يت]ت[\u0621-\u064a]ا/.test(toks[0])&&topic){
    const subj=arNPAt(toks,/^(جميعا|كلها)$/.test(toks[1]??'')?2:1,'subject');
    if(subj){emit(arVerbRoot(toks[0].replace(/(ها|ه)$/,'')),'FORM_I_ACTION',clean(toks[0].replace(/(ها|ه)$/,'')),[subj.text,topic]);return{atoms,topic};}
  }
  // SVO: definite NP + verb (imperfect or past bare stem)
  const s0=arNPAt(toks,0,'subject');
  if(s0&&(/^ال/.test(toks[0])||AR_QUANT.has(toks[0])||s0.text.includes('_ال'))&&!/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&toks[s0.end]&&!AR_PREP.has(toks[s0.end])){
    let verb=toks[s0.end].replace(/^و(?=[يتنأ][\u0621-\u064a]{2,}$)/,''); const negVerb=/^لا[يتنأ]/.test(verb); if(negVerb) verb=verb.slice(2);
    if(!/^(إما|أو|بين|داخل|خارج|وكذلك|كذلك|وذلك|هذا|هذه|ذلك|تلك)$/.test(verb)&&!/^[بل]ال/.test(verb)&&(/^[يتنأ][\u0621-\u064a]{2,}$/.test(verb)||(/^[\u0621-\u064a]{3,}$/.test(verb)&&!/(ة|ية)$/.test(verb)&&toks.length>s0.end+1))){
      // يعتبر/يعد + adj عن NP | من NP  -> property / is_a
      if(/^(يعتبر|تعتبر|يعد|تعد|اعتبر)$/.test(verb)){
        const rest=toks.slice(s0.end+1);
        if(rest[0]==='من'){const objs=arObjects(toks,s0.end+1);for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[s0.text,o]);}
        else if(rest[0]){const pred=arTanwin(rest[0]);const objs=arObjects(toks,s0.end+2);emit(soilRootOf(pred),'PROPERTY',clean(pred),[s0.text,...objs.slice(0,1)]);}
        return {atoms,topic:topic||s0.text};
      }
      // enclitic-object topicalization: سطح الأرض يغطيه ظل القمر —
      // preceding NP is the object antecedent, postverbal NP subject.
      if(arEncliticObject(verb)&&toks[s0.end+1]&&!AR_PREP.has(toks[s0.end+1])){
        const subj=arNPAt(toks,s0.end+1,'subject');
        if(subj&&subj.text!==s0.text){const stem=verb.replace(/(ها|ه)$/,'');emit(arVerbRoot(stem),'FORM_I_ACTION',clean(stem),[subj.text,s0.text]);if(negVerb)for(const a of atoms)a.polarity='NEGATIVE';return{atoms,topic:s0.text};}
      }
      verbAtom(verb,[s0.text],s0.end+1);
      if(negVerb) for(const a of atoms) a.polarity='NEGATIVE';
      if(atoms.length) return {atoms,topic:s0.text};
    }
    // nominal sentence: definite NP + indefinite predicate (الماء ضروري)
    if(toks[s0.end]&&!/^ال/.test(toks[s0.end])&&!/^[بل]ال/.test(toks[s0.end])&&!AR_PREP.has(toks[s0.end])&&!/^(إما|أو|داخل|خارج|بين|وكذلك|كذلك|أيضا|وذلك)$/.test(toks[s0.end])){
      const predNP=arNPAt(toks,s0.end);
      if(predNP&&(predNP.end>s0.end+1||/ة$/.test(toks[s0.end]))){
        emit(soilRootOf(predNP.text),'IS_A','is_a',[s0.text,predNP.text]);
      }else{
        const pred=arTanwin(toks[s0.end]);
        const objs=arObjects(toks,s0.end+1);
        emit(soilRootOf(pred),'PROPERTY',clean(pred),[s0.text,...objs.slice(0,1)]);
      }
      return {atoms,topic:s0.text};
    }
  }
  // omitted-subject verb+prep: وتتكون من طبقة / يضاف لها بعض الشوائب
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&topic&&(AR_PREP.has(toks[1]??'')||/^(لها|له|إليها|إليه|بها|به|فيها|فيه)$/.test(toks[1]??''))){
    if(/^(يضاف|تضاف)$/.test(toks[0])){const subj=arNPAt(toks,2,'subject');if(subj){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[subj.text,topic]);return{atoms,topic};}}
    const objs=arObjects(toks,1);
    const rel=arRelationOf(toks[0]);
    for(const o of objs) emit(arVerbRoot(toks[0]),rel?'IS_A':'FORM_I_ACTION',rel??clean(toks[0]),[topic,o]);
    if(atoms.length) return {atoms,topic};
  }
  if(/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&topic&&/^ب[\u0621-\u064a]{2,}/.test(toks[1]??'')){
    const objs=arObjects(toks,1);
    for(const o of objs) emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[topic,o]);
    if(atoms.length) return {atoms,topic};
  }
  // NP + يضاف إليها NP (الطبقة العليا يضاف إليها عنصر الفسفور)
  {
    const s=arNPAt(toks,0,'subject');
    const yi=toks.findIndex((t,idx)=>idx>=1&&idx<=5&&/^(يضاف|تضاف)$/.test(t));
    if(s&&yi>0&&/^(إليها|إليه|لها|له)$/.test(toks[yi+1]??'')){
      const subj=arNPAt(toks,yi+2,'subject');
      if(subj){emit(arVerbRoot(toks[yi]),'FORM_I_ACTION',clean(toks[yi]),[subj.text,s.text]);return{atoms,topic:topic||s.text};}
    }
  }
  if(/^ل[يتنأ][\u0621-\u064a]{2,}(ه|ها)$/.test(toks[0])) return null;
  // دون أن + verb: negation scope
  if(toks[0]==='دون'&&toks[1]==='أن'&&toks[2]&&topic){
    const objs=arObjects(toks,3);
    for(const o of objs) atoms.push(mk({root:arVerbRoot(toks[2]),wazn:'FORM_I_ACTION',predicate:clean(toks[2]),args:[topic,o],polarity:'NEGATIVE',provenance:prov}));
    if(atoms.length) return {atoms,topic};
  }
  // عند + masdar NP + verb NP: main verb, subject = masdar NP head
  if(/^(فعند|وعند)$/.test(toks[0])) toks[0]='عند';
  if(toks[0]==='عند'&&toks[1]==='وجود'){
    const vi=toks.findIndex((t,idx)=>idx>=3&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t));
    if(vi>2){const subj=arNPAt(toks,vi+1,'subject');const ii=toks.findIndex((t,idx)=>idx>vi&&t==='إلى');const objs=ii>0?arObjects(toks,ii):[];
      if(subj) {emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,...objs.slice(0,1)]);return{atoms,topic};}}
  }
  if(toks[0]==='عند'&&toks[1]){
    const vi=toks.findIndex((t,idx)=>idx>=3&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t)&&!/^ال/.test(t));
    if(vi>2){const objs=arObjects(toks,vi+1);const subj=arNPAt(toks,2,'subject');
      if(subj&&objs.length){emit(arVerbRoot(toks[vi]),'FORM_I_ACTION',clean(toks[vi]),[subj.text,objs[0].split('_')[0]]);return{atoms,topic};}}
  }
  if(/^(يعتبر|تعتبر|يعد|تعد)$/.test(toks[0])&&/^(هذا|هذه|ذلك|تلك)$/.test(toks[1]??'')){
    const subj=arNPAt(toks,2,'subject');
    if(subj){const objs=arObjects(toks,subj.end);for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[subj.text,o]);if(atoms.length)return{atoms,topic:topic||subj.text};}
  }
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&s.end>=2&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[s.end]??'')){
      const objs=arObjects(toks,s.end+1);
      for(const o of objs)emit(arVerbRoot(toks[s.end]),'FORM_I_ACTION',clean(toks[s.end]),[s.text,o]);
      if(atoms.length)return{atoms,topic:topic||s.text};
    }
  }
  if(/^(يعتبر|تعتبر|يعد|تعد)$/.test(toks[0])&&topic&&/^ال/.test(toks[1]??'')){
    const objs=arObjects(toks,1);for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[topic,o]);if(atoms.length)return{atoms,topic};
  }
  // indefinite idafa subject + adjunct material + verb + object
  {
    const s=arNPAt(toks,0,'subject');
    if(s&&!/^ال/.test(toks[0])&&s.end>=2){
      const vi=toks.findIndex((t,idx)=>idx>=s.end&&idx<=s.end+16&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(t)&&toks.slice(s.end,idx).some(x=>AR_PREP.has(x)||x==='مثل'||/^[بل]ال/.test(x)));
      if(vi>0){verbAtom(toks[vi],[s.text],vi+1);if(atoms.length)return{atoms,topic:topic||s.text};}
    }
  }
  // omitted-subject continuation (ويعكس ضوء الشمس / وتنتج الأكسجين):
  // verb-initial + topic, NP1 is object when it disagrees in gender
  // with the verb, is indefinite idafa, or carries conjunct objects,
  // while the verb agrees with the topic.
  if(topic&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&toks[1]&&!/^(يستمر|تستمر|يبدأ|تبدأ|يتوقف|تتوقف|يظل|تظل|يبقى|تبقى)$/.test(toks[0])){
    const np1=arNPAt(toks,1);
    const verbFem=/^ت/.test(toks[0]);
    const topicFem=arFem(topic.split('_')[0])||/(ات|ون)$/.test(topic.split('_')[0]);
    if(np1&&verbFem===topicFem&&np1.text!==topic){
      const head=toks[1];
      const conjunct=/^و[\u0621-\u064a]{2,}$/.test(toks[np1.end]??'');
      const indefIdafa=!/^ال/.test(head)&&!/(ه|ها)$/.test(head)&&np1.text.includes('_ال'); // جزؤه الحقيقي: possessive-enclitic NP is VSO subject, not object
      if(!AR_QUANT.has(head)&&(verbFem!==arFem(head)||indefIdafa||conjunct)){
        verbAtom(toks[0],[topic],1);
        if(atoms.length)return{atoms,topic};
      }
    }
  }
  // VSO: verb + subject NP(s) + object region
  if(/^[\u0621-\u064a]{3,}$/.test(toks[0])&&!/^ال/.test(toks[0])&&!AR_PREP.has(toks[0])&&!AR_QUANT.has(toks[0])){
    if(/^(تعرف|يعرف|تسمى|يسمى)$/.test(toks[0])&&/^[بل][\u0621-\u064a]{2,}$/.test(toks[1]??'')&&topic){verbAtom(toks[0],[topic],1);if(atoms.length)return{atoms,topic};}
    let subs=arSubjects(toks,1);
    if(!subs&&/^[تن][\u0621-\u064a]{2,}$/.test(toks[1]??'')){const np=arNPAt(toks,1);if(np&&np.end>2)subs={subjects:[np.text],end:np.end};}
    if(subs){
      // يعتبر التركيب الضوئي مسؤولا عن... (VSO order of considered)
      if(/^(يعتبر|تعتبر|يعد|تعد)$/.test(toks[0])&&toks[subs.end]){
        const pred=arTanwin(toks[subs.end]);
        if(pred==='من'||toks[subs.end]==='من'){const objs=arObjects(toks,subs.end);for(const s of subs.subjects)for(const o of objs)emit(soilRootOf(o),'IS_A','is_a',[s,o]);}
        else{const objs=arObjects(toks,subs.end+1);for(const s of subs.subjects)emit(soilRootOf(pred),'PROPERTY',clean(pred),[s,...objs.slice(0,1)]);}
        return {atoms,topic:topic||subs.subjects[0]};
      }
      // past VSO indefinite subject + definite object: اكتشف طومسون الإلكترون
      if(!/^[يتنأ]/.test(toks[0])&&subs.subjects.length===1&&subs.end>2&&!/^ال/.test(toks[1])&&!/ة$/.test(toks[1])&&/^ال/.test(toks[2]??''))subs={subjects:[clean(toks[1])],end:2};
      verbAtom(toks[0],subs.subjects,subs.end);
      if(atoms.length) return {atoms,topic:/^(تعرف|يعرف|تسمى|يسمى|تدعى|يدعى|تتكون|يتكون|تحتوي|يحتوي|تشمل|يشمل)$/.test(toks[0])?subs.subjects[0]:(topic||subs.subjects[0])};
    }
  }
  if(toks.length===1&&/^[يتنأ][\u0621-\u064a]{2,}$/.test(toks[0])&&topic){emit(arVerbRoot(toks[0]),'FORM_I_ACTION',clean(toks[0]),[topic]);return{atoms,topic};}
  return atoms.length?{atoms,topic}:null;
}
const GENERIC_SUBJ=new Set(['process','phenomenon','mechanism','system','reaction','effect','result']);
function boundNPOf(s:string):string{const toks=s.split(/\s+/).filter(Boolean);const oi=toks.findIndex(t=>t.toLowerCase()==='of');if(oi>0&&toks[oi+1])return boundNP(toks.slice(0,oi).join(' '))+'_of_'+boundNP(toks.slice(oi+1).join(' '));return boundNP(s);}
export function parseDocumentClaims(text:string, source:string, tier:ProvenanceTier='WEB_PROSE', initialTopic=''): SoilAtom[] {
  const out:SoilAtom[]=[]; let lastSubject=''; let topic=initialTopic; let lastPlural=''; let lastObject='';
  const doc=preprocessDocument(text);
  const sentences=doc.split(/(?<=[.!?؟])\s+/).map(s=>s.replace(/\u0001/g,'.')).filter(s=>s.trim().length>2);
  // Vocalized case endings (الدرسَ كتب الطالبُ) carry subject/object
  // roles that preprocessDocument strips; keep the original sentence
  // keyed by its stripped form so a case-marked sentence can be
  // parsed with its case algebra intact.
  const vocalizedByStripped=new Map<string,string>();
  for(const orig of text.split(/(?<=[.!?؟])\s+/)){
    if(!/[ًٌَُ]/.test(orig))continue;
    const key=preprocessDocument(orig).trim().replace(/[.!?؟]+$/,'');
    if(key&&!vocalizedByStripped.has(key))vocalizedByStripped.set(key,orig.trim());
  }
  for(const sentence of sentences){
    const vocalized=vocalizedByStripped.get(sentence.trim().replace(/[.!?؟]+$/,''));
    if(vocalized&&/ال[\u0621-\u064a]+[ًٌَُ]/.test(vocalized)){
      const prov={tier,source,claim:sentence.trim().slice(0,300)};
      const parsed=parseArabicClause(vocalized.replace(/[.!?؟]+$/,''),prov,topic);
      if(parsed&&parsed.atoms.length){out.push(...parsed.atoms);lastSubject=parsed.atoms[0].args[0];if(!topic)topic=parsed.topic;continue;}
    }
    const clauses=sentence.split(/\s*[:：]\s*|\s*[;؛]\s*|\s+(?=و[يتنأ][\u0621-\u064a]{2,}\s+(?:ال|هذا|هذه|ذلك))|\s+(?=بحيث\s)|،\s*(?=و?(?:عادة|غالبا)\s+ما\s)|،\s*(?=و?ال[\u0621-\u064a]+\s+(?:ال[\u0621-\u064a]+\s+)?(?:و?(?:تحدث|يحدث|تكون|يكون)|هي|هو)\s)|,\s+(?=(?:while|whereas)\s)|\s+(?=because\s)|\s*,\s*(?=which\s)|,\s+(?=and\s+(?:it|they|he|she)\s)|،\s*(?=(?:بينما|لكن|لكنها|لكنه|حيث)\s)|\s+(?=(?:لأن|حيث|بينما)\s)|؛\s*|،\s*(?=(?:وهي|وهو|والذي|والتي|ولكن|لكن)\s)|،\s*(?=ال[\u0621-\u064a]+\s+(?:ال[\u0621-\u064a]+\s+)?(?:هي|هو)\s)|،\s*(?=إذ\s)|\s+(?=(?:ينبغي|يجب)\s)|،\s*(?=ومن\s+بينها\s)|،\s*(?=و?[يتنأ][\u0621-\u064a]{2,}\s)|،\s*(?=فال[\u0621-\u064a]+\s)|،\s*(?=(?:وعند|فعند|عند)\s)|،\s*(?=و?إن\s)|،\s*(?=دون\s+أن\s)|،\s*(?=ل[يتنأ][\u0621-\u064a]{2,}\s)|،\s*(?=و[\u0621-\u064a]+ها\s)|\s+(?=دون\s+أن\s)|\s+(?=و[يتنأ][\u0621-\u064a]{2,}\s+ب(?!اسم|أنها|أنه)[\u0621-\u064a])/i);
    for(let clause of clauses){
      clause=clause.replace(/[.!?؟]+$/,'').trim().replace(/^(and|but|while|whereas)\s+/i,'');
      if(!clause || clause.split(/\s+/).length<2) continue;
      if(/^[0-9A-Za-z+\->= ]+$/.test(clause) && clause.includes('->')) continue; // equation line
      const prov={tier,source,claim:sentence.trim().slice(0,300)};
      let m=clause.match(/^إذا\s+(.+?)[،,]?\s+ف(?:إن\s*)?(.+)$/); // whitespace before ف: المفتاح never splits الم+تاح
      if(m){ out.push(mk({root:'ش-ر-ط',wazn:'CONDITIONAL',predicate:'implies',args:[boundNP(m[1]),boundNP(m[2].split(/\s+/).slice(0,-1).join(' ')||m[2])],polarity:'POSITIVE',provenance:prov})); continue; }
      if(/[\u0621-\u064a]/.test(clause) && (clause.match(/[\u0621-\u064a]/g)!.length > (clause.match(/[a-z]/gi)?.length??0))){
        if(!topic){const _ft=clause.trim().split(/\s+/)[0]?.replace(/^و(?=ال)/,'');if(_ft&&/^ال[\u0621-\u064a]{2,}$/.test(_ft))topic=clean(_ft);}
        const arParsed=parseArabicClause(clause,prov,topic);
        if(arParsed&&arParsed.atoms.length){out.push(...arParsed.atoms);if(isEntityLike(arParsed.topic)&&(!topic||(arParsed.atoms[0]?.predicate==='is_a'&&arParsed.atoms[0]?.args[0]===arParsed.topic&&clause.trim().startsWith(arParsed.topic.split('_')[0]))))topic=arParsed.topic;lastSubject=arParsed.atoms[0].args[0];continue;}
        continue; // compositional parser only: no garbage fallback atoms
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
  const pipelined=applyPredicateTyping(applyRelativeBinding(applyAppearanceGlue(applyCompositionGlue(applyPartialRules(applyRemainingRules(applyGrammarEquations(applyOntology(applyBalagha(applySkeletonGrammar(resolveDiscourse(out.filter(a=>a.predicate&&a.args.every(Boolean)))),text),text),text),text),text)),text),text));
  // Fronting rescue: position-based post-passes drop a fully
  // surface-grounded verbal atom when its clause is fronted
  // (الدرس كتبه الطالب: predicate كتب surfaces only as كتبه;
  // في المدرسة يقرأ الطالب الكتاب: minted في(المدرسة, يقرأ_الطالب)
  // supersedes يقرأ(الطالب, الكتاب)). Restore a dropped atom only
  // when predicate (or predicate+enclitic) and every argument token
  // occur in its claim, the predicate is an unambiguous verb
  // (imperfect / derived past / lexicon verb candidate — noun
  // predicates never rescue), and no non-preposition atom for that
  // claim survived. Prep-predicate glue atoms whose argument embeds
  // a surviving/rescued verb predicate are garbage, dropped.
  const groundedVerb=(a:SoilAtom):boolean=>{
    const p=a.predicate;
    if(!/^[\u0621-\u064a]+$/.test(p)||AR_PREP.has(p))return false;
    const claimToks=a.provenance.claim.replace(/[\u064b-\u0652\u0640]/g,'').split(/[\s،؛:()«»"«».!?؟]+/).filter(Boolean);
    if(!claimToks.some(t=>t===p||t===p+'ه'||t===p+'ها'||t==='و'+p))return false;
    if(!a.args.every(arg=>arg.split('_').every(t=>claimToks.includes(t)||claimToks.includes('و'+t))))return false;
    return /^[يتنأ][\u0621-\u064a]{3,}$/.test(p)||/^(است|ان)[\u0621-\u064a]{3}$/.test(p)
      ||/^ا[\u0621-\u064a]ت[\u0621-\u064a]{2}$/.test(p)||/^[\u0621-\u064a]ا[\u0621-\u064a]$/.test(p)
      ||unzipWord(p,DEFAULT_LEXICON).candidates.some(c=>c.pos==='V');
  };
  const normClaim=(c:string)=>c.replace(/[\u064b-\u0652\u0640]/g,'').trim().replace(/[.!?؟]+$/,'');
  // Rescue only the two fronting failure shapes: (a) a prep-garbage
  // atom embedding this predicate superseded it, or (b) nothing
  // survived and the predicate surfaces only with a resumptive
  // enclitic (كتبه). Atoms dropped for other reasons (tie
  // ضرب موسى عيسى, modal يمكن, reversed passive يوصف) stay dropped.
  const rescued=out.filter(a=>{
    if(!groundedVerb(a))return false;
    if(pipelined.some(b=>b.predicate===a.predicate&&b.args.join()===a.args.join()))return false;
    const survivors=pipelined.filter(b=>normClaim(b.provenance.claim)===normClaim(a.provenance.claim));
    if(survivors.some(b=>AR_PREP.has(b.predicate)&&b.args.some(arg=>arg.split('_').includes(a.predicate))))return true;
    if(survivors.length)return false;
    const claimToks=a.provenance.claim.replace(/[\u064b-\u0652\u0640]/g,'').split(/[\s،؛:()«»"«».!?؟]+/).filter(Boolean);
    return !claimToks.includes(a.predicate)
      &&claimToks.some(t=>t===a.predicate+'ه'||t===a.predicate+'ها');
  });
  const cleaned=pipelined.filter(b=>!(AR_PREP.has(b.predicate)
    &&[...pipelined,...rescued].some(a=>a!==b&&normClaim(a.provenance.claim)===normClaim(b.provenance.claim)
      &&b.args.some(arg=>arg.split('_').includes(a.predicate)))));
  const seen=new Set<string>();
  const base=[...cleaned,...rescued].filter(a=>{const k=`${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value??''}`; if(seen.has(k))return false; seen.add(k); return true;});
  // Messy quantity prose (ranges/percentages/mixed units/informal
  // connectors) compiles to ATTR_VALUE atoms alongside clause atoms;
  // duplicates of an already-compiled attr value are dropped.
  const messyQty=parseMessyQuantityClaims(text,source,tier);
  if(!messyQty.messy||messyQty.atoms.length===0)return base;
  // Dedupe extra atoms against base AND each other: a repeated
  // section repeats its quantity claims verbatim, and the document
  // atom set is deduped by predicate|args|polarity|attr value.
  const extraSeen=new Set<string>();
  const extra=messyQty.atoms.filter(a=>{
    if(base.some(b=>b.predicate===a.predicate&&b.args.join()===a.args.join()&&b.attr&&a.attr&&Math.abs(b.attr.value-a.attr.value)<1e-12))return false;
    const k=`${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value??''}|${a.attr?.unit??''}|${a.attr?.uncertainty??''}`;
    if(extraSeen.has(k))return false; extraSeen.add(k); return true;
  });
  return [...base,...extra];
}

// ===========================================================================
// Messy quantity prose -> SoilAtoms (universal prose upgrade).
// Structural grammar only: closed-class unit/attribute/connector
// vocabularies + open-class entity noun phrases read from the text.
// Mixed units normalize to canonical base units by exact rational
// factors; ranges stay intervals (midpoint ± half-width in the atom,
// exact low/high in the claim); percentages keep %; informal
// connectors (btw / oh and / then / so / plus / وبعدين / كمان / يعني)
// are clause boundaries. A mentioned-but-unbounded quantity lands in
// missingQuantities — abstention material, never a fabricated value.
// ===========================================================================

export interface MessyQuantityClaim {
  entity: string; attr: string;
  value?: string; low?: string; high?: string;
  unit: string; raw: string;
}
export interface MessyQuantityResult {
  claims: MessyQuantityClaim[];
  atoms: SoilAtom[];
  missingQuantities: string[];
  /** True when the text actually used messy-prose features
   *  (range / percent / informal connector / mixed units / 2+ claims). */
  messy: boolean;
}

// unit -> [canonical unit, exact factor numerator, denominator, dimension]
const MESSY_UNITS: Record<string, [string, bigint, bigint, string]> = {
  mm: ['m', 1n, 1000n, 'length'], 'مم': ['m', 1n, 1000n, 'length'],
  cm: ['m', 1n, 100n, 'length'], 'سم': ['m', 1n, 100n, 'length'],
  m: ['m', 1n, 1n, 'length'], meter: ['m', 1n, 1n, 'length'], meters: ['m', 1n, 1n, 'length'],
  metre: ['m', 1n, 1n, 'length'], metres: ['m', 1n, 1n, 'length'],
  'متر': ['m', 1n, 1n, 'length'], 'أمتار': ['m', 1n, 1n, 'length'], 'امتار': ['m', 1n, 1n, 'length'],
  km: ['m', 1000n, 1n, 'length'], 'كم': ['m', 1000n, 1n, 'length'],
  g: ['kg', 1n, 1000n, 'mass'], gram: ['kg', 1n, 1000n, 'mass'], grams: ['kg', 1n, 1000n, 'mass'],
  'غرام': ['kg', 1n, 1000n, 'mass'], 'جرام': ['kg', 1n, 1000n, 'mass'],
  kg: ['kg', 1n, 1n, 'mass'], 'كجم': ['kg', 1n, 1n, 'mass'], 'كيلو': ['kg', 1n, 1n, 'mass'],
  t: ['kg', 1000n, 1n, 'mass'], tonne: ['kg', 1000n, 1n, 'mass'], tonnes: ['kg', 1000n, 1n, 'mass'],
  ton: ['kg', 1000n, 1n, 'mass'], 'طن': ['kg', 1000n, 1n, 'mass'],
  s: ['s', 1n, 1n, 'time'], sec: ['s', 1n, 1n, 'time'], second: ['s', 1n, 1n, 'time'], seconds: ['s', 1n, 1n, 'time'],
  'ثانية': ['s', 1n, 1n, 'time'], 'ثواني': ['s', 1n, 1n, 'time'],
  min: ['s', 60n, 1n, 'time'], minute: ['s', 60n, 1n, 'time'], minutes: ['s', 60n, 1n, 'time'],
  'دقيقة': ['s', 60n, 1n, 'time'], 'دقائق': ['s', 60n, 1n, 'time'],
  h: ['s', 3600n, 1n, 'time'], hr: ['s', 3600n, 1n, 'time'], hour: ['s', 3600n, 1n, 'time'], hours: ['s', 3600n, 1n, 'time'],
  'ساعة': ['s', 3600n, 1n, 'time'], 'ساعات': ['s', 3600n, 1n, 'time'],
  day: ['s', 86400n, 1n, 'time'], days: ['s', 86400n, 1n, 'time'],
  'يوم': ['s', 86400n, 1n, 'time'], 'أيام': ['s', 86400n, 1n, 'time'], 'ايام': ['s', 86400n, 1n, 'time'],
  l: ['l', 1n, 1n, 'volume'], liter: ['l', 1n, 1n, 'volume'], liters: ['l', 1n, 1n, 'volume'],
  litre: ['l', 1n, 1n, 'volume'], litres: ['l', 1n, 1n, 'volume'], 'لتر': ['l', 1n, 1n, 'volume'],
  ml: ['l', 1n, 1000n, 'volume'], 'مل': ['l', 1n, 1000n, 'volume'],
  pa: ['pa', 1n, 1n, 'pressure'], kpa: ['pa', 1000n, 1n, 'pressure'],
  mpa: ['pa', 1000000n, 1n, 'pressure'], gpa: ['pa', 1000000000n, 1n, 'pressure'],
  n: ['n', 1n, 1n, 'force'], newton: ['n', 1n, 1n, 'force'], newtons: ['n', 1n, 1n, 'force'],
  'نيوتن': ['n', 1n, 1n, 'force'],
  kn: ['n', 1000n, 1n, 'force'], 'كيلونيوتن': ['n', 1000n, 1n, 'force'],
  '%': ['%', 1n, 1n, 'percent'], percent: ['%', 1n, 1n, 'percent'],
  'بالمئة': ['%', 1n, 1n, 'percent'], 'بالمائة': ['%', 1n, 1n, 'percent'],
  usd: ['usd', 1n, 1n, 'currency'], dollar: ['usd', 1n, 1n, 'currency'], dollars: ['usd', 1n, 1n, 'currency'],
  'دولار': ['usd', 1n, 1n, 'currency'],
  omr: ['omr', 1n, 1n, 'currency'], rial: ['omr', 1n, 1n, 'currency'], rials: ['omr', 1n, 1n, 'currency'],
  'ريال': ['omr', 1n, 1n, 'currency'],
  eur: ['eur', 1n, 1n, 'currency'], euro: ['eur', 1n, 1n, 'currency'], euros: ['eur', 1n, 1n, 'currency'],
};
const MESSY_ATTR_WORDS: Record<string, string> = {
  height: 'height', tall: 'height', 'ارتفاع': 'height', 'الارتفاع': 'height',
  width: 'width', wide: 'width', 'عرض': 'width', 'العرض': 'width',
  length: 'length', long: 'length', 'طول': 'length', 'الطول': 'length',
  depth: 'depth', deep: 'depth', 'عمق': 'depth', 'العمق': 'depth',
  mass: 'mass', weight: 'mass', heavy: 'mass', 'كتلة': 'mass', 'الكتلة': 'mass', 'وزن': 'mass', 'الوزن': 'mass',
  pressure: 'pressure', 'ضغط': 'pressure', 'الضغط': 'pressure',
  temperature: 'temperature', temp: 'temperature', 'حرارة': 'temperature', 'الحرارة': 'temperature',
  area: 'area', 'مساحة': 'area', 'المساحة': 'area',
  volume: 'volume', 'حجم': 'volume', 'الحجم': 'volume',
  distance: 'distance', 'مسافة': 'distance', 'المسافة': 'distance',
  duration: 'duration', time: 'duration', 'مدة': 'duration', 'المدة': 'duration',
  price: 'price', cost: 'price', 'سعر': 'price', 'السعر': 'price',
  total: 'total', 'مجموع': 'total', 'المجموع': 'total', 'إجمالي': 'total', 'الاجمالي': 'total',
  count: 'count', 'عدد': 'count', 'العدد': 'count',
  speed: 'speed', velocity: 'speed', 'سرعة': 'speed', 'السرعة': 'speed',
  thickness: 'thickness', thick: 'thickness', 'سمك': 'thickness', 'السمك': 'thickness',
  diameter: 'diameter', 'قطر': 'diameter', 'القطر': 'diameter',
  radius: 'radius',
  load: 'load', force: 'force', 'حمل': 'load', 'الحمل': 'load', 'قوة': 'force', 'القوة': 'force',
};
const MESSY_DIM_ATTR: Record<string, string> = {
  length: 'length', mass: 'mass', time: 'duration', volume: 'volume',
  pressure: 'pressure', force: 'force', currency: 'price', percent: 'percent',
};

function messyRatString(numStr: string, fNum: bigint, fDen: bigint): string {
  const negSign = numStr.startsWith('-');
  const [ip, fp = ''] = numStr.replace('-', '').split('.');
  let num = BigInt(ip || '0') * 10n ** BigInt(fp.length) + BigInt(fp || '0');
  let den = 10n ** BigInt(fp.length);
  num *= fNum; den *= fDen;
  let a = num < 0n ? -num : num, b = den;
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  const g = a === 0n ? 1n : a;
  num /= g; den /= g;
  const body = den === 1n ? `${num}` : `${num}/${den}`;
  return negSign && num !== 0n ? `-${body}` : body;
}
const messyRatNumber = (s: string): number => {
  const [n, d] = s.split('/');
  return Number(n) / Number(d ?? 1);
};

export function parseMessyQuantityClaims(
  text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE',
): MessyQuantityResult {
  const rawText = text;
  let s = text
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.').replace(/٬/g, '').replace(/٪/g, '%')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\$\s*/g, ' USD ')
    .replace(/[−–—]/g, '-');
  const hasInformal = /\b(?:btw|by the way|oh and|also|then|plus|so basically|anyway)\b|وبعدين|بعدين|كمان|يعني|على فكرة/i.test(s);
  // Informal connectors + sentence punctuation are clause boundaries.
  s = s
    .replace(/\b(?:btw|by the way|oh and|also|then|plus|so basically|anyway)\b\s*,?/gi, '. ')
    .replace(/(?:وبعدين|بعدين|كمان|يعني|على فكرة)\s*،?/g, '. ')
    .replace(/\s+/g, ' ');
  const clauses = s.split(/(?<=[.!?؟؛;])\s+|[,،]\s+(?=(?:the|a|an|it|this|that|[a-z\u0621-\u064a]+ (?:is|was|has|ارتفاع|عرض|طول|كتلة|وزن|ضغط)))/i)
    .map((c) => c.trim().replace(/[.!?؟؛;]+$/, '')).filter(Boolean);

  const claims: MessyQuantityClaim[] = [];
  const missingQuantities: string[] = [];
  const unitNames = Object.keys(MESSY_UNITS).sort((a, b) => b.length - a.length);
  const unitAlt = unitNames.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const NUMS = String.raw`(-?\d+(?:\.\d+)?(?:\s*/\s*\d+)?)`;
  // Unit must not be followed by a letter or digit: a digit tail is a
  // chemical-formula subscript (6H2O is not 6 hours, C6H12O6 is not a
  // duration), never a quantity unit.
  const rangeRe = new RegExp(
    String.raw`(?:between\s+|من\s+|بين\s+)?${NUMS}\s*(?:-|to|and|إلى|الى|و)\s*${NUMS}\s*(${unitAlt})(?![a-z0-9\u0621-\u064a])`, 'i');
  const singleRe = new RegExp(
    String.raw`${NUMS}\s*(${unitAlt})(?![a-z0-9\u0621-\u064a])`, 'i');

  const entityOf = (clause: string, attrWord: string | null, qtyIndex: number): string => {
    const before = clause.slice(0, qtyIndex);
    // "<attr> of <entity>" / Arabic idafa "<attr> <entity>"
    const ofMatch = before.match(new RegExp(
      String.raw`(?:${Object.keys(MESSY_ATTR_WORDS).join('|')})\s+of\s+(?:the\s+)?([a-z][a-z ]*?)\s*(?:is|was|=|:)?\s*$`, 'i'));
    if (ofMatch) return clean(ofMatch[1]);
    const toks = before.split(/\s+/).filter(Boolean)
      .map((t) => t.replace(/[,;:()]/g, ''));
    const content = toks.filter((t) => {
      const low = t.toLowerCase();
      return !['the', 'a', 'an', 'is', 'was', 'are', 'were', 'about', 'around',
        'approximately', 'roughly', 'nearly', 'equals', 'equal', 'of', 'at',
        'by', 'increased', 'rose', 'grew', 'higher', 'more', 'between',
        'and', 'its', 'it', 'this', 'that', 'هو', 'هي', 'حوالي', 'تقريبا', 'تقريباً', 'بين', 'من', 'زاد', 'ازداد']
        .includes(low) && low !== (attrWord ?? '');
    });
    // Entity = bounded noun phrase immediately before the quantity,
    // skipping a trailing attribute word (already removed above).
    const tail = content.slice(-3);
    // Drop leading verbs/adverbs structurally: keep last 2 content words
    // when the first looks like a verb (ends -ed/-s and more follow).
    const entity = clean(tail.join(' '));
    return entity || 'subject';
  };

  let lastEntity = '';
  const resolveEntity = (e: string): string => {
    if (e && e !== 'subject') { lastEntity = e; return e; }
    return lastEntity || e;
  };
  for (const clause of clauses) {
    const lower = clause.toLowerCase();
    // Mentioned but unbounded: "<attr> is unknown / not given / غير معروف"
    const unknownMatch = clause.match(new RegExp(
      String.raw`(${Object.keys(MESSY_ATTR_WORDS).join('|')})[^.!?]*?(?:unknown|not given|not stated|missing|غير معروف|غير مذكور|مجهول)`, 'i'));
    if (unknownMatch) {
      const attr = MESSY_ATTR_WORDS[unknownMatch[1].toLowerCase()] ?? unknownMatch[1];
      const ent = entityOf(clause, unknownMatch[1].toLowerCase(), unknownMatch.index ?? 0);
      missingQuantities.push(`${attr} of ${ent.replace(/_/g, ' ')}`);
      continue;
    }
    const attrHit = Object.keys(MESSY_ATTR_WORDS)
      .filter((w) => new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$|:)`, 'i').test(clause))
      .sort((a, b) => lower.indexOf(a) - lower.indexOf(b))[0] ?? null;

    const range = clause.match(rangeRe);
    const single = range ? null : clause.match(singleRe);
    // A range needs an explicit range marker or hyphen so that
    // "3 widgets and 2 chairs" style coordination is not a range:
    // require between/بين/من…إلى, a hyphen, or "X to Y <unit>".
    const rangeIsReal = range !== null && (
      /between|بين/i.test(clause.slice(0, (range.index ?? 0) + range[0].length))
      || /\d\s*-\s*\d/.test(range[0])
      || /\d\s+to\s+\d/i.test(range[0])
      || /من\s+[\d.]+\s+(?:إلى|الى)/.test(range[0]));
    if (range && rangeIsReal) {
      const unitDef = MESSY_UNITS[range[3].toLowerCase()] ?? MESSY_UNITS[range[3]];
      if (!unitDef) continue;
      const [canonUnit, fNum, fDen, dim] = unitDef;
      const attr = attrHit ? MESSY_ATTR_WORDS[attrHit.toLowerCase()] : MESSY_DIM_ATTR[dim];
      if (!attr) continue;
      const lo = messyRatString(range[1].replace(/\s+/g, ''), fNum, fDen);
      const hi = messyRatString(range[2].replace(/\s+/g, ''), fNum, fDen);
      const [low, high] = messyRatNumber(lo) <= messyRatNumber(hi) ? [lo, hi] : [hi, lo];
      claims.push({
        entity: resolveEntity(entityOf(clause, attrHit?.toLowerCase() ?? null, range.index ?? 0)),
        attr, low, high, unit: canonUnit, raw: clause,
      });
      continue;
    }
    if (single) {
      const unitDef = MESSY_UNITS[single[2].toLowerCase()] ?? MESSY_UNITS[single[2]];
      if (!unitDef) continue;
      const [canonUnit, fNum, fDen, dim] = unitDef;
      // Attribute adjective after the quantity: "2 m tall", "5 kg heavy"
      const after = clause.slice((single.index ?? 0) + single[0].length).trim();
      const adjHit = Object.keys(MESSY_ATTR_WORDS)
        .find((w) => new RegExp(`^${w}(\\s|$|\\.)`, 'i').test(after));
      const attr = adjHit ? MESSY_ATTR_WORDS[adjHit.toLowerCase()]
        : attrHit ? MESSY_ATTR_WORDS[attrHit.toLowerCase()]
          : MESSY_DIM_ATTR[dim];
      if (!attr) continue;
      claims.push({
        entity: resolveEntity(entityOf(clause, attrHit?.toLowerCase() ?? null, single.index ?? 0)),
        attr,
        value: messyRatString(single[1].replace(/\s+/g, ''), fNum, fDen),
        unit: canonUnit, raw: clause,
      });
      continue;
    }
    // Vague quantity with a unit but no number: "some meters", "عدة أمتار"
    const vague = clause.match(new RegExp(
      String.raw`\b(?:some|several|a few|many)\s+(${unitAlt})\b|(?:عدة|بضعة)\s+(${unitAlt})`, 'i'));
    if (vague && attrHit) {
      missingQuantities.push(
        `${MESSY_ATTR_WORDS[attrHit.toLowerCase()]} (vague quantity, no exact value)`);
    }
  }

  const atoms: SoilAtom[] = claims.map((c) => {
    const isRange = c.low !== undefined && c.high !== undefined;
    const mid = isRange
      ? (messyRatNumber(c.low!) + messyRatNumber(c.high!)) / 2
      : messyRatNumber(c.value ?? '0');
    const half = isRange
      ? Math.abs(messyRatNumber(c.high!) - messyRatNumber(c.low!)) / 2 : 0;
    return mk({
      root: soilRootOf(c.attr), wazn: 'ATTR_VALUE', predicate: c.attr,
      args: [c.entity], polarity: 'POSITIVE',
      provenance: {
        tier, source,
        claim: isRange
          ? `${c.attr} of ${c.entity.replace(/_/g, ' ')} is between ${c.low} and ${c.high} ${c.unit} (range preserved, exact) — ${c.raw}`
          : `${c.attr} of ${c.entity.replace(/_/g, ' ')} is ${c.value} ${c.unit} (exact, unit-normalized) — ${c.raw}`,
      },
      attr: {
        name: c.attr, value: mid, unit: c.unit,
        ...(half > 0 ? { uncertainty: half } : {}),
      },
    });
  });
  const unitsUsed = new Set(claims.map((c) => c.unit));
  const messy = hasInformal || claims.length >= 2 || unitsUsed.size >= 2
    || claims.some((c) => c.low !== undefined || c.unit === '%')
    || missingQuantities.length > 0;
  void rawText;
  return { claims, atoms, missingQuantities, messy };
}
