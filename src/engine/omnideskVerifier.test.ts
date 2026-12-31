import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approveCard, buildApprovalCard, specifyCommand } from './omnideskVerifier';

// Smoke set, authored knowing the grammar — labelled smoke, not sealed.
// False-action criterion: no question/negation/ambiguous/mention case
// may become approvable, and approval is required for every execution.
const FALSE_ACTION_CASES = [
  'what on my phone?',
  'What is open on my pc?',
  "don't open YouTube on my phone",
  'delete it',
  'open it on my phone',
  'the delete key is broken',
  'how do I delete a file?',
  'هل تفتح يوتيوب؟',
];

test('omnidesk verifier: specified command needs approval, then executable', () => {
  const card = buildApprovalCard('open YouTube on my phone');
  assert.equal(card.spec.status, 'SPECIFIED');
  assert.equal(card.spec.root, 'ف-ت-ح');
  assert.equal(card.spec.device, 'phone');
  assert.equal(card.spec.target, 'YouTube');
  assert.equal(card.verified, false);
  assert.equal(approveCard(card, 'reject'), null);
  const exe = approveCard(card, 'approve');
  assert.equal(exe?.action, 'open');
  assert.equal(exe?.approvedBy, 'user');
});

test('omnidesk verifier: false-action smoke — none approvable', () => {
  for (const seed of FALSE_ACTION_CASES) {
    const card = buildApprovalCard(seed);
    assert.equal(card.approvable, false, seed);
    assert.equal(approveCard(card, 'approve'), null, seed);
  }
});

test('omnidesk verifier: high risk typed, Arabic command specified', () => {
  assert.equal(specifyCommand('delete report.pdf on my pc').risk, 'high');
  const ar = specifyCommand('افتح يوتيوب على هاتفي');
  assert.equal(ar.status, 'SPECIFIED');
  assert.equal(ar.device, 'phone');
  const partial = specifyCommand('send');
  assert.equal(partial.status, 'PARTIAL');
  assert.ok(partial.unresolved.includes('missing target'));
});
