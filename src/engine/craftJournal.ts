/**
 * ArtCraft deterministic command journal.
 *
 * Generic over the document state T (plain serializable data). Snapshots are
 * stored by reference with structural sharing — committing a new state that
 * reuses unchanged sub-objects keeps those exact references in history — and
 * are deep-frozen on capture so history cannot be mutated after the fact.
 * Every operation returns a NEW journal object; the input journal and its
 * entries are never mutated. Transaction flow:
 *
 *   begin(label) -> preview(candidate, invariant?) -> commit() | rollback()
 *
 * preview runs the invariant callback against the candidate; on failure
 * (ok:false, error list, or throw) the transaction auto-rolls-back: pending
 * is discarded and `present` is untouched. undo/redo walk committed entries.
 * verified: false — the journal records, Mohamed verifies.
 */

export interface JournalEntry<T> {
  id: number;
  label: string;
  before: T;
  after: T;
  diff: DiffSummary;
}
export interface PendingTransaction<T> {
  label: string;
  base: T;
  candidate: T | null;
}
export interface Journal<T> {
  present: T;
  past: JournalEntry<T>[];
  future: JournalEntry<T>[];
  pending: PendingTransaction<T> | null;
  nextId: number;
}
export interface DiffSummary {
  added: number;
  removed: number;
  changed: number;
  /** Changed leaf paths, capped at 64 entries; counts above are complete. */
  paths: string[];
  text: string;
}
export type InvariantResult = boolean | string[] | { ok: boolean; errors?: string[] };
export type InvariantCheck<T> = (candidate: T) => InvariantResult;
export interface PreviewResult<T> {
  ok: boolean;
  errors: string[];
  journal: Journal<T>;
  diff: DiffSummary | null;
}

const isPlainData = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep-freeze a snapshot in place (cycle-safe) and return it. */
export function freezeSnapshot<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== 'object' || value === null) return value;
  if (value instanceof Uint8Array) return value; // binary payloads are not frozen
  if (seen.has(value as object)) return value;
  seen.add(value as object);
  if (Array.isArray(value)) for (const v of value) freezeSnapshot(v, seen);
  else if (isPlainData(value)) for (const v of Object.values(value)) freezeSnapshot(v, seen);
  return Object.freeze(value);
}

export function createJournal<T>(initial: T): Journal<T> {
  return { present: freezeSnapshot(initial), past: [], future: [], pending: null, nextId: 1 };
}

/** Structural diff of two plain-data snapshots (reference-equal subtrees are
 *  skipped in O(1), which is what makes structural sharing observable). */
export function diffSummary(before: unknown, after: unknown): DiffSummary {
  let added = 0, removed = 0, changed = 0;
  const paths: string[] = [];
  const note = (p: string) => { if (paths.length < 64) paths.push(p || '(root)'); };
  const walk = (a: unknown, b: unknown, path: string): void => {
    if (Object.is(a, b)) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        if (i >= a.length) { added++; note(`${path}[${i}]`); }
        else if (i >= b.length) { removed++; note(`${path}[${i}]`); }
        else walk(a[i], b[i], `${path}[${i}]`);
      }
      return;
    }
    if (isPlainData(a) && isPlainData(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const p = path ? `${path}.${k}` : k;
        if (!(k in a)) { added++; note(p); }
        else if (!(k in b)) { removed++; note(p); }
        else walk(a[k], b[k], p);
      }
      return;
    }
    changed++; note(path);
  };
  walk(before, after, '');
  const text = added + removed + changed === 0
    ? 'no changes'
    : `+${added} -${removed} ~${changed}${paths.length ? ` (${paths.slice(0, 8).join(', ')}${paths.length > 8 ? ', …' : ''})` : ''}`;
  return { added, removed, changed, paths, text };
}

export function journalBegin<T>(journal: Journal<T>, label: string): Journal<T> {
  if (journal.pending) throw new Error(`journal: transaction "${journal.pending.label}" already open (HALT)`);
  return { ...journal, pending: { label, base: journal.present, candidate: null } };
}

/**
 * Stage a candidate and run the invariant check. On invariant failure the
 * transaction is auto-rolled-back (pending cleared, present unchanged) and
 * ok:false with the errors is returned. Without an open transaction one is
 * begun implicitly with `label`.
 */
export function journalPreview<T>(
  journal: Journal<T>,
  candidate: T,
  invariant?: InvariantCheck<T>,
  label = 'preview',
): PreviewResult<T> {
  const open = journal.pending ? journal : journalBegin(journal, label);
  const frozen = freezeSnapshot(candidate);
  let errors: string[] = [];
  if (invariant) {
    try {
      const r = invariant(frozen);
      if (r === false) errors = ['invariant check failed'];
      else if (Array.isArray(r)) errors = r;
      else if (typeof r === 'object' && !r.ok) errors = r.errors?.length ? r.errors : ['invariant check failed'];
    } catch (e) {
      errors = [e instanceof Error ? e.message : String(e)];
    }
  }
  if (errors.length) {
    return { ok: false, errors, journal: { ...open, pending: null }, diff: null };
  }
  const diff = diffSummary(open.present, frozen);
  return {
    ok: true, errors: [], diff,
    journal: { ...open, pending: { ...open.pending!, candidate: frozen } },
  };
}

/** Commit the previewed candidate (or `candidate` if given, previewing it
 *  first with the invariant). Throws on invariant failure after rollback. */
export function journalCommit<T>(
  journal: Journal<T>,
  candidate?: T,
  invariant?: InvariantCheck<T>,
  label?: string,
): Journal<T> {
  let j = journal;
  if (candidate !== undefined) {
    const p = journalPreview(j, candidate, invariant, label ?? 'commit');
    if (!p.ok) throw new Error(`journal: invariant failed, rolled back: ${p.errors.join('; ')} (HALT)`);
    j = p.journal;
  }
  if (!j.pending) throw new Error('journal: commit without begin/preview (HALT)');
  if (j.pending.candidate === null) throw new Error('journal: commit without a previewed candidate (HALT)');
  const entry: JournalEntry<T> = {
    id: j.nextId,
    label: label ?? j.pending.label,
    before: j.present,
    after: j.pending.candidate,
    diff: diffSummary(j.present, j.pending.candidate),
  };
  return {
    present: entry.after,
    past: [...j.past, entry],
    future: [],
    pending: null,
    nextId: j.nextId + 1,
  };
}

/** Discard the open transaction; present is untouched. No-op if none open. */
export function journalRollback<T>(journal: Journal<T>): Journal<T> {
  return journal.pending ? { ...journal, pending: null } : journal;
}

export function journalUndo<T>(journal: Journal<T>): Journal<T> {
  if (journal.pending) throw new Error('journal: undo during open transaction (HALT)');
  const entry = journal.past[journal.past.length - 1];
  if (!entry) return journal;
  return {
    ...journal,
    present: entry.before,
    past: journal.past.slice(0, -1),
    future: [entry, ...journal.future],
  };
}
export function journalRedo<T>(journal: Journal<T>): Journal<T> {
  if (journal.pending) throw new Error('journal: redo during open transaction (HALT)');
  const entry = journal.future[0];
  if (!entry) return journal;
  return {
    ...journal,
    present: entry.after,
    past: [...journal.past, entry],
    future: journal.future.slice(1),
  };
}
export const canUndo = <T>(j: Journal<T>): boolean => j.past.length > 0;
export const canRedo = <T>(j: Journal<T>): boolean => j.future.length > 0;

export interface JournalHistoryItem {
  id: number; label: string; diff: DiffSummary; direction: 'past' | 'future';
}
export function journalHistory<T>(journal: Journal<T>): {
  items: JournalHistoryItem[]; canUndo: boolean; canRedo: boolean; pendingLabel: string | null;
} {
  return {
    items: [
      ...journal.past.map((e) => ({ id: e.id, label: e.label, diff: e.diff, direction: 'past' as const })),
      ...journal.future.map((e) => ({ id: e.id, label: e.label, diff: e.diff, direction: 'future' as const })),
    ],
    canUndo: canUndo(journal),
    canRedo: canRedo(journal),
    pendingLabel: journal.pending?.label ?? null,
  };
}
