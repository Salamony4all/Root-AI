import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_SESSION_FILES = 64;
const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024; // 4 MB

/**
 * Resolves a session-scoped snapshot file strictly inside `baseDir`,
 * rejecting any path traversal or malformed partition key.
 */
export function resolveSessionSnapshotPath(baseDir: string, sessionKey: string): string {
  const cleanDir = path.resolve(baseDir);
  const safeKey = sessionKey.trim();
  if (!/^[a-z0-9_-]{8,64}$/i.test(safeKey)) {
    throw new Error('Invalid session snapshot partition key.');
  }
  const fileName = `snapshot-${safeKey}.json`;
  const resolved = path.resolve(cleanDir, fileName);
  if (!resolved.startsWith(cleanDir + path.sep)) {
    throw new Error('Snapshot path escaped session directory.');
  }
  return resolved;
}

export function deriveSessionPartitionKey(rawIdentity: string, secret: Buffer): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`snapshot:${rawIdentity}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
}

export async function readSessionSnapshot(baseDir: string, sessionKey: string): Promise<unknown | null> {
  const filePath = resolveSessionSnapshotPath(baseDir, sessionKey);
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export async function writeSessionSnapshot(
  baseDir: string,
  sessionKey: string,
  snapshot: Record<string, unknown>
): Promise<void> {
  const cleanDir = path.resolve(baseDir);
  await fs.mkdir(cleanDir, { recursive: true });

  const serialized = JSON.stringify(snapshot);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SNAPSHOT_BYTES) {
    throw new Error('Snapshot payload exceeds maximum allowed size (4 MB).');
  }

  const filePath = resolveSessionSnapshotPath(cleanDir, sessionKey);
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, serialized, 'utf-8');
  await fs.rename(tmpPath, filePath);

  await pruneExcessSessionSnapshots(cleanDir, MAX_SESSION_FILES);
}

export async function deleteSessionSnapshot(baseDir: string, sessionKey: string): Promise<void> {
  const filePath = resolveSessionSnapshotPath(baseDir, sessionKey);
  try {
    await fs.unlink(filePath);
  } catch {
    // Snapshot may not exist
  }
}

async function pruneExcessSessionSnapshots(cleanDir: string, maxFiles: number): Promise<void> {
  try {
    const entries = await fs.readdir(cleanDir, { withFileTypes: true });
    const snapshotFiles = entries
      .filter((e) => e.isFile() && /^snapshot-[a-z0-9_-]+\.json$/i.test(e.name))
      .map((e) => path.resolve(cleanDir, e.name));

    if (snapshotFiles.length <= maxFiles) return;

    const stats = await Promise.all(
      snapshotFiles.map(async (file) => {
        try {
          const st = await fs.stat(file);
          return { file, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
    );

    const valid = stats
      .filter((s): s is { file: string; mtimeMs: number } => Boolean(s))
      .sort((a, b) => a.mtimeMs - b.mtimeMs);

    const toRemove = valid.slice(0, Math.max(0, valid.length - maxFiles));
    await Promise.all(
      toRemove.map(async ({ file }) => {
        if (file.startsWith(cleanDir + path.sep)) {
          await fs.unlink(file).catch(() => {});
        }
      })
    );
  } catch {
    // Best-effort bounded cleanup
  }
}
