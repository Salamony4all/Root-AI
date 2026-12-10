/**
 * Reviewed v7 Causal Entailments, Verb Synonyms & Hyponyms (Zero-fs, Browser + Node Safe)
 *
 * Embedded directly from `public/data/v7/frames.json` (`reviewed_2026_11_06`):
 *   - All 48 hand-reviewed Arabic verb causal & entailment rules (`AGENT<-PATIENT` & `AGENT<-AGENT`)
 *   - All 4 reviewed bidirectional verb synonym rules (`ذهب ↔ سافر`, `رجع ↔ عاد`)
 *   - All 9 reviewed hyponym chains (`مسجد`, `بيت`, `سوق`, `مدرسة`, `كتاب`, `سيارة`, `حمامة`, `بطريق`, `طائر`)
 *
 * Soundness guarantees:
 *   - Causal & presupposition entailments are strictly ONE-WAY (`A ⇒ B` never implies `B ⇒ A`).
 *   - Negated premises (`لم يفز خالد`) never fire positive entailments.
 */

export type EntailmentRoleMapping = 'AGENT<-PATIENT' | 'AGENT<-AGENT';

export interface V7EntailmentRule {
  id: string;
  sourcePred: string;
  targetPred: string;
  roleMapping: EntailmentRoleMapping;
  provenance: string;
  kind: 'causes' | 'entails';
}

export interface V7PredicateMeta {
  predId: string;
  arPast: string;
  arDisplay: string;
  enPast: string;
  enBase: string;
  /** Whether the verb takes an explicit patient in Arabic/English causal usage */
  transitive: boolean;
  /** Arabic past/present/feminine surface tokens (normalized: no diacritics, hamza->ا) */
  arForms: string[];
  /** English past/present/base surface tokens */
  enForms: string[];
  /** Optional state-antonym side-effect on the target entity */
  stateSideEffect?: {
    dimension: string;
    value: boolean;
  };
}

/**
 * All 48 hand-reviewed causal and entailment rules from `public/data/v7/frames.json`.
 */
export const V7_CAUSAL_ENTAILMENTS: readonly V7EntailmentRule[] = [
  { id: 'v7-ent-00', sourcePred: 'سرر|I', targetPred: 'فرح|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-01817466-v>awn4-01816917-v', kind: 'causes' },
  { id: 'v7-ent-01', sourcePred: 'غمم|I', targetPred: 'حزن|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-01801593-v>awn4-01801358-v', kind: 'causes' },
  { id: 'v7-ent-02', sourcePred: 'غضب|IV', targetPred: 'غضب|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-01789790-v>awn4-01790925-v', kind: 'causes' },
  { id: 'v7-ent-03', sourcePred: 'تعب|IV', targetPred: 'كلل|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00074774-v>awn4-00075867-v', kind: 'causes' },
  { id: 'v7-ent-04', sourcePred: 'برع|I', targetPred: 'مرن|V', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-00599029-v>awn4-00607488-v', kind: 'entails' },
  { id: 'v7-ent-05', sourcePred: 'حذق|I', targetPred: 'مرن|V', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-00599029-v>awn4-00607488-v', kind: 'entails' },
  { id: 'v7-ent-06', sourcePred: 'رغم|IV', targetPred: 'صرف|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-02510211-v>awn4-02372362-v', kind: 'causes' },
  { id: 'v7-ent-07', sourcePred: 'ضرر|VIII', targetPred: 'صرف|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-02512195-v>awn4-02372362-v', kind: 'causes' },
  { id: 'v7-ent-08', sourcePred: 'هرم|IV', targetPred: 'شيخ|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00250565-v>awn4-00248912-v', kind: 'causes' },
  { id: 'v7-ent-09', sourcePred: 'هرم|IV', targetPred: 'هرم|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00250565-v>awn4-00248912-v', kind: 'causes' },
  { id: 'v7-ent-10', sourcePred: 'حرد|I', targetPred: 'سوء|VIII', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02724891-v>awn4-01777267-v', kind: 'entails' },
  { id: 'v7-ent-11', sourcePred: 'حرد|I', targetPred: 'سوأ|VIII', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02724891-v>awn4-01777267-v', kind: 'entails' },
  { id: 'v7-ent-12', sourcePred: 'صرع|VI', targetPred: 'بري|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01092746-v>awn4-01074673-v', kind: 'entails' },
  { id: 'v7-ent-13', sourcePred: 'صرع|VI', targetPred: 'نفس|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01092746-v>awn4-01074673-v', kind: 'entails' },
  { id: 'v7-ent-14', sourcePred: 'قتل|VI', targetPred: 'بري|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01092746-v>awn4-01074673-v', kind: 'entails' },
  { id: 'v7-ent-15', sourcePred: 'قتل|VI', targetPred: 'نفس|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01092746-v>awn4-01074673-v', kind: 'entails' },
  { id: 'v7-ent-16', sourcePred: 'طلق|II', targetPred: 'زوج|V', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02496283-v>awn4-02494483-v', kind: 'entails' },
  { id: 'v7-ent-17', sourcePred: 'فرج|V', targetPred: 'بصر|IV', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02133118-v>awn4-02133754-v', kind: 'entails' },
  { id: 'v7-ent-18', sourcePred: 'وجس|V', targetPred: 'رهب|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01786251-v>awn4-01784021-v', kind: 'entails' },
  { id: 'v7-ent-19', sourcePred: 'ثخن|II', targetPred: 'ثخن|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00432280-v>awn4-00432070-v', kind: 'causes' },
  { id: 'v7-ent-20', sourcePred: 'ثخن|II', targetPred: 'غلظ|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00432280-v>awn4-00432070-v', kind: 'causes' },
  { id: 'v7-ent-21', sourcePred: 'جرع|II', targetPred: 'شرب|I', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-01171869-v>awn4-01172332-v', kind: 'causes' },
  { id: 'v7-ent-22', sourcePred: 'حلم|I', targetPred: 'نوم|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02122725-v>awn4-00014735-v', kind: 'entails' },
  { id: 'v7-ent-23', sourcePred: 'مسد|II', targetPred: 'دلك|II', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01235302-v>awn4-01252288-v', kind: 'entails' },
  { id: 'v7-ent-24', sourcePred: 'لحم|III', targetPred: 'لحم|VI', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-02759517-v>awn4-02759301-v', kind: 'causes' },
  { id: 'v7-ent-25', sourcePred: 'رتق|I', targetPred: 'درز|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01333358-v>awn4-01331921-v', kind: 'entails' },
  { id: 'v7-ent-26', sourcePred: 'رثو|I', targetPred: 'حزن|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01806201-v>awn4-01801358-v', kind: 'entails' },
  { id: 'v7-ent-27', sourcePred: 'سمن|II', targetPred: 'قوت|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01197471-v>awn4-01180862-v', kind: 'entails' },
  { id: 'v7-ent-28', sourcePred: 'عمق|II', targetPred: 'عمق|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00227591-v>awn4-00226992-v', kind: 'causes' },
  { id: 'v7-ent-29', sourcePred: 'شنج|II', targetPred: 'شنج|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00025196-v>awn4-00026146-v', kind: 'causes' },
  { id: 'v7-ent-30', sourcePred: 'شنج|II', targetPred: 'وتر|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00025196-v>awn4-00026146-v', kind: 'causes' },
  { id: 'v7-ent-31', sourcePred: 'طرز|II', targetPred: 'درز|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01671502-v>awn4-01331921-v', kind: 'entails' },
  { id: 'v7-ent-32', sourcePred: 'غبش|II', targetPred: 'شوش|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00313791-v>awn4-00311895-v', kind: 'causes' },
  { id: 'v7-ent-33', sourcePred: 'فوز|I', targetPred: 'حول|III', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02529837-v>awn4-02535833-v', kind: 'entails' },
  { id: 'v7-ent-34', sourcePred: 'فطم|I', targetPred: 'رضع|IV', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01189491-v>awn4-01188961-v', kind: 'entails' },
  { id: 'v7-ent-35', sourcePred: 'ورم|II', targetPred: 'ورم|V', roleMapping: 'AGENT<-PATIENT', provenance: 'awn4:causes:awn4-00258536-v>awn4-00257393-v', kind: 'causes' },
  { id: 'v7-ent-36', sourcePred: 'أكل|I', targetPred: 'لوك|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-37', sourcePred: 'ءكل|I', targetPred: 'لوك|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-38', sourcePred: 'اكل|I', targetPred: 'لوك|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-39', sourcePred: 'أكل|I', targetPred: 'مضغ|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-40', sourcePred: 'ءكل|I', targetPred: 'مضغ|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-41', sourcePred: 'اكل|I', targetPred: 'مضغ|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01170802-v>awn4-01203727-v', kind: 'entails' },
  { id: 'v7-ent-42', sourcePred: 'دخن|I', targetPred: 'زفر|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01200739-v>awn4-00004227-v', kind: 'entails' },
  { id: 'v7-ent-43', sourcePred: 'شهد|III', targetPred: 'نظر|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-02154940-v>awn4-02134989-v', kind: 'entails' },
  { id: 'v7-ent-44', sourcePred: 'رضع|I', targetPred: 'شرب|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01189918-v>awn4-01172332-v', kind: 'entails' },
  { id: 'v7-ent-45', sourcePred: 'عطس|I', targetPred: 'زفر|I', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-00004819-v>awn4-00004227-v', kind: 'entails' },
  { id: 'v7-ent-46', sourcePred: 'فوز|I', targetPred: 'بري|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01102556-v>awn4-01074673-v', kind: 'entails' },
  { id: 'v7-ent-47', sourcePred: 'فوز|I', targetPred: 'نفس|VI', roleMapping: 'AGENT<-AGENT', provenance: 'awn4:entails:awn4-01102556-v>awn4-01074673-v', kind: 'entails' },
];

/**
 * All 4 reviewed bidirectional verb synonym rules from `public/data/v7/frames.json`.
 */
export const V7_VERB_SYNONYMS: readonly { fromPred: string; toPred: string; provenance: string }[] = [
  { fromPred: 'ذهب|I', toPred: 'سفر|III', provenance: 'v7:synonym:ذهب>سفر|III' },
  { fromPred: 'سفر|III', toPred: 'ذهب|I', provenance: 'v7:synonym:سفر>ذهب|I' },
  { fromPred: 'رجع|I', toPred: 'عود|I', provenance: 'v7:synonym:رجع>عود' },
  { fromPred: 'عود|I', toPred: 'رجع|I', provenance: 'v7:synonym:عود>رجع' },
];

/**
 * All 9 reviewed hyponym chains from `public/data/v7/frames.json` (+ English canonical aliases).
 */
export const V7_HYPONYMS: Record<string, readonly string[]> = {
  مسجد: ['مكان', 'مكان عباده', 'بناء', 'place', 'place of worship', 'building'],
  mosque: ['مكان', 'مكان عباده', 'بناء', 'place', 'place of worship', 'building'],
  بيت: ['مكان', 'بناء', 'place', 'building'],
  house: ['مكان', 'بناء', 'place', 'building'],
  سوق: ['مكان', 'place'],
  market: ['مكان', 'place'],
  مدرسه: ['مكان', 'بناء', 'place', 'building'],
  school: ['مكان', 'بناء', 'place', 'building'],
  كتاب: ['شيء', 'thing', 'object'],
  book: ['شيء', 'thing', 'object'],
  سياره: ['مركبه', 'شيء', 'vehicle', 'thing', 'object'],
  car: ['مركبه', 'شيء', 'vehicle', 'thing', 'object'],
  حمامه: ['طائر', 'حيوان', 'bird', 'animal'],
  pigeon: ['طائر', 'حيوان', 'bird', 'animal'],
  بطريق: ['طائر', 'حيوان', 'bird', 'animal'],
  penguin: ['طائر', 'حيوان', 'bird', 'animal'],
  طائر: ['حيوان', 'animal'],
  bird: ['حيوان', 'animal'],
  مركبه: ['شيء', 'thing', 'object'],
  vehicle: ['شيء', 'thing', 'object'],
  بناء: ['مكان', 'place'],
  building: ['مكان', 'place'],
  'مكان عباده': ['مكان', 'place'],
  'place of worship': ['مكان', 'place'],
};

/**
 * Canonical predicate lexicon connecting Arabic/English verb surfaces to v7 predicate IDs.
 */
export const V7_PREDICATE_LEXICON: readonly V7PredicateMeta[] = [
  // Causes: joy / sadness / anger / fatigue
  { predId: 'سرر|I', arPast: 'سرّ', arDisplay: 'سَرَّ', enPast: 'pleased', enBase: 'please', transitive: true, arForms: ['سر', 'يسر', 'سرت', 'تسر', 'اسعد', 'يسعد', 'اسعدت'], enForms: ['pleased', 'please', 'delighted', 'delight'] },
  { predId: 'فرح|I', arPast: 'فرح', arDisplay: 'فَرِحَ', enPast: 'rejoiced', enBase: 'rejoice', transitive: false, arForms: ['فرح', 'يفرح', 'فرحت', 'تفرح', 'سعد', 'يسعد'], enForms: ['rejoiced', 'rejoice', 'gladdened'] },
  { predId: 'غمم|I', arPast: 'غمّ', arDisplay: 'غَمَّ', enPast: 'saddened', enBase: 'sadden', transitive: true, arForms: ['غم', 'يغم', 'غمت', 'احزن', 'يحزن', 'احزنت'], enForms: ['saddened', 'sadden', 'grieved'] },
  { predId: 'حزن|I', arPast: 'حزن', arDisplay: 'حَزِنَ', enPast: 'grieved', enBase: 'grieve', transitive: false, arForms: ['حزن', 'يحزن', 'حزنت', 'تحزن'], enForms: ['grieved', 'grieve', 'mourned', 'mourn'] },
  { predId: 'غضب|IV', arPast: 'أغضب', arDisplay: 'أَغْضَبَ', enPast: 'angered', enBase: 'anger', transitive: true, arForms: ['اغضب', 'يغضب', 'اغضبت', 'تغضب'], enForms: ['angered', 'anger', 'infuriated'] },
  { predId: 'غضب|I', arPast: 'غضب', arDisplay: 'غَضِبَ', enPast: 'became angry', enBase: 'get angry', transitive: false, arForms: ['غضب', 'غضبت'], enForms: ['raged'] },
  { predId: 'تعب|IV', arPast: 'أتعب', arDisplay: 'أَتْعَبَ', enPast: 'tired', enBase: 'tire', transitive: true, arForms: ['اتعب', 'يتعب', 'اتعبت', 'ارهق', 'يرهق'], enForms: ['tired', 'tire', 'exhausted', 'exhaust'] },
  { predId: 'كلل|I', arPast: 'كلّ', arDisplay: 'كَلَّ / تَعِبَ', enPast: 'grew tired', enBase: 'tire', transitive: false, arForms: ['كل', 'يكل', 'كلت', 'تعب', 'تعبت'], enForms: ['fatigued', 'wearied'] },
  // Excellence / training
  { predId: 'برع|I', arPast: 'برع', arDisplay: 'بَرَعَ', enPast: 'excelled', enBase: 'excel', transitive: false, arForms: ['برع', 'يبرع', 'برعت', 'تبرع'], enForms: ['excelled', 'excel'] },
  { predId: 'حذق|I', arPast: 'حذق', arDisplay: 'حَذَقَ', enPast: 'mastered', enBase: 'master', transitive: false, arForms: ['حذق', 'يحذق', 'حذقت'], enForms: ['mastered', 'master'] },
  { predId: 'مرن|V', arPast: 'تمرّن', arDisplay: 'تَمَرَّنَ', enPast: 'practiced', enBase: 'practice', transitive: false, arForms: ['تمرن', 'يتمرن', 'تمرنت', 'تتمرن', 'تدرب', 'يتدرب'], enForms: ['practiced', 'practice', 'trained', 'train'] },
  // Compulsion / action
  { predId: 'رغم|IV', arPast: 'أرغم', arDisplay: 'أَرْغَمَ', enPast: 'forced', enBase: 'force', transitive: true, arForms: ['ارغم', 'يرغم', 'ارغمت'], enForms: ['forced', 'force', 'compelled', 'compel'] },
  { predId: 'ضرر|VIII', arPast: 'اضطرّ', arDisplay: 'اضْطَرَّ', enPast: 'compelled', enBase: 'compel', transitive: true, arForms: ['اضطر', 'يضطر', 'اضطرت'], enForms: ['obliged', 'oblige'] },
  { predId: 'صرف|V', arPast: 'تصرّف', arDisplay: 'تَصَرَّفَ', enPast: 'acted', enBase: 'act', transitive: false, arForms: ['تصرف', 'يتصرف', 'تصرفن', 'تصرفت'], enForms: ['acted', 'act', 'behaved', 'behave'] },
  // Aging
  { predId: 'هرم|IV', arPast: 'أهرم', arDisplay: 'أَهْرَمَ', enPast: 'aged', enBase: 'age', transitive: true, arForms: ['اهرم', 'يهرم', 'اهرمت'], enForms: ['aged'] },
  { predId: 'شيخ|I', arPast: 'شاخ', arDisplay: 'شَاخَ', enPast: 'grew old', enBase: 'grow old', transitive: false, arForms: ['شاخ', 'يشيخ', 'يشخ', 'شاخت', 'تشخ'], enForms: ['grew old'] },
  { predId: 'هرم|I', arPast: 'هرم', arDisplay: 'هَرِمَ', enPast: 'became elderly', enBase: 'become elderly', transitive: false, arForms: ['هرم', 'هرمت'], enForms: ['senesced'] },
  // Resentment
  { predId: 'حرد|I', arPast: 'حرد', arDisplay: 'حَرِدَ', enPast: 'sulked', enBase: 'sulk', transitive: false, arForms: ['حرد', 'يحرد', 'حردت'], enForms: ['sulked', 'sulk'] },
  { predId: 'سوء|VIII', arPast: 'استاء', arDisplay: 'اسْتَاءَ', enPast: 'resented', enBase: 'resent', transitive: false, arForms: ['استاء', 'يستاء', 'يستا', 'استاءت'], enForms: ['resented', 'resent'] },
  { predId: 'سوأ|VIII', arPast: 'استاء', arDisplay: 'اسْتَاءَ', enPast: 'resented', enBase: 'resent', transitive: false, arForms: [], enForms: [] },
  // Winning / wrestling / fighting -> trying / competing / rivaling
  { predId: 'فوز|I', arPast: 'فاز', arDisplay: 'فَازَ', enPast: 'won', enBase: 'win', transitive: false, arForms: ['فاز', 'يفوز', 'يفز', 'فازت', 'تفوز', 'تفز'], enForms: ['won', 'win'] },
  { predId: 'حول|III', arPast: 'حاول', arDisplay: 'حَاوَلَ', enPast: 'tried', enBase: 'try', transitive: false, arForms: ['حاول', 'يحاول', 'حاولت', 'تحاول'], enForms: ['tried', 'try', 'attempted', 'attempt'] },
  { predId: 'صرع|VI', arPast: 'تصارع', arDisplay: 'تَصَارَعَ', enPast: 'wrestled', enBase: 'wrestle', transitive: false, arForms: ['تصارع', 'يتصارع', 'تصارعت'], enForms: ['wrestled', 'wrestle'] },
  { predId: 'قتل|VI', arPast: 'تقاتل', arDisplay: 'تَقَاتَلَ', enPast: 'fought', enBase: 'fight', transitive: false, arForms: ['تقاتل', 'يتقاتل', 'تقاتلت'], enForms: ['fought', 'fight'] },
  { predId: 'بري|VI', arPast: 'تبارى', arDisplay: 'تَبَارَى', enPast: 'competed', enBase: 'compete', transitive: false, arForms: ['تباري', 'تبارى', 'يتبارى', 'يتباري', 'يتبار', 'تبارت'], enForms: ['competed', 'compete'] },
  { predId: 'نفس|VI', arPast: 'تنافس', arDisplay: 'تَنَافَسَ', enPast: 'rivaled', enBase: 'rival', transitive: false, arForms: ['تنافس', 'يتنافس', 'تنافست', 'تتنافس'], enForms: ['rivaled', 'rival', 'contested', 'contest'] },
  // Divorce -> married
  { predId: 'طلق|II', arPast: 'طلّق', arDisplay: 'طَلَّقَ', enPast: 'divorced', enBase: 'divorce', transitive: true, arForms: ['طلق', 'يطلق', 'طلقت'], enForms: ['divorced', 'divorce'] },
  { predId: 'زوج|V', arPast: 'تزوّج', arDisplay: 'تَزَوَّجَ', enPast: 'married', enBase: 'marry', transitive: false, arForms: ['تزوج', 'يتزوج', 'تزوجت'], enForms: ['married', 'marry'] },
  // Watching / seeing / looking
  { predId: 'فرج|V', arPast: 'تفرّج', arDisplay: 'تَفَرَّجَ', enPast: 'watched', enBase: 'watch', transitive: false, arForms: ['تفرج', 'يتفرج', 'تفرجت'], enForms: ['spectated'] },
  { predId: 'بصر|IV', arPast: 'أبصر', arDisplay: 'أَبْصَرَ', enPast: 'saw', enBase: 'see', transitive: false, arForms: ['ابصر', 'يبصر', 'ابصرت'], enForms: ['beheld', 'saw', 'see'] },
  { predId: 'شهد|III', arPast: 'شاهد', arDisplay: 'شَاهَدَ', enPast: 'watched', enBase: 'watch', transitive: true, arForms: ['شاهد', 'يشاهد', 'شاهدت', 'تشاهد'], enForms: ['watched', 'watch', 'witnessed', 'witness'] },
  { predId: 'نظر|I', arPast: 'نظر', arDisplay: 'نَظَرَ', enPast: 'looked', enBase: 'look', transitive: false, arForms: ['نظر', 'ينظر', 'نظرت', 'تنظر'], enForms: ['looked', 'look'] },
  // Fear / lament
  { predId: 'وجس|V', arPast: 'توجّس', arDisplay: 'تَوَجَّسَ', enPast: 'apprehended', enBase: 'apprehend', transitive: false, arForms: ['توجس', 'يتوجس', 'توجست'], enForms: ['dreaded', 'dread'] },
  { predId: 'رهب|I', arPast: 'رهب', arDisplay: 'رَهِبَ', enPast: 'feared', enBase: 'fear', transitive: false, arForms: ['رهب', 'يرهب', 'رهبت', 'خاف', 'يخاف', 'يخف', 'تخف'], enForms: ['feared', 'fear'] },
  { predId: 'رثو|I', arPast: 'رثى', arDisplay: 'رَثَى', enPast: 'lamented', enBase: 'lament', transitive: false, arForms: ['رثي', 'رثى', 'يرثي', 'يرث', 'رثت'], enForms: ['lamented', 'lament'] },
  // Dreaming -> sleeping (cross-links with `awake` state!)
  { predId: 'حلم|I', arPast: 'حلم', arDisplay: 'حَلَمَ', enPast: 'dreamed', enBase: 'dream', transitive: false, arForms: ['حلم', 'يحلم', 'حلمت', 'تحلم'], enForms: ['dreamed', 'dreamt', 'dream'] },
  { predId: 'نوم|I', arPast: 'نام', arDisplay: 'نَامَ', enPast: 'slept', enBase: 'sleep', transitive: false, arForms: ['نام', 'ينام', 'ينم', 'نامت', 'تنام', 'تنم'], enForms: ['slept', 'sleep'], stateSideEffect: { dimension: 'awake', value: false } },
  // Eating / drinking / nursing / weaning -> chewing / drinking / nursing
  { predId: 'أكل|I', arPast: 'أكل', arDisplay: 'أَكَلَ', enPast: 'ate', enBase: 'eat', transitive: true, arForms: ['اكل', 'ياكل', 'اكلت', 'تاكل'], enForms: ['ate', 'eat'] },
  { predId: 'مضغ|I', arPast: 'مضغ', arDisplay: 'مَضَغَ', enPast: 'chewed', enBase: 'chew', transitive: false, arForms: ['مضغ', 'يمضغ', 'مضغت', 'تمضغ'], enForms: ['chewed', 'chew'] },
  { predId: 'لوك|I', arPast: 'لاك', arDisplay: 'لَاكَ', enPast: 'masticated', enBase: 'masticate', transitive: false, arForms: ['لاك', 'يلوك', 'يلك', 'لاكت'], enForms: ['masticated', 'masticate'] },
  { predId: 'جرع|II', arPast: 'جرّع', arDisplay: 'جَرَّعَ', enPast: 'made drink', enBase: 'drench', transitive: true, arForms: ['جرع', 'يجرع', 'جرعت'], enForms: ['drenched', 'drench'] },
  { predId: 'شرب|I', arPast: 'شرب', arDisplay: 'شَرِبَ', enPast: 'drank', enBase: 'drink', transitive: false, arForms: ['شرب', 'يشرب', 'شربت', 'تشرب'], enForms: ['drank', 'drink'] },
  { predId: 'رضع|I', arPast: 'رضع', arDisplay: 'رَضِعَ', enPast: 'suckled', enBase: 'suckle', transitive: false, arForms: ['رضع', 'يرضع', 'رضعت'], enForms: ['suckled', 'suckle'] },
  { predId: 'فطم|I', arPast: 'فطم', arDisplay: 'فَطَمَ', enPast: 'weaned', enBase: 'wean', transitive: true, arForms: ['فطم', 'يفطم', 'فطمت'], enForms: ['weaned', 'wean'] },
  { predId: 'رضع|IV', arPast: 'أرضع', arDisplay: 'أَرْضَعَ', enPast: 'nursed', enBase: 'nurse', transitive: false, arForms: ['ارضع', 'يرضع', 'ارضعت', 'ترضع'], enForms: ['nursed', 'nurse'] },
  // Smoking / sneezing -> exhaling
  { predId: 'دخن|I', arPast: 'دخّن', arDisplay: 'دَخَّنَ', enPast: 'smoked', enBase: 'smoke', transitive: false, arForms: ['دخن', 'يدخن', 'دخنت'], enForms: ['smoked', 'smoke'] },
  { predId: 'عطس|I', arPast: 'عطس', arDisplay: 'عَطَسَ', enPast: 'sneezed', enBase: 'sneeze', transitive: false, arForms: ['عطس', 'يعطس', 'عطست', 'تعطس'], enForms: ['sneezed', 'sneeze'] },
  { predId: 'زفر|I', arPast: 'زفر', arDisplay: 'زَفَرَ', enPast: 'exhaled', enBase: 'exhale', transitive: false, arForms: ['زفر', 'يزفر', 'زفرت', 'تزفر'], enForms: ['exhaled', 'exhale'] },
  // Physical/craft causal & sub-event pairs
  { predId: 'ثخن|II', arPast: 'ثخّن', arDisplay: 'ثَخَّنَ', enPast: 'thickened', enBase: 'thicken', transitive: true, arForms: ['ثخن', 'يثخن', 'ثخنت'], enForms: ['thickened', 'thicken'] },
  { predId: 'ثخن|I', arPast: 'ثخن', arDisplay: 'ثَخُنَ', enPast: 'became thick', enBase: 'thicken', transitive: false, arForms: [], enForms: [] },
  { predId: 'غلظ|I', arPast: 'غلظ', arDisplay: 'غَلُظَ', enPast: 'grew thick', enBase: 'grow thick', transitive: false, arForms: ['غلظ', 'يغلظ', 'غلظت'], enForms: ['coarsened'] },
  { predId: 'مسد|II', arPast: 'مسّد', arDisplay: 'مَسَّدَ', enPast: 'kneaded', enBase: 'knead', transitive: true, arForms: ['مسد', 'يمسد', 'مسدت'], enForms: ['kneaded', 'knead'] },
  { predId: 'دلك|II', arPast: 'دلّك', arDisplay: 'دَلَّكَ', enPast: 'massaged', enBase: 'massage', transitive: false, arForms: ['دلك', 'يدلك', 'دلكت'], enForms: ['massaged', 'massage'] },
  { predId: 'لحم|III', arPast: 'لاحم', arDisplay: 'لَاحَمَ', enPast: 'welded', enBase: 'weld', transitive: true, arForms: ['لاحم', 'يلاحم', 'لاحمت'], enForms: ['welded', 'weld'] },
  { predId: 'لحم|VI', arPast: 'تلاحم', arDisplay: 'تَلَاحَمَ', enPast: 'fused', enBase: 'fuse', transitive: false, arForms: ['تلاحم', 'يتلاحم', 'تلاحمت'], enForms: ['fused', 'fuse'] },
  { predId: 'رتق|I', arPast: 'رتق', arDisplay: 'رَتَقَ', enPast: 'darned', enBase: 'darn', transitive: true, arForms: ['رتق', 'يرتق', 'رتقت'], enForms: ['darned', 'darn'] },
  { predId: 'طرز|II', arPast: 'طرّز', arDisplay: 'طَرَّزَ', enPast: 'embroidered', enBase: 'embroider', transitive: true, arForms: ['طرز', 'يطرز', 'طرزت'], enForms: ['embroidered', 'embroider'] },
  { predId: 'درز|I', arPast: 'درز', arDisplay: 'دَرَزَ', enPast: 'stitched', enBase: 'stitch', transitive: false, arForms: ['درز', 'يدرز', 'درزت'], enForms: ['stitched', 'stitch'] },
  { predId: 'سمن|II', arPast: 'سمّن', arDisplay: 'سَمَّنَ', enPast: 'fattened', enBase: 'fatten', transitive: true, arForms: ['سمن', 'يسمن', 'سمنت'], enForms: ['fattened', 'fatten'] },
  { predId: 'قوت|I', arPast: 'قات', arDisplay: 'قَاتَ', enPast: 'fed', enBase: 'feed', transitive: false, arForms: ['قات', 'يقوت', 'يقت', 'قاتت'], enForms: ['fed', 'feed'] },
  { predId: 'عمق|II', arPast: 'عمّق', arDisplay: 'عَمَّقَ', enPast: 'deepened', enBase: 'deepen', transitive: true, arForms: ['عمق', 'يعمق', 'عمقت'], enForms: ['deepened', 'deepen'] },
  { predId: 'عمق|V', arPast: 'تعمّق', arDisplay: 'تَعَمَّقَ', enPast: 'grew deep', enBase: 'grow deep', transitive: false, arForms: ['تعمق', 'يتعمق', 'تعمقت'], enForms: ['deepened'] },
  { predId: 'شنج|II', arPast: 'شنّج', arDisplay: 'شَنَّجَ', enPast: 'cramped', enBase: 'cramp', transitive: true, arForms: ['شنج', 'يشنج', 'شنجت'], enForms: ['cramped', 'cramp'] },
  { predId: 'شنج|V', arPast: 'تشنّج', arDisplay: 'تَشَنَّجَ', enPast: 'spasmed', enBase: 'spasm', transitive: false, arForms: ['تشنج', 'يتشنج', 'تشنجت'], enForms: ['spasmed', 'spasm'] },
  { predId: 'وتر|V', arPast: 'توتّر', arDisplay: 'تَوَتَّرَ', enPast: 'tensed', enBase: 'tense', transitive: false, arForms: ['توتر', 'يتوتر', 'توترت'], enForms: ['tensed', 'tense'] },
  { predId: 'غبش|II', arPast: 'غبّش', arDisplay: 'غَبَّشَ', enPast: 'blurred', enBase: 'blur', transitive: true, arForms: ['غبش', 'يغبش', 'غبشت'], enForms: ['blurred', 'blur'] },
  { predId: 'شوش|V', arPast: 'تشوّش', arDisplay: 'تَشَوَّشَ', enPast: 'became blurred', enBase: 'blur', transitive: false, arForms: ['تشوش', 'يتشوش', 'تشوشت'], enForms: ['clouded'] },
  { predId: 'ورم|II', arPast: 'ورّم', arDisplay: 'وَرَّمَ', enPast: 'swelled', enBase: 'swell', transitive: true, arForms: ['ورم', 'يورم', 'ورمت'], enForms: ['inflamed'] },
  { predId: 'ورم|V', arPast: 'تورّم', arDisplay: 'تَوَرَّمَ', enPast: 'swelled up', enBase: 'swell', transitive: false, arForms: ['تورم', 'يتورم', 'تورمت'], enForms: ['swelled', 'swell'] },
  // Reviewed verb synonym anchors
  { predId: 'ذهب|I', arPast: 'ذهب', arDisplay: 'ذَهَبَ', enPast: 'went', enBase: 'go', transitive: false, arForms: ['ذهب', 'يذهب', 'ذهبت', 'تذهب'], enForms: ['went', 'go'] },
  { predId: 'سفر|III', arPast: 'سافر', arDisplay: 'سَافَرَ', enPast: 'traveled', enBase: 'travel', transitive: false, arForms: ['سافر', 'يسافر', 'سافرت', 'تسافر'], enForms: ['traveled', 'travelled', 'travel'] },
  { predId: 'رجع|I', arPast: 'رجع', arDisplay: 'رَجَعَ', enPast: 'returned', enBase: 'return', transitive: false, arForms: ['رجع', 'يرجع', 'رجعت', 'ترجع'], enForms: ['returned', 'return'] },
  { predId: 'عود|I', arPast: 'عاد', arDisplay: 'عَادَ', enPast: 'came back', enBase: 'come back', transitive: false, arForms: ['عاد', 'يعود', 'يعد', 'عادت', 'تعود', 'تعد'], enForms: ['came back'] },
];

const AR_FORM_TO_PRED = new Map<string, V7PredicateMeta>();
const EN_FORM_TO_PRED = new Map<string, V7PredicateMeta>();
const PRED_ID_TO_META = new Map<string, V7PredicateMeta>();

for (const meta of V7_PREDICATE_LEXICON) {
  PRED_ID_TO_META.set(meta.predId, meta);
  for (const form of meta.arForms) {
    if (!AR_FORM_TO_PRED.has(form)) AR_FORM_TO_PRED.set(form, meta);
  }
  for (const form of meta.enForms) {
    if (!EN_FORM_TO_PRED.has(form.toLowerCase())) EN_FORM_TO_PRED.set(form.toLowerCase(), meta);
  }
}

export function getPredicateMeta(predId: string): V7PredicateMeta | undefined {
  return PRED_ID_TO_META.get(predId);
}

/**
 * Looks up a v7 predicate ID from a normalized Arabic verb token (diacritics stripped, hamza->ا).
 * Handles disambiguation between Form I (`غضب` = got angry) and Form IV (`اغضب` = angered),
 * and between `تعب` (grew tired) and `اتعب` (tired someone).
 */
export function lookupArabicPredicate(normVerb: string): V7PredicateMeta | null {
  return AR_FORM_TO_PRED.get(normVerb) ?? null;
}

export function lookupEnglishPredicate(word: string): V7PredicateMeta | null {
  return EN_FORM_TO_PRED.get(word.toLowerCase().trim()) ?? null;
}

export interface DerivedEntailment {
  targetEntityKey: string;
  targetEntityDisplay: string;
  targetPredId: string;
  targetMeta?: V7PredicateMeta;
  ruleId: string;
  provenance: string;
  roleMapping: EntailmentRoleMapping | 'SYNONYM';
  chain: string[];
}

/**
 * Computes deterministic, one-way causal/entailment & verb-synonym closure from a positive verb event.
 * Never infers the converse (`B => A`).
 */
export function computeV7Entailments(params: {
  sourcePredId: string;
  agentKey: string;
  agentDisplay: string;
  patientKey?: string;
  patientDisplay?: string;
}): DerivedEntailment[] {
  const results: DerivedEntailment[] = [];
  const visited = new Set<string>([`${params.agentKey}::${params.sourcePredId}`]);
  const queue: Array<{
    entityKey: string;
    entityDisplay: string;
    predId: string;
    chain: string[];
    isInitialEvent: boolean;
  }> = [
    {
      entityKey: params.agentKey,
      entityDisplay: params.agentDisplay,
      predId: params.sourcePredId,
      chain: [],
      isInitialEvent: true,
    },
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;

    // 1. Causal / presupposition entailments (strictly one-way!)
    for (const rule of V7_CAUSAL_ENTAILMENTS) {
      if (rule.sourcePred !== cur.predId) continue;

      let targetKey: string | undefined;
      let targetDisp: string | undefined;
      if (rule.roleMapping === 'AGENT<-PATIENT') {
        if (!cur.isInitialEvent || !params.patientKey || !params.patientDisplay) continue;
        targetKey = params.patientKey;
        targetDisp = params.patientDisplay;
      } else {
        targetKey = cur.entityKey;
        targetDisp = cur.entityDisplay;
      }

      const visitKey = `${targetKey}::${rule.targetPred}`;
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);

      const meta = getPredicateMeta(rule.targetPred);
      const stepDesc = `${rule.sourcePred} ⇒ ${rule.targetPred} [${rule.roleMapping}, ${rule.provenance}]`;
      const nextChain = [...cur.chain, stepDesc];
      results.push({
        targetEntityKey: targetKey,
        targetEntityDisplay: targetDisp,
        targetPredId: rule.targetPred,
        targetMeta: meta,
        ruleId: rule.id,
        provenance: rule.provenance,
        roleMapping: rule.roleMapping,
        chain: nextChain,
      });

      if (nextChain.length < 4) {
        queue.push({
          entityKey: targetKey,
          entityDisplay: targetDisp,
          predId: rule.targetPred,
          chain: nextChain,
          isInitialEvent: false,
        });
      }
    }

    // 2. Reviewed verb synonyms (`ذهب ↔ سفر|III`, `رجع ↔ عود|I`)
    for (const syn of V7_VERB_SYNONYMS) {
      if (syn.fromPred !== cur.predId) continue;
      const visitKey = `${cur.entityKey}::${syn.toPred}`;
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);

      const meta = getPredicateMeta(syn.toPred);
      const stepDesc = `${syn.fromPred} ≡ ${syn.toPred} [${syn.provenance}]`;
      const nextChain = [...cur.chain, stepDesc];
      results.push({
        targetEntityKey: cur.entityKey,
        targetEntityDisplay: cur.entityDisplay,
        targetPredId: syn.toPred,
        targetMeta: meta,
        ruleId: syn.provenance,
        provenance: syn.provenance,
        roleMapping: 'SYNONYM',
        chain: nextChain,
      });
    }
  }

  return results;
}

/**
 * Checks transitive hyponym subsumption (`subKey ⊆ superKey`) using the 9 reviewed v7 hyponym chains.
 */
export function findV7HyponymPath(subKey: string, superKey: string): string[] | null {
  if (subKey === superKey) return [subKey];
  const visited = new Set<string>([subKey]);
  const queue: Array<{ node: string; path: string[] }> = [{ node: subKey, path: [subKey] }];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const parents = V7_HYPONYMS[cur.node] ?? [];
    for (const p of parents) {
      if (p === superKey) {
        return [...cur.path, p];
      }
      if (!visited.has(p)) {
        visited.add(p);
        queue.push({ node: p, path: [...cur.path, p] });
      }
    }
  }
  return null;
}
