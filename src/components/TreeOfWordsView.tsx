import { useState } from 'react';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  GitBranch,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  RootBranchTree,
  TreeOfWordsGenerationResult,
  WordBranchCandidate,
} from '../engine/branchGenerator';

interface TreeOfWordsViewProps {
  result: TreeOfWordsGenerationResult;
}

function BranchRow({ branch }: { branch: WordBranchCandidate }) {
  const isWinner = branch.status === 'WINNER';
  const isPruned = branch.status === 'PRUNED';
  const isBitmaskBlocked = branch.status === 'BITMASK_BLOCKED';

  return (
    <div
      className={`rounded-lg border px-2.5 py-1.5 transition-colors ${
        isWinner
          ? 'border-emerald-300/80 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
          : isBitmaskBlocked
            ? 'border-dashed border-slate-300/80 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-900/40'
            : isPruned
              ? 'border-slate-200/60 bg-slate-50/40 dark:border-slate-800/70 dark:bg-slate-950/30'
              : 'border-slate-200/80 bg-white/80 dark:border-slate-800 dark:bg-slate-950/60'
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <span
            dir="rtl"
            lang="ar"
            className={`font-arabic text-base ${
              isWinner
                ? 'font-semibold text-emerald-950 dark:text-emerald-100'
                : isBitmaskBlocked
                  ? 'text-slate-400 dark:text-slate-500'
                  : isPruned
                    ? 'text-slate-400 line-through dark:text-slate-500'
                    : 'text-slate-800 dark:text-slate-200'
            }`}
          >
            {branch.derivedWord}
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {branch.roleLabel} · {branch.pattern}
          </span>
        </div>

        {/* Live Bitmask / Tropical Status Tag */}
        {isWinner ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600/15 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            WINNER (cost {branch.cost.toFixed(1)})
          </span>
        ) : isBitmaskBlocked ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800/90 dark:text-slate-400">
            <Ban className="h-3 w-3 shrink-0" />
            {branch.pruneReason ?? 'BITMASK_BLOCKED (non-existent form)'}
          </span>
        ) : isPruned ? (
          <span className="inline-flex max-w-full items-center rounded-md bg-slate-200/70 px-2 py-0.5 font-mono text-[11px] text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400">
            PRUNED ({branch.pruneReason ?? '+∞'})
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            SURVIVED (cost {branch.cost.toFixed(1)})
          </span>
        )}
      </div>

      {/* Assembled Arabic clause + soft weights for Winner or Survived */}
      {!isPruned && !isBitmaskBlocked && branch.assembledArabic !== branch.derivedWord && (
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
          <span
            dir="rtl"
            lang="ar"
            className="font-arabic text-sm text-slate-800 dark:text-slate-200"
          >
            {branch.assembledArabic}
          </span>
          {branch.softWeights.length > 0 && (
            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
              {branch.softWeights.map((w) => `${w.factor} (+${w.delta})`).join(' · ')}
            </span>
          )}
        </div>
      )}

      {branch.phonologyRules.length > 0 && (
        <div className="mt-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-400">
          Iʿlāl: {branch.phonologyRules.map((r) => `${r.ruleId} (${r.before} → ${r.after})`).join(' · ')}
        </div>
      )}
    </div>
  );
}

function RootTreeSection({
  tree,
  depth = 0,
}: {
  tree: RootBranchTree;
  depth?: number;
}) {
  const [showAllPruned, setShowAllPruned] = useState(false);

  const activeBranches = tree.branches.filter(
    (b) => b.status === 'WINNER' || b.status === 'SURVIVED'
  );
  const bitmaskBlocked = tree.branches.filter((b) => b.status === 'BITMASK_BLOCKED');
  const pruned = tree.branches.filter((b) => b.status === 'PRUNED');

  const visibleBlocked = showAllPruned ? bitmaskBlocked : bitmaskBlocked.slice(0, depth === 0 ? 2 : 1);
  const visiblePruned = showAllPruned ? pruned : pruned.slice(0, depth === 0 ? 2 : 1);
  const hiddenCount =
    bitmaskBlocked.length - visibleBlocked.length + (pruned.length - visiblePruned.length);

  return (
    <div
      className={
        depth > 0
          ? 'mt-2.5 ml-2 border-l-2 border-blue-300/80 pl-3 dark:border-blue-700/70'
          : ''
      }
    >
      {/* Root Node Header */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
            <GitBranch className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Root</span>
            <span dir="rtl" lang="ar" className="font-arabic text-base font-bold">
              {tree.root}
            </span>
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Form {tree.verbForm} · {tree.rootClass} · [{tree.rootMeaning.split('/')[0].trim()}]
          </span>
        </div>
        <span className="font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
          {tree.survivedCount} survived · {tree.bitmaskBlockedCount} bitmask-blocked ·{' '}
          {tree.prunedCount} pruned (+∞)
        </span>
      </div>

      {/* 10-bit Root-Pattern Compatibility Bitmask Summary */}
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-200/70 bg-slate-50/70 px-2.5 py-1 font-mono text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Bitmask <span className="tabular-nums">{tree.formBitmaskBinary}</span>
        </span>
        <span>
          Allowed:{' '}
          <span className="text-emerald-700 dark:text-emerald-400">
            {tree.allowedForms.join(', ')}
          </span>
        </span>
        {tree.blockedForms.length > 0 && (
          <span>
            Blocked:{' '}
            <span className="text-slate-500 dark:text-slate-400">
              {tree.blockedForms.join(', ')}
            </span>
          </span>
        )}
        {tree.domainTags.length > 0 && (
          <span className="text-slate-400 dark:text-slate-500">
            Sense: {tree.domainTags.join(' · ')}
          </span>
        )}
      </div>

      {/* Candidate Branches */}
      <div className="space-y-1.5">
        {activeBranches.map((b) => (
          <BranchRow key={b.id} branch={b} />
        ))}
        {visibleBlocked.map((b) => (
          <BranchRow key={b.id} branch={b} />
        ))}
        {visiblePruned.map((b) => (
          <BranchRow key={b.id} branch={b} />
        ))}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowAllPruned(true)}
          className="mt-1.5 font-mono text-[11px] text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 dark:text-slate-400 dark:decoration-slate-700 dark:hover:text-slate-200"
        >
          + Show {hiddenCount} more blocked / pruned branch{hiddenCount === 1 ? '' : 'es'}
        </button>
      )}
      {showAllPruned && bitmaskBlocked.length + pruned.length > (depth === 0 ? 4 : 2) && (
        <button
          type="button"
          onClick={() => setShowAllPruned(false)}
          className="mt-1.5 font-mono text-[11px] text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 dark:text-slate-400 dark:decoration-slate-700 dark:hover:text-slate-200"
        >
          Collapse blocked &amp; pruned branches
        </button>
      )}

      {/* Horizontal Cross-Root Horn Jumps */}
      {tree.hornJumps.map((jump) => (
        <div key={`${jump.ruleId}-${jump.toRoot}`} className="mt-2.5">
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-md bg-blue-600/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
            <span>HORN JUMP</span>
            <ArrowRight className="h-3 w-3" />
            <span dir="rtl" lang="ar" className="font-arabic text-sm font-bold">
              {jump.toRoot}
            </span>
            <span className="font-normal text-blue-600/80 dark:text-blue-300/80">
              ({jump.ruleId}: {jump.ruleName})
            </span>
          </div>
          <RootTreeSection tree={jump.targetTree} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
}

export function TreeOfWordsView({ result }: TreeOfWordsViewProps) {
  return (
    <div className="mt-1.5 rounded-lg border border-slate-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2 dark:border-slate-800">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Tree of Words · Goal: {result.goal}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
          {result.executionMs.toFixed(2)} ms
        </span>
      </div>

      <RootTreeSection tree={result.tree} />

      {/* Final Synthesized Output & Tree Seal */}
      <div className="mt-2.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Winning Path:
            </span>
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {result.winningArabicSentence || '—'}
            </span>
          </div>
          {result.verifiedByCore ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-3 w-3" />
              Core Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-3 w-3" />
              All Branches Pruned
            </span>
          )}
        </div>
        <div className="mt-1 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
          Tree SHA-256: {result.treeSha256.slice(0, 24)}…
        </div>
      </div>
    </div>
  );
}
