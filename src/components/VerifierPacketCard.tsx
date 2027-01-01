import { useState } from 'react';
import { ChevronRight, CornerDownRight, Loader2, Play } from 'lucide-react';
import { mizanApiFetch } from '../engine/apiSession';
import type { BalaghaRegister, SurfaceLanguage } from '../engine/algebraicTextGenerator';
import type { VerifierPacket } from '../engine/verifierLoop';
import { MizanProjectWorkbench, type LiveVerifyResult } from './MizanProjectWorkbench';
import { AlgebraicTextPanel, RegisterControls } from './AlgebraicTextPanel';

/**
 * Mechanism card for a packet turn — collapsed by default.
 *
 * The chat shows a clean standard-AI-style prose answer first
 * (packet.prose, rendered as the message body). Everything about
 * HOW it was grown — chunks, coverage, sources, unresolved,
 * project tree, live verification runner — lives inside this
 * expandable card.
 *
 * Honesty styling contract unchanged: growth / partial proof is
 * NEVER styled like VERIFIED unless real live tsc + node:test execution
 * returns 0 failures.
 */
interface VerifierPacketCardProps {
  packet: VerifierPacket;
  disabled?: boolean;
  onChoose: (nextSeed: string) => void;
}

const CHUNK_STATUS_TEXT: Record<string, string> = {
  DISAMBIGUATED: 'text-slate-600 dark:text-slate-300',
  AMBIGUOUS_TIE: 'text-amber-700 dark:text-amber-300',
  HALT: 'text-rose-700 dark:text-rose-400',
};

function safeHttpHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function formatSourceLabel(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./i, '');
    const path = decodeURIComponent(u.pathname).replace(/\/$/, '');
    const combined = path && path !== '/' ? `${host}${path}` : host;
    return combined.length > 64 ? `${combined.slice(0, 61)}…` : combined;
  } catch {
    return raw.length > 64 ? `${raw.slice(0, 61)}…` : raw;
  }
}

export function VerifierPacketCard({ packet, disabled, onChoose }: VerifierPacketCardProps) {
  const [liveVerify, setLiveVerify] = useState<LiveVerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [register, setRegister] = useState<BalaghaRegister>(
    packet.algebraicText?.defaultRegister ?? 'neutral');
  const [language, setLanguage] = useState<SurfaceLanguage>(
    packet.algebraicText?.defaultLanguage ?? 'bilingual');
  const activeRegister = packet.algebraicText?.registers[register];
  const codingAudit = packet.adaptedRepo?.audit ?? packet.systemCode?.audit ?? packet.specCode?.audit ?? null;
  const codingContradictions = codingAudit?.contradictions.length ?? 0;

  // Live generated-test run lifted to the message header: one click runs
  // tsc --strict + node:test on the server; result also feeds the drawer
  // workbench. Verified styling only on a real 0-failure execution.
  const runLiveVerification = async () => {
    if (verifying) return;
    setVerifying(true);
    try {
      const payload = packet.adaptSource
        ? { kind: 'adapt', existingFiles: packet.adaptSource.existingFiles, rulesSpec: packet.adaptSource.rulesSpec }
        : packet.systemCode
          ? { kind: 'system', spec: packet.seed }
          : { kind: 'spec', spec: packet.seed };
      const res = await mizanApiFetch('/api/mizan/verify-system', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setLiveVerify((await res.json()) as LiveVerifyResult);
    } catch (err) {
      setLiveVerify({
        ok: false, verified: false, stage: 'validation', passed: 0, failed: 0,
        total: 0, durationMs: 0, fileCount: 0, tests: [],
        error: err instanceof Error ? err.message : 'Unable to reach verification server.',
      });
    } finally { setVerifying(false); }
  };
  const proof = packet.partialProof;
  const safeSources = packet.sources
    .map((s) => safeHttpHref(s))
    .filter((s): s is string => s !== null);
  const corrections = proof?.clauses.flatMap((c) => c.soilCorrections) ?? [];
  const hasCodingWorkbench = Boolean(packet.systemCode || packet.specCode || packet.adaptedRepo);
  const workbenchFileCount =
    packet.adaptedRepo?.files.length ??
    packet.systemCode?.files.length ??
    (packet.specCode ? 2 : 0);

  return (
    <div className="space-y-2">
      {packet.algebraicText && activeRegister && (
        <div className="space-y-2">
          <RegisterControls bundle={packet.algebraicText} register={register}
            language={language} onRegisterChange={setRegister}
            onLanguageChange={setLanguage} />
          {(language === 'ar' || language === 'bilingual') && (
            <p dir="rtl" lang="ar" className="font-arabic text-lg leading-loose text-slate-900 dark:text-slate-100">
              {activeRegister.arabicText}
            </p>
          )}
          {(language === 'en' || language === 'bilingual') && (
            <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
              {activeRegister.englishText}
            </p>
          )}
          <p className="text-[11px] text-amber-700 dark:text-amber-400">
            unverified — you verify
          </p>
        </div>
      )}
      {hasCodingWorkbench && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={verifying || codingContradictions > 0}
            onClick={() => void runLiveVerification()}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white">
            {verifying
              ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>Compiling &amp; testing…</span></>
              : <><Play className="h-3.5 w-3.5" /><span>Run live verification</span></>}
          </button>
          {liveVerify && (
            <span role="status" className={`font-mono text-[11px] tabular-nums ${liveVerify.verified ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
              {liveVerify.verified
                ? `verified — ${liveVerify.passed}/${liveVerify.total} generated tests passed`
                : liveVerify.error || `failed at ${liveVerify.stage} — ${liveVerify.passed}/${liveVerify.total} passed`}
            </span>
          )}
          {codingContradictions > 0 && (
            <span className="text-[11px] text-rose-700 dark:text-rose-400">
              {codingContradictions} audit contradiction(s) — fix spec before running
            </span>
          )}
        </div>
      )}
      <details className="group overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-xs text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
          <span className="font-medium text-slate-700 dark:text-slate-300">
            How this was grown
          </span>
          <span aria-hidden="true">·</span>
          {liveVerify?.verified ? (
            <span className="font-mono text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
              verified ({liveVerify.passed}/{liveVerify.total} tests passed)
            </span>
          ) : (
            <span className="text-[11px] text-amber-700 dark:text-amber-400">
              unverified — you verify
            </span>
          )}
          {hasCodingWorkbench && workbenchFileCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {workbenchFileCount} files
              </span>
            </>
          )}
          {proof && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {Math.round(proof.tokenCoverageResolved * 100)}% tokens resolved
              </span>
            </>
          )}
          {!hasCodingWorkbench && safeSources.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {safeSources.length} web {safeSources.length === 1 ? 'source' : 'sources'}
              </span>
            </>
          )}
          {!hasCodingWorkbench && packet.algebraicText && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Arabic algebra · 5 registers
              </span>
            </>
          )}
        </summary>

        <div className="space-y-3 border-t border-slate-200/70 px-3.5 py-3 dark:border-slate-800">
          {!hasCodingWorkbench && (
            <p className="font-mono text-[11px] text-amber-700/90 dark:text-amber-400/90">
              verified: false — you are the verifier
              {proof && (
                <>
                  {' · '}
                  {proof.status} · wholeSentenceVerified: false
                </>
              )}
            </p>
          )}

          {packet.algebraicText && <AlgebraicTextPanel bundle={packet.algebraicText} register={register} language={language} onRegisterChange={setRegister} onLanguageChange={setLanguage} hideControlsAndText />}

          {packet.family.length > 0 && (
            <div dir="rtl" lang="ar" className="flex flex-wrap gap-x-3 gap-y-1.5">
              {packet.family.slice(0, 15).map((f) => (
                <span
                  key={`${f.word}-${f.pattern}`}
                  title={`${f.pattern} · ${f.role}${f.attested ? ' · attested' : ''}`}
                  className={`font-arabic text-base leading-relaxed ${
                    f.attested
                      ? 'font-semibold text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {f.word}
                  {f.attested ? ' ✓' : ''}
                </span>
              ))}
            </div>
          )}

          {proof && (
            <ol className="space-y-1.5">
              {proof.clauses.map((c, i) => (
                <li
                  key={`${c.startToken}-${i}`}
                  className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 rounded-lg border border-slate-200/70 bg-white/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <span
                    className={`font-mono text-[11px] font-medium ${
                      CHUNK_STATUS_TEXT[c.status] ?? CHUNK_STATUS_TEXT.HALT
                    }`}
                  >
                    {c.status === 'DISAMBIGUATED' ? 'Proven chunk' : c.status}
                    {c.haltCategory ? ` · ${c.haltCategory}` : ''}
                  </span>
                  <span
                    dir="rtl"
                    lang="ar"
                    className="min-w-0 flex-1 font-arabic text-lg leading-relaxed text-slate-800 dark:text-slate-200"
                  >
                    {c.status === 'HALT' ? `[${c.growth ?? c.text}]` : (c.reading ?? c.text)}
                  </span>
                </li>
              ))}
            </ol>
          )}

          {packet.soil && packet.soil.claims.length > 0 && (
            <ul className="list-disc space-y-1 ps-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {packet.soil.claims.map((claim) => (
                <li key={claim}>{claim}</li>
              ))}
            </ul>
          )}

          {!hasCodingWorkbench && !packet.family.length && !proof && !packet.soil?.claims.length && (
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {packet.growth}
            </p>
          )}

          {corrections.length > 0 && (
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Soil corrections (unverified): {corrections.join(' · ')}
            </p>
          )}

          {packet.soilAtoms?.length > 0 && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>Soil atoms (unverified, provenance-tagged):</p>
              <ul className="list-disc space-y-0.5 ps-5 font-mono text-[11px]">
                {packet.soilAtoms.map((a) => (
                  <li key={a.id}>{a.predicate}({a.args.join(', ')}) [{a.root}/{a.wazn}] ← {a.provenance.tier} {a.provenance.source}</li>
                ))}
              </ul>
            </div>
          )}

          {packet.tabayyun && (packet.tabayyun.counts.taarud > 0 || packet.tabayyun.counts.muhkam > 0 || packet.tabayyun.counts.mutashabih > 0) && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>التَّبَيُّن Tabayyun (unverified): مُحْكَم {packet.tabayyun.counts.muhkam} · مُتَشَابِه {packet.tabayyun.counts.mutashabih} · تَعَارُض {packet.tabayyun.counts.taarud} · {packet.tabayyun.counts.sources} source(s)</p>
              {packet.tabayyun.taarud.map((c, i) => (
                <p key={i}>تَعَارُض {c.kind}: {c.detail} — الْفُرْقَان: {c.furqan.questionEn} / {c.furqan.questionAr} (weakest tier {c.furqan.weakestTier ?? 'none'}; sources: {c.furqan.sources.join('; ')})</p>
              ))}
              {packet.tabayyun.mutashabih.map((c) => (
                <p key={c.key}>مُتَشَابِه {c.predicate}({c.args.join(', ')}): {c.reasons.join('; ')}</p>
              ))}
            </div>
          )}

          {packet.exactAlgebra && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>الْجَبْر الدَّقِيق Exact algebra (unverified): {packet.exactAlgebra.status} · verified: false</p>
              {Object.entries(packet.exactAlgebra.values).map(([v, x]) => (
                <p key={v} className="font-mono text-[11px]">{v} = {x.quantity} [{x.rational} base{x.decimal ? ` = ${x.decimal}` : ''}]</p>
              ))}
              {Object.entries(packet.exactAlgebra.intervals).map(([v, x]) => (
                <p key={v} className="font-mono text-[11px]">{v} ∈ [{x.lo ?? '-∞'}, {x.hi ?? '+∞'}]</p>
              ))}
              {packet.exactAlgebra.contradictions.map((c, i) => (
                <p key={i}>تَنَاقُض: {c}</p>
              ))}
              {packet.exactAlgebra.trace.map((t) => (
                <p key={t.step} className="font-mono text-[11px]">{t.step}. [{t.root}/{t.wazn}] {t.en} — {t.ar}</p>
              ))}
            </div>
          )}

          {packet.roundTrip && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>التَّكَافُؤ الدَّلَالِي Round-trip equivalence (unverified): equivalent={String(packet.roundTrip.equivalent)} · semanticDiff={packet.roundTrip.semanticDiff} · verified: false</p>
              <p>{packet.roundTrip.summaryEn}</p>
              <p>{packet.roundTrip.summaryAr}</p>
              {packet.roundTrip.diffs.map((d, i) => (
                <p key={i} className="font-mono text-[11px]">{d.kind}: {d.detail} — {d.detailAr}</p>
              ))}
            </div>
          )}

          {packet.rewriteProof && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>بُرْهَان إِعَادَة الصِّيَاغَة Rewrite proof (unverified): semanticDiff={packet.rewriteProof.semanticDiff} across 5 registers · verified: false</p>
              {packet.rewriteProof.registers.map((r) => (
                <p key={r.register} className="font-mono text-[11px]">{r.register}: ar diff {r.diffsAr.length} · en diff {r.diffsEn.length}{[...r.diffsAr, ...r.diffsEn].map((d) => ` — ${d.kind}: ${d.detail}`).join('')}</p>
              ))}
            </div>
          )}

          {packet.unified && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>المسار الموحّد Unified 4-pillar pipeline (unverified): {packet.unified.status}{packet.unified.haltedAt ? ` · halted at ${packet.unified.haltedAt}` : ''} · verified: false</p>
              {packet.unified.stages.map((st) => (
                <p key={st.pillar} className="font-mono text-[11px]">P{st.pillarNumber} {st.pillar}: {st.status} — {st.summaryEn}</p>
              ))}
              {packet.unified.stages.map((st) => (
                <p key={`${st.pillar}-ar`} dir="rtl" lang="ar">الركن {st.pillarNumber} {st.pillar}: {st.status} — {st.summaryAr}</p>
              ))}
              {packet.unified.furqanQuestions.map((f, i) => (
                <p key={i}>الْفُرْقَان Furqan: {f.questionEn} / {f.questionAr} (sources: {f.sources.join('; ')})</p>
              ))}
              {packet.unified.unknowns.map((u, i) => (
                <p key={i}>مجهول unknown: {u}</p>
              ))}
            </div>
          )}

          {(packet.reasoning || packet.schema || packet.revision || packet.plan) && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {packet.reasoning && <p>Turn-2 reasoning: {packet.reasoning.status}{packet.reasoning.inheritedTier ? ` · inherited tier ${packet.reasoning.inheritedTier} (weakest premise)` : ''} — derived from soil, still unverified; you verify.</p>}
              {packet.reasoning?.provenance?.slice(0, 6).map((pr) => <p key={pr} className="font-mono text-[11px]">{pr}</p>)}
              {packet.schema && <p>Schema: {packet.schema.id} — invariant root/wazn pattern, unverified.</p>}
              {packet.schemaInstance?.length > 0 && <p>Schema instance: {packet.schemaInstance.map((a) => `${a.predicate}(${a.args.join(', ')})`).join('; ')} (unverified)</p>}
              {packet.revision && <p>Revision: added {packet.revision.added.length}, defeated {packet.revision.defeated.length}, retracted {packet.revision.retracted.length}.</p>}
              {packet.plan && <p>Plan: {packet.plan.reached ? `reached in ${packet.plan.path.length} operator step(s)` : packet.plan.missing[0] ?? 'not reached'} (unverified)</p>}
            </div>
          )}

          {packet.commandCard && (
            <div className="space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>Command spec (approval required, nothing runs yet): {packet.commandCard.spec.action}({packet.commandCard.spec.target ?? '?'}) [{packet.commandCard.spec.root}/{packet.commandCard.spec.wazn}] · risk {packet.commandCard.spec.risk} · {packet.commandCard.spec.status} · verified: false</p>
            </div>
          )}

          {hasCodingWorkbench && (
            <MizanProjectWorkbench
              seed={packet.seed}
              systemCode={packet.systemCode}
              specCode={packet.specCode}
              adaptedRepo={packet.adaptedRepo}
              adaptSource={packet.adaptSource}
              onLiveVerifyChange={setLiveVerify}
              externalVerifyResult={liveVerify}
            />
          )}

          {packet.unresolved.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Unresolved:</span>
              {packet.unresolved.slice(0, 6).map((u) => (
                <span
                  key={u}
                  className="rounded-full border border-dashed border-amber-300 px-2 py-0.5 text-amber-800 dark:border-amber-800 dark:text-amber-300"
                >
                  {u}
                </span>
              ))}
            </div>
          )}

          {safeSources.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {safeSources.map((s) => (
                <a
                  key={s}
                  href={s}
                  title={s}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="break-all text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 dark:text-slate-400 dark:decoration-slate-700 dark:hover:text-slate-200"
                >
                  {formatSourceLabel(s)}
                </a>
              ))}
            </div>
          )}
        </div>
      </details>

      {packet.choices.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Seed next growth">
          {packet.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              disabled={disabled}
              onClick={() => onChoose(choice.nextSeed)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:opacity-50 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
            >
              <CornerDownRight className="h-3 w-3 shrink-0" />
              {choice.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
