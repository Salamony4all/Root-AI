import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRAFT_TOOL_REGISTRY,
  createEmptyCraftWorkspace,
  executeCraftCommand,
  executeMcpToolCall,
  parseCraftCommandIntent,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { composeDomainLetter } from './correspondence';
import { createDocxDocument } from './craftSynthesizers';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';

const LETTER_PROMPT =
  'Draft a formal payment-delay letter to contractor Falcon Builders, cite invoice 104, amount OMR 12,500, 14-day deadline, firm tone, generate DOCX and PDF.';

function unzipStored(bytes: Uint8Array): Map<string, string> {
  // Minimal STORE-ZIP reader for asserting DOCX package contents.
  const out = new Map<string, string>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  while (off + 30 <= bytes.length && view.getUint32(off, true) === 0x04034b50) {
    const size = view.getUint32(off + 18, true);
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(off + 30, off + 30 + nameLen));
    const dataStart = off + 30 + nameLen + extraLen;
    out.set(name, new TextDecoder().decode(bytes.subarray(dataStart, dataStart + size)));
    off = dataStart + size;
  }
  return out;
}

test('doc.create registered 84/84 MCP sync; DOCX is a real OOXML package', () => {
  assert.equal(CRAFT_TOOL_REGISTRY.length, 84);
  assert.equal(listMcpTools(CRAFT_TOOL_REGISTRY).length, 84);
  assert.ok(CRAFT_TOOL_REGISTRY.some((t) => t.name === 'doc.create'));
  assert.ok(listMcpTools(CRAFT_TOOL_REGISTRY).some((t) => t.name === 'doc_create'));
  const { bytes } = createDocxDocument({
    title: 'Payment Delay — Invoice 104',
    paragraphs: ['# Payment Delay — Invoice 104', 'Dear Falcon Builders,', 'خطاب عربي للاختبار'],
  });
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K'
  const parts = unzipStored(bytes);
  assert.ok(parts.has('[Content_Types].xml'));
  assert.ok(parts.has('word/document.xml'));
  assert.ok(parts.has('word/styles.xml'));
  const xml = parts.get('word/document.xml')!;
  assert.match(xml, /Falcon Builders/);
  assert.match(xml, /خطاب عربي/); // Arabic survives UTF-8 byte-exact
  assert.match(xml, /w:bidi/);
});

test('composeDomainLetter extracts slots verbatim, names missing, no fabrication', () => {
  const letter = composeDomainLetter(LETTER_PROMPT);
  assert.equal(letter.recipient, 'Falcon Builders');
  assert.equal(letter.slots.invoice, '104');
  assert.equal(letter.slots.amount, 'OMR 12,500');
  assert.equal(letter.slots.deadlineDays, 14);
  assert.equal(letter.slots.reference, undefined); // "contractor" must not yield reference "or"
  assert.equal(letter.tone, 'firm');
  assert.deepEqual(letter.missing, []);
  assert.match(letter.body, /Dear Falcon Builders,/);
  assert.match(letter.body, /invoice 104, amounting to OMR 12,500,/);
  assert.match(letter.body, /within 14 days/);
  const sparse = composeDomainLetter('Write a payment letter about the outstanding invoice.');
  assert.ok(sparse.missing.includes('recipient'));
  assert.ok(sparse.missing.includes('amount'));
  assert.doesNotMatch(sparse.body, /OMR|USD|\$\d/);
});

test('planner: letter prompt -> doc.create both; draft drawing stays CAD', () => {
  const plan = planNaturalLanguageCraftGoal(LETTER_PROMPT, null, false);
  assert.ok(plan);
  assert.equal(plan!.steps.length, 1);
  assert.match(plan!.steps[0].command, /^doc\.create format=both spec="/);
  const cad = planNaturalLanguageCraftGoal(
    'Draft a drawing of a plate 200x120 with a hole, then export DXF', null, false);
  assert.ok(cad);
  assert.ok(cad!.steps.some((s) => s.command.startsWith('cad.create')));
  assert.ok(!cad!.steps.some((s) => s.command.startsWith('doc.create')));
});

test('dialogue: natural letter prompt yields DOCX+PDF artifacts with exact slots', async () => {
  const store = new VerifiedFactStore();
  const res = await processDialogueTurn({
    userInput: LETTER_PROMPT,
    state: createInitialDiscourseState(),
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: (run: any) => {
      const c = store.commit(run);
      return {
        committedFact: c.fact, duplicate: c.duplicate,
        updatedFacts: store.getAll(), contradiction: c.contradiction,
        contradictionReason: c.reason,
      };
    },
  } as any);
  assert.equal(res.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(res.assistantMessage.text, /cad\.create|MUTASHABIH/);
  const ws: any = (res.nextState as any).craftWorkspace;
  const names = ws.artifacts.map((a: any) => a.fileName);
  assert.ok(names.some((n: string) => n.endsWith('.docx')), names.join(','));
  assert.ok(names.some((n: string) => n.endsWith('.pdf')), names.join(','));
  const docx = ws.artifacts.find((a: any) => a.fileName.endsWith('.docx'));
  const xml = unzipStored(Buffer.from(docx.base64Data, 'base64')).get('word/document.xml')!;
  assert.match(xml, /Falcon Builders/);
  assert.match(xml, /OMR 12,500/);
  assert.match(xml, /within 14 days/);
  const pdf = ws.artifacts.find((a: any) => a.fileName.endsWith('.pdf'));
  assert.match(Buffer.from(pdf.base64Data, 'base64').toString('latin1'), /^%PDF-1\.4/);
});

test('/craft doc.create + MCP doc_create + Arabic letter DOCX', async () => {
  const ws = createEmptyCraftWorkspace();
  const intent = parseCraftCommandIntent(
    '/craft doc.create format=docx spec="اكتب خطاب تأخر سداد إلى المقاول شركة النسر، فاتورة رقم 55، مبلغ 3000 ريال، مهلة 7 أيام"', ws);
  assert.equal(intent?.kind, 'DOC_CREATE');
  const out = await executeCraftCommand(intent!, ws, async () => ({ ok: false } as any));
  assert.equal(out.status, 'VERIFIED');
  assert.match(out.artifact!.fileName, /\.docx$/);
  const xml = unzipStored(Buffer.from(out.artifact!.base64Data, 'base64')).get('word/document.xml')!;
  assert.match(xml, /فاتورة/);
  assert.match(xml, /55/);

  const mcp = await executeMcpToolCall('doc_create',
    { format: 'docx', spec: LETTER_PROMPT }, createEmptyCraftWorkspace(),
    async () => ({ ok: false } as any));
  assert.equal(mcp.ok, true);
  assert.match(mcp.text, /\.docx/);
  assert.ok(mcp.nextWorkspace.artifacts.some((a) => a.fileName.endsWith('.docx')));
});
