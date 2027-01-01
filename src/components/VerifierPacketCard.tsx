import { ChevronRight, CornerDownRight } from 'lucide-react';
import type { VerifierPacket } from '../engine/verifierLoop';

/**
 * Mechanism card for a packet turn — collapsed by default.
 *
 * The chat shows a clean standard-AI-style prose answer first
 * (packet.prose, rendered as the message body). Everything about
 * HOW it was grown — chunks, coverage, sources, unresolved,
 * verified:false — lives inside this expandable card, with only a
 * small "unverified" marker visible while collapsed.
 *
 * Honesty styling contract unchanged: growth / partial proof is
 * NEVER styled like VERIFIED (no emerald, no check badge).
 * Amber/neutral only, unresolved and sources named, choices seed
 * the next growth — they verify nothing.
 */
interface VerifierPacketCardProps {
  packet: VerifierPacket;
  disabled?: boolean;
  onChoose: (nextSeed: string) => void;
}

const CHUNK_PILL: Record<string, string> = {
  DISAMBIGUATED:
    'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  AMBIGUOUS_TIE:
    'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  HALT: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
};

export function VerifierPacketCard({ packet, disabled, onChoose }: VerifierPacketCardProps) {
  const proof = packet.partialProof;
  const corrections = proof?.clauses.flatMap((c) => c.soilCorrections) ?? [];
  return (
    <div className="space-y-2">
      <details className="group overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-xs text-slate-500 transition-colors hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
          <span>How this was grown</span>
          <span className="rounded-full border border-amber-300/80 px-1.5 py-px text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:text-amber-400">
            unverified — you verify
          </span>
          {proof && (
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              {Math.round(proof.tokenCoverageResolved * 100)}% of tokens resolved
            </span>
          )}
        </summary>

        <div className="space-y-2.5 border-t border-slate-200/70 px-3.5 py-3 dark:border-slate-800">
          <p className="font-mono text-[11px] text-amber-700/90 dark:text-amber-400/90">
            verified: false — you are the verifier
            {proof && (
              <>
                {' · '}
                {proof.status} · wholeSentenceVerified: false
              </>
            )}
          </p>

          {packet.family.length > 0 && (
            <div dir="rtl" lang="ar" className="flex flex-wrap gap-1.5">
              {packet.family.slice(0, 15).map((f) => (
                <span
                  key={`${f.word}-${f.pattern}`}
                  title={`${f.pattern} · ${f.role}${f.attested ? ' · attested' : ''}`}
                  className={`rounded-full border px-2.5 py-0.5 font-arabic text-base leading-relaxed ${
                    f.attested
                      ? 'border-amber-300 bg-white text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-slate-200 bg-white/60 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400'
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
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-xl bg-white/70 px-3 py-2 dark:bg-slate-900/60"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      CHUNK_PILL[c.status] ?? CHUNK_PILL.HALT
                    }`}
                  >
                    {c.status === 'DISAMBIGUATED' ? 'PROVEN CHUNK' : c.status}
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

          {!packet.family.length && !proof && !packet.soil?.claims.length && (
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

          {packet.systemCode && (
            <div className="space-y-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>System audit: {packet.systemCode.audit.contradictions.length} contradiction(s)
                {packet.systemCode.audit.contradictions.map((c) => ` · ${c.rule}: ${c.detail}`).join('')}
                {packet.systemCode.audit.questions.length > 0 && ` · Missing/abduced: ${packet.systemCode.audit.questions.join(' ')}`}
                {' '}· verified: false until generated tests pass</p>
              <p>Generated project tree ({packet.systemCode.files.length} files):</p>
              {packet.systemCode.files.map((f) => (
                <details key={f.path}>
                  <summary className="cursor-pointer font-mono text-[11px]">{f.path}</summary>
                  <pre className="max-h-80 overflow-auto rounded-lg bg-slate-100 p-3 font-mono text-[11px] dark:bg-slate-900">{f.content}</pre>
                </details>
              ))}
            </div>
          )}

          {packet.specCode && (
            <div className="space-y-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>Spec audit: {packet.specCode.audit.contradictions.length} contradiction(s)
                {packet.specCode.audit.contradictions.map((c) => ` · ${c.rule}: ${c.detail}`).join('')}
                {packet.specCode.audit.questions.length > 0 && ` · Missing/abduced: ${packet.specCode.audit.questions.join(' ')}`}
                {' '}· verified: false until generated tests pass</p>
              <p>Generated TypeScript:</p>
              <pre className="max-h-80 overflow-auto rounded-lg bg-slate-100 p-3 font-mono text-[11px] dark:bg-slate-900">{packet.specCode.code}</pre>
              <p>Generated tests (node:test):</p>
              <pre className="max-h-80 overflow-auto rounded-lg bg-slate-100 p-3 font-mono text-[11px] dark:bg-slate-900">{packet.specCode.tests}</pre>
            </div>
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

          {packet.sources.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {packet.sources.map((s) => (
                <a
                  key={s}
                  href={s}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 dark:text-slate-400 dark:decoration-slate-700 dark:hover:text-slate-200"
                >
                  {s}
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
