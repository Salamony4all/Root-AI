import { useState } from 'react';
import { ChevronRight, CornerDownRight } from 'lucide-react';
import type { VerifierPacket } from '../engine/verifierLoop';
import { MizanProjectWorkbench, type LiveVerifyResult } from './MizanProjectWorkbench';
import { AlgebraicTextPanel } from './AlgebraicTextPanel';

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

          {packet.algebraicText && <AlgebraicTextPanel bundle={packet.algebraicText} />}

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
