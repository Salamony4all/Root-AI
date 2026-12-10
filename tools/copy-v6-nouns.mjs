// Build a common-noun pack from v6's Rosetta stone noun_info.
// Output schema matches LexiconCorpus.proper_nouns (category "common").
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const SRC = '../General Reasoning v6/data/rosetta/rosetta_stone.json';
const OUT = 'public/data/v6-nouns.pack.json';

const stone = JSON.parse(readFileSync(SRC, 'utf8'));
const info = stone.noun_info ?? {};
const genderMap = { 'مذكر': 'M', 'مؤنث': 'F' };

const seen = new Set();
const nouns = [];
for (const [surface, meta] of Object.entries(info)) {
  if (!meta || typeof meta !== 'object') continue;
  const g = genderMap[meta.gender];
  if (!g) continue;
  const root = String(meta.root ?? '');
  if (!/^\p{L}{3}$/u.test(root)) continue;           // engine roots are triliteral
  const rootHyphen = [...root].join('-');
  if (seen.has(surface)) continue;
  seen.add(surface);
  nouns.push({
    surface,
    gender: g,
    implicit_cases: ['Nom', 'Acc', 'Gen'],
    root: rootHyphen,
    gloss: surface,
    category: 'common',
  });
}

const pack = { schema: 'mizan-bulk-noun-pack-v1', roots: [], patterns: [], proper_nouns: nouns };
mkdirSync('public/data', { recursive: true });
writeFileSync(OUT, JSON.stringify(pack));
console.log('nouns:', nouns.length, '->', OUT, (JSON.stringify(pack).length / 1024).toFixed(1) + 'KB');
