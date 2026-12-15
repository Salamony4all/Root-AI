import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignBeamAndVerifierBeforeCommit,
  compactThinkingTraceForStorage,
  detectInputLanguage,
  formatCrossLingualAssertionReply,
  shouldShowArabicSurfaceHeader,
} from './crossLingual';
import type { ArabicCoreThinkingTrace } from './thinkingTrace';

test('detectInputLanguage classifies English, Arabic, mixed, and root-literal English prompts', () => {
  assert.equal(detectInputLanguage('The student wrote the lesson'), 'en');
  assert.equal(detectInputLanguage('/json Calculate 18 * 24 and conjugate root ك-ت-ب'), 'en');
  assert.equal(detectInputLanguage('كَانَ الطَّالِبُ مُجْتَهِدًا'), 'ar');
  assert.equal(detectInputLanguage('شرب الطالب الماء'), 'ar');
  assert.equal(detectInputLanguage('كتب خالد the lesson'), 'mixed');
  assert.equal(detectInputLanguage('12345'), 'other');
});

test('shouldShowArabicSurfaceHeader keeps Arabic inside the spec trace on English turns unless explicitly requested', () => {
  assert.equal(
    shouldShowArabicSurfaceHeader({
      userInput: 'The student wrote the lesson',
      traceLanguage: 'EN',
      arabicText: 'كَتَبَ الطَّالِبُ الدَّرْسَ',
      bodyText: 'Verified & committed (F1): The student wrote the lesson.',
    }),
    false
  );

  assert.equal(
    shouldShowArabicSurfaceHeader({
      userInput: 'Generate Arabic clause with root ع-ل-م in past',
      traceLanguage: 'EN',
      arabicText: 'عَلِمَ خَالِدٌ الدَّرْسَ',
      bodyText: 'Generated clause',
    }),
    true
  );

  assert.equal(
    shouldShowArabicSurfaceHeader({
      userInput: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
      traceLanguage: 'AR',
      arabicText: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
      bodyText: 'تمّ التحقق والاعتماد (F1): كَانَ الطَّالِبُ مُجْتَهِدًا — The student was diligent.',
    }),
    true
  );
});

test('formatCrossLingualAssertionReply matches user language while preserving cross-lingual gloss', () => {
  const arReply = formatCrossLingualAssertionReply({
    userInput: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    factId: 'F1',
    arabicSentence: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    englishGloss: 'The student was diligent',
  });
  assert.match(arReply, /^تمّ التحقق والاعتماد \(F1\):/);
  assert.match(arReply, /The student was diligent/);

  const enReply = formatCrossLingualAssertionReply({
    userInput: 'The student was diligent',
    factId: 'F1',
    arabicSentence: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    englishGloss: 'The student was diligent',
  });
  assert.match(enReply, /^Verified & committed \(F1\): The student was diligent\./);
});

test('alignBeamAndVerifierBeforeCommit blocks malformed definite articles and beam/verifier disagreements', () => {
  const malformed = alignBeamAndVerifierBeforeCommit({
    beam: { status: 'DISAMBIGUATED', restoredVocalization: 'شَرِبَ الطَّالِبُ اُلْمَاءَ' },
    verification: { status: 'VERIFIED', sentence: 'شَرِبَ الطَّالِبُ اُلْمَاءَ' },
  });
  assert.equal(malformed.aligned, false);
  assert.match(malformed.haltReason ?? '', /malformed definite-article/);

  const disagreed = alignBeamAndVerifierBeforeCommit({
    beam: { status: 'DISAMBIGUATED', restoredVocalization: 'شَرِبَ الطَّالِبُ الْمَاءَ' },
    verification: { status: 'HALT', sentence: 'شَرِبَ الطَّالِبُ الْمَاءَ', haltReason: '0 valid parses' },
  });
  assert.equal(disagreed.aligned, false);
  assert.match(disagreed.haltReason ?? '', /0 valid parses/);

  const valid = alignBeamAndVerifierBeforeCommit({
    beam: { status: 'DISAMBIGUATED', restoredVocalization: 'كَتَبَ الطُّلَّابُ الدُّرُوسَ' },
    verification: { status: 'VERIFIED', sentence: 'كَتَبَ الطُّلَّابُ الدُّرُوسَ' },
  });
  assert.equal(valid.aligned, true);
  assert.equal(valid.sentenceToCommit, 'كَتَبَ الطُّلَّابُ الدُّرُوسَ');
});

test('compactThinkingTraceForStorage preserves SHA-256 seal and Arabic spec summary across reload', () => {
  const fullTrace: ArabicCoreThinkingTrace = {
    durationMs: 12.5,
    halted: false,
    step1IngressIR: {
      rawInput: 'The student wrote the lesson',
      arabicIR: 'كَتَبَ الطَّالِبُ الدَّرْسَ',
      language: 'EN',
    },
    step2CliticsAndUnzip: [
      {
        surface: 'كَتَبَ',
        root: 'ك-ت-ب',
        pattern: 'فَعَلَ',
        pos: 'VERB',
        case: 'NONE',
        proclitics: [],
        enclitic: null,
        phonologyRules: [],
      },
    ],
    step3SyntacticGuard: {
      status: 'VERIFIED',
      summary: 'Verified VSO parse',
      tropicalCost: 1,
      violations: [],
    },
    step4RootExpansionAndDeduction: {
      morphologicalRoles: ['AGENT: الطالب'],
      datalogSteps: ['Committed F1'],
    },
    step5ActionAndSeal: {
      action: 'EMIT_TEXT',
      parentHashes: ['aaa', 'bbb'],
      outputHash: 'deadbeef'.repeat(8),
    },
  };

  const compact = compactThinkingTraceForStorage(fullTrace);
  assert.ok(compact);
  assert.equal(compact.step5ActionAndSeal.outputHash, 'deadbeef'.repeat(8));
  assert.equal(compact.step1IngressIR.language, 'EN');
  assert.equal(compact.step2CliticsAndUnzip.length, 1);
  assert.equal(compact.treeOfWords, undefined);
  assert.equal(compact.neuralTransformer, undefined);
});
