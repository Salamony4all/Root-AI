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
  if (c.some(x=>'أإآؤئء'.includes(x))) return 'hamzated';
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
  } else if (cls === 'doubled') {
    // idgham: C2=C3 merge under shadda; unvoweled surface مد/يمد
    past = `${c1}${c2}`; imperfect = `ي${c1}${c2}`; imperative = `${c1}${c2}`;
    ap = `${c1}ا${c2}`; pp = `م${c1}${c2}و${c3}`; masdar = `${c1}${c2}`; // مدّ/يمدّ/مادّ/ممدود
  } else if (cls === 'hamzated') {
    // hamza seat by position; imperative hamza deletes in the closed
    // exception class أكل/أخذ/أمر -> كل/خذ/مر, else اقرأ/اسأل shape
    past = `${c1}${c2}${c3}`; imperfect = `ي${c1}${c2}${c3}`;
    imperative = c1 === 'أ' && 'كلخذمر'.includes(c2 + c3) ? `${c2}${c3}` : `ا${c1}${c2}${c3}`.replace('اأ', 'ا');
    ap = `${c1}ا${c2}${c3}`; pp = `م${c1}${c2}و${c3}`; // آكل shape unvoweled اكل, مأكول
    if (c1 === 'أ') { ap = `آ${c2}${c3}`; }
  } else {
    past = `${c1}${c2}${c3}`; imperfect = `ي${c1}${c2}${c3}`; imperative = `ا${c1}${c2}${c3}`;
    ap = `${c1}ا${c2}${c3}`; pp = `م${c1}${c2}و${c3}`;
  }
  return { root, cls, past, imperfect, imperative, activeParticiple: ap, passiveParticiple: pp, masdar };
}
export interface WeakAnalysis { root:string; cls:WeakClass; form:'imperfect'|'past'|'imperative'|'participle'|'form-viii'|'derived'; }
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
    // imperfect doubled: يمد يشد يحب (2-letter stem, C2=C3 idgham) — both licensed
    if (s.length===2) { add(`و-${s[0]}-${s[1]}`,'imperfect'); add(`${s[0]}-${s[1]}-${s[1]}`,'imperfect'); }
    // imperfect hamzated: يأكل يسأل يقرأ يؤمن (hamza seat retained in stem)
    if (s.length===3 && [...s].some(x=>'أإآؤئء'.includes(x))) add(`${s[0]}-${s[1]}-${s[2]}`,'imperfect');
  }
  // past hamzated أكل سأل قرأ ; past doubled مد شد (CC idgham shape)
  if (w.length===3 && [...w].some(x=>'أإآؤئء'.includes(x)) && !PERSON.has(w[0])) add(`${w[0]}-${w[1]}-${w[2]}`,'past');
  if (w.length===2) add(`${w[0]}-${w[1]}-${w[1]}`,'past');
  // doubled participles: مادّ (فاعل idgham) / ممدود (مفعول retained)
  if (w.length===3 && w[1]==='ا') add(`${w[0]}-${w[2]}-${w[2]}`,'participle');
  if (w.length===5 && w[0]==='م' && w[3]==='و' && w[1]!==w[4]) add(`${w[1]}-${w[2]}-${w[4]}`,'participle');
  // hamzated imperative exception class: كل خذ مر (hamza deleted)
  if (w==='كل') add('أ-ك-ل','imperative');
  if (w==='خذ') add('أ-خ-ذ','imperative');
  if (w==='مر') add('أ-م-ر','imperative');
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
  for (const d of analyzeDerivedWeakSurface(w)) add(d.root,'derived');
  return out;
}

/**
 * Derived-form weak paradigms (Forms II-X): same i'lal laws, form
 * prefix/suffix algebra. Ajwaf IV/X/VII/VIII: weak -> alif in past
 * (أقام/استقال/انقاد/اقتاد), -> ya in imperfect (يقيم/يستقيل), masdar
 * compensates deleted weak with ة (إقامة/استقالة). Naqis IV/X:
 * أعطى/يعطي/إعطاء, استدعى/يستدعي. Mithal IV/X: أوقف/يوقف, استوقف
 * (C1 retained under hamza prefix, unlike Form I يجد). II/V/VI/III
 * retain the weak letter (قوّم/تعاون/قاوم). Ambiguity و/ي returned.
 */
export interface DerivedWeakParadigm { root:string; cls:WeakClass; form:number; past:string; imperfect:string; masdar:string|null; activeParticiple:string|null; }
export function generateDerivedWeakParadigm(root:string, form:number): DerivedWeakParadigm|null {
  const [c1,c2,c3]=root.replace(/-/g,'').split(''); const cls=classifyRoot(root);
  if(!c3||form<2||form>10) return null;
  let past='',imperfect='',masdar:string|null=null,ap:string|null=null;
  if(cls.startsWith('ajwaf')){
    if(form===2){past=`${c1}${c2}ّ${c3}`;imperfect=`ي${c1}${c2}ّ${c3}`;masdar=`ت${c1}${c2}ي${c3}`;}
    else if(form===3){past=`${c1}ا${c2}${c3}`;imperfect=`ي${c1}ا${c2}${c3}`;masdar=`م${c1}ا${c2}${c3}ة`;}
    else if(form===4){past=`أ${c1}ا${c3}`;imperfect=`ي${c1}ي${c3}`;masdar=`إ${c1}ا${c3}ة`;ap=`م${c1}ي${c3}`;}
    else if(form===5){past=`ت${c1}${c2}ّ${c3}`;imperfect=`يت${c1}${c2}ّ${c3}`;}
    else if(form===6){past=`ت${c1}ا${c2}${c3}`;imperfect=`يت${c1}ا${c2}${c3}`;}
    else if(form===7){past=`ان${c1}ا${c3}`;imperfect=`ين${c1}ا${c3}`;masdar=`ان${c1}ي${c3}ا${c3}`.replace(/(.)\1$/,'$1');masdar=`ان${c1}يا${c3}`;}
    else if(form===8){past=`ا${c1}تا${c3}`;imperfect=`ي${c1}تا${c3}`;masdar=`ا${c1}تيا${c3}`;}
    else if(form===10){past=`است${c1}ا${c3}`;imperfect=`يست${c1}ي${c3}`;masdar=`است${c1}ا${c3}ة`;ap=`مست${c1}ي${c3}`;}
    else return null;
  } else if(cls.startsWith('naqis')||cls.startsWith('lafif')){
    const fin=c3;
    if(form===2){past=`${c1}${c2}ّى`;imperfect=`ي${c1}${c2}ّي`;masdar=`ت${c1}${c2}ية`;}
    else if(form===3){past=`${c1}ا${c2}ى`;imperfect=`ي${c1}ا${c2}ي`;masdar=`م${c1}ا${c2}اة`;}
    else if(form===4){past=`أ${c1}${c2}ى`;imperfect=`ي${c1}${c2}ي`;masdar=`إ${c1}${c2}اء`;ap=`م${c1}${c2}ي`;}
    else if(form===5){past=`ت${c1}${c2}ّى`;imperfect=`يت${c1}${c2}ّى`;}
    else if(form===6){past=`ت${c1}ا${c2}ى`;imperfect=`يت${c1}ا${c2}ى`;}
    else if(form===7){past=`ان${c1}${c2}ى`;imperfect=`ين${c1}${c2}ي`;masdar=`ان${c1}${c2}اء`;}
    else if(form===8){past=`ا${c1}ت${c2}ى`;imperfect=`ي${c1}ت${c2}ي`;masdar=`ا${c1}ت${c2}اء`;}
    else if(form===10){past=`است${c1}${c2}ى`;imperfect=`يست${c1}${c2}ي`;masdar=`است${c1}${c2}اء`;ap=`مست${c1}${c2}ي`;}
    else return null;
    void fin;
  } else if(cls.startsWith('mithal')){
    if(form===3){past=`${c1}ا${c2}${c3}`;imperfect=`ي${c1}ا${c2}${c3}`;masdar=`م${c1}ا${c2}${c3}ة`;}
    else if(form===4){past=`أ${c1}${c2}${c3}`;imperfect=`ي${c1}${c2}${c3}`;masdar=`إي${c2}ا${c3}`;ap=`م${c1}${c2}${c3}`;}
    else if(form===6){past=`ت${c1}ا${c2}${c3}`;imperfect=`يت${c1}ا${c2}${c3}`;}
    else if(form===8){past=`ات${c2}${c3}`;imperfect=`يت${c2}${c3}`;masdar=`ات${c2}ا${c3}`;}
    else if(form===10){past=`است${c1}${c2}${c3}`;imperfect=`يست${c1}${c2}${c3}`;masdar=`استي${c2}ا${c3}`;}
    else return null;
  } else if(cls==='doubled'){
    // idgham retained in IV/VII/VIII/X: أمدّ/انشدّ/امتدّ/استمدّ
    if(form===2){past=`${c1}${c2}ّ${c3}`;imperfect=`ي${c1}${c2}ّ${c3}`;masdar=`ت${c1}${c2}ي${c3}`;}
    else if(form===4){past=`أ${c1}${c2}`;imperfect=`ي${c1}${c2}`;masdar=`إ${c1}${c2}ا${c3}`;ap=`م${c1}${c2}`;}
    else if(form===5){past=`ت${c1}${c2}ّ${c3}`;imperfect=`يت${c1}${c2}ّ${c3}`;}
    else if(form===7){past=`ان${c1}${c2}`;imperfect=`ين${c1}${c2}`;masdar=`ان${c1}${c2}ا${c3}`;}
    else if(form===8){past=`ا${c1}ت${c2}`;imperfect=`ي${c1}ت${c2}`;masdar=`ا${c1}ت${c2}ا${c3}`;}
    else if(form===10){past=`است${c1}${c2}`;imperfect=`يست${c1}${c2}`;masdar=`است${c1}${c2}ا${c3}`;ap=`مست${c1}${c2}`;}
    else return null;
  } else if(cls==='hamzated'){
    // IV hamza+hamza -> madda آمن/يؤمن/إيمان; VIII/X hamza retained اتخذ shape is assimilation, استأذن retained
    if(form===2){past=`${c1}${c2}ّ${c3}`;imperfect=`ي${c1}${c2}ّ${c3}`;masdar=`ت${c1}${c2}ي${c3}`;}
    else if(form===4&&c1==='أ'){past=`آ${c2}${c3}`;imperfect=`يؤ${c2}${c3}`;masdar=`إي${c2}ا${c3}`;ap=`مؤ${c2}${c3}`;}
    else if(form===4){past=`أ${c1}${c2}${c3}`;imperfect=`ي${c1}${c2}${c3}`;masdar=`إ${c1}${c2}ا${c3}`;}
    else if(form===8&&c1==='أ'){past=`ات${c2}${c3}`;imperfect=`يت${c2}${c3}`;masdar=`ات${c2}ا${c3}`;}
    else if(form===10){past=`است${c1}${c2}${c3}`;imperfect=`يست${c1}${c2}${c3}`;masdar=`است${c1}${c2}ا${c3}`;}
    else return null;
  } else return null;
  return {root,cls,form,past,imperfect,masdar,activeParticiple:ap};
}
/** Inverse derived equations. Every licensed root, و/ي ambiguity kept. */
export function analyzeDerivedWeakSurface(word:string): WeakAnalysis[] {
  const w=word.replace(/[\u064b-\u0652\u0640]/g,'').replace(/^ال/,'');
  const out:WeakAnalysis[]=[];
  const add=(root:string)=>{if(!out.some(o=>o.root===root))out.push({root,cls:classifyRoot(root),form:'derived'});};
  const both=(c1:string,c3:string)=>{add(`${c1}-و-${c3}`);add(`${c1}-ي-${c3}`);};
  let m:RegExpMatchArray|null;
  // ajwaf X/VII/VIII/IV past: استقال انقاد اقتاد أقام ; imperfect يستقيل ينقاد يقتاد يقيم
  if(m=w.match(/^است(.)ا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^[يتنأ]ست(.)ي(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^ان(.)ا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^[يتنأ]ن(.)ا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^ا(.)تا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^[يتنأ](.)تا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^أ(.)ا(.)$/)) both(m[1],m[2]);
  if((m=w.match(/^[يتنأ](.)ي(.)$/))&&!/^[يتنأ]ست/.test(w)) both(m[1],m[2]);
  // ajwaf masdars/participles: إقامة استقالة اختيار انقياد مقيم مستقيل مقاومة تقويم
  if(m=w.match(/^إ(.)ا(.)ة$/)) both(m[1],m[2]);
  if(m=w.match(/^است(.)ا(.)ة$/)) both(m[1],m[2]);
  if(m=w.match(/^ا(.)تيا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^ان(.)يا(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^م(.)ي(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^مست(.)ي(.)$/)) both(m[1],m[2]);
  if(m=w.match(/^م(.)ا([وي])(.)ة$/)) add(`${m[1]}-${m[2]}-${m[3]}`);
  if(m=w.match(/^ت(.)([وي])ي(.)$/)) add(`${m[1]}-${m[2]}-${m[3]}`);
  // naqis IV/X/VII: أعطى يعطي إعطاء استدعى يستدعي انتهى ينتهي ; II masdar تسمية
  if(m=w.match(/^أ(..)ى$/)) {add(`${m[1][0]}-${m[1][1]}-ي`);add(`${m[1][0]}-${m[1][1]}-و`);}
  if((m=w.match(/^[يتنأ](..)ي$/))&&w.length===4) add(`${m[1][0]}-${m[1][1]}-ي`);
  if(m=w.match(/^إ(..)اء$/)) {add(`${m[1][0]}-${m[1][1]}-ي`);add(`${m[1][0]}-${m[1][1]}-و`);}
  if(m=w.match(/^است(..)ى$/)) {add(`${m[1][0]}-${m[1][1]}-ي`);add(`${m[1][0]}-${m[1][1]}-و`);}
  if(m=w.match(/^[يتنأ]ست(..)ي$/)) add(`${m[1][0]}-${m[1][1]}-ي`);
  if(m=w.match(/^ان(..)ى$/)) {add(`${m[1][0]}-${m[1][1]}-ي`);add(`${m[1][0]}-${m[1][1]}-و`);}
  if((m=w.match(/^[يتنأ]ن(..)ي$/))&&w.length===5) add(`${m[1][0]}-${m[1][1]}-ي`);
  if(m=w.match(/^ت(..)ية$/)) add(`${m[1][0]}-${m[1][1]}-ي`);
  if(m=w.match(/^است(..)اء$/)) {add(`${m[1][0]}-${m[1][1]}-ي`);add(`${m[1][0]}-${m[1][1]}-و`);}
  // mithal IV/X: أوقف يوقف إيقاف استوقف يستوقف (C1 و retained)
  if(m=w.match(/^أو(..)$/)) add(`و-${m[1][0]}-${m[1][1]}`);
  if((m=w.match(/^[يتنأ]و(..)$/))&&w.length===4) add(`و-${m[1][0]}-${m[1][1]}`);
  if(m=w.match(/^إو(.)ا(.)$/)) add(`و-${m[1]}-${m[2]}`);
  if(m=w.match(/^إي(.)ا(.)$/)) add(`و-${m[1]}-${m[2]}`);
  if(m=w.match(/^استي(.)ا(.)$/)) add(`و-${m[1]}-${m[2]}`);
  if(m=w.match(/^استو(..)$/)) add(`و-${m[1][0]}-${m[1][1]}`);
  if(m=w.match(/^[يتنأ]ستو(..)$/)) add(`و-${m[1][0]}-${m[1][1]}`);
  // doubled derived: أمدّ يمدّ إمداد امتدّ يمتدّ استمدّ يستمدّ انشدّ (CC idgham stem)
  if(m=w.match(/^أ(..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][1]}`);
  if(m=w.match(/^إ(.)(.)ا(.)$/)) { if(m[2]===m[3]) add(`${m[1]}-${m[2]}-${m[3]}`); }
  if(m=w.match(/^ا(.)ت(.)$/)) add(`${m[1]}-${m[2]}-${m[2]}`);
  if(m=w.match(/^[يتنأ](.)ت(.)$/)) add(`${m[1]}-${m[2]}-${m[2]}`);
  if(m=w.match(/^است(..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][1]}`);
  if(m=w.match(/^[يتنأ]ست(..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][1]}`);
  if(m=w.match(/^ان(..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][1]}`);
  if(m=w.match(/^است(.)(.)ا(.)$/)) { if(m[2]===m[3]) add(`${m[1]}-${m[2]}-${m[3]}`); }
  // hamzated derived: آمن يؤمن إيمان مؤمن استأذن يستأذن
  if(m=w.match(/^آ(..)$/)) add(`أ-${m[1][0]}-${m[1][1]}`);
  if(m=w.match(/^[يتنأ]ؤ(..)$/)) add(`أ-${m[1][0]}-${m[1][1]}`);
  if(m=w.match(/^مؤ(..)$/)) add(`أ-${m[1][0]}-${m[1][1]}`);
  if(m=w.match(/^إي(.)ا(.)$/)) add(`أ-${m[1]}-${m[2]}`);
  if(m=w.match(/^است([أإآؤئء]..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][2]}`);
  if(m=w.match(/^[يتنأ]ست([أإآؤئء]..)$/)) add(`${m[1][0]}-${m[1][1]}-${m[1][2]}`);
  return out;
}
