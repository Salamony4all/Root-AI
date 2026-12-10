import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY, checkOntologyOpposition } from './arabicOntology';
import type { VerifiedFact } from './factStore';

function inFact(id: string, subject: string, place: string): VerifiedFact {
  return {
    id,
    clauseType: 'IN',
    verbRoot: 'IN',
    verbSurface: 'في',
    verbPattern: 'PREP_IN',
    subject,
    subjectRoot: subject,
    subjectPattern: 'N',
    subjectGender: 'M',
    subjectDefinite: false,
    subjectCaseType: 'Nom',
    object: place,
    objectRoot: place,
    objectPattern: 'N',
    objectGender: 'M',
    objectDefinite: false,
    objectCaseType: 'Gen',
    order: 'PREP_IN',
    sentence: `${subject} في ${place}`,
    proofHash: `hash-${id}`,
    committedAt: 0,
  } as unknown as VerifiedFact;
}

test('v7 disjoint places: same entity in two house parts halts', () => {
  const existing = inFact('f1', 'ولد', 'مطبخ');
  const conflict = checkOntologyOpposition({
    newVerbRoot: 'IN',
    subjectArabic: 'ولد',
    objectArabic: 'حمام',
    existingFacts: [existing],
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });
  assert.ok(conflict, 'expected disjoint-place conflict');
  assert.equal(conflict!.bridge.id, 'DISJOINT-PLACES');
  assert.equal(conflict!.conflictingFactId, 'f1');
});

test('v7 disjoint places: non-exclusive places do not conflict', () => {
  const existing = inFact('f1', 'ولد', 'مطبخ');
  const conflict = checkOntologyOpposition({
    newVerbRoot: 'IN',
    subjectArabic: 'ولد',
    objectArabic: 'بيت',
    existingFacts: [existing],
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });
  assert.equal(conflict, null);
});