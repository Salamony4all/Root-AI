// Runs every src/**/*.test.ts through node:test with the tsx loader.
// Cross-platform (no shell globbing, which cmd.exe does not expand) and stable
// when a single file fails: the exit code mirrors node:test's.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');

function collectTests(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      out.push(...collectTests(full));
    } else if (entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

const files = collectTests(srcDir).sort();
if (files.length === 0) {
  console.error('No test files found under src/');
  process.exit(1);
}

console.log(`Running ${files.length} test file(s) with node:test + tsx\n`);

// Serial on purpose: the 500-root perf gate in bottlenecks/stressSuite is
// load-sensitive (parallel workers push the heavy sentence past its budget).
const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', '--test-concurrency=1', ...files],
  { cwd: root, stdio: 'inherit' },
);

process.exit(result.status ?? 1);