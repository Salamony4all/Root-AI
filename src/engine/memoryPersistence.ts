/**
 * Mīzān Durable Cross-Session Memory Persistence (IndexedDB + Server + localStorage)
 *
 * Replaces fragile small-quota session state with a SHA-256 sealed durable snapshot
 * supporting IndexedDB (multi-MB browser storage), local Express disk checkpointing
 * (`/api/memory/snapshot`), and synchronous localStorage mirroring.
 */

import { DiscourseTurnRecord } from './chatContext';
import { DialogueMessage, SeedKnowledgeStore } from './dialogue';
import { SynthesizedToolContract } from './agenticAdapter';
import { VerifiedFact } from './factStore';
import { HornRule } from './generalReasoner';
import { canonicalStringify, sha256Hex } from './proof';
import { EntitySalienceRegister } from './pragmatics';
import { QuantTemporalStore } from './quantTemporal';
import { SerializedRootGraphSnapshot } from './rootGraphTransformer';
import { SituationWorldState } from './situationEngine';
import { InstalledMarkdownSkill } from './skillMdAdapter';
import { mizanApiFetch } from './apiSession';
import { compactThinkingTraceForStorage } from './crossLingual';

export interface MizanDurableSnapshot {
  version: 1 | 2;
  updatedAt: number;
  facts: VerifiedFact[];
  quantStore: QuantTemporalStore;
  seedStore?: SeedKnowledgeStore;
  situationState?: SituationWorldState;
  salienceRegister?: EntitySalienceRegister;
  registeredTools?: SynthesizedToolContract[];
  installedSkills?: InstalledMarkdownSkill[];
  lastToolContract?: SynthesizedToolContract | null;
  neuralSnapshot?: SerializedRootGraphSnapshot | null;
  customRules?: HornRule[];
  recentTurns?: DiscourseTurnRecord[];
  chatMessages?: DialogueMessage[];
  snapshotSha256?: string;
}

const LOCAL_STORAGE_KEY = 'mizan_persistent_knowledge_v1';
const IDB_NAME = 'mizan_durable_memory_db';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'primary';

export async function buildSealedDurableSnapshot(input: {
  facts: VerifiedFact[];
  quantStore: QuantTemporalStore;
  seedStore?: SeedKnowledgeStore;
  situationState?: SituationWorldState;
  salienceRegister?: EntitySalienceRegister;
  registeredTools?: SynthesizedToolContract[];
  installedSkills?: InstalledMarkdownSkill[];
  lastToolContract?: SynthesizedToolContract | null;
  neuralSnapshot?: SerializedRootGraphSnapshot | null;
  customRules?: HornRule[];
  recentTurns?: DiscourseTurnRecord[];
  chatMessages?: DialogueMessage[];
  updatedAt?: number;
}): Promise<MizanDurableSnapshot> {
  const compactMessages = (input.chatMessages ?? []).slice(-32).map((m) => ({
    ...m,
    // Preserve compact Arabic-spec audit trace & SHA-256 proof across reloads
    thinkingTrace: compactThinkingTraceForStorage(m.thinkingTrace),
  }));
  const payload = {
    version: 2 as const,
    updatedAt: input.updatedAt ?? Date.now(),
    facts: input.facts,
    quantStore: input.quantStore,
    seedStore: input.seedStore,
    situationState: input.situationState,
    salienceRegister: input.salienceRegister,
    registeredTools: input.registeredTools ?? [],
    installedSkills: input.installedSkills ?? [],
    lastToolContract: input.lastToolContract ?? null,
    neuralSnapshot: input.neuralSnapshot ?? null,
    customRules: input.customRules ?? [],
    recentTurns: (input.recentTurns ?? []).slice(-24),
    chatMessages: compactMessages,
  };
  const snapshotSha256 = await sha256Hex(
    canonicalStringify({
      version: payload.version,
      factsCount: payload.facts.length,
      factHashes: payload.facts.map((f) => f.proofHash),
      neuralEpochs: payload.neuralSnapshot?.trainedEpochs ?? 0,
      turnsCount: payload.recentTurns.length,
      customRulesCount: payload.customRules.length,
    })
  );
  return {
    ...payload,
    snapshotSha256,
  };
}

export function validateDurableSnapshot(raw: unknown): MizanDurableSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 && obj.version !== 2) return null;
  if (!Array.isArray(obj.facts)) return null;

  const snap = obj as unknown as MizanDurableSnapshot;

  // Sanitize any legacy ungrounded 2nd-person seed concepts (e.g. "your abilities" -> "Multiplicity")
  if (snap.seedStore && Array.isArray(snap.seedStore.grownConcepts)) {
    snap.seedStore = {
      ...snap.seedStore,
      grownConcepts: snap.seedStore.grownConcepts.filter(
        (c) =>
          !/\b(?:your|you|yourself)\b/i.test(c.arabicSurface ?? '') &&
          !/^Multiplicity\s*\(software\)$/i.test(c.term ?? '')
      ),
    };
  }

  // Filter out any legacy ungrounded Multiplicity chat turn while preserving all valid turns
  if (Array.isArray(snap.chatMessages)) {
    const cleaned: DialogueMessage[] = [];
    for (let i = 0; i < snap.chatMessages.length; i++) {
      const m = snap.chatMessages[i];
      const next = snap.chatMessages[i + 1];
      if (
        m.role === 'user' &&
        next &&
        next.role === 'assistant' &&
        /Multiplicity is a computer program/i.test(next.text ?? '')
      ) {
        i++; // skip both the user prompt and the legacy ungrounded reply
        continue;
      }
      if (m.role === 'assistant' && /Multiplicity is a computer program/i.test(m.text ?? '')) {
        continue;
      }
      cleaned.push(m);
    }
    snap.chatMessages = cleaned;
  }

  return snap;
}

function openMizanIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveSnapshotToIndexedDb(snapshot: MizanDurableSnapshot): Promise<boolean> {
  const db = await openMizanIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(snapshot, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadSnapshotFromIndexedDb(): Promise<MizanDurableSnapshot | null> {
  const db = await openMizanIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(validateDurableSnapshot(req.result));
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearIndexedDbSnapshot(): Promise<void> {
  const db = await openMizanIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadBestBrowserAndServerSnapshot(): Promise<MizanDurableSnapshot | null> {
  let localSnap: MizanDurableSnapshot | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) localSnap = validateDurableSnapshot(JSON.parse(raw));
    } catch {
      localSnap = null;
    }
  }

  const [idbSnap, serverSnap] = await Promise.all([
    loadSnapshotFromIndexedDb(),
    (async (): Promise<MizanDurableSnapshot | null> => {
      if (typeof fetch !== 'function' || typeof window === 'undefined') return null;
      try {
        const res = await mizanApiFetch('/api/memory/snapshot');
        if (!res.ok) return null;
        const json = (await res.json()) as { ok?: boolean; snapshot?: unknown };
        return json.ok ? validateDurableSnapshot(json.snapshot) : null;
      } catch {
        return null;
      }
    })(),
  ]);

  const candidates = [idbSnap, serverSnap, localSnap].filter(
    (s): s is MizanDurableSnapshot => Boolean(s)
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return candidates[0];
}

export async function persistDurableSnapshotAll(
  snapshot: MizanDurableSnapshot,
  syncToServer = true
): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore quota exceeded; IndexedDB handles multi-MB snapshots
    }
  }
  await saveSnapshotToIndexedDb(snapshot);
  if (syncToServer && typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      await mizanApiFetch('/api/memory/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot }),
      });
    } catch {
      // Offline / dev fallback
    }
  }
}

export async function clearDurableSnapshotAll(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  await clearIndexedDbSnapshot();
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      await mizanApiFetch('/api/memory/snapshot', { method: 'DELETE' });
    } catch {
      // Ignore
    }
  }
}
