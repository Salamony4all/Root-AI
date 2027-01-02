/**
 * Drop 3B — Brain → Body Autonomous Loop (`craftBrainLoop.ts`).
 *
 * Closes the reverse direction of Mīzān's nervous system: perceived
 * SoilAtoms persist in live workspace state across turns, plain
 * EN/AR follow-up questions reason over them through Tabayyun /
 * audit.cross_modal without a Craft command prefix, and when a
 * MUTASHABIH / Furqan gap can be resolved by perception on an
 * attached artifact, the brain autonomously dispatches at most 2
 * Craft tools (no-repeat set, explicit trace) and answers in the
 * same turn.
 *
 * Epistemic honesty: perceived atoms stay verified:false
 * (STRUCTURED tier) and are NEVER written into VerifiedFactStore.
 * Missing scale / unmeasurable gaps abstain (MUTASHABIH) with the
 * exact missing measurement named; unrelated dialogue passes
 * through untouched (null) so general reasoning is never hijacked.
 */

import {
  auditCrossModal, compilePerceptionToSoilAtoms, compileTextSpec,
  countEntity, stripArabicPrefixes,
  type AuditCrossModalInput, type CrossModalAudit,
  type CrossModalConstraint, type PerceptionRecord,
} from './craftBrainBridge';
import { entityMatchKey } from './tabayyun';
import { normalizeSoilKey, type SoilAtom } from './soilIr';

// ------------------------------------------------------------- workspace

export interface BrainLoopArtifact {
  id: string;
  fileName: string;
  mimeType: string;
  toolOrigin?: string;
  perception?: PerceptionRecord;
}

/** Structural view of CraftWorkspaceState (avoids a circular import
 *  with craftRuntime; the real workspace satisfies this shape). */
export interface BrainLoopWorkspace {
  artifacts: BrainLoopArtifact[];
  activeArtifactId: string | null;
  /** Perceived SoilAtoms persisted across turns (verified:false). */
  perceivedAtoms?: SoilAtom[];
  lastAudit?: CrossModalAudit | null;
  craftBrainState?: { perception?: PerceptionRecord[] } | null;
  craftSolidState?: unknown;
  craftScene3dState?: unknown;
}

export interface BrainToolOutcome<W extends BrainLoopWorkspace> {
  workspace: W;
  ok: boolean;
  summary?: string;
  perception?: PerceptionRecord;
}

/** Injected by dialogue/runtime: runs one Craft tool on the workspace
 *  (parseCraftCommandIntent + executeCraftCommand there). */
export type BrainToolExecutor<W extends BrainLoopWorkspace> = (
  tool: string, workspace: W, artifactId?: string,
) => Promise<BrainToolOutcome<W>>;

export interface AutonomousTraceEntry {
  tool: string;
  artifactId: string;
  reason: string;
  atomCount: number;
}

export interface BrainLoopResult<W extends BrainLoopWorkspace> {
  workspace: W;
  verdict: CrossModalAudit['verdict'];
  answerEn: string;
  answerAr: string;
  audit: CrossModalAudit | null;
  autonomousTrace: AutonomousTraceEntry[];
  verified: false;
}

// ------------------------------------------------------- atom persistence

export function perceivedAtomKey(a: SoilAtom): string {
  return `${a.provenance.source}|${a.predicate}|${a.args.join(',')}|${a.polarity}`
    + `|${a.attr ? `${a.attr.value}${a.attr.unit}±${a.attr.uncertainty ?? 0}` : ''}`;
}

export function dedupePerceivedAtoms(atoms: readonly SoilAtom[]): SoilAtom[] {
  const seen = new Set<string>();
  return atoms.filter((a) => {
    const key = perceivedAtomKey(a);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Append atoms to the persistent perceived store (deduplicated by
 *  source/predicate/args/value/unit). Returns how many were new. */
export function appendPerceivedAtoms(
  workspace: BrainLoopWorkspace, atoms: readonly SoilAtom[],
): number {
  const before = workspace.perceivedAtoms ?? [];
  const merged = dedupePerceivedAtoms([...before, ...atoms]);
  workspace.perceivedAtoms = merged.slice(-240);
  return merged.length - before.length;
}

/** Compile one perception tool result into persisted perceived atoms. */
export function recordPerceptionAtoms(
  workspace: BrainLoopWorkspace, record: PerceptionRecord,
): number {
  const compiled = compilePerceptionToSoilAtoms({ visionResults: [record] });
  return appendPerceivedAtoms(workspace, compiled.atoms);
}

/** All perceived atoms available for reasoning: the persisted store
 *  plus any perception records captured before this store existed. */
export function collectPerceivedAtoms(workspace: BrainLoopWorkspace): SoilAtom[] {
  const records: PerceptionRecord[] = [
    ...(workspace.craftBrainState?.perception ?? []),
    ...workspace.artifacts.map((a) => a.perception).filter(
      (p): p is PerceptionRecord => !!p),
  ];
  const fromRecords = records.length
    ? compilePerceptionToSoilAtoms({ visionResults: records }).atoms : [];
  return dedupePerceivedAtoms([...(workspace.perceivedAtoms ?? []), ...fromRecords]);
}

// ------------------------------------------------------------ query parse

export interface BrainQuery {
  kind: 'count' | 'attr' | 'constraint' | 'claim' | 'watertight' | 'stability'
    | 'arithmetic' | 'compare' | null;
  entity?: string;
  attr?: string;
  constraint?: CrossModalConstraint;
  /** Gap keywords that may justify autonomous perception. */
  gap: Array<'table' | 'vectors' | 'solid' | 'lines' | 'image-audit' | 'compare' | 'stability'>;
}

const ATTR_Q: Array<[RegExp, string]> = [
  [/\b(height|tall)\b|ارتفاع/, 'height'],
  [/\bwidth\b|عرض/, 'width'],
  [/\bdepth\b|عمق/, 'depth'],
  [/\blength\b|طول/, 'length'],
  [/\barea\b|مساحة/, 'area'],
  [/\bvolume\b|حجم/, 'volume'],
];
const NUM_UNIT_Q = /(-?\d+(?:\.\d+)?)\s*(m\^2|m2|m\^3|m3|mm|cm|km|meters?|metres?|liters?|litres?|متر\s*مربع|متر\s*مكعب|متر|أمتار|مم|سم|لتر|m|l)(?![\u0621-\u064aA-Za-z])/i;
const UNIT_Q: Record<string, string> = {
  m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm', 'متر': 'm', 'أمتار': 'm',
  mm: 'mm', cm: 'cm', km: 'km', 'مم': 'mm', 'سم': 'cm',
  m2: 'm^2', 'm^2': 'm^2', 'متر مربع': 'm^2', m3: 'm^3', 'm^3': 'm^3',
  'متر مكعب': 'm^3', l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l', 'لتر': 'l',
};

export function parseBrainQuery(input: string): BrainQuery {
  const text = input.trim();
  const gap: BrainQuery['gap'] = [];
  if (/\b(invoice|boq|table|arithmetic|billing|price|qty|quantity)\b|فاتورة|جدول الكميات|حساب|أسعار/i.test(text))
    gap.push('table');
  if (/\b(geometry|scale|vector|wall lengths?|drawing dimensions?)\b|هندسة|مقياس|أبعاد المخطط/i.test(text))
    gap.push('vectors');
  if (/\b(volume|watertight|dimensions?|solid|mesh)\b|حجم|مجسم|أبعاد النموذج/i.test(text))
    gap.push('solid');
  if (/\b(lines?|border|layout)\b|خطوط|حدود/i.test(text)) gap.push('lines');
  if (/\b(contrast|image quality|photo quality)\b|تباين|جودة الصورة/i.test(text))
    gap.push('image-audit');
  if (/\b(compare|against|match|matches|consistent)\b|قارن|يطابق|تطابق/i.test(text))
    gap.push('compare');
  if (/\b(stable|stability|tip over|tipping|center of gravity|centre of gravity)\b|مستقر|الاستقرار|الانقلاب|مركز الثقل/i.test(text))
    gap.push('stability');

  // Count question: "How many doors...?" / "كم عدد الأبواب؟"
  let m = text.match(/\bhow many\s+([a-z][a-z-]*?)\b/i);
  if (m) return { kind: 'count', entity: countEntity(m[1]), attr: 'count', gap };
  m = text.match(/كم\s+عدد\s+([\u0621-\u064a]+)/);
  if (m) {
    const noun = stripArabicPrefixes(m[1]);
    const bridged = entityMatchKey(noun);
    return { kind: 'count', entity: bridged === noun ? noun : bridged, attr: 'count', gap };
  }

  const attr = ATTR_Q.find(([re]) => re.test(text))?.[1];
  const numUnit = text.match(NUM_UNIT_Q);
  const watertight = /\bwatertight\b|مُحْكَم الإغلاق|محكم الإغلاق|مغلق تماما/i.test(text);

  // Exceed / under constraint question (EN + AR), entity structural.
  const exceeds = /\b(exceed|exceeds|over|above|more than|taller than)\b|يتجاوز|أكثر من/i.test(text);
  const under = /\b(under|below|less than|within|at most)\b|أقل من|لا يتجاوز/i.test(text);
  if (numUnit && (exceeds || under)) {
    const unit = UNIT_Q[numUnit[2].toLowerCase().replace(/\s+/g, ' ')] ?? numUnit[2];
    let entity = 'subject';
    const enEnt = text.match(/\bdoes\s+(?:the\s+)?([a-z][a-z\s-]*?)\s+(?:exceed|go over)\b/i)
      ?? text.match(/\bis\s+(?:the\s+)?([a-z][a-z\s-]*?)\s+(?:under|below|over|above)\b/i);
    const arEnt = text.match(/(?:يتجاوز|يقل عن)\s+(?:ال)?([\u0621-\u064a]+)/);
    if (enEnt && !/^(it|this|that)$/i.test(enEnt[1].trim()))
      entity = normalizeSoilKey(enEnt[1]) || 'subject';
    else if (/\bsolid\b|مجسم/i.test(text)) entity = 'solid';
    else if (arEnt) entity = stripArabicPrefixes(arEnt[1]);
    else if (watertight || /\bsolid\b|مجسم/i.test(text)) entity = 'solid';
    const cAttr = attr ?? (unit === 'l' || unit === 'm^3' ? 'volume' : 'height');
    return {
      kind: watertight ? 'watertight' : 'constraint', entity, attr: cAttr,
      constraint: {
        entity, attr: cAttr, op: '<=', value: Number(numUnit[1]), unit,
        source: 'user-question',
      },
      gap,
    };
  }
  if (watertight) return { kind: 'watertight', entity: 'solid', attr: 'volume', gap };
  if (gap.includes('stability'))
    return { kind: 'stability', entity: 'solid', attr: 'tipping_margin', gap };
  if (gap.includes('table') && /\b(check|audit|verify|arithmetic|correct)\b|دقق|تحقق|صحيح/i.test(text))
    return { kind: 'arithmetic', gap };
  if (gap.includes('compare')) return { kind: 'compare', attr, gap };
  if (attr && /\?|؟|\bwhat\b|\bhow\b|ما|كم/i.test(text)) {
    const enEnt = text.match(new RegExp(
      `\\b(?:${attr})\\s+of\\s+(?:the\\s+)?([a-z][a-z\\s-]*?)(?:\\?|$)`, 'i'));
    return {
      kind: 'attr', attr,
      entity: enEnt ? normalizeSoilKey(enEnt[1]) || 'subject' : 'subject', gap,
    };
  }
  // Declarative claim / spec (compileTextSpec decides).
  const spec = compileTextSpec(text);
  if (spec.atoms.length || spec.constraints.length) {
    const a = spec.atoms[0];
    return {
      kind: 'claim',
      entity: a?.args[0] ?? spec.constraints[0]?.entity,
      attr: a?.attr?.name ?? spec.constraints[0]?.attr,
      gap,
    };
  }
  return { kind: null, gap };
}

// ------------------------------------------------- autonomous dispatch

interface DispatchCandidate {
  tool: string; artifactId: string; reason: string;
}

function dispatchCandidates<W extends BrainLoopWorkspace>(
  query: BrainQuery, workspace: W, perceived: SoilAtom[],
): DispatchCandidate[] {
  const out: DispatchCandidate[] = [];
  const pdf = [...workspace.artifacts].reverse()
    .find((a) => a.mimeType === 'application/pdf');
  const image = [...workspace.artifacts].reverse()
    .find((a) => a.mimeType.startsWith('image/'));
  const solidArt = [...workspace.artifacts].reverse().find((a) =>
    /\.(stl|obj|gltf|glb)$/i.test(a.fileName) || a.toolOrigin?.startsWith('solid3d.'));
  const hasAttr = (attr: string) => perceived.some((a) => a.attr?.name === attr);
  const hasCount = perceived.some((a) => a.attr?.name === 'count');

  if (pdf && (query.gap.includes('table') || query.kind === 'arithmetic'
    || (query.kind === 'count' && !hasCount)
    || (query.kind === 'claim' && query.attr === 'count' && !hasCount)))
    out.push({
      tool: 'pdf.extract_tables', artifactId: pdf.id,
      reason: `gap: table/BOQ/count data not yet perceived from ${pdf.fileName}`,
    });
  if (pdf && query.gap.includes('vectors'))
    out.push({
      tool: 'pdf.extract_vectors', artifactId: pdf.id,
      reason: `gap: drawing geometry/scale not yet perceived from ${pdf.fileName}`,
    });
  const solidMissing = query.kind === 'watertight'
    || (query.attr !== undefined && ['volume', 'width', 'height', 'depth'].includes(query.attr)
      && !hasAttr(query.attr))
    || query.gap.includes('solid');
  if ((workspace.craftSolidState || solidArt) && query.gap.includes('stability')
    && !hasAttr('tipping_margin'))
    out.push({
      tool: 'sim.stability', artifactId: solidArt?.id ?? 'solid3d-state',
      reason: 'gap: stability/tipping margin not yet perceived from the active solid',
    });
  if ((workspace.craftSolidState || solidArt) && solidMissing
    && !query.gap.includes('stability')
    && !(hasAttr('volume') && perceived.some((a) => a.predicate === 'watertight')))
    out.push({
      tool: 'solid3d.inspect', artifactId: solidArt?.id ?? 'solid3d-state',
      reason: 'gap: solid dimensions/volume/watertight not yet perceived',
    });
  if (image && query.gap.includes('lines'))
    out.push({
      tool: 'vision.lines', artifactId: image.id,
      reason: `gap: line/border layout not yet perceived from ${image.fileName}`,
    });
  if (image && query.gap.includes('image-audit'))
    out.push({
      tool: 'vision.audit', artifactId: image.id,
      reason: `gap: image quality not yet perceived from ${image.fileName}`,
    });
  if (query.gap.includes('compare') && workspace.artifacts.length >= 2
    && perceived.length > 0)
    out.push({
      tool: 'audit.cross_modal',
      artifactId: workspace.activeArtifactId ?? workspace.artifacts[workspace.artifacts.length - 1].id,
      reason: 'gap: multi-artifact comparison requested',
    });
  return out;
}

/**
 * Dispatch at most 2 autonomous Craft tools to resolve a perception
 * gap. No-repeat set on (tool, artifactId) makes loops impossible.
 * Every output is compiled into persisted perceivedAtoms.
 */
export async function dispatchAutonomousCraftForGap<W extends BrainLoopWorkspace>(
  query: BrainQuery, workspace: W, executeTool: BrainToolExecutor<W>,
): Promise<{ workspace: W; trace: AutonomousTraceEntry[] }> {
  let ws = workspace;
  const trace: AutonomousTraceEntry[] = [];
  const done = new Set<string>();
  for (let step = 0; step < 2; step++) {
    const perceived = collectPerceivedAtoms(ws);
    const candidate = dispatchCandidates(query, ws, perceived)
      .find((c) => !done.has(`${c.tool}|${c.artifactId}`));
    if (!candidate) break;
    done.add(`${candidate.tool}|${candidate.artifactId}`);
    const before = collectPerceivedAtoms(ws).length;
    let outcome: BrainToolOutcome<W>;
    try {
      outcome = await executeTool(candidate.tool, ws, candidate.artifactId);
    } catch {
      break; // tool HALT: abstain honestly below, never fabricate
    }
    ws = outcome.workspace;
    if (outcome.perception) {
      recordPerceptionAtoms(ws, outcome.perception);
      // Keep the record itself so BOQ arithmetic can re-audit rows.
      const brain = (ws.craftBrainState ??= { perception: [] });
      brain.perception = [...(brain.perception ?? [])
        .filter((r) => r.tool !== outcome.perception!.tool), outcome.perception];
    }
    // Runtime executors capture perception into brain state / artifact;
    // fold whatever appeared into the persistent store.
    appendPerceivedAtoms(ws, collectPerceivedAtoms(ws));
    trace.push({
      tool: candidate.tool, artifactId: candidate.artifactId,
      reason: candidate.reason,
      atomCount: Math.max(0, collectPerceivedAtoms(ws).length - before),
    });
    if (!outcome.ok) break;
  }
  return { workspace: ws, trace };
}

// ------------------------------------------------------------ resolution

function matchingAtoms(
  perceived: SoilAtom[], query: BrainQuery,
): SoilAtom[] {
  const strict = perceived.filter((a) => {
    if (query.attr && a.attr && normalizeSoilKey(a.attr.name) !== query.attr
      && !(query.kind === 'watertight' && a.predicate === 'watertight'))
      return false;
    if (query.kind === 'watertight' && a.predicate === 'watertight') return true;
    if (!a.attr) return false;
    if (!query.entity || query.entity === 'subject') return true;
    return entityMatchKey(a.args[0] ?? '') === entityMatchKey(query.entity);
  });
  if (strict.length || !query.attr) return strict;
  // Named entity (tower / البرج) vs perceived label (building): bind
  // only when exactly one entity carries this attribute.
  const byAttr = perceived.filter((a) => a.attr
    && normalizeSoilKey(a.attr.name) === query.attr);
  const entities = new Set(byAttr.map((a) => entityMatchKey(a.args[0] ?? '')));
  return entities.size === 1 ? byAttr : strict;
}

const BADGE: Record<CrossModalAudit['verdict'], string> = {
  MUHKAM: 'مُحْكَم MUHKAM', MUTASHABIH: 'مُتَشَابِه MUTASHABIH',
  TAARUD: 'تَعَارُض TAARUD', HALT: 'تَوَقُّف HALT',
};

/**
 * Turn-2 brain loop entry point. Returns null to pass through to
 * normal dialogue untouched (unrelated input, or a claim with no
 * perceived/workspace counterpart). Otherwise answers from perceived
 * atoms + exact Tabayyun algebra, dispatching perception first when
 * a gap is resolvable from an attached artifact.
 */
export async function tryResolveWithBrainLoop<W extends BrainLoopWorkspace>(
  input: string, workspace: W, executeTool?: BrainToolExecutor<W>,
): Promise<BrainLoopResult<W> | null> {
  const text = input.trim();
  if (!text) return null;
  const query = parseBrainQuery(text);
  if (!query.kind) return null;

  let ws = workspace;
  let perceived = collectPerceivedAtoms(ws);
  const matched = matchingAtoms(perceived, query);
  const candidates = dispatchCandidates(query, ws, perceived);

  // Relevance gate: perceived counterpart, resolvable gap, or a
  // workspace artifact the question is about. Otherwise pass through.
  const metricQuestion = (query.kind === 'constraint' || query.kind === 'attr')
    && query.attr !== undefined;
  const imageArtifact = ws.artifacts.some((a) => a.mimeType.startsWith('image/'));
  if (!matched.length && !candidates.length
    && !(metricQuestion && imageArtifact)) return null;

  let trace: AutonomousTraceEntry[] = [];
  if (executeTool && candidates.length) {
    const dispatched = await dispatchAutonomousCraftForGap(query, ws, executeTool);
    ws = dispatched.workspace;
    trace = dispatched.trace;
    perceived = collectPerceivedAtoms(ws);
  }
  appendPerceivedAtoms(ws, perceived);
  perceived = collectPerceivedAtoms(ws);

  const spec = compileTextSpec(text);
  const constraints: CrossModalConstraint[] = [
    ...spec.constraints,
    ...(query.constraint ? [query.constraint] : []),
  ];
  const records: PerceptionRecord[] = [
    ...(ws.craftBrainState?.perception ?? []),
    ...ws.artifacts.map((a) => a.perception).filter(
      (p): p is PerceptionRecord => !!p),
  ];
  const auditInput: AuditCrossModalInput = {
    // Records re-audit exact BOQ arithmetic; atom dedupe in
    // auditCrossModal prevents double-counting perceived atoms.
    visionResults: records,
    atoms: perceived,
    textClaims: query.kind === 'claim' ? [text] : [],
    constraints,
    resolveUnambiguousEntity: true,
  };
  const audit = auditCrossModal(auditInput);
  ws.lastAudit = audit;

  const nowMatched = matchingAtoms(perceived, query);
  const traceLines = trace.map((t) =>
    `autonomous: ${t.tool} on ${t.artifactId} (${t.reason}) -> ${t.atomCount} atom(s)`);
  const provenance = [...new Set(nowMatched.map((a) =>
    `${a.args[0]}.${a.attr?.name ?? a.predicate}=${a.attr
      ? `${a.attr.value} ${a.attr.unit}${a.attr.uncertainty ? ` ±${a.attr.uncertainty}` : ''}`
      : a.polarity} [${a.provenance.source}]`))].slice(0, 6);

  // Honest abstention: relevant artifact/question but no measurement
  // (e.g. metric height from an uncalibrated image — no scale).
  if (!nowMatched.length && query.kind !== 'arithmetic' && query.kind !== 'compare') {
    const missing = metricQuestion && imageArtifact
      ? `no calibrated ${query.attr} measurement is perceived yet — an uncalibrated image has no metric scale; run vision.calibrate_3d / vision.measure with a known reference, or attach the drawing/PDF`
      : metricQuestion
        ? `no perceived ${query.attr} measurement for ${query.entity ?? 'the subject'} yet — attach the artifact or run the measuring tool first`
      : `no perceived ${query.attr ?? 'fact'} for ${query.entity ?? 'the subject'} in the workspace yet`;
    return {
      workspace: ws, verdict: 'MUTASHABIH', audit, autonomousTrace: trace,
      answerEn: `${BADGE.MUTASHABIH}: abstaining — ${missing}. Nothing fabricated (verified: false).`
        + (traceLines.length ? `\n${traceLines.join('\n')}` : ''),
      answerAr: `${BADGE.MUTASHABIH}: أَمْتَنِعُ عَنِ الْجَوَابِ — لَا قِيَاسَ مُدْرَكًا بَعْدُ لِهَذَا السُّؤَالِ، وَلَا أَخْتَلِقُ قِيمَةً (غَيْرُ مُتَحَقَّقٍ).`,
      verified: false,
    };
  }

  const lines: string[] = [`${BADGE[audit.verdict]} (verified: false — Mohamed verifies)`];
  if (query.kind === 'count' && nowMatched.length) {
    const a = nowMatched[nowMatched.length - 1];
    lines.push(`${a.args[0]} count = ${a.attr?.value} [${a.provenance.source}]`);
  }
  if (query.kind === 'watertight') {
    const w = perceived.find((a) => a.predicate === 'watertight');
    if (w) lines.push(`watertight = ${w.polarity === 'POSITIVE'} [${w.provenance.source}]`);
  }
  if (query.kind === 'stability') {
    const st = perceived.find((a) => a.predicate === 'stable');
    if (st) lines.push(`stable = ${st.polarity === 'POSITIVE'} [${st.provenance.source}]`);
  }
  for (const c of audit.constraintChecks)
    lines.push(`${c.entity}.${c.attr} ${c.op} ${c.limit} ${c.unit}: ${c.verdict} — ${c.detail}`);
  for (const c of audit.arithmeticChecks)
    lines.push(`BOQ ${c.kind} ${c.label}: ${c.ok ? 'exact ✓' : `TAARUD delta ${c.delta} (exact)`}`);
  if (provenance.length) lines.push(`perceived: ${provenance.join('; ')}`);
  lines.push(...traceLines);
  if (audit.tabayyun.taarud[0])
    lines.push(`Furqan: ${audit.tabayyun.taarud[0].furqan.questionEn}`);
  const answerEn = lines.join('\n');
  const answerAr = `${BADGE[audit.verdict]}: ${audit.summaryAr}`
    + (trace.length ? `\nأَدَوَاتٌ مُسْتَقِلَّةٌ: ${trace.map((t) => t.tool).join('، ')}` : '');

  return {
    workspace: ws, verdict: audit.verdict, answerEn, answerAr,
    audit, autonomousTrace: trace, verified: false,
  };
}
