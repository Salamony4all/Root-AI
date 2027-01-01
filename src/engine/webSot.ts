import { VerifiedFact, WebSotProvenance } from './factStore';
import { LexiconCorpus, ProperNounEntry } from './lexicon';
import {
  canonicalStringify,
  PipelineRunResult,
  ProofCache,
  runVerificationPipeline,
  sha256Hex,
} from './proof';
import { stripDiacritics } from './unzipper';
import { compileEnglishToArabicIR } from './uxBridge';
import { mizanApiFetch } from './apiSession';

export interface WebSotDocument {
  ok: true;
  lang: 'en' | 'ar';
  sourceHost: string;
  sourceUrl: string;
  apiUrl: string;
  title: string;
  crossLangTitle?: string;
  description: string;
  extract: string;
  sectionTitle?: string;
  aspectMatched?: string;
  extraSources?: ReadonlyArray<{ title: string; url: string; host: string; snippet?: string }>;
  rawText?: string;
  httpStatus: number;
  fetchedAt: string;
  sourceSha256: string;
}

export interface WebSotFetchError {
  ok: false;
  error: string;
  sourceHost?: string;
  sourceUrl?: string;
  httpStatus?: number;
}

export type WebSotFetchResponse = WebSotDocument | WebSotFetchError;

export interface WebSotCandidateClaim {
  id: string;
  relation: 'IN' | 'IS_A';
  englishStatement: string;
  arabicIR: string;
  evidenceSentence: string;
  status: 'VERIFIED' | 'COMMITTED' | 'DUPLICATE' | 'CONFLICT_HALT' | 'HALTED';
  factId?: string;
  arabicProofHash?: string;
  detail: string;
}

export interface WebSotIngestionResult {
  document: WebSotDocument;
  claims: WebSotCandidateClaim[];
  committedFactIds: string[];
  registeredLexiconEntries: ProperNounEntry[];
  mergedCorpus: LexiconCorpus;
  overallStatus: 'GROUNDED' | 'CONFLICT_HALT' | 'NO_CLAIMS' | 'HALTED';
  proofHash: string;
  durationMs: number;
}

export interface WebSotPreset {
  id: string;
  label: string;
  topic: string;
  lang: 'en' | 'ar';
  hint: string;
}

export const WEB_SOT_PRESETS: ReadonlyArray<WebSotPreset> = [
  { id: 'sot-muscat', label: 'Muscat', topic: 'Muscat', lang: 'en', hint: 'EN Wikipedia → مَسْقَطُ فِي عُمَانَ' },
  { id: 'sot-cairo', label: 'Cairo', topic: 'Cairo', lang: 'en', hint: 'EN Wikipedia → القَاهِرَةُ فِي مِصْرَ' },
  { id: 'sot-socrates', label: 'Socrates', topic: 'Socrates', lang: 'en', hint: 'EN Wikipedia → سُقْرَاطُ فَيْلَسُوفٌ' },
  { id: 'sot-baghdad', label: 'Baghdad', topic: 'Baghdad', lang: 'en', hint: 'EN Wikipedia → بَغْدَادُ فِي العِرَاقِ' },
  { id: 'sot-oman', label: 'Oman', topic: 'Oman', lang: 'en', hint: 'EN Wikipedia → عُمَانُ فِي آسِيَا' },
  { id: 'sot-muscat-ar', label: 'مسقط (AR)', topic: 'مسقط', lang: 'ar', hint: 'AR Wikipedia → مَسْقَطُ فِي عُمَانَ' },
];

/**
 * Deterministic Classical Arabic morphological entries for open-world Web SOT entities.
 * When live web text references these entities, Mīzān merges only the required entries
 * into the active LexiconCorpus so verifier.ts validates every clause with genuine
 * Nominative/Genitive/Diptote/Common rules.
 */
export const WEB_SOT_LEXICON_CATALOG: ReadonlyArray<{
  aliases: string[];
  arabicAliases: string[];
  englishCanonical: string;
  entry: ProperNounEntry;
}> = [
  {
    aliases: ['muscat'],
    arabicAliases: ['مسقط'],
    englishCanonical: 'Muscat',
    entry: {
      surface: 'مَسْقَط',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Muscat (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['oman'],
    arabicAliases: ['عمان', 'سلطنة عمان'],
    englishCanonical: 'Oman',
    entry: {
      surface: 'عُمَان',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Oman (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['cairo'],
    arabicAliases: ['القاهرة', 'قاهرة'],
    englishCanonical: 'Cairo',
    entry: {
      surface: 'قَاهِرَة',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Cairo (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['egypt'],
    arabicAliases: ['مصر'],
    englishCanonical: 'Egypt',
    entry: {
      surface: 'مِصْر',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Egypt (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['riyadh'],
    arabicAliases: ['الرياض', 'رياض'],
    englishCanonical: 'Riyadh',
    entry: {
      surface: 'رِيَاض',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Riyadh (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['saudi arabia'],
    arabicAliases: ['السعودية', 'سعودية'],
    englishCanonical: 'Saudi Arabia',
    entry: {
      surface: 'سُعُودِيَّة',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Saudi Arabia (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['baghdad'],
    arabicAliases: ['بغداد'],
    englishCanonical: 'Baghdad',
    entry: {
      surface: 'بَغْدَاد',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Baghdad (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['iraq'],
    arabicAliases: ['العراق', 'عراق'],
    englishCanonical: 'Iraq',
    entry: {
      surface: 'عِرَاق',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Iraq (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['damascus'],
    arabicAliases: ['دمشق'],
    englishCanonical: 'Damascus',
    entry: {
      surface: 'دِمَشْق',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Damascus (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['syria'],
    arabicAliases: ['سوريا', 'سورية'],
    englishCanonical: 'Syria',
    entry: {
      surface: 'سُورِيَا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Syria (Web SOT Location)',
      category: 'location',
    },
  },
  {
    aliases: ['london'],
    arabicAliases: ['لندن'],
    englishCanonical: 'London',
    entry: {
      surface: 'لَنْدَن',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'London (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['united kingdom', 'britain', 'england', 'uk'],
    arabicAliases: ['بريطانيا', 'المملكة المتحدة'],
    englishCanonical: 'United Kingdom',
    entry: {
      surface: 'بِرِيطَانِيَا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'United Kingdom (Web SOT Location)',
      category: 'location',
    },
  },
  {
    aliases: ['paris'],
    arabicAliases: ['باريس'],
    englishCanonical: 'Paris',
    entry: {
      surface: 'بَارِيس',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Paris (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['france'],
    arabicAliases: ['فرنسا'],
    englishCanonical: 'France',
    entry: {
      surface: 'فَرَنْسَا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'France (Web SOT Location)',
      category: 'location',
    },
  },
  {
    aliases: ['tokyo'],
    arabicAliases: ['طوكيو'],
    englishCanonical: 'Tokyo',
    entry: {
      surface: 'طُوكْيُو',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Tokyo (Web SOT Location)',
      category: 'location',
    },
  },
  {
    aliases: ['japan'],
    arabicAliases: ['اليابان', 'يابان'],
    englishCanonical: 'Japan',
    entry: {
      surface: 'يَابَان',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Japan (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['dubai'],
    arabicAliases: ['دبي'],
    englishCanonical: 'Dubai',
    entry: {
      surface: 'دُبَي',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Dubai (Diptote Location)',
      diptote: true,
      category: 'location',
    },
  },
  {
    aliases: ['united arab emirates', 'uae'],
    arabicAliases: ['الامارات', 'امارات'],
    englishCanonical: 'United Arab Emirates',
    entry: {
      surface: 'إِمَارَات',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'UAE (Web SOT Location)',
      category: 'common',
    },
  },
  {
    aliases: ['asia', 'western asia', 'west asia', 'arabian peninsula'],
    arabicAliases: ['اسيا', 'آسيا'],
    englishCanonical: 'Asia',
    entry: {
      surface: 'آسِيَا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Asia (Web SOT Continent)',
      category: 'location',
    },
  },
  {
    aliases: ['africa', 'north africa', 'northeastern africa'],
    arabicAliases: ['افريقيا', 'إفريقيا'],
    englishCanonical: 'Africa',
    entry: {
      surface: 'إِفْرِيقْيَا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Africa (Web SOT Continent)',
      category: 'location',
    },
  },
  {
    aliases: ['europe', 'western europe', 'northwestern europe'],
    arabicAliases: ['اوروبا', 'أوروبا'],
    englishCanonical: 'Europe',
    entry: {
      surface: 'أُورُوبَّا',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Europe (Web SOT Continent)',
      category: 'location',
    },
  },
  {
    aliases: ['socrates'],
    arabicAliases: ['سقراط'],
    englishCanonical: 'Socrates',
    entry: {
      surface: 'سُقْرَاط',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Socrates (Diptote Proper)',
      diptote: true,
      category: 'proper',
    },
  },
  {
    aliases: ['aristotle'],
    arabicAliases: ['ارسطو', 'أرسطو'],
    englishCanonical: 'Aristotle',
    entry: {
      surface: 'أَرِسْطُو',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Aristotle (Web SOT Proper)',
      category: 'proper',
    },
  },
  {
    aliases: ['plato'],
    arabicAliases: ['افلاطون', 'أفلاطون'],
    englishCanonical: 'Plato',
    entry: {
      surface: 'أَفْلَاطُون',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Plato (Diptote Proper)',
      diptote: true,
      category: 'proper',
    },
  },
  {
    aliases: ['philosopher', 'a philosopher', 'the philosopher'],
    arabicAliases: ['فيلسوف', 'الفيلسوف'],
    englishCanonical: 'a philosopher',
    entry: {
      surface: 'فَيْلَسُوف',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Philosopher (Common Noun)',
      category: 'common',
    },
  },
];

function normalizeArabicLoose(s: string): string {
  return stripDiacritics(s).replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').trim();
}

function findCatalogEntryByEnglish(text: string) {
  const lower = text.toLowerCase().trim();
  return WEB_SOT_LEXICON_CATALOG.find((item) =>
    item.aliases.some((alias) => lower === alias || lower.includes(alias))
  );
}

function findCatalogEntryByArabic(text: string) {
  const norm = normalizeArabicLoose(text);
  return WEB_SOT_LEXICON_CATALOG.find((item) =>
    item.arabicAliases.some((alias) => {
      const aNorm = normalizeArabicLoose(alias);
      return norm === aNorm || norm.includes(aNorm);
    })
  );
}

/**
 * Merges required Web SOT ProperNounEntry items into a copy of the active LexiconCorpus
 * without duplicating existing stems.
 */
export function mergeWebSotLexiconEntries(
  corpus: LexiconCorpus,
  neededEntries: ProperNounEntry[]
): { mergedCorpus: LexiconCorpus; added: ProperNounEntry[] } {
  const existingKeys = new Set(
    corpus.proper_nouns.map((p) => stripDiacritics(p.surface).replace(/^ال/, ''))
  );
  const added: ProperNounEntry[] = [];
  for (const entry of neededEntries) {
    const key = stripDiacritics(entry.surface).replace(/^ال/, '');
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      added.push(entry);
    }
  }
  if (added.length === 0) {
    return { mergedCorpus: corpus, added: [] };
  }
  return {
    mergedCorpus: {
      ...corpus,
      proper_nouns: [...corpus.proper_nouns, ...added],
    },
    added,
  };
}

export interface ExtractedRawClaim {
  relation: 'IN' | 'IS_A';
  englishStatement: string;
  evidenceSentence: string;
  neededLexiconEntries: ProperNounEntry[];
}

/**
 * Pure deterministic, ZERO-LLM claim extractor from live Web SOT text (Wikipedia EN/AR,
 * Wikidata, or REST Countries). Matches structured geographic containment (IN) and
 * taxonomic classification (IS-A) patterns grounded directly in the fetched text.
 */
export function extractDeterministicClaimsFromWebDoc(
  doc: WebSotDocument
): ExtractedRawClaim[] {
  const claims: ExtractedRawClaim[] = [];
  const seenStatements = new Set<string>();

  const pushClaim = (claim: ExtractedRawClaim) => {
    const key = claim.englishStatement.toLowerCase();
    if (!seenStatements.has(key)) {
      seenStatements.add(key);
      claims.push(claim);
    }
  };

  const fullText = `${doc.title}. ${doc.description ? `${doc.description}. ` : ''}${doc.extract}`;
  const sentences = fullText
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Identify primary subject from document title
  const subjectCat =
    doc.lang === 'ar'
      ? findCatalogEntryByArabic(doc.title) ?? findCatalogEntryByEnglish(doc.title)
      : findCatalogEntryByEnglish(doc.title) ?? findCatalogEntryByArabic(doc.title);

  if (!subjectCat) {
    return claims;
  }

  const subjectEn = subjectCat.englishCanonical;

  for (const sent of sentences) {
    const lower = sent.toLowerCase();
    const arNorm = normalizeArabicLoose(sent);

    // 1. Geographic Containment (IN): "capital of <Country>", "city in <Country>", "country in <Continent>", "عاصمة <Country>"
    if (
      /\b(capital|city|governorate|metropolis|municipality|emirate|country|nation|sultanate|kingdom|republic|located|situated)\b/i.test(
        lower
      ) ||
      arNorm.includes('عاصمه') ||
      arNorm.includes('مدينه') ||
      arNorm.includes('دوله') ||
      arNorm.includes('تقع في')
    ) {
      for (const candidateLoc of WEB_SOT_LEXICON_CATALOG) {
        if (candidateLoc.englishCanonical === subjectEn) continue;
        if (candidateLoc.entry.category !== 'location' && candidateLoc.entry.surface !== 'سُعُودِيَّة' && candidateLoc.entry.surface !== 'عِرَاق' && candidateLoc.entry.surface !== 'يَابَان' && candidateLoc.entry.surface !== 'إِمَارَات') {
          continue;
        }
        const matchedEn = candidateLoc.aliases.some((alias) =>
          new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
        );
        const matchedAr = candidateLoc.arabicAliases.some((alias) =>
          arNorm.includes(normalizeArabicLoose(alias))
        );

        if (matchedEn || matchedAr) {
          pushClaim({
            relation: 'IN',
            englishStatement: `${subjectEn} is in ${candidateLoc.englishCanonical}`,
            evidenceSentence: sent,
            neededLexiconEntries: [subjectCat.entry, candidateLoc.entry],
          });
        }
      }
    }

    // 2. Taxonomic Classification (IS_A): Philosopher / Scholar / Writer
    if (/\bphilosopher\b/i.test(lower) || arNorm.includes('فيلسوف')) {
      const philEntry = WEB_SOT_LEXICON_CATALOG.find((c) => c.englishCanonical === 'a philosopher')!;
      pushClaim({
        relation: 'IS_A',
        englishStatement: `${subjectEn} is a philosopher`,
        evidenceSentence: sent,
        neededLexiconEntries: [subjectCat.entry, philEntry.entry],
      });
      pushClaim({
        relation: 'IS_A',
        englishStatement: `The philosopher is a human`,
        evidenceSentence: `Taxonomic grounding from "${doc.title}" (${doc.sourceHost})`,
        neededLexiconEntries: [philEntry.entry],
      });
    }

    if (/\b(scholar|polymath|mathematician|scientist)\b/i.test(lower) || arNorm.includes('عالم')) {
      pushClaim({
        relation: 'IS_A',
        englishStatement: `${subjectEn} is a scholar`,
        evidenceSentence: sent,
        neededLexiconEntries: [subjectCat.entry],
      });
    }

    if (/\b(author|writer)\b/i.test(lower) || arNorm.includes('كاتب')) {
      pushClaim({
        relation: 'IS_A',
        englishStatement: `${subjectEn} is a writer`,
        evidenceSentence: sent,
        neededLexiconEntries: [subjectCat.entry],
      });
    }
  }

  return claims.slice(0, 4);
}

export interface OpenWorldExtractedKnowledge {
  titleEn: string;
  titleAr: string;
  isACategories: Array<{ en: string; ar: string; root: string }>;
  properties: string[];
  keyTerms: string[];
  firstSentence: string;
  neededLexiconEntries: ProperNounEntry[];
}

const UNIVERSAL_CATEGORY_AR: ReadonlyArray<{
  enPattern: RegExp;
  enLabel: string;
  arSurface: string;
  root: string;
}> = [
  { enPattern: /\b(?:adult\s+)?(?:male|female)\s+human\b|\bhuman\s+being\b|\bperson\b/i, enLabel: 'human', arSurface: 'إِنْسَان', root: 'أ-ن-س' },
  { enPattern: /\bspecies\b|\bprimate\b|\bmammal\b|\bvertebrate\b|\bliving\s+(?:organism|thing|being)\b|\borganism\b|\bcell\b|\bplant\b|\banimal\b/i, enLabel: 'organism', arSurface: 'كَائِن', root: 'ك-و-ن' },
  { enPattern: /\bchemical\s+element\b/i, enLabel: 'chemical element', arSurface: 'عُنْصُر', root: 'ع-ن-ص' },
  { enPattern: /\b(?:transition\s+)?metal\b|\bmetallic\b|\balloy\b/i, enLabel: 'metal', arSurface: 'مَعْدِن', root: 'ع-د-ن' },
  { enPattern: /\bmineral\b/i, enLabel: 'mineral', arSurface: 'مَعْدِن', root: 'ع-د-ن' },
  { enPattern: /\b(?:chemical\s+)?compound\b|\bmolecule\b/i, enLabel: 'compound', arSurface: 'مُرَكَّب', root: 'ر-ك-ب' },
  { enPattern: /\bnatural\s+(?:movement|phenomenon)\b|\bmovement\s+of\s+air\b|\bflow\s+of\s+(?:gas|gases|air)\b|\bphenomenon\b|\bweather\b|\batmospheric\b/i, enLabel: 'phenomenon', arSurface: 'ظَاهِرَة', root: 'ظ-ه-ر' },
  { enPattern: /\bemotion\b|\bfeeling\b|\baffection\b|\bsentiment\b|\bmental\s+state\b/i, enLabel: 'emotion', arSurface: 'شُعُور', root: 'ش-ع-ر' },
  { enPattern: /\b(?:structured\s+|physical\s+|communication\s+)?system\b|\bnetwork\b/i, enLabel: 'system', arSurface: 'نِظَام', root: 'ن-ظ-م' },
  { enPattern: /\b(?:mechanical\s+)?device\b|\bmachine\b|\bapparatus\b|\binstrument\b|\btool\b/i, enLabel: 'device', arSurface: 'آلَة', root: 'أ-و-ل' },
  { enPattern: /\bbiological\s+process(?:es)?\b|\bprocess(?:es)?\b|\breaction\b|\bbreaking\s+(?:down|a\s+complex)\b|\bprocedure\b|\bexamination\b/i, enLabel: 'process', arSurface: 'عَمَلِيَّة', root: 'ع-م-ل' },
  { enPattern: /\balgorithm\b|\bmethod\b|\bmethodology\b|\btechnique\b/i, enLabel: 'method', arSurface: 'مَنْهَج', root: 'ن-ه-ج' },
  { enPattern: /\b(?:fundamental\s+)?force\b|\bfundamental\s+interaction\b/i, enLabel: 'force', arSurface: 'قُوَّة', root: 'ق-و-ي' },
  { enPattern: /\benergy\b/i, enLabel: 'energy', arSurface: 'طَاقَة', root: 'ط-و-ق' },
  { enPattern: /\bliquid\b|\bfluid\b/i, enLabel: 'liquid', arSurface: 'سَائِل', root: 'س-ي-ل' },
  { enPattern: /\bgas\b/i, enLabel: 'gas', arSurface: 'غَاز', root: 'غ-و-ز' },
  { enPattern: /\bmaterial\b|\bsubstance\b|\bmatter\b/i, enLabel: 'material', arSurface: 'مَادَّة', root: 'م-د-د' },
  { enPattern: /\belement\b/i, enLabel: 'element', arSurface: 'عُنْصُر', root: 'ع-ن-ص' },
  { enPattern: /\bplanet\b|\bastronomical\s+body\b/i, enLabel: 'planet', arSurface: 'كَوْكَب', root: 'ك-و-ك' },
  { enPattern: /\bstar\b/i, enLabel: 'star', arSurface: 'نَجْم', root: 'ن-ج-م' },
  { enPattern: /\bcity\b|\bcapital\b/i, enLabel: 'city', arSurface: 'مَدِينَة', root: 'م-د-ن' },
  { enPattern: /\bcountry\b|\bnation\b|\bsovereign\s+state\b/i, enLabel: 'country', arSurface: 'دَوْلَة', root: 'د-و-ل' },
  { enPattern: /\b(?:scientific\s+|academic\s+)?discipline\b|\bbranch\s+of\s+(?:knowledge|science|philosophy|mathematics)\b|\bscience\b/i, enLabel: 'science', arSurface: 'عِلْم', root: 'ع-ل-م' },
  { enPattern: /(?<!-)\blanguage\b(?!\s+(?:form|forms|version|versions|name|names|edition|term|word)\b)/i, enLabel: 'language', arSurface: 'لُغَة', root: 'ل-غ-و' },
  { enPattern: /\borgan\b|\btissue\b/i, enLabel: 'organ', arSurface: 'عُضْو', root: 'ع-ض-و' },
  { enPattern: /\bscientist\b|\bphysicist\b|\bmathematician\b|\bpolymath\b/i, enLabel: 'scholar', arSurface: 'عَالِم', root: 'ع-ل-م' },
  { enPattern: /\bphilosopher\b/i, enLabel: 'philosopher', arSurface: 'فَيْلَسُوف', root: 'ف-ل-س' },
  { enPattern: /\bmedicine\b|\bdrug\b|\bmedication\b|\btreatment\b/i, enLabel: 'medicine', arSurface: 'دَوَاء', root: 'د-و-ي' },
  { enPattern: /\bdisease\b|\bdisorder\b|\billness\b/i, enLabel: 'condition', arSurface: 'مَرَض', root: 'م-ر-ض' },
  { enPattern: /\bprinciple\b|\bconcept\b|\bnotion\b|\bidea\b|\brule\b/i, enLabel: 'concept', arSurface: 'مَفْهُوم', root: 'ف-ه-م' },
  { enPattern: /\bproperty\b|\bquality\b|\battribute\b|\btrait\b|\bvirtue\b/i, enLabel: 'attribute', arSurface: 'صِفَة', root: 'و-ص-ف' },
];

function extractDefinitionalHeadClause(firstSentence: string): string {
  // Strip parenthetical enumerations first (e.g. "(الصلب، السائل، الغاز، البلازما)" or "(solid, liquid, gas)")
  // so list examples are never mistaken for the subject's IS_A genus!
  const noParens = firstSentence.replace(/\s*[(\uFF08][^)\uFF09]*[)\uFF09]/g, ' ').replace(/\s+/g, ' ').trim();

  // Capture the immediate ontological predicate after English or Arabic copula,
  // stopping BEFORE relative/prepositional/contrastive/participial tails.
  const copulaMatch = noParens.match(
    /(?:\b(?:is|are|was|were|refers?\s+to|denotes?)\s+(?:a|an|the)?\s*|(?:هو|هي|يُعَدّ|يعد|تُعَدّ|تعد)\s+)([^.;:]+)$/i
  );
  const rawPred = (copulaMatch?.[1] ?? noParens).trim();
  const head = rawPred
    .split(
      /,|،|\s+(?:relative\s+to|enabling|characterized\s+by|characterised\s+by|consisting\s+of|composed\s+of|unlike|as\s+opposed\s+to|distinct\s+from|compared\s+(?:to|with)|between|whereas|that\s+|which\s+|who\s+|where\s+|when\s+|found\s+on|found\s+in|occurring\s+on|used\s+to|used\s+for|using\s+|including\s+|such\s+as|على\s+عكس|خلاف[اًا]\s+ل|بينما|مقارنة\s+ب|ويتميز|وتتميز)\b/i
    )[0]
    ?.trim();
  return head && head.length >= 3 ? head : rawPred.slice(0, 90);
}

/** Mutually exclusive physical states/classes that must NEVER be asserted as IS_A of each other */
const MUTUALLY_EXCLUSIVE_CONCEPT_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['solid', 'liquid', 'fluid', 'gas', 'plasma', 'صلب', 'سائل', 'مائع', 'غاز', 'بلازما']),
];

function isMutuallyExclusiveCategory(
  titleEn: string,
  titleAr: string,
  cat: { enLabel: string; arSurface: string }
): boolean {
  const normEnTitle = titleEn.toLowerCase().trim().replace(/s$/, '');
  const normEnCat = cat.enLabel.toLowerCase().trim().replace(/s$/, '');
  const normArTitle = normalizeArabicLoose(titleAr).replace(/^ال/, '');
  const normArCat = normalizeArabicLoose(cat.arSurface).replace(/^ال/, '');
  for (const group of MUTUALLY_EXCLUSIVE_CONCEPT_GROUPS) {
    const titleInGroup = (normEnTitle && group.has(normEnTitle)) || (normArTitle && group.has(normArTitle));
    const catInGroup = (normEnCat && group.has(normEnCat)) || (normArCat && group.has(normArCat));
    if (titleInGroup && catInGroup) {
      return true;
    }
  }
  return false;
}

function containsArabicWholeWord(segment: string, bareArabicWord: string): boolean {
  if (!bareArabicWord) return false;
  const normSeg = normalizeArabicLoose(segment);
  const normTarget = normalizeArabicLoose(bareArabicWord);
  const tokens = normSeg
    .replace(/[^\u0600-\u06FF\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return tokens.some((tok) => {
    const stripped = tok.replace(/^[وفبلك](?=ال)/, '').replace(/^ال/, '');
    return tok === normTarget || stripped === normTarget;
  });
}

function isTautologicalCategory(
  titleEn: string,
  titleAr: string,
  cat: { enLabel: string; arSurface: string }
): boolean {
  const normEnTitle = titleEn.toLowerCase().trim().replace(/s$/, '');
  const normEnCat = cat.enLabel.toLowerCase().trim().replace(/s$/, '');
  if (normEnTitle && normEnTitle === normEnCat) return true;

  const normArTitle = normalizeArabicLoose(titleAr).replace(/^ال/, '');
  const normArCat = normalizeArabicLoose(cat.arSurface).replace(/^ال/, '');
  if (normArTitle && normArTitle === normArCat) return true;
  return false;
}

/**
 * Open-world deterministic knowledge extractor for ANY concept fetched from Web SOT
 * (e.g. "Iron", "Wind", "Human", "Language", "Analysis", "الحديد"). Maps English/Arabic
 * definitional copula predicates into structured IS_A categories (strictly excluding
 * tail-clause false positives, mutually-exclusive states, and tautologies), quantitative/symbolic properties, and
 * vocalized Arabic Core ProperNounEntry definitions so verifier.ts can verify and commit them.
 */
export function extractOpenWorldClaimsFromWebDoc(
  doc: WebSotDocument
): OpenWorldExtractedKnowledge {
  const titleEn = doc.lang === 'ar' ? (doc.crossLangTitle ?? doc.title) : doc.title;
  const rawTitleAr = doc.lang === 'ar' ? doc.title : (doc.crossLangTitle ?? '');
  const cleanTitleAr = rawTitleAr.replace(/\s*\([^)]*\)\s*/g, '').trim();

  const fullText = `${doc.description ? `${doc.description}. ` : ''}${doc.extract}`;
  const sentences = doc.extract
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const firstSentence = sentences[0] ?? doc.description ?? doc.title;
  const definitionalHead = extractDefinitionalHeadClause(firstSentence);

  const isACategories: Array<{ en: string; ar: string; root: string }> = [];
  const seenCat = new Set<string>();

  const scanTextForCategories = (segment: string, maxTotal: number) => {
    if (!segment.trim()) return;
    for (const cat of UNIVERSAL_CATEGORY_AR) {
      if (isACategories.length >= maxTotal) break;
      if (isTautologicalCategory(titleEn, cleanTitleAr, cat)) continue;
      if (isMutuallyExclusiveCategory(titleEn, cleanTitleAr, cat)) continue;
      if (cat.enPattern.test(segment) || containsArabicWholeWord(segment, stripDiacritics(cat.arSurface))) {
        if (!seenCat.has(cat.arSurface)) {
          seenCat.add(cat.arSurface);
          isACategories.push({ en: cat.enLabel, ar: cat.arSurface, root: cat.root });
        }
      }
    }
  };

  // Priority 1: Wikipedia short description (cleanest ontological genus, e.g. "Adult male human", "Natural movement of air")
  if (doc.description) {
    scanTextForCategories(extractDefinitionalHeadClause(doc.description), 2);
  }
  // Priority 2: Definitional copula head of Sentence 1 (before subordinate tails like "relative to a planet's surface")
  scanTextForCategories(definitionalHead, 3);
  // Priority 3: Only if neither description nor definitional head matched anything, scan parenthetical-stripped first sentence
  if (isACategories.length === 0) {
    const cleanedFirst = firstSentence.replace(/\s*[(\uFF08][^)\uFF09]*[)\uFF09]/g, ' ');
    scanTextForCategories(cleanedFirst, 2);
  }

  // Extract explicit English "X is a/an <phrase>" taxonomic predicate if still empty
  if (isACategories.length === 0) {
    const isAMatch = firstSentence.match(
      /\b(?:is|are)\s+(?:a|an)\s+([a-z][a-z\s-]{2,32}?)(?=[.,;:]|\s+(?:that|which|with|in|of|and|for|to)\b)/i
    );
    if (isAMatch && isAMatch[1]) {
      isACategories.push({
        en: isAMatch[1].trim(),
        ar: 'مَفْهُوم',
        root: 'ف-ه-م',
      });
    }
  }

  // Extract structured properties (chemical symbol, atomic number, numeric measurements, dates)
  const properties: string[] = [];
  const symbolMatch = fullText.match(/\bsymbol\s+([A-Z][a-z]?)\b/);
  if (symbolMatch) properties.push(`symbol: ${symbolMatch[1]}`);
  const atomicMatch = fullText.match(/\batomic number\s+(\d+)\b/i);
  if (atomicMatch) properties.push(`atomic number: ${atomicMatch[1]}`);
  const massMatch = fullText.match(/\b(?:atomic mass|mass|density|melting point|boiling point)\s+(?:of\s+)?([\d.,]+\s*[°a-zA-Z/³]+(?:\s*[°a-zA-Z]+)?)/i);
  if (massMatch) properties.push(massMatch[0].trim());
  const pctMatch = fullText.match(/\b(\d+(?:\.\d+)?%)\s+(?:of\s+)?([a-z\s]{3,25})/i);
  if (pctMatch) properties.push(`${pctMatch[1]} ${pctMatch[2].trim()}`);

  const keyTerms = Array.from(
    new Set(
      fullText
        .replace(/[^a-zA-Z\u0600-\u06FF\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
        .slice(0, 10)
    )
  );

  const neededLexiconEntries: ProperNounEntry[] = [];
  if (cleanTitleAr && /[\u0600-\u06FF]/.test(cleanTitleAr) && !cleanTitleAr.includes(' ')) {
    const bareCleanAr = stripDiacritics(cleanTitleAr);
    const strippedSurface = bareCleanAr.startsWith('آ')
      ? cleanTitleAr
      : cleanTitleAr.replace(/^ال/, '');
    const isImraa = bareCleanAr.replace(/[إأآٱ]/g, 'ا') === 'امراة';
    neededLexiconEntries.push({
      surface: isImraa ? 'مَرْأَة' : strippedSurface,
      gender: cleanTitleAr.endsWith('ة') || isImraa ? 'F' : 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: titleEn,
      category: 'common',
    });
  }
  for (const cat of isACategories) {
    neededLexiconEntries.push({
      surface: cat.ar,
      gender: cat.ar.endsWith('ة') ? 'F' : 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: cat.en,
      root: cat.root,
      category: 'common',
    });
  }

  return {
    titleEn,
    titleAr: cleanTitleAr || titleEn,
    isACategories,
    properties: properties.slice(0, 4),
    keyTerms,
    firstSentence,
    neededLexiconEntries,
  };
}

/**
 * Client-side fetch wrapper calling Mīzān's Express Web SOT lookup proxy (`/api/web-sot/lookup`).
 */
export async function fetchWebSotLookup(
  topic: string,
  lang: 'en' | 'ar' = 'en',
  aspect?: string
): Promise<WebSotFetchResponse> {
  try {
    const params = new URLSearchParams({ q: topic.trim(), lang });
    if (aspect && aspect.trim()) {
      params.set('aspect', aspect.trim());
    }
    const res = await mizanApiFetch(`/api/web-sot/lookup?${params.toString()}`);
    const data = (await res.json()) as WebSotFetchResponse;
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Web SOT proxy.',
    };
  }
}

/**
 * Client-side fetch wrapper calling Mīzān's Express allowlisted URL proxy (`/api/web-sot/fetch`).
 */
export async function fetchWebSotUrl(url: string): Promise<WebSotFetchResponse> {
  try {
    const res = await mizanApiFetch('/api/web-sot/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url.trim() }),
    });
    const data = (await res.json()) as WebSotFetchResponse;
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Web SOT proxy.',
    };
  }
}

/**
 * Full deterministic Web SOT -> Classical Arabic IR -> Verifier -> Fact Store pipeline.
 * Every extracted web claim must pass verifier.ts and the Negation Contradiction Guard
 * before entering Mīzān's Verified Fact Store, carrying both its Arabic SHA-256 proof
 * and the server-computed Web SOT Snapshot SHA-256 provenance.
 */
export async function ingestWebSotDocument(params: {
  document: WebSotDocument;
  corpus: LexiconCorpus;
  proofCache: ProofCache;
  onCorpusUpdated?: (nextCorpus: LexiconCorpus) => void;
  onCommitVerifiedRun: (
    run: PipelineRunResult,
    provenance: WebSotProvenance
  ) => {
    committedFact?: VerifiedFact;
    duplicate?: boolean;
    contradiction?: boolean;
    contradictionReason?: string;
  };
}): Promise<WebSotIngestionResult> {
  const start = performance.now();
  const extracted = extractDeterministicClaimsFromWebDoc(params.document);

  const allNeededEntries = extracted.flatMap((c) => c.neededLexiconEntries);
  const { mergedCorpus, added } = mergeWebSotLexiconEntries(params.corpus, allNeededEntries);
  if (added.length > 0) {
    params.onCorpusUpdated?.(mergedCorpus);
  }

  const provenance: WebSotProvenance = {
    sourceUrl: params.document.sourceUrl,
    sourceHost: params.document.sourceHost,
    title: params.document.title,
    fetchedAt: params.document.fetchedAt,
    sourceSha256: params.document.sourceSha256,
  };

  const claims: WebSotCandidateClaim[] = [];
  const committedFactIds: string[] = [];

  for (let i = 0; i < extracted.length; i++) {
    const raw = extracted[i];
    const compiled = compileEnglishToArabicIR(raw.englishStatement, mergedCorpus);
    if (!compiled.ok) {
      claims.push({
        id: `W${i + 1}`,
        relation: raw.relation,
        englishStatement: raw.englishStatement,
        arabicIR: '',
        evidenceSentence: raw.evidenceSentence,
        status: 'HALTED',
        detail: compiled.error ?? 'Failed to compile web claim into Classical Arabic IR.',
      });
      continue;
    }

    const run = await runVerificationPipeline(
      compiled.arabicIR,
      mergedCorpus,
      params.proofCache
    );

    if (run.verification.status !== 'VERIFIED' || !run.certificate) {
      claims.push({
        id: `W${i + 1}`,
        relation: raw.relation,
        englishStatement: raw.englishStatement,
        arabicIR: compiled.arabicIR,
        evidenceSentence: raw.evidenceSentence,
        status: 'HALTED',
        detail: run.verification.haltReason ?? 'Arabic Core Verifier rejected claim.',
      });
      continue;
    }

    const commitOut = params.onCommitVerifiedRun(run, provenance);
    if (commitOut.contradiction) {
      claims.push({
        id: `W${i + 1}`,
        relation: raw.relation,
        englishStatement: raw.englishStatement,
        arabicIR: compiled.arabicIR,
        evidenceSentence: raw.evidenceSentence,
        status: 'CONFLICT_HALT',
        arabicProofHash: run.certificate.sha256,
        detail:
          commitOut.contradictionReason ??
          'Web SOT claim contradicts a verified fact or negation already in Mīzān.',
      });
      continue;
    }

    if (commitOut.committedFact) {
      committedFactIds.push(commitOut.committedFact.id);
    }

    claims.push({
      id: `W${i + 1}`,
      relation: raw.relation,
      englishStatement: raw.englishStatement,
      arabicIR: compiled.arabicIR,
      evidenceSentence: raw.evidenceSentence,
      status: commitOut.duplicate ? 'DUPLICATE' : 'COMMITTED',
      factId: commitOut.committedFact?.id,
      arabicProofHash: run.certificate.sha256,
      detail: commitOut.duplicate
        ? `Already verified & committed in KB (${commitOut.committedFact?.id ?? 'existing'}) — matches Web SOT.`
        : `Verified through Arabic Core & committed as ${commitOut.committedFact?.id} with Web SOT provenance.`,
    });
  }

  const hasConflict = claims.some((c) => c.status === 'CONFLICT_HALT');
  const hasGood = claims.some((c) => c.status === 'COMMITTED' || c.status === 'DUPLICATE');
  const overallStatus: WebSotIngestionResult['overallStatus'] = hasConflict
    ? 'CONFLICT_HALT'
    : claims.length === 0
      ? 'NO_CLAIMS'
      : hasGood
        ? 'GROUNDED'
        : 'HALTED';

  const proofHash = await sha256Hex(
    canonicalStringify({
      claims: claims.map((c) => ({
        arabicIR: c.arabicIR,
        arabicProofHash: c.arabicProofHash ?? null,
        status: c.status,
      })),
      sourceSha256: params.document.sourceSha256,
      sourceUrl: params.document.sourceUrl,
      tool: 'web_sot',
    })
  );

  const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    document: params.document,
    claims,
    committedFactIds,
    registeredLexiconEntries: added,
    mergedCorpus,
    overallStatus,
    proofHash,
    durationMs,
  };
}
