import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { VerifiedFact } from '../engine/factStore';
import { HornRule } from '../engine/generalReasoner';
import { LexiconCorpus } from '../engine/lexicon';
import { DiscoveredRuleCandidate, discoverInductiveRules } from '../engine/reasoner';

interface InductiveMinerPanelProps {
  facts: VerifiedFact[];
  rules: HornRule[];
  corpus: LexiconCorpus;
  onAcceptDiscoveredRule: (rule: HornRule) => void;
  onSeedMiningEvidence: () => Promise<VerifiedFact[]>;
}

export function InductiveMinerPanel({
  facts,
  rules,
  corpus,
  onAcceptDiscoveredRule,
  onSeedMiningEvidence,
}: InductiveMinerPanelProps) {
  const [expanded, setExpanded] = useState<boolean>(false);
  const [minSupport, setMinSupport] = useState<number>(2);
  const [candidates, setCandidates] = useState<DiscoveredRuleCandidate[] | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [acceptedIds, setAcceptedIds] = useState<Set<string>>(new Set());

  const runDiscovery = async (
    overrideFacts?: VerifiedFact[],
    overrideSupport?: number
  ) => {
    setIsScanning(true);
    try {
      const result = await discoverInductiveRules(
        overrideFacts ?? facts,
        rules,
        corpus,
        overrideSupport ?? minSupport
      );
      setCandidates(result);
      setExpanded(true);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSeedAndDiscover = async () => {
    setIsScanning(true);
    try {
      const nextFacts = await onSeedMiningEvidence();
      const result = await discoverInductiveRules(nextFacts, rules, corpus, minSupport);
      setCandidates(result);
      setExpanded(true);
    } finally {
      setIsScanning(false);
    }
  };

  const handleAccept = (cand: DiscoveredRuleCandidate) => {
    if (cand.gatekeeper.status !== 'ACCEPTED' || !cand.gatekeeper.rule) return;
    onAcceptDiscoveredRule(cand.gatekeeper.rule);
    setAcceptedIds((prev) => new Set(prev).add(cand.id));
  };

  return (
    <section
      aria-labelledby="inductive-miner-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
        >
          <Compass className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <div>
            <h2
              id="inductive-miner-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Zero-LLM Inductive Rule Generalizer (Pattern Miner)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Anti-unifies co-occurring ground facts sharing identical (Subject, Object) pairs,
              validates via Gatekeeper, and seals new Horn rules.
            </p>
          </div>
          {expanded ? (
            <ChevronUp className="ml-1 h-4 w-4 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="ml-1 h-4 w-4 text-slate-400" aria-hidden="true" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
            {[1, 2].map((sup) => (
              <button
                key={sup}
                type="button"
                onClick={() => setMinSupport(sup)}
                className={`rounded-md px-2 py-1 font-mono text-xs transition-colors ${
                  minSupport === sup
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Support ≥ {sup}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="discover-rules-btn"
            disabled={isScanning}
            onClick={() => void runDiscovery()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isScanning ? 'Scanning…' : 'Discover Rules'}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-200 px-5 py-4 space-y-4 dark:border-slate-800">
          {candidates === null ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <span>
                Click <strong>Discover Rules</strong> to mine generalized{' '}
                <code>IF rootA(X, Y) THEN rootB(X, Y)</code> candidates from your{' '}
                {facts.length} verified facts.
              </span>
              <button
                type="button"
                data-testid="seed-mining-evidence-btn"
                onClick={() => void handleSeedAndDiscover()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Seed Co-occurring Evidence (ض-ر-ب + أ-ذ-ى)</span>
              </button>
            </div>
          ) : candidates.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <span>
                No co-occurring verb-root patterns reached Support ≥ {minSupport} in the current
                Fact Store. Commit multiple actions over the same (Subject, Object) pairs — or
                seed co-occurring evidence to test anti-unification.
              </span>
              <button
                type="button"
                data-testid="seed-mining-evidence-btn"
                onClick={() => void handleSeedAndDiscover()}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Seed Co-occurring Evidence</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3" data-testid="discovered-rules-list">
              {candidates.map((cand) => {
                const isAccepted = acceptedIds.has(cand.id);
                const gatePassed = cand.gatekeeper.status === 'ACCEPTED';
                return (
                  <div
                    key={cand.id}
                    data-testid={`mined-candidate-${cand.premiseRoot}-${cand.consequentRoot}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {cand.formalNotation}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            · Support {cand.support}/{cand.totalPremiseInstances} (
                            {Math.round(cand.confidence * 100)}% conf.)
                          </span>
                        </div>
                        <div
                          dir="rtl"
                          lang="ar"
                          className="font-arabic text-xl text-blue-800 dark:text-blue-300"
                        >
                          {cand.arabicConditional}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          Grounded in:{' '}
                          {cand.examples
                            .map((ex) => `${ex.premiseFactId} ∧ ${ex.consequentFactId} (${ex.subject}, ${ex.object})`)
                            .join(' · ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isAccepted ? (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            Activated &amp; Sealed
                          </span>
                        ) : gatePassed ? (
                          <button
                            type="button"
                            data-testid="accept-mined-rule-btn"
                            onClick={() => handleAccept(cand)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Accept &amp; Seal Rule</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                            {cand.gatekeeper.status}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 border-t border-slate-200/80 pt-2 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      Gatekeeper: {cand.gatekeeper.diagnostics[0]}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
