// Copies the v6 Rosetta stone's roots into a Mīzān bulk root pack.
// Usage: node tools/copy-v6-rom.mjs [v6_stone.json] [out.json]
// Defaults: ../General Reasoning v6/data/rosetta/rosetta_stone.json -> public/data/v6-roots.pack.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.argv[2] ?? path.resolve(here, '../../General Reasoning v6/data/rosetta/rosetta_stone.json');
const out = process.argv[3] ?? path.resolve(here, '../public/data/v6-roots.pack.json');

const stone = JSON.parse(fs.readFileSync(src, 'utf8'));
const roots = stone.roots ?? {};

const FORM_BIT = { I: 1, II: 2, III: 4, IV: 8, V: 16, VI: 32, VII: 64, VIII: 128, IX: 256, X: 512 };
const stripHarakat = (s) => s.replace(/[\u064B-\u0652\u0670]/g, '');

// v6 writes hamza seats as ء; Mīzān's lexicon uses أ/إ/آ for alif seats and a
// triliteral root needs exactly three radicals.
function toRoot(key) {
  let s = String(key).replace(/ء/g, 'أ').replace(/ئ/g, 'أ');
  let chars = [...s];
  if (chars.length === 4) {
    // doubled root written with the geminated radical twice (e.g. م-د-د as مدمد)
    if (chars[0] === chars[1]) chars.splice(1, 1);
    else if (chars[2] === chars[3]) chars.splice(3, 1);
    else return null;
  }
  if (chars.length !== 3) return null;
  return chars.join('-');
}

const outRoots = [];
const seen = new Set();
let skippedLength = 0;
let skippedDuplicate = 0;
let skippedForms = 0;
let withGloss = 0;

for (const [key, entry] of Object.entries(roots)) {
  const root = toRoot(key);
  if (!root) {
    skippedLength++;
    continue;
  }
  if (seen.has(root)) {
    skippedDuplicate++;
    continue;
  }

  const forms = entry.forms ?? {};
  let bitmask = 0;
  let firstGloss = '';
  let firstLemma = '';
  for (const [name, form] of Object.entries(forms)) {
    if (FORM_BIT[name]) bitmask |= FORM_BIT[name];
    if (!firstLemma && typeof form.lemma === 'string') firstLemma = stripHarakat(form.lemma);
    if (!firstGloss && form.glosses && Object.keys(form.glosses).length > 0) {
      firstGloss = String(Object.keys(form.glosses)[0]);
    }
  }
  if (bitmask === 0) {
    skippedForms++;
    continue;
  }
  if (!firstGloss) firstGloss = firstLemma ? `Arabic: ${firstLemma}` : 'imported root';
  if (firstGloss && !firstGloss.startsWith('Arabic:')) withGloss++;

  seen.add(root);
  // Prefer the curated seed gloss for roots that already exist in the seed,
  // so v6 abbreviations ("prescribed" for ك-ت-ب) never surface in English output.
  const seedGloss = { 'ك-ت-ب': 'write / book' }[root];
  outRoots.push({ root, gloss: seedGloss ?? firstGloss, bitmask10: bitmask });
}

const payload = { format: 'mizan-bulk-root-pack-v2', count: outRoots.length, roots: outRoots };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(payload));

const sizeKb = (fs.statSync(out).size / 1024).toFixed(1);
console.log(`source:      ${src}`);
console.log(`written:     ${out} (${sizeKb} KB)`);
console.log(`roots:       ${outRoots.length} (skipped non-triliteral: ${skippedLength}, duplicates: ${skippedDuplicate}, no forms: ${skippedForms})`);
console.log(`with gloss:  ${withGloss}`);