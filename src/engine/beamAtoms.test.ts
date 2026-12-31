/**
 * Beam-algebra atoms — authored smoke tests (not sealed validation).
 * Sealed comparison vs clauseParser logged in results file: beam
 * document atoms did NOT beat clauseParser on fresh Arabic, so live
 * wiring is only atomsFromClauseProof (zero extra beam cost).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { composeClauseProof } from './clauseProof';
import { atomsFromClauseProof, parseDocumentClaimsBeam } from './beamAtoms';

test('DIS winner mints typed unverified atom', () => {
  const atoms = atomsFromClauseProof(
    composeClauseProof('كتب الطالب الدرس', DEFAULT_LEXICON), 'smoke', 'STRUCTURED');
  assert.equal(atoms.length, 1);
  assert.deepEqual(atoms[0].args, ['طالب', 'درس']);
  assert.equal(atoms[0].verified, false);
  assert.ok(atoms[0].root.includes('-'));
});

test('indeclinable tie mints nothing, named unresolved', () => {
  const tie = parseDocumentClaimsBeam('ضرب موسى عيسى.', 'smoke', 'STRUCTURED', DEFAULT_LEXICON);
  assert.equal(tie.atoms.length, 0);
  assert.equal(tie.chunks.tie, 1);
  assert.equal(tie.unresolved.length, 1);
});

test('garbage never verified', () => {
  const halt = parseDocumentClaimsBeam('الدرس الدرس الدرس الدرس.', 'smoke', 'STRUCTURED', DEFAULT_LEXICON);
  assert.ok(halt.atoms.every((a) => a.verified === false));
});
