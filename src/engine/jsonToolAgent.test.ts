import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { ProofCache } from './proof';
import { runJsonAgentPipeline } from './jsonToolAgent';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import type { WebSotFetchResponse } from './webSot';

const enrichedCorpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

const mockIronMachineFetcher = async (topic: string): Promise<WebSotFetchResponse> => {
  const low = topic.toLowerCase();
  if (low.includes('iron') && low.includes('machine')) {
    return {
      ok: true,
      lang: 'en',
      title: 'Cast iron',
      crossLangTitle: 'حديد زهر',
      description: 'Group of iron-carbon alloys used in machinery',
      extract: 'Cast iron is a class of iron-carbon alloys with carbon content greater than 2%, widely used in machine frames and gears.',
      sourceUrl: 'https://en.wikipedia.org/wiki/Cast_iron',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Cast_iron',
      sourceHost: 'en.wikipedia.org',
      httpStatus: 200,
      fetchedAt: new Date().toISOString(),
      sourceSha256: 'abc123bridge',
    };
  }
  if (low.includes('iron')) {
    return {
      ok: true,
      lang: 'en',
      title: 'Iron',
      crossLangTitle: 'حديد',
      description: 'Chemical element with atomic number 26',
      extract: 'Iron is a chemical element and ferromagnetic metal widely used in construction and mechanical engineering.',
      sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
      sourceHost: 'en.wikipedia.org',
      httpStatus: 200,
      fetchedAt: new Date().toISOString(),
      sourceSha256: 'abc123iron',
    };
  }
  return {
    ok: true,
    lang: 'en',
    title: 'Machine',
    crossLangTitle: 'آلة',
    description: 'Mechanical system applying power',
    extract: 'A machine is a physical system using power to apply forces and control movement.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Machine',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Machine',
    sourceHost: 'en.wikipedia.org',
    httpStatus: 200,
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'abc123machine',
  };
};

test('E2E multi-tool JSON function calling + FST Arabic text generation (EN + root)', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'Calculate 18 * 24 and conjugate root ك-ت-ب',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.object, 'mizan.chat.completion');
  assert.equal(env.engine, 'zero-llm-arabic-algebra');
  assert.equal(env.status, 'VERIFIED');
  assert.equal(env.tool_calls.length, 2);
  assert.equal(env.tool_calls[0].function.name, 'math_eval');
  assert.deepEqual(env.tool_calls[0].function.arguments, { expression: '18 * 24' });
  assert.equal(env.tool_calls[1].function.name, 'morph_inflect');
  assert.equal(env.tool_calls[1].function.arguments.root, 'ك-ت-ب');

  assert.equal(env.tool_results[0].status, 'VERIFIED');
  assert.equal(env.tool_results[0].output.result, 432);
  assert.equal(env.tool_results[1].status, 'VERIFIED');
  assert.equal(env.tool_results[1].output.past_3ms, 'كَتَبَ');
  assert.equal(env.tool_results[1].output.present_3ms, 'يَكْتُبُ');
  assert.match(env.generated_text.ar, /432/);
  assert.match(env.generated_text.ar, /كَتَبَ/);
  assert.match(env.generated_text.ar, /، ثُمَّ /);
  assert.equal(env.structured_output.schema, 'mizan.structured_output.v1');
  assert.ok(env.structured_output.finite_morphology.active_roots.includes('ك-ت-ب'));
});

test('E2E native Arabic multi-tool input with Form IV inflection', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'احسب 15 * 6 وصرف جذر ع-ل-م باب IV',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.status, 'VERIFIED');
  assert.equal(env.tool_calls.length, 2);
  assert.equal(env.tool_calls[0].function.name, 'math_eval');
  assert.equal(env.tool_results[0].output.result, 90);
  assert.equal(env.tool_calls[1].function.name, 'morph_inflect');
  assert.equal(env.tool_calls[1].function.arguments.root, 'ع-ل-م');
  assert.equal(env.tool_calls[1].function.arguments.form, 'IV');
  assert.equal(env.tool_results[1].output.past_3ms, 'أَعْلَمَ');
  assert.match(env.generated_text.ar, /90/);
  assert.match(env.generated_text.ar, /أَعْلَمَ/);
});

test('E2E clause_generate realizes unseen proper noun + location via FST & case algebra', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'Generate Arabic clause with root ع-ل-م in past for خَالِد about دَرْس in مَسْقَط',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.status, 'VERIFIED');
  assert.equal(env.tool_calls.length, 1);
  assert.equal(env.tool_calls[0].function.name, 'clause_generate');
  const gen = env.tool_results[0].output;
  assert.equal(gen.arabic, 'عَلِمَ خَالِدٌ الدَّرْسَ فِي مَسْقَطَ');
  assert.equal(gen.verifier_round_trip, 'VERIFIED');
  assert.equal(env.generated_text.ar, 'عَلِمَ خَالِدٌ الدَّرْسَ فِي مَسْقَطَ');
});

test('E2E chained kb_assert -> kb_query deduces new Horn entailment in one turn', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'Assert The student wrote the lesson and ask Does the student know the lesson?',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.status, 'VERIFIED');
  assert.equal(env.tool_calls.length, 2);
  assert.equal(env.tool_calls[0].function.name, 'kb_assert');
  assert.equal(env.tool_calls[1].function.name, 'kb_query');
  assert.equal(out.updatedFacts.length, 1);
  assert.ok(Number(env.tool_results[1].output.matched_count) >= 1);
  assert.match(String(env.tool_results[1].output.answer_en), /wrote the lesson.*knows/i);
});

test('E2E strict JSON Schema guard halts cleanly on missing required arguments', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'math_eval',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.status, 'HALTED');
  assert.equal(env.tool_calls[0].function.name, 'math_eval');
  assert.equal(env.tool_results[0].status, 'HALTED');
  assert.equal(env.tool_results[0].output.schema_valid, false);
  assert.match(env.generated_text.ar, /^لَمْ /);
});

test('E2E syntax_verify handles unvoweled sentence with triptote proper noun (كتب خالد الدرس)', async () => {
  const out = await runJsonAgentPipeline({
    userInput: 'Verify كتب خالد الدرس',
    corpus: enrichedCorpus,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache: new ProofCache(),
  });

  const env = out.envelope;
  assert.equal(env.status, 'VERIFIED');
  assert.equal(env.tool_calls[0].function.name, 'syntax_verify');
  assert.equal(env.tool_results[0].status, 'VERIFIED');
  assert.match(String(env.tool_results[0].output.voweled_arabic), /كَتَبَ/);
});

test('Unified single pipeline: open-world relational query matches identically with jsonOutputMode OFF vs ON', async () => {
  const commonParams = {
    userInput: 'What is iron and how it relates to machine?',
    state: createInitialDiscourseState(),
    corpus: enrichedCorpus,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    webSotFetcher: mockIronMachineFetcher,
    onCommitVerifiedRun: () => ({ committedFact: undefined, updatedFacts: [] }),
  };

  const offRes = await processDialogueTurn({ ...commonParams, jsonOutputMode: false });
  const onRes = await processDialogueTurn({
    ...commonParams,
    state: createInitialDiscourseState(),
    proofCache: new ProofCache(),
    jsonOutputMode: true,
  });

  assert.equal(offRes.assistantMessage.status, 'VERIFIED');
  assert.equal(onRes.assistantMessage.status, 'VERIFIED');
  assert.equal(offRes.assistantMessage.showJsonOutput, false);
  assert.equal(onRes.assistantMessage.showJsonOutput, true);
  assert.equal(offRes.assistantMessage.text, onRes.assistantMessage.text);
  assert.ok(offRes.assistantMessage.jsonAgentEnvelope);
  assert.ok(onRes.assistantMessage.jsonAgentEnvelope);
  assert.deepEqual(
    offRes.assistantMessage.jsonAgentEnvelope?.tool_calls.map((c) => c.function.name),
    ['web_sot', 'web_sot', 'relational_bridge']
  );
  assert.deepEqual(
    onRes.assistantMessage.jsonAgentEnvelope?.tool_calls.map((c) => c.function.name),
    ['web_sot', 'web_sot', 'relational_bridge']
  );
});

test('Custom JSON Schema projection works across both unified relational queries and compound tool calls', async () => {
  const relRes = await processDialogueTurn({
    userInput:
      'schema { concept_a, concept_b, bridge, ontology_parents, verified } What is iron and how it relates to machine?',
    state: createInitialDiscourseState(),
    corpus: enrichedCorpus,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    webSotFetcher: mockIronMachineFetcher,
    onCommitVerifiedRun: () => ({ committedFact: undefined, updatedFacts: [] }),
  });

  assert.equal(relRes.assistantMessage.status, 'VERIFIED');
  assert.equal(relRes.assistantMessage.showJsonOutput, true);
  const relProj = relRes.assistantMessage.jsonAgentEnvelope?.structured_output.custom_projection;
  assert.ok(relProj);
  assert.equal(relProj?.concept_a, 'Iron');
  assert.equal(relProj?.concept_b, 'Machine');
  assert.equal(relProj?.bridge, 'Cast iron');
  assert.equal(relProj?.verified, true);
  assert.ok(Array.isArray(relProj?.ontology_parents));

  const toolRes = await processDialogueTurn({
    userInput:
      'schema {"result":"number","past":"string","verified":"boolean"} /json Calculate 18 * 24 and conjugate root ك-ت-ب',
    state: createInitialDiscourseState(),
    corpus: enrichedCorpus,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ committedFact: undefined, updatedFacts: [] }),
  });

  assert.equal(toolRes.assistantMessage.status, 'VERIFIED');
  assert.equal(toolRes.assistantMessage.showJsonOutput, true);
  const toolProj = toolRes.assistantMessage.jsonAgentEnvelope?.structured_output.custom_projection;
  assert.deepEqual(toolProj, {
    result: 432,
    past: 'كَتَبَ',
    verified: true,
  });
});

