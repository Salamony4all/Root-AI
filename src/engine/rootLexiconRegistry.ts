/**
 * ============================================================================
 * UNIFIED ROOT-INDEXED LEXICON REGISTRY (SINGLE CANONICAL ENTITY SPINE)
 * ============================================================================
 *
 * Consolidates the previously scattered entity catalogs (`BILINGUAL_ENTITIES` in
 * `uxBridge.ts`, `EXPANDED_BILINGUAL_ENTITIES` & `BILINGUAL_DICTIONARY_ENTRIES` in
 * `dictionary.ts`, `WEB_SOT_LEXICON_CATALOG` in `webSot.ts`, `DEFAULT_LEXICON` in
 * `lexicon.ts`, plus runtime-grounded Web SOT & dialogue concepts) into ONE single
 * Arabic-root-indexed algebraic registry.
 *
 * Pure Arabic morphological algebra:
 *  - Every `(root, pattern)` entity is synthesized dynamically via `synthesizeWord`
 *    (zero hardcoded surface overrides like `if (root === 'ط-ل-ب') ...`).
 *  - Every entity is indexed by its authentic Classical Arabic triliteral root,
 *    normalized Arabic stem, and English alias in O(1) lookup tables.
 *  - Runtime discoveries (Web SOT, user assertions) register dynamically via
 *    `registerRuntimeRootLexiconEntry(...)` so every subsystem immediately sees them.
 */

import {
  BILINGUAL_DICTIONARY_ENTRIES,
  EXPANDED_BILINGUAL_ENTITIES,
  EXTENDED_PROPER_AND_COMMON_NOUNS,
} from './dictionary';
import { DEFAULT_LEXICON, Gender, stripDiacritics } from './lexicon';
import { deriveTriliteralRootFromArabicSurface } from './seedGenerator';
import { synthesizeWord } from './unzipper';
import { BILINGUAL_ENTITIES, BilingualEntityEntry } from './uxBridge';
import { WEB_SOT_LEXICON_CATALOG } from './webSot';

export type RootLexiconSource =
  | 'UX_BRIDGE'
  | 'DICTIONARY_ENTITY'
  | 'DICTIONARY_RICH'
  | 'WEB_SOT_CATALOG'
  | 'CORE_LEXICON'
  | 'RUNTIME_GROUNDED';

export interface UnifiedRootLexiconEntry {
  id: string;
  root: string;
  arabicSurface: string;
  arabicBareStem: string;
  arabicDefinite: string;
  englishCanonical: string;
  englishAliases: string[];
  gender: Gender;
  isProperOrLocation: boolean;
  pattern?: string;
  source: RootLexiconSource;
  bilingualEntity?: BilingualEntityEntry;
}

export interface RegisterRuntimeRootLexiconInput {
  arabicSurface: string;
  englishCanonical: string;
  englishAliases?: string[];
  root?: string;
  gender?: Gender;
  isProperOrLocation?: boolean;
}

function normalizeArabicKey(raw: string): string {
  return stripDiacritics(raw)
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/^ال/, '')
    .trim();
}

function normalizeArabicLooseExact(raw: string): string {
  return stripDiacritics(raw)
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .trim();
}

function normalizeEnglishKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEnglishArticle(raw: string): string {
  return normalizeEnglishKey(raw).replace(/^(?:the|a|an)\s+/i, '').trim();
}

function synthesizeArabicFromRootAndPattern(
  root: string,
  pattern: string,
  gloss: string
): string | undefined {
  const rootEntry = DEFAULT_LEXICON.roots.find((r) => r.root === root) ?? {
    root,
    core_meaning: gloss,
  };
  const patternEntry = DEFAULT_LEXICON.patterns.find((p) => p.pattern === pattern);
  if (!patternEntry) return undefined;
  try {
    return synthesizeWord(rootEntry, patternEntry).word.normalize('NFC');
  } catch {
    return undefined;
  }
}

class RootLexiconRegistryStore {
  private initialized = false;
  private entries: UnifiedRootLexiconEntry[] = [];
  private bilingualEntities: BilingualEntityEntry[] = [];
  private byRoot = new Map<string, UnifiedRootLexiconEntry[]>();
  private byArabicStem = new Map<string, UnifiedRootLexiconEntry>();
  private byEnglishAlias = new Map<string, UnifiedRootLexiconEntry>();
  private byBilingualEnglish = new Map<string, BilingualEntityEntry>();
  private byBilingualArabic = new Map<string, BilingualEntityEntry>();
  private seenIds = new Set<string>();

  private ensureInitialized(): void {
    if (this.initialized) return;
    this.initialized = true;

    // 1. Core + Extended Bilingual Entities (synthesizing any (root, pattern) forms algebraically!)
    const allBilingual: Array<{ entry: BilingualEntityEntry; source: RootLexiconSource }> = [
      ...BILINGUAL_ENTITIES.map((entry) => ({ entry, source: 'UX_BRIDGE' as const })),
      ...EXPANDED_BILINGUAL_ENTITIES.map((entry) => ({
        entry,
        source: 'DICTIONARY_ENTITY' as const,
      })),
    ];

    for (const { entry, source } of allBilingual) {
      let surfaceAr = entry.properSurface;
      if (!surfaceAr && entry.root && entry.pattern) {
        surfaceAr = synthesizeArabicFromRootAndPattern(
          entry.root,
          entry.pattern,
          entry.egressLabel
        );
      }
      if (!surfaceAr) continue;

      const bareNoDiac = stripDiacritics(surfaceAr).trim();
      const bareStem = normalizeArabicKey(bareNoDiac);
      const isProper =
        !entry.isCommon &&
        !entry.egressIndefinite &&
        !entry.egressLabel.toLowerCase().startsWith('the ') &&
        !entry.egressLabel.toLowerCase().startsWith('a ') &&
        !entry.egressLabel.toLowerCase().startsWith('an ');
      const arabicDefinite = isProper
        ? bareNoDiac
        : bareNoDiac.startsWith('ال')
          ? bareNoDiac
          : `ال${bareNoDiac}`;
      const root =
        entry.root ??
        deriveTriliteralRootFromArabicSurface(bareNoDiac, DEFAULT_LEXICON).root;

      const enrichedBilingual: BilingualEntityEntry = {
        ...entry,
        properSurface: entry.properSurface ?? surfaceAr,
      };
      this.bilingualEntities.push(enrichedBilingual);

      this.indexEntry({
        id: `ent:${entry.id}`,
        root,
        arabicSurface: surfaceAr,
        arabicBareStem: bareStem,
        arabicDefinite,
        englishCanonical: entry.egressLabel,
        englishAliases: entry.englishAliases,
        gender: entry.gender,
        isProperOrLocation: isProper,
        pattern: entry.pattern,
        source,
        bilingualEntity: enrichedBilingual,
      });
    }

    // 2. Web SOT Geographic & Historical Catalog (single unified index!)
    for (const item of WEB_SOT_LEXICON_CATALOG) {
      const surfaceAr = item.entry.surface;
      const bareNoDiac = stripDiacritics(surfaceAr).trim();
      const bareStem = normalizeArabicKey(bareNoDiac);
      const isProper = item.entry.category === 'proper' || item.entry.category === 'location';
      const arabicDefinite = isProper
        ? bareNoDiac
        : bareNoDiac.startsWith('ال')
          ? bareNoDiac
          : `ال${bareNoDiac}`;
      const root =
        item.entry.root ??
        deriveTriliteralRootFromArabicSurface(bareNoDiac, DEFAULT_LEXICON).root;

      const synthesizedBilingual: BilingualEntityEntry = {
        id: `websot:${bareStem}`,
        englishAliases: item.aliases,
        properSurface: surfaceAr,
        definite: !isProper,
        gender: item.entry.gender,
        egressLabel: item.englishCanonical,
        isCommon: item.entry.category === 'common',
      };

      this.indexEntry({
        id: `websot:${bareStem}:${normalizeEnglishKey(item.englishCanonical)}`,
        root,
        arabicSurface: surfaceAr,
        arabicBareStem: bareStem,
        arabicDefinite,
        englishCanonical: item.englishCanonical,
        englishAliases: item.aliases,
        gender: item.entry.gender,
        isProperOrLocation: isProper,
        source: 'WEB_SOT_CATALOG',
        bilingualEntity: synthesizedBilingual,
      });
    }

    // 3. Rich Bilingual Dictionary Entries (root-anchored nouns/concepts)
    for (const dict of BILINGUAL_DICTIONARY_ENTRIES) {
      if (dict.pos !== 'N') continue;
      const bareNoDiac = stripDiacritics(dict.arabicSurface)
        .replace(/[\u064B-\u0650]/g, '')
        .trim();
      const bareStem = normalizeArabicKey(bareNoDiac);
      const primaryEn = dict.englishGlosses[0];
      if (!bareStem || !primaryEn) continue;
      const gender: Gender = bareNoDiac.endsWith('ة') ? 'F' : 'M';
      const arabicDefinite = bareNoDiac.startsWith('ال') ? bareNoDiac : `ال${bareNoDiac}`;

      this.indexEntry({
        id: `dict:${dict.root}:${bareStem}`,
        root: dict.root,
        arabicSurface: dict.arabicSurface,
        arabicBareStem: bareStem,
        arabicDefinite,
        englishCanonical: primaryEn,
        englishAliases: [primaryEn],
        gender,
        isProperOrLocation: false,
        source: 'DICTIONARY_RICH',
      });
    }

    // 4. Core & Extended Proper/Common Lexicon Nouns
    for (const noun of [...DEFAULT_LEXICON.proper_nouns, ...EXTENDED_PROPER_AND_COMMON_NOUNS]) {
      const bareNoDiac = stripDiacritics(noun.surface).trim();
      const bareStem = normalizeArabicKey(bareNoDiac);
      const primaryEn = (noun.gloss ?? '').split(/[/,(]/)[0]?.trim();
      if (!bareStem || !primaryEn) continue;
      const isProper = noun.category === 'proper' || noun.category === 'location';
      const arabicDefinite = isProper
        ? bareNoDiac
        : bareNoDiac.startsWith('ال')
          ? bareNoDiac
          : `ال${bareNoDiac}`;
      const root =
        noun.root ??
        deriveTriliteralRootFromArabicSurface(bareNoDiac, DEFAULT_LEXICON).root;

      this.indexEntry({
        id: `lex:${bareStem}:${normalizeEnglishKey(primaryEn)}`,
        root,
        arabicSurface: noun.surface,
        arabicBareStem: bareStem,
        arabicDefinite,
        englishCanonical: primaryEn,
        englishAliases: [primaryEn.toLowerCase()],
        gender: noun.gender,
        isProperOrLocation: isProper,
        source: 'CORE_LEXICON',
      });
    }
  }

  private indexEntry(entry: UnifiedRootLexiconEntry): void {
    if (this.seenIds.has(entry.id)) return;
    this.seenIds.add(entry.id);
    this.entries.push(entry);

    if (entry.root) {
      const bucket = this.byRoot.get(entry.root) ?? [];
      bucket.push(entry);
      this.byRoot.set(entry.root, bucket);
    }

    if (entry.arabicBareStem && !this.byArabicStem.has(entry.arabicBareStem)) {
      this.byArabicStem.set(entry.arabicBareStem, entry);
    }
    const looseExact = normalizeArabicLooseExact(entry.arabicSurface);
    if (looseExact && !this.byArabicStem.has(looseExact)) {
      this.byArabicStem.set(looseExact, entry);
    }

    for (const alias of entry.englishAliases) {
      const exact = normalizeEnglishKey(alias);
      const bare = stripEnglishArticle(alias);
      if (exact && !this.byEnglishAlias.has(exact)) {
        this.byEnglishAlias.set(exact, entry);
      }
      if (bare && !this.byEnglishAlias.has(bare)) {
        this.byEnglishAlias.set(bare, entry);
      }
      if (entry.bilingualEntity && entry.source !== 'RUNTIME_GROUNDED') {
        if (exact && !this.byBilingualEnglish.has(exact)) {
          this.byBilingualEnglish.set(exact, entry.bilingualEntity);
        }
        if (bare && !this.byBilingualEnglish.has(bare)) {
          this.byBilingualEnglish.set(bare, entry.bilingualEntity);
        }
      }
    }

    if (entry.bilingualEntity) {
      if (entry.arabicBareStem && !this.byBilingualArabic.has(entry.arabicBareStem)) {
        this.byBilingualArabic.set(entry.arabicBareStem, entry.bilingualEntity);
      }
      if (looseExact && !this.byBilingualArabic.has(looseExact)) {
        this.byBilingualArabic.set(looseExact, entry.bilingualEntity);
      }
    }
  }

  getAllEntries(): readonly UnifiedRootLexiconEntry[] {
    this.ensureInitialized();
    return this.entries;
  }

  getAllBilingualEntities(): readonly BilingualEntityEntry[] {
    this.ensureInitialized();
    return this.bilingualEntities;
  }

  lookupByRoot(root: string): readonly UnifiedRootLexiconEntry[] {
    this.ensureInitialized();
    return this.byRoot.get(root.trim()) ?? [];
  }

  lookupByEnglish(phrase: string, includeRuntime = true): UnifiedRootLexiconEntry | null {
    this.ensureInitialized();
    const exact = normalizeEnglishKey(phrase);
    const bare = stripEnglishArticle(phrase);
    const hit = this.byEnglishAlias.get(exact) ?? this.byEnglishAlias.get(bare) ?? null;
    if (hit && !includeRuntime && hit.source === 'RUNTIME_GROUNDED') return null;
    return hit;
  }

  lookupByArabic(arabicSurface: string): UnifiedRootLexiconEntry | null {
    this.ensureInitialized();
    const exact = normalizeArabicLooseExact(arabicSurface);
    const stem = normalizeArabicKey(arabicSurface);
    return this.byArabicStem.get(exact) ?? this.byArabicStem.get(stem) ?? null;
  }

  lookupBilingualByEnglish(phrase: string): BilingualEntityEntry | null {
    this.ensureInitialized();
    const exact = normalizeEnglishKey(phrase);
    const bare = stripEnglishArticle(phrase);
    return this.byBilingualEnglish.get(exact) ?? this.byBilingualEnglish.get(bare) ?? null;
  }

  lookupBilingualByArabic(arabicSurface: string): BilingualEntityEntry | null {
    this.ensureInitialized();
    const exact = normalizeArabicLooseExact(arabicSurface);
    const stem = normalizeArabicKey(arabicSurface);
    return this.byBilingualArabic.get(exact) ?? this.byBilingualArabic.get(stem) ?? null;
  }

  registerRuntimeEntry(input: RegisterRuntimeRootLexiconInput): UnifiedRootLexiconEntry {
    this.ensureInitialized();
    const bareNoDiac = stripDiacritics(input.arabicSurface).trim();
    const bareStem = normalizeArabicKey(bareNoDiac);
    const enBare = stripEnglishArticle(input.englishCanonical);
    const root =
      input.root ||
      deriveTriliteralRootFromArabicSurface(
        /[\u0600-\u06FF]/.test(bareNoDiac) ? bareNoDiac : enBare,
        DEFAULT_LEXICON
      ).root;
    const gender: Gender = input.gender ?? (bareNoDiac.endsWith('ة') ? 'F' : 'M');
    const isProper = Boolean(input.isProperOrLocation);
    const arabicDefinite =
      !/[\u0600-\u06FF]/.test(bareNoDiac) || isProper || bareNoDiac.startsWith('ال')
        ? bareNoDiac
        : `ال${bareNoDiac}`;
    const aliases = Array.from(
      new Set([
        input.englishCanonical.toLowerCase().trim(),
        enBare,
        ...(input.englishAliases ?? []).map((a) => a.toLowerCase().trim()),
      ].filter(Boolean))
    );
    const bilingualEntity: BilingualEntityEntry = {
      id: `runtime:${bareStem || enBare}`,
      englishAliases: aliases,
      properSurface: input.arabicSurface,
      definite: !isProper,
      gender,
      egressLabel: input.englishCanonical,
      isCommon: !isProper,
    };

    const entry: UnifiedRootLexiconEntry = {
      id: `runtime:${root}:${bareStem || enBare}:${enBare}`,
      root,
      arabicSurface: input.arabicSurface,
      arabicBareStem: bareStem,
      arabicDefinite,
      englishCanonical: input.englishCanonical,
      englishAliases: aliases,
      gender,
      isProperOrLocation: isProper,
      source: 'RUNTIME_GROUNDED',
      bilingualEntity,
    };
    this.indexEntry(entry);
    return entry;
  }

  getStats(): {
    totalEntries: number;
    uniqueRoots: number;
    englishAliasCount: number;
    arabicStemCount: number;
  } {
    this.ensureInitialized();
    return {
      totalEntries: this.entries.length,
      uniqueRoots: this.byRoot.size,
      englishAliasCount: this.byEnglishAlias.size,
      arabicStemCount: this.byArabicStem.size,
    };
  }
}

const SINGLETON_REGISTRY = new RootLexiconRegistryStore();

export function getAllUnifiedRootEntries(): readonly UnifiedRootLexiconEntry[] {
  return SINGLETON_REGISTRY.getAllEntries();
}

export function getAllUnifiedBilingualEntities(): readonly BilingualEntityEntry[] {
  return SINGLETON_REGISTRY.getAllBilingualEntities();
}

export function lookupUnifiedEntriesByRoot(root: string): readonly UnifiedRootLexiconEntry[] {
  return SINGLETON_REGISTRY.lookupByRoot(root);
}

export function lookupUnifiedRootEntryByEnglish(
  phrase: string,
  includeRuntime = true
): UnifiedRootLexiconEntry | null {
  return SINGLETON_REGISTRY.lookupByEnglish(phrase, includeRuntime);
}

export function lookupUnifiedRootEntryByArabic(
  arabicSurface: string
): UnifiedRootLexiconEntry | null {
  return SINGLETON_REGISTRY.lookupByArabic(arabicSurface);
}

export function lookupUnifiedBilingualEntityByEnglish(
  phrase: string
): BilingualEntityEntry | null {
  return SINGLETON_REGISTRY.lookupBilingualByEnglish(phrase);
}

export function lookupUnifiedBilingualEntityByArabic(
  arabicSurface: string
): BilingualEntityEntry | null {
  return SINGLETON_REGISTRY.lookupBilingualByArabic(arabicSurface);
}

export function registerRuntimeRootLexiconEntry(
  input: RegisterRuntimeRootLexiconInput
): UnifiedRootLexiconEntry {
  return SINGLETON_REGISTRY.registerRuntimeEntry(input);
}

export function getRootLexiconRegistryStats(): {
  totalEntries: number;
  uniqueRoots: number;
  englishAliasCount: number;
  arabicStemCount: number;
} {
  return SINGLETON_REGISTRY.getStats();
}
