/**
 * Weak-root sarf equations (المعتل): mithal (مثال, C1 weak), ajwaf
 * (أجوف, C2 weak), naqis (ناقص, C3 weak), lafif (لفيف, two weak).
 * Arabic as code: root = material, paradigm = function, i'lal
 * (الإعلال) = rewrite laws: weak letter deletes / converts / assimilates
 * by position and vowel class (bab). Generation and inverse analysis
 * are the same equations read forward and backward. Ambiguity is
 * returned, never guessed: قال -> [ق-و-ل, ق-ي-ل] both, attestation
 * or context decides elsewhere. verified:false everywhere downstream.
 */
export type WeakClass = 'mithal-wawi'|'mithal-yai'|'ajwaf-wawi'|'ajwaf-yai'|'naqis-wawi'|'naqis-yai'|'lafif-maqrun'|'lafif-mafruq'|'hamzated'|'doubled'|'sound';
const WEAK = new Set(['و','ي']);
export function classifyRoot(root: string): WeakClass {
  const c = root.replace(/-/g,'').split('');
  if (c.length !== 3) return 'sound';
  const w = c.map(x => WEAK.has(x));
  if (w[0] && w[1]) return 'lafif-maqrun';
  if (w[0] && w[2]) return 'lafif-mafruq';
  if (w[1] && w[2]) return 'lafif-maqrun';
  if (w[0]) return c[0]==='و' ? 'mithal-wawi' : 'mithal-yai';
  if (w[1]) return c[1]==='و' ? 'ajwaf-wawi' : 'ajwaf-yai';
  if (w[2]) return c[2]==='و' ? 'naqis-wawi' : 'naqis-yai';
  if (c.includes('أ')||c.includes('إ')||c.includes('ء')) return 'hamzated';
  if (c[1]===c[2]) return 'doubled';
  return 'sound';
}
export interface WeakParadigm { root:string; cls:WeakClass; past:string; imperfect:string; imperative:string; activeParticiple:string; passiveParticiple:string; masdar:string|null; }
/** Bab = imperfect vowel class: u يقول/يدعو, i يبيع/يرمي/يجد, a ينام/يخشى/يضع. */
export function generateWeakParadigm(root: string, bab?: 'u'|'i'|'a'): WeakParadigm {
  const [c1,c2,c3] = root.replace(/-/g,'').split('');
  const cls = classifyRoot(root);
  const b = bab ?? (cls.endsWith('wawi') && !cls.startsWith('mithal') ? 'u' : cls==='mithal-wawi' ? 'i' : 'i');
  let past='', imperfect='', imperative='', ap='', pp='', masdar: string|null=null;
  if (cls.startsWith('ajwaf')) {
    past = `${c1}ا${c3}`;                       // قال / باع / نام (i'lal: weak -> alif)
    imperfect = b==='a' ? `ي${c1}ا${c3}` : `ي${c1}${c2}${c3}`; // ينام / يقول / يبيع
    imperative = `${c1}${c3}`;                  // قل / بع / نم (weak deletes, jussive)
    ap = `${c1}ائ${c3}`;                        // قائل / بائع (weak -> hamza)
    pp = cls==='ajwaf-wawi' ? `م${c1}و${c3}` : `م${c1}ي${c3}`; // مقول / مبيع
    masdar = `${c1}${c2}${c3}`;                 // قول / بيع ; a-bab نوم/خوف same shape
  } else if (cls.startsWith('naqis')) {
    past = cls==='naqis-wawi' ? `${c1}${c2}ا` : (b==='a' ? `${c1}${c2}ي` : `${c1}${c2}ى`); // دعا / خشي / رمى
    imperfect = b==='a' ? `ي${c1}${c2}ى` : `ي${c1}${c2}${c3}`; // يخشى / يدعو / يرمي
    imperative = b==='a' ? `ا${c1}${c2}` : `ا${c1}${c2}`;      // اخش / ادع / ارم (final weak deletes)
    ap = `${c1}ا${c2}`;                         // داع / رام (final weak deletes, tanwin)
    pp = cls==='naqis-wawi' ? `م${c1}${c2}و` : `م${c1}${c2}ي`; // مدعو / مرمي
    masdar = cls==='naqis-yai' && b!=='a' ? `${c1}${c2}ي` : null; // رمي ; دعوة/خشية lexical, not equation
  } else if (cls.startsWith('mithal')) {
    past = `${c1}${c2}${c3}`;                   // وجد / وضع / يئس shape
    imperfect = cls==='mithal-yai' ? `ي${c1}${c2}${c3}` : `ي${c2}${c3}`; // ييأس / يجد يضع (C1 deletes)
    imperative = cls==='mithal-yai' ? `ا${c1}${c2}${c3}` : `${c2}${c3}`; // جد / ضع / قف / صل
    ap = `${c1}ا${c2}${c3}`;                    // واجد
    pp = `م${c1}${c2}و${c3}`;                   // موجود
    masdar = null;                              // وجود/وضع lexical classes vary
  } else {
    past = `${c1}${c2}${c3}`; imperfect = `ي${c1}${c2}${c3}`; imperative = `ا${c1}${c2}${c3}`;
    ap = `${c1}ا${c2}${c3}`; pp = `م${c1}${c2}و${c3}`;
  }
  return { root, cls, past, imperfect, imperative, activeParticiple: ap, passiveParticiple: pp, masdar };
}
export interface WeakAnalysis { root:string; cls:WeakClass; form:'imperfect'|'past'|'imperative'|'participle'|'form-viii'; }
const PERSON = new Set(['ي','ت','أ','ن']);
/** Inverse equations. Returns every licensed root; caller attests. */
export function analyzeWeakSurface(word: string): WeakAnalysis[] {
  const w = word.replace(/[\u064b-\u0652\u0640]/g,'').replace(/^ال/,'');
  const out: WeakAnalysis[] = [];
  const add = (root:string, form:WeakAnalysis['form']) => { if(!out.some(o=>o.root===root&&o.form===form)) out.push({root, cls:classifyRoot(root), form}); };
  // Form VIII assimilation: ينتشر ن-ش-ر (C1 retained + infix ت), يتصل و-ص-ل / يتخذ أ-خ-ذ (C1 assimilated into ت),
  // يضطرب ض-ر-ب, يصطبر ص-ب-ر, يزدهر ز-ه-ر, يدّعي د-ع-و (infix assimilated into C1).
  if (PERSON.has(w[0])) {
    const s = w.slice(1).replace(/(ون|ين|ان|ن)$/,'');
    if (s.length===4 && s[1]==='ت') add(`${s[0]}-${s[2]}-${s[3]}`,'form-viii');
    if (s.length===4 && s[1]==='ط' && 'صضطظ'.includes(s[0])) add(`${s[0]}-${s[2]}-${s[3]}`,'form-viii');
    if (s.length===4 && s[1]==='د' && 'زدذ'.includes(s[0])) add(`${s[0]}-${s[2]}-${s[3]}`,'form-viii');
    if (s.length===3 && s[0]==='ت') { add(`و-${s[1]}-${s[2]}`,'form-viii'); add(`أ-${s[1]}-${s[2]}`,'form-viii'); }
    if (s.length===3 && 'دذز'.includes(s[0]) && (s[2]==='و'||s[2]==='ي'||s[2]==='ى')) add(`${s[0]}-${s[1]}-${s[2]==='ى'?'ي':s[2]}`,'form-viii');
    // imperfect ajwaf: يقول يبيع ينام
    if (s.length===3 && (s[1]==='و'||s[1]==='ي')) add(`${s[0]}-${s[1]}-${s[2]}`,'imperfect');
    if (s.length===3 && s[1]==='ا') { add(`${s[0]}-و-${s[2]}`,'imperfect'); add(`${s[0]}-ي-${s[2]}`,'imperfect'); }
    // imperfect naqis: يدعو يرمي يخشى
    if (s.length===3 && (s[2]==='و'||s[2]==='ي')) add(`${s[0]}-${s[1]}-${s[2]}`,'imperfect');
    if (s.length===3 && s[2]==='ى') { add(`${s[0]}-${s[1]}-ي`,'imperfect'); add(`${s[0]}-${s[1]}-و`,'imperfect'); }
    // imperfect mithal: يجد يضع يصل يقف (2-letter stem, C1 deleted)
    if (s.length===2) add(`و-${s[0]}-${s[1]}`,'imperfect');
  }
  // past ajwaf قال باع ; past naqis دعا رمى خشي
  if (w.length===3 && w[1]==='ا') { add(`${w[0]}-و-${w[2]}`,'past'); add(`${w[0]}-ي-${w[2]}`,'past'); }
  if (w.length===3 && w[2]==='ا') add(`${w[0]}-${w[1]}-و`,'past');
  if (w.length===3 && w[2]==='ى') { add(`${w[0]}-${w[1]}-ي`,'past'); add(`${w[0]}-${w[1]}-و`,'past'); }
  if (w.length===3 && w[2]==='ي' && !PERSON.has(w[0])) add(`${w[0]}-${w[1]}-ي`,'past');
  // imperative: قل بع (ajwaf, ambiguous) / قف ضع صل جد (mithal) — same CC shape, both licensed
  if (w.length===2) { add(`${w[0]}-و-${w[1]}`,'imperative'); add(`${w[0]}-ي-${w[1]}`,'imperative'); add(`و-${w[0]}-${w[1]}`,'imperative'); }
  // participles: قائل بائع (ajwaf AP), داع رام (naqis AP, CC shape), مقول مبيع مدعو مرمي (PP)
  if (w.length===4 && w[1]==='ا' && w[2]==='ئ') { add(`${w[0]}-و-${w[3]}`,'participle'); add(`${w[0]}-ي-${w[3]}`,'participle'); }
  if (w.length===4 && w[0]==='م' && (w[2]==='و'||w[2]==='ي')) add(`${w[1]}-${w[2]}-${w[3]}`,'participle');
  if (w.length===4 && w[0]==='م' && (w[3]==='و'||w[3]==='ي')) add(`${w[1]}-${w[2]}-${w[3]}`,'participle');
  return out;
}
