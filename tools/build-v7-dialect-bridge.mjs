import fs from 'node:fs';

const bridgePath = 'C:/Users/Salam/Desktop/General Reasoning v7/data/dialect/dialect_bridge.json';
const bridge = JSON.parse(fs.readFileSync(bridgePath, 'utf8'));

// MSA-safe keys: these are valid classical/MSA forms even if a bridge entry exists.
const safe = new Set([
  'الآن', 'ال', 'أن', 'لا', 'إلا', 'اذا', 'إذا', 'كذلك', 'هكذا', 'هذه', 'هذا',
  'هؤلاء', 'ذلك', 'هنا', 'هناك', 'قبل', 'بعد', 'مع', 'على', 'في', 'من', 'إلى',
  'عن', 'كما', 'لأن', 'فإن', 'حتى', 'كل', 'بين', 'حيث', 'أنّ', 'إن', 'قد', 'لن',
  'سوف', 'لم', 'لما',
  // MSA pronouns/prepositions the bridge must not rewrite in MSA input
  'عليكم', 'عليك', 'علي', 'إليكم', 'إليك', 'إلينا', 'إليهم', 'إياكم', 'إياك',
  'إياهم', 'إياي', 'إياها', 'إياه', 'إنا', 'أنتم', 'أنتما', 'أنتن', 'أنا', 'أنت',
  'نحن', 'هذا', 'هذه', 'ذلك', 'هؤلاء', 'هنا', 'هناك', 'لك', 'لكم', 'لكا',
  'له', 'لها', 'لنا', 'لهم', 'ليكم', 'ليك', 'لي',
]);

// Exclude demonstrative/time phrases: whole-word replacement would drop their head noun.
  const drop = /^(?:وبعدين|بعدها|بعدين|قبلها|هذا|هذه|هؤلاء|ذلك|آن|كل|بين|حيث|بعد|قبل)/;
  const map = {};
  for (const [k, v] of Object.entries(bridge.function_words || {})) {
    if (!v || !v.msa || v.msa === k) continue;
    if (safe.has(k) || drop.test(k)) continue;
    if (!/^[\u0621-\u064A]+$/.test(k)) continue;
    map[k] = v.msa;
  }

const entries = Object.entries(map).sort((a, b) => b[0].length - a[0].length);
const body = entries.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');

const out = `// GENERATED from General Reasoning v7 data/dialect/dialect_bridge.json
// Function-word/pronoun/preposition dialect -> MSA entries (key != MSA, MSA-safe keys excluded).
export const V7_BRIDGE_FUNCTION_WORDS: Record<string, string> = {
${body}
};
`;

fs.writeFileSync('src/engine/v7DialectBridge.generated.ts', out);
console.log('entries', entries.length);