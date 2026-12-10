import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { runBenchmarkSuite, voweledPositiveSuite } from './benchmarkSuite';

// Benchmark-only corpus: enriched seed + v6 roots + 10k filtered nouns (the runtime-grade tier).
const benchmarkCorpus = (() => {
  const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const roots = validateAndImportBulkRootPack(
    readFileSync(fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'),
    seed,
  ).corpus!;
  return validateAndImportBulkRootPack(
    readFileSync(fileURLToPath(new URL('../../public/data/v6-nouns-10k.pack.json', import.meta.url)), 'utf8'),
    roots,
  ).corpus!;
})();

const run = () => runBenchmarkSuite(benchmarkCorpus);

test('labeled benchmark: all expected outcomes match (no forced HALT/tie)', () => {
  const results = run();
  const failed = results.filter((r) => !r.ok);
  assert.equal(
    failed.length,
    0,
    `mismatches:\n${failed
      .map((r) => `${r.case.id} "${r.case.text}" expected ${r.case.expected}, got ${r.actual}${r.detail ? ` — ${r.detail.slice(0, 200)}` : ''}`)
      .join('\n')}`,
  );
});

test('labeled benchmark: invariants preserved (gender HALT, Maqṣūr tie, case HALT)', () => {
  const byId = Object.fromEntries(run().map((r) => [r.case.id, r]));
  assert.equal(byId['neg-01'].actual, 'HALT', 'كتبت الطالب الدرس must HALT (gender)');
  assert.equal(byId['tie-01'].actual, 'AMBIGUOUS_TIE', 'ضرب موسى عيسى must AMBIGUOUS_TIE');
  assert.equal(byId['neg-02'].actual, 'HALT', 'double-nominative must HALT');
  assert.equal(byId['neg-03'].actual, 'HALT', 'malformed article must HALT');
});

test('labeled benchmark: voweled positives verify under strict verifier', () => {
  const results = run().filter((r) => voweledPositiveSuite.some((c) => c.id === r.case.id));
  assert.ok(results.length >= 3);
  for (const r of results) assert.equal(r.ok, true, `${r.case.id} expected VERIFIED, got ${r.actual}`);
});