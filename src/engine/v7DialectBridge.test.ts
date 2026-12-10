import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeArabicDialect } from './dialectNormalizer';
import { V7_BRIDGE_FUNCTION_WORDS } from './v7DialectBridge.generated';

test('v7 bridge: pronouns/function words normalize to MSA', () => {
  const r = normalizeArabicDialect('إنت كتبت الدرس');
  assert.match(r.normalizedArabic, /أنت كتبت الدرس/);
  assert.ok(r.rewrites.some((x) => x.normalized === 'أنت'), 'rewrite recorded');
});

test('v7 bridge: إحنا -> نحن', () => {
  const r = normalizeArabicDialect('إحنا في البيت');
  assert.match(r.normalizedArabic, /نحن في البيت/);
});

test('v7 bridge: MSA-safe forms are untouched', () => {
  const r = normalizeArabicDialect('الآن كتبت الدرس');
  assert.equal(r.normalizedArabic, 'الآن كتبت الدرس');
});

test('v7 bridge map: populated, no identity entries', () => {
  const keys = Object.keys(V7_BRIDGE_FUNCTION_WORDS);
  assert.ok(keys.length > 100, `only ${keys.length} entries`);
  for (const k of keys) assert.notEqual(k, V7_BRIDGE_FUNCTION_WORDS[k], `identity: ${k}`);
});