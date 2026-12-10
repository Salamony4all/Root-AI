import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { attachV7Kernels } from './v7Kernels';

const v6Path = fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url));
const kernelPath = fileURLToPath(new URL('../../public/data/v7-kernels.pack.json', import.meta.url));

test('v7 kernels: pack loads and enriches imported roots', () => {
  const imported = validateAndImportBulkRootPack(readFileSync(v6Path, 'utf8'), DEFAULT_LEXICON);
  assert.equal(imported.valid, true, imported.errors.join('; '));

  const kernels = JSON.parse(readFileSync(kernelPath, 'utf8')).roots as Array<{
    root: string;
    kernels: string[];
    formula: string;
    head: string;
  }>;
  assert.equal(kernels.length, 2979);

  const { enriched, entries } = attachV7Kernels(imported.corpus!.roots, kernels);
  assert.equal(entries, 2979);
  assert.ok(enriched > 2500, `enriched ${enriched}`);

  const ktab = imported.corpus!.roots.find((r) => r.root === 'ك-ت-ب');
  assert.ok(ktab, 'ك-ت-ب present');
  assert.equal((ktab as { kernel?: string }).kernel, 'جمع شيء إلى شيء');
  assert.equal((ktab as { kernelFormula?: string }).kernelFormula, 'one');
});