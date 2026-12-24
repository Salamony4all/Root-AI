import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TREE_MODALITIES,
  growTreeGeneration,
  growTreeNode,
  plantRootIntelligenceTree,
  sealRootIntelligenceTreeCertificate,
  verifyFixedRootConservation,
} from '../src/engine/rootIntelligenceTree';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';

test('RIT-1: Plants immutable Fixed Arabic Root from English/Arabic seeds and branches all 5 modalities', () => {
  const enTree = plantRootIntelligenceTree({
    seedText: 'knowledge builds tools and design',
    corpus: DEFAULT_LEXICON,
  });
  const enTreeRepeat = plantRootIntelligenceTree({
    seedText: 'knowledge builds tools and design',
    corpus: DEFAULT_LEXICON,
  });

  // Deterministic fixed-root prime & genesis anchor
  assert.equal(enTree.fixedRoot.root, enTreeRepeat.fixedRoot.root);
  assert.equal(enTree.fixedRoot.rootPrime, enTreeRepeat.fixedRoot.rootPrime);
  assert.equal(enTree.fixedRoot.genesisHash, enTreeRepeat.fixedRoot.genesisHash);
  assert.ok(enTree.fixedRoot.rootPrime >= 2n, 'Fixed root must map to a valid prime >= 2');
  assert.ok(enTree.fixedRoot.formBitmask > 0, 'Fixed root must have non-zero form bitmask');

  // Arabic seed planting + explicit root planting
  const arTree = plantRootIntelligenceTree({
    seedText: 'العلم يصنع الأدوات',
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(arTree.fixedRoot.root, 'ع-ل-م');

  const explicitTree = plantRootIntelligenceTree({
    seedText: 'ك-ت-ب',
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(explicitTree.fixedRoot.root, 'ك-ت-ب');

  // Generation 1 spawns all 5 modalities (TEXT, TOOL, DESIGN, CODE, LOGIC)
  const depth1Nodes = enTree.nodeOrder
    .map((id) => enTree.nodes[id])
    .filter((n) => n.depth === 1);
  assert.equal(depth1Nodes.length, ALL_TREE_MODALITIES.length);

  for (const mod of ALL_TREE_MODALITIES) {
    const node = depth1Nodes.find((n) => n.modality === mod);
    assert.ok(node, `Missing modality branch ${mod} at depth 1`);
    assert.ok(node.payload, `Missing payload for modality ${mod}`);
    assert.equal(node.payload.kind, mod);
    assert.equal(node.radicalSignature % enTree.fixedRoot.rootPrime, 0n);

    if (node.payload.kind === 'TEXT') {
      assert.ok(node.payload.arabicClause.length > 0);
      assert.ok(node.payload.englishClause.length > 0);
      assert.ok(node.payload.childRoots.length > 0);
    } else if (node.payload.kind === 'TOOL') {
      assert.ok(node.payload.toolName.length > 0);
      assert.ok(node.payload.outputMetrics.length >= 3);
      assert.equal(JSON.parse(node.payload.toolCallJson).tool, node.payload.toolName);
    } else if (node.payload.kind === 'DESIGN') {
      assert.ok(
        node.payload.svgPrimitives.length >= 4,
        'Design branch must emit parametric SVG primitives'
      );
      assert.ok(node.payload.symmetryOrder >= 3);
      assert.ok(node.payload.accentHex.startsWith('#'));
      assert.ok(node.payload.cssTokens.length >= 2);
    } else if (node.payload.kind === 'CODE') {
      assert.ok(node.payload.snippet.includes('export interface'));
      assert.ok(node.payload.snippet.includes(enTree.fixedRoot.rootPrime.toString()));
      assert.ok(node.payload.invariants.length >= 2);
    } else if (node.payload.kind === 'LOGIC') {
      assert.ok(node.payload.formalRule.includes(enTree.fixedRoot.root));
      assert.ok(node.payload.reflectionBalanceBChi > 0.9);
      assert.equal(node.payload.gcdWithFixedRoot, enTree.fixedRoot.rootPrime.toString());
    }
  }
});

test('RIT-2: Unbounded deep growth (depth >= 12 and 50+ nodes) strictly conserves Fixed Root and seals TCB proof', async () => {
  let tree = plantRootIntelligenceTree({
    seedText: 'knowledge creates geometric tools',
    corpus: DEFAULT_LEXICON,
  });
  const originalRoot = tree.fixedRoot.root;
  const originalPrime = tree.fixedRoot.rootPrime;
  const originalHash = tree.fixedRoot.genesisHash;
  const originalBitmask = tree.fixedRoot.formBitmask;

  // 1) Deep linear spine growth to depth 13+ (proving zero artificial depth cap)
  let tipId = tree.nodeOrder
    .map((id) => tree.nodes[id])
    .find((n) => n.depth === 1 && n.modality === 'TEXT')!.id;

  for (let step = 0; step < 12; step++) {
    const mod = ALL_TREE_MODALITIES[step % ALL_TREE_MODALITIES.length];
    tree = growTreeNode(tree, tipId, [mod], DEFAULT_LEXICON);
    const grownParent = tree.nodes[tipId];
    assert.ok(grownParent.childIds.length >= 1);
    tipId = grownParent.childIds[grownParent.childIds.length - 1];
  }
  assert.ok(tree.maxDepth >= 13, `Expected depth >= 13, got ${tree.maxDepth}`);

  // 2) Multi-wave breadth growth across 6 generations (reaching 50+ nodes)
  for (let wave = 0; wave < 6; wave++) {
    tree = growTreeGeneration(tree, {
      corpus: DEFAULT_LEXICON,
      maxFrontierPerWave: 2,
      modalities: ALL_TREE_MODALITIES,
    });
  }
  assert.ok(
    tree.nodeOrder.length >= 50,
    `Expected >= 50 nodes after 6 waves, got ${tree.nodeOrder.length}`
  );

  // Fixed Root must remain 100% immutable
  assert.equal(tree.fixedRoot.root, originalRoot);
  assert.equal(tree.fixedRoot.rootPrime, originalPrime);
  assert.equal(tree.fixedRoot.genesisHash, originalHash);
  assert.equal(tree.fixedRoot.formBitmask, originalBitmask);

  // Conservation invariant across EVERY single node at EVERY depth
  const audit = verifyFixedRootConservation(tree);
  assert.equal(audit.conserved, true);
  assert.equal(audit.violations.length, 0);
  assert.equal(audit.checkedNodes, tree.nodeOrder.length);
  for (const id of tree.nodeOrder) {
    const node = tree.nodes[id];
    assert.equal(
      node.radicalSignature % originalPrime,
      0n,
      `Node ${node.id} at depth ${node.depth} violated p(r₀) | rad(v)`
    );
  }

  // Cryptographic TCB seal
  const cert = await sealRootIntelligenceTreeCertificate(tree);
  assert.equal(cert.kind, 'CRITICAL_BALANCE_PROOF');
  assert.equal(cert.digest.length, 64);
  assert.ok(cert.derivationSteps.length >= 3);
});

test('RIT-3: Chat commands /grow, /grow more, /انبت, and /انبت المزيد grow unboundedly with fixed root conservation', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  // 1) English /grow seed
  const turn1 = await processDialogueTurn({
    userInput: '/grow knowledge builds tools and design',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn1.assistantMessage.status, 'VERIFIED');
  assert.equal(turn1.assistantMessage.proofCertificate?.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(turn1.nextState.activeRootIntelligenceTree);
  const tree1 = turn1.nextState.activeRootIntelligenceTree!;
  assert.equal(tree1.maxDepth, 1);
  assert.ok(turn1.assistantMessage.text.includes('Fixed Root'));
  state = turn1.nextState;

  // 2) /grow more expands depth while keeping fixedRoot identical
  const turn2 = await processDialogueTurn({
    userInput: '/grow more',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn2.assistantMessage.status, 'VERIFIED');
  assert.equal(turn2.assistantMessage.proofCertificate?.kind, 'CRITICAL_BALANCE_PROOF');
  const tree2 = turn2.nextState.activeRootIntelligenceTree!;
  assert.equal(tree2.fixedRoot.root, tree1.fixedRoot.root);
  assert.equal(tree2.fixedRoot.rootPrime, tree1.fixedRoot.rootPrime);
  assert.ok(tree2.maxDepth > tree1.maxDepth);
  assert.ok(tree2.nodeOrder.length > tree1.nodeOrder.length);
  state = turn2.nextState;

  // 3) Arabic /انبت plants Arabic seed and /انبت المزيد grows another unbounded wave
  const turn3 = await processDialogueTurn({
    userInput: '/انبت العلم يبني التصميم',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn3.assistantMessage.status, 'VERIFIED');
  const tree3 = turn3.nextState.activeRootIntelligenceTree!;
  assert.equal(tree3.fixedRoot.root, 'ع-ل-م');
  assert.ok(turn3.assistantMessage.text.includes('شجرة ذكاء الجذر'));
  state = turn3.nextState;

  const turn4 = await processDialogueTurn({
    userInput: '/انبت المزيد',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn4.assistantMessage.status, 'VERIFIED');
  const tree4 = turn4.nextState.activeRootIntelligenceTree!;
  assert.equal(tree4.fixedRoot.root, 'ع-ل-م');
  assert.equal(tree4.fixedRoot.rootPrime, tree3.fixedRoot.rootPrime);
  assert.ok(tree4.maxDepth > tree3.maxDepth);
  assert.ok(verifyFixedRootConservation(tree4).conserved);
});
