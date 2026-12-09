import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAndValidateGithubTarget,
  sanitizeGithubFilePath,
  validateTrustedGithubUrl,
} from '../server/githubConnectorGuard';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import { createEmptyMultiClauseMemory } from './multiClause';
import { auditCodeAgainstSkills, parseMarkdownSkill } from './skillMdAdapter';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';
import type { GithubConnectApiResponse, GithubFileApiResponse } from './githubConnector';

const SAMPLE_CRAFT_AGENTS_MD = `<!-- craft-agents:start source=5b1a2b sha256=41dc0e -->
# Rules for agents in Craft repositories

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as in RFC 2119.

## Starting a task
1. Before writing code, search open and closed issues and PRs for the same work.
2. You SHOULD reuse search results, SHOULD NOT poll GitHub in a loop; wait for CI with one \`gh pr checks --watch --interval 60\`.

## Tests & Pull requests
3. You MUST NOT delete, weaken, \`#[ignore]\` or skip a test to make a check pass.
4. You MUST NOT commit scratch files or your agent tool's own files (\`.claude/\`, \`.cursor/\`), or pass \`--no-verify\`.
`;

function makeDialogueParams(
  userInput: string,
  state = createInitialDiscourseState(),
  extras: {
    githubConnectFetcher?: (target: string) => Promise<GithubConnectApiResponse>;
    githubFileFetcher?: (p: { owner: string; repo: string; path: string; ref?: string }) => Promise<GithubFileApiResponse>;
  } = {}
) {
  const factStore = new VerifiedFactStore();
  return {
    userInput,
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: factStore.getAll(),
    rules: DEFAULT_HORN_RULES,
    closure: null,
    proofCache: new ProofCache(),
    quantStore: createEmptyQuantTemporalStore(),
    multiClauseMemory: createEmptyMultiClauseMemory(),
    codeArtifacts: [],
    onCommitVerifiedRun: (run: Parameters<VerifiedFactStore['commit']>[0]) => {
      const committed = factStore.commit(run);
      return { committedFact: committed.fact, updatedFacts: factStore.getAll() };
    },
    onAppendProofHash: () => {},
    ...extras,
  };
}

describe('Live GitHub Connector, SSRF Guard & Reactive Execution Loop', () => {
  it('GH-01: enforces strict GitHub host allowlist, blocks SSRF/traversal targets, and parses org/repo/file URLs', () => {
    // Blocked unsafe URLs
    assert.equal(validateTrustedGithubUrl('http://github.com/storytold').valid, false);
    assert.equal(validateTrustedGithubUrl('https://127.0.0.1/storytold').valid, false);
    assert.equal(validateTrustedGithubUrl('https://169.254.169.254/latest/meta-data').valid, false);
    assert.equal(validateTrustedGithubUrl('https://evil.example.com/storytold').valid, false);
    assert.equal(validateTrustedGithubUrl('https://user:pass@github.com/storytold').valid, false);
    assert.equal(sanitizeGithubFilePath('../../etc/passwd'), null);
    assert.equal(sanitizeGithubFilePath('src/main.rs?raw=1'), null);

    // Valid org URL
    const org = parseAndValidateGithubTarget('https://github.com/storytold');
    assert.equal(org.valid, true);
    assert.equal(org.target?.kind, 'ORG_OR_USER');
    assert.equal(org.target?.owner, 'storytold');

    // Valid repo URL
    const repo = parseAndValidateGithubTarget('https://github.com/storytold/craft-anything');
    assert.equal(repo.valid, true);
    assert.equal(repo.target?.kind, 'REPO');
    if (repo.target?.kind === 'REPO') {
      assert.equal(repo.target.owner, 'storytold');
      assert.equal(repo.target.repo, 'craft-anything');
    }

    // Valid blob file URL normalized to raw.githubusercontent.com
    const file = parseAndValidateGithubTarget(
      'https://github.com/storytold/craft-anything/blob/main/AGENTS.md'
    );
    assert.equal(file.valid, true);
    assert.equal(file.target?.kind, 'FILE');
    if (file.target?.kind === 'FILE') {
      assert.equal(
        file.target.rawUrl,
        'https://raw.githubusercontent.com/storytold/craft-anything/main/AGENTS.md'
      );
    }
  });

  it('GH-02: dynamically compiles RFC 2119 AGENTS.md rules without false positives on recommended commands', async () => {
    const skill = await parseMarkdownSkill(SAMPLE_CRAFT_AGENTS_MD, {
      fallbackName: 'craft-anything AGENTS.md',
    });
    assert.equal(skill.name, 'Rules for agents in Craft repositories');
    const summaries = (skill.compiledGuards ?? []).map((g) => g.compiledSummary);
    assert.ok(
      !summaries.some((s) => /gh pr checks/i.test(s)),
      `Recommended command after semicolon must not be banned: ${JSON.stringify(summaries)}`
    );

    const badRust = [
      '#[test]',
      '#[ignore]',
      'fn skipped_regression_test() {',
      '  let cmd = "git commit --no-verify";',
      '}',
    ].join('\n');
    const badAudit = await auditCodeAgainstSkills(badRust, [skill], 'tests/it.rs');
    assert.equal(badAudit.status, 'VIOLATIONS_FOUND');
    assert.ok(badAudit.violations.some((v) => /#\[ignore\]/.test(v.detail)));
    assert.ok(badAudit.violations.some((v) => /--no-verify/.test(v.detail)));

    const cleanRust = [
      '#[test]',
      'fn verifies_behavior_relation() {',
      '  assert!(10 > 5);',
      '}',
    ].join('\n');
    const cleanAudit = await auditCodeAgainstSkills(cleanRust, [skill], 'tests/it.rs');
    assert.equal(cleanAudit.status, 'PASSED', `Unexpected violations: ${JSON.stringify(cleanAudit.violations)}`);
  });

  it('GH-03: executes full multi-turn reactive GitHub flow (org connect -> AGENTS.md compile -> repo drill-down -> live file audit -> agent DAG)', async () => {
    const mockConnect = async (target: string): Promise<GithubConnectApiResponse> => {
      if (target.includes('figcraft')) {
        return {
          ok: true,
          kind: 'REPO',
          owner: 'storytold',
          canonicalUrl: 'https://github.com/storytold/figcraft',
          repos: [
            {
              name: 'figcraft',
              fullName: 'storytold/figcraft',
              description: 'Clean-room collaborative design tool in Rust',
              language: 'Rust',
              stars: 5851,
              defaultBranch: 'main',
              htmlUrl: 'https://github.com/storytold/figcraft',
            },
          ],
          activeRepo: {
            owner: 'storytold',
            repo: 'figcraft',
            fullName: 'storytold/figcraft',
            description: 'Clean-room collaborative design tool in Rust',
            language: 'Rust',
            stars: 5851,
            defaultBranch: 'main',
            htmlUrl: 'https://github.com/storytold/figcraft',
            topics: ['rust', 'design'],
            rootFiles: [
              { name: 'AGENTS.md', path: 'AGENTS.md', type: 'file', size: 11200 },
              { name: 'Cargo.toml', path: 'Cargo.toml', type: 'file', size: 2400 },
            ],
            discoveredSkillFile: {
              path: 'AGENTS.md',
              rawUrl: 'https://raw.githubusercontent.com/storytold/figcraft/main/AGENTS.md',
              content: SAMPLE_CRAFT_AGENTS_MD,
              sha256: 'b'.repeat(64),
            },
          },
          fetchedAt: '2026-12-08T12:00:00Z',
          sourceSha256: 'c'.repeat(64),
        };
      }
      return {
        ok: true,
        kind: 'ORG_OR_USER',
        owner: 'storytold',
        profileName: 'Storytold',
        profileBio: 'Clean-room creative software in Rust',
        profileType: 'Organization',
        canonicalUrl: 'https://github.com/storytold',
        repos: [
          {
            name: 'craft-anything',
            fullName: 'storytold/craft-anything',
            description: 'Craft Anything: understand how any software works',
            language: 'Rust',
            stars: 50310,
            defaultBranch: 'main',
            htmlUrl: 'https://github.com/storytold/craft-anything',
          },
          {
            name: 'figcraft',
            fullName: 'storytold/figcraft',
            description: 'Clean-room collaborative design tool in Rust',
            language: 'Rust',
            stars: 5851,
            defaultBranch: 'main',
            htmlUrl: 'https://github.com/storytold/figcraft',
          },
        ],
        activeRepo: {
          owner: 'storytold',
          repo: 'craft-anything',
          fullName: 'storytold/craft-anything',
          description: 'Craft Anything: understand how any software works',
          language: 'Rust',
          stars: 50310,
          defaultBranch: 'main',
          htmlUrl: 'https://github.com/storytold/craft-anything',
          topics: ['rust', 'agents'],
          rootFiles: [
            { name: 'AGENTS.md', path: 'AGENTS.md', type: 'file', size: 11282 },
            { name: 'Cargo.toml', path: 'Cargo.toml', type: 'file', size: 7433 },
          ],
          discoveredSkillFile: {
            path: 'AGENTS.md',
            rawUrl: 'https://raw.githubusercontent.com/storytold/craft-anything/main/AGENTS.md',
            content: SAMPLE_CRAFT_AGENTS_MD,
            sha256: 'a'.repeat(64),
          },
        },
        fetchedAt: '2026-12-08T12:00:00Z',
        sourceSha256: 'd'.repeat(64),
      };
    };

    const mockFetchFile = async (p: { owner: string; repo: string; path: string; ref?: string }): Promise<GithubFileApiResponse> => ({
      ok: true,
      owner: p.owner,
      repo: p.repo,
      ref: p.ref ?? 'main',
      path: p.path,
      canonicalUrl: `https://github.com/${p.owner}/${p.repo}/blob/main/${p.path}`,
      rawUrl: `https://raw.githubusercontent.com/${p.owner}/${p.repo}/main/${p.path}`,
      content: '#[test]\n#[ignore]\nfn broken() { /* --no-verify */ }\n',
      sha256: 'e'.repeat(64),
      fetchedAt: '2026-12-08T12:01:00Z',
    });

    // Turn 1: Bare GitHub org URL connects, indexes repos, and auto-compiles AGENTS.md
    let state = createInitialDiscourseState();
    const t1 = await processDialogueTurn(
      makeDialogueParams('https://github.com/storytold', state, {
        githubConnectFetcher: mockConnect,
        githubFileFetcher: mockFetchFile,
      })
    );
    state = t1.nextState;
    assert.equal(t1.assistantMessage.status, 'VERIFIED');
    assert.equal(state.connectedGithub?.owner, 'storytold');
    assert.equal(state.connectedGithub?.activeRepo?.fullName, 'storytold/craft-anything');
    assert.equal(state.installedSkills?.length, 1);
    assert.ok((t1.assistantMessage.suggestedActions?.length ?? 0) >= 3);
    assert.ok(
      t1.assistantMessage.suggestedActions?.some((a) => /figcraft/i.test(a.label)),
      'Expected reactive action to inspect sibling repo figcraft'
    );

    // Turn 2: Natural-language reactive drill-down into sibling repo (`inspect figcraft`)
    const t2 = await processDialogueTurn(
      makeDialogueParams('inspect figcraft', state, {
        githubConnectFetcher: mockConnect,
        githubFileFetcher: mockFetchFile,
      })
    );
    state = t2.nextState;
    assert.equal(t2.assistantMessage.status, 'VERIFIED');
    assert.equal(state.connectedGithub?.activeRepo?.fullName, 'storytold/figcraft');
    // Org repo catalog preserved across drill-down
    assert.equal(state.connectedGithub?.repos.length, 2);

    // Turn 3: Reactive live file audit (`audit src/bad_test.rs`) catches AGENTS.md violations
    const t3 = await processDialogueTurn(
      makeDialogueParams('audit src/bad_test.rs', state, {
        githubConnectFetcher: mockConnect,
        githubFileFetcher: mockFetchFile,
      })
    );
    state = t3.nextState;
    assert.equal(t3.assistantMessage.status, 'HALTED');
    assert.match(t3.assistantMessage.text, /#\[ignore\]/);

    // Turn 4: Reactive Agent DAG execution bound dynamically to the repo's compiled AGENTS.md skill
    const t4 = await processDialogueTurn(
      makeDialogueParams('/agent PR compliance and code audit workflow for storytold/figcraft', state)
    );
    assert.equal(t4.assistantMessage.status, 'VERIFIED');
    assert.match(t4.assistantMessage.text, /rules-for-agents-in-craft-repositories/);
  });
});
