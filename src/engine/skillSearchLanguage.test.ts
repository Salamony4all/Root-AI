import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { parseGithubConnectorIntent } from './githubConnector';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';

test('skill search returns candidates without installing; install needs explicit command', async () => {
  assert.deepEqual(parseGithubConnectorIntent('search for a skill for pdf tables'), {
    kind: 'SEARCH_SKILLS', query: 'pdf tables',
  });
  assert.deepEqual(parseGithubConnectorIntent('/install-skill owner/repo'), {
    kind: 'CONNECT', target: 'owner/repo',
  });
  const out = await processDialogueTurn({
    userInput: 'search for a skill for pdf tables',
    state: createInitialDiscourseState(),
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    githubSkillSearchFetcher: async (query) => ({
      ok: true, query, fetchedAt: '2027-01-02T00:00:00.000Z', sourceSha256: 'a'.repeat(64),
      candidates: [{ fullName: 'owner/pdf-skill', description: 'PDF tables', stars: 12, htmlUrl: 'https://github.com/owner/pdf-skill', defaultBranch: 'main', topics: [] }],
    }),
  });
  assert.match(out.assistantMessage.text, /Nothing was installed yet/);
  assert.match(out.assistantMessage.text, /\/install-skill owner\/pdf-skill/);
  assert.equal(out.nextState.installedSkills?.length ?? 0, 0);
  assert.doesNotMatch(out.assistantMessage.text, /[\u0600-\u06FF]/);
});

test('workspace has Skills, not Knowledge facts/rules; no shipped starter skills/chips', () => {
  const drawer = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkspaceDrawer.tsx'), 'utf8');
  assert.doesNotMatch(drawer, /Knowledge|Verified facts|Rules \(/);
  assert.match(drawer, />\s*Skills\s*</);
  const adapter = fs.readFileSync(path.join(process.cwd(), 'src/engine/skillMdAdapter.ts'), 'utf8');
  assert.doesNotMatch(adapter, /STARTER_MODERN_MD_SKILLS/);
  const dialogue = fs.readFileSync(path.join(process.cwd(), 'src/engine/dialogue.ts'), 'utf8');
  assert.doesNotMatch(dialogue, /CHAT_STARTER_CHIPS/);
});
