import { useMemo, useState } from 'react';
import { GitBranch, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  ALL_TREE_MODALITIES,
  growTreeGeneration,
  growTreeNode,
  MODALITY_SPECS,
  plantRootIntelligenceTree,
  verifyFixedRootConservation,
  type DesignBranchPayload,
  type RootIntelligenceTree,
  type RootTreeNode,
  type TreeBranchModality,
} from '../engine/rootIntelligenceTree';

interface RootIntelligenceTreePanelProps {
  onSealInChat?: (cmd: string) => Promise<void> | void;
}

const MODALITY_STROKE: Record<TreeBranchModality | 'ROOT', string> = {
  ROOT: '#0f172a',
  TEXT: '#059669',
  TOOL: '#2563eb',
  DESIGN: '#d97706',
  CODE: '#4f46e5',
  LOGIC: '#0d9488',
};

interface PositionedNode {
  node: RootTreeNode;
  x: number;
  y: number;
}

function computeTreeLayout(tree: RootIntelligenceTree): {
  positions: Record<string, PositionedNode>;
  width: number;
  height: number;
} {
  const byDepth = new Map<number, RootTreeNode[]>();
  for (const id of tree.nodeOrder) {
    const n = tree.nodes[id];
    if (!n) continue;
    const list = byDepth.get(n.depth) ?? [];
    list.push(n);
    byDepth.set(n.depth, list);
  }

  let maxCols = 0;
  let maxRowsInAnyDepth = 1;
  for (const [d, list] of byDepth.entries()) {
    if (d > maxCols) maxCols = d;
    if (list.length > maxRowsInAnyDepth) maxRowsInAnyDepth = list.length;
  }

  const colSpacing = 136;
  const rowSpacing = 36;
  const padX = 56;
  const headerTop = 44;
  const padBottom = 26;
  const width = Math.max(460, padX * 2 + maxCols * colSpacing + 40);
  const bodyHeight = Math.max(168, Math.max(1, maxRowsInAnyDepth - 1) * rowSpacing + 12);
  const height = headerTop + bodyHeight + padBottom;

  const positions: Record<string, PositionedNode> = {};
  for (let d = 0; d <= maxCols; d++) {
    const list = byDepth.get(d) ?? [];
    const totalSpan = Math.max(0, (list.length - 1) * rowSpacing);
    const startY = headerTop + (bodyHeight - totalSpan) / 2;
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      positions[node.id] = {
        node,
        x: padX + d * colSpacing,
        y: startY + i * rowSpacing,
      };
    }
  }

  return { positions, width, height };
}

function ParametricDesignPreview({ payload }: { payload: DesignBranchPayload }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[164px_1fr] items-start">
      <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-950">
        <svg
          viewBox={payload.svgViewBox}
          className="h-36 w-36"
          role="img"
          aria-label={`Parametric ${payload.symmetryOrder}-fold geometric design for root ${payload.centerGlyph}`}
        >
          {payload.svgPrimitives.map((prim, idx) => {
            if (prim.shape === 'circle') {
              return (
                <circle
                  key={`c-${idx}`}
                  cx={prim.cx}
                  cy={prim.cy}
                  r={prim.r}
                  stroke={prim.stroke}
                  fill={prim.fill}
                  strokeWidth={prim.strokeWidth}
                  opacity={prim.opacity}
                />
              );
            }
            if (prim.shape === 'line') {
              return (
                <line
                  key={`l-${idx}`}
                  x1={prim.x1}
                  y1={prim.y1}
                  x2={prim.x2}
                  y2={prim.y2}
                  stroke={prim.stroke}
                  strokeWidth={prim.strokeWidth}
                  opacity={prim.opacity}
                />
              );
            }
            return (
              <polygon
                key={`p-${idx}`}
                points={prim.points}
                stroke={prim.stroke}
                fill={prim.fill}
                strokeWidth={prim.strokeWidth}
                opacity={prim.opacity}
              />
            );
          })}
          <circle
            cx="100"
            cy="100"
            r="16"
            fill={payload.surfaceHex}
            stroke={payload.accentHex}
            strokeWidth="1.2"
          />
          <text
            x="100"
            y="104"
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill={payload.accentHex}
          >
            {payload.centerGlyph}
          </text>
        </svg>
        <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
          <span
            className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-300 dark:border-slate-700"
            style={{ backgroundColor: payload.accentHex }}
          />
          <span>{payload.accentHex}</span>
          <span
            className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-300 dark:border-slate-700"
            style={{ backgroundColor: payload.secondaryHex }}
          />
          <span>{payload.secondaryHex}</span>
        </div>
      </div>

      <div className="space-y-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
        <div className="font-semibold text-slate-900 dark:text-slate-100">
          {payload.tierLabel} · {payload.symmetryOrder}-Fold Symmetry
        </div>
        <div className="text-slate-500 dark:text-slate-400">{payload.layoutSpec}</div>
        <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-2 text-[10px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          {payload.cssTokens.join('\n')}
        </pre>
      </div>
    </div>
  );
}

export function RootIntelligenceTreePanel({ onSealInChat }: RootIntelligenceTreePanelProps) {
  const [seedInput, setSeedInput] = useState('knowledge builds tools and design');
  const [tree, setTree] = useState<RootIntelligenceTree>(() =>
    plantRootIntelligenceTree({ seedText: 'knowledge builds tools and design' })
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => {
    const initial = plantRootIntelligenceTree({ seedText: 'knowledge builds tools and design' });
    const designNode = initial.nodeOrder.find((id) => initial.nodes[id]?.modality === 'DESIGN');
    return designNode ?? 'root-0';
  });
  const [activeModalityFilter, setActiveModalityFilter] = useState<TreeBranchModality | 'ALL'>(
    'ALL'
  );

  const conservation = useMemo(() => verifyFixedRootConservation(tree), [tree]);
  const layout = useMemo(() => computeTreeLayout(tree), [tree]);
  const selectedNode: RootTreeNode = tree.nodes[selectedNodeId] ?? tree.nodes['root-0'];

  const handlePlantSeed = () => {
    const clean = seedInput.trim() || 'ع-ل-م';
    const planted = plantRootIntelligenceTree({ seedText: clean });
    setTree(planted);
    const firstDesign = planted.nodeOrder.find((id) => planted.nodes[id]?.modality === 'DESIGN');
    setSelectedNodeId(firstDesign ?? 'root-0');
  };

  const handleGrowSelected = (modalities?: readonly TreeBranchModality[]) => {
    const targetModalities =
      modalities ??
      (activeModalityFilter === 'ALL' ? ALL_TREE_MODALITIES : [activeModalityFilter]);
    const next = growTreeNode(tree, selectedNode.id, targetModalities);
    setTree(next);
    const newestId = next.nodeOrder[next.nodeOrder.length - 1];
    if (newestId) setSelectedNodeId(newestId);
  };

  const handleGrowWave = () => {
    const targetModalities =
      activeModalityFilter === 'ALL' ? ALL_TREE_MODALITIES : [activeModalityFilter];
    const next = growTreeGeneration(tree, {
      modalities: targetModalities,
      maxFrontierPerWave: 2,
    });
    setTree(next);
    const newestId = next.nodeOrder[next.nodeOrder.length - 1];
    if (newestId) setSelectedNodeId(newestId);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <GitBranch className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xs font-semibold tracking-wide text-slate-800 dark:text-slate-200">
            Root Intelligence Tree · <span className="font-arabic">شجرة ذكاء الجذر</span>
          </h3>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>
            {conservation.conserved ? 'Fixed Root Conserved' : 'Drift Detected'} · Depth{' '}
            {tree.maxDepth} · {tree.nodeOrder.length} Nodes
          </span>
        </div>
      </div>

      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        The Arabic root anchor is immutable (<span className="font-mono">p(r₀) | rad(v)</span>),
        while Text, Tools, Design, Code, and Logic branches grow indefinitely to any depth.
      </p>

      {/* Seed Planting Bar */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor="root-tree-seed-input" className="sr-only">
          Seed text in English or Arabic
        </label>
        <input
          id="root-tree-seed-input"
          type="text"
          dir="auto"
          value={seedInput}
          onChange={(e) => setSeedInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handlePlantSeed();
          }}
          placeholder="Enter English or Arabic seed text or root (e.g. ك-ت-ب, knowledge builds tools)…"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="button"
          onClick={handlePlantSeed}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
        >
          <RefreshCw className="h-3 w-3" />
          Plant Seed
        </button>
      </div>

      {/* Immutable Fixed Root Metadata Strip (Unboxed Typography · Zero Pills) */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
        <span>
          Fixed Root:{' '}
          <strong dir="rtl" lang="ar" className="font-arabic text-sm text-slate-900 dark:text-slate-100">
            {tree.fixedRoot.root}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>p(r₀) = {tree.fixedRoot.rootPrime.toString()}</span>
        <span aria-hidden="true">·</span>
        <span>{tree.fixedRoot.rootClass}</span>
        <span aria-hidden="true">·</span>
        <span>Bitmask {tree.fixedRoot.formBitmaskBinary}</span>
        <span aria-hidden="true">·</span>
        <span>Gens {tree.totalGenerations}</span>
      </div>

      {/* Modality Target Selector + Unbounded Growth Controls */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950"
          role="tablist"
          aria-label="Growth modality filter"
        >
          <button
            type="button"
            onClick={() => setActiveModalityFilter('ALL')}
            className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              activeModalityFilter === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            All (5)
          </button>
          {ALL_TREE_MODALITIES.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setActiveModalityFilter(m);
                const latestMatch = [...tree.nodeOrder]
                  .reverse()
                  .find((id) => tree.nodes[id]?.modality === m);
                if (latestMatch) setSelectedNodeId(latestMatch);
              }}
              className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                activeModalityFilter === m
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {m.charAt(0) + m.slice(1).toLowerCase()} ({tree.modalityCounts[m]})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleGrowWave}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Grow Next Wave (d={tree.maxDepth + 1})
          </button>
          {onSealInChat && (
            <button
              type="button"
              onClick={() => void onSealInChat(`/grow ${tree.fixedRoot.initialSeedText}`)}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Seal in Chat (/grow)
            </button>
          )}
        </div>
      </div>

      {/* Interactive Scrollable SVG Tree Canvas (Unlimited Horizontal Depth) */}
      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/70">
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block"
          role="img"
          aria-label={`Root Intelligence Tree anchored at ${tree.fixedRoot.root} with ${tree.nodeOrder.length} nodes across depth ${tree.maxDepth}`}
        >
          {/* Depth Axis Guides */}
          {Array.from({ length: tree.maxDepth + 1 }, (_, d) => {
            const x = 56 + d * 136;
            return (
              <g key={`axis-${d}`}>
                <line
                  x1={x}
                  y1={14}
                  x2={x}
                  y2={layout.height - 10}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={12}
                  textAnchor="middle"
                  fontSize="9"
                  fontFamily="ui-monospace, monospace"
                  className="fill-slate-400 dark:fill-slate-500"
                >
                  {d === 0 ? 'FIXED ROOT' : `DEPTH ${d}`}
                </text>
              </g>
            );
          })}

          {/* Smooth Cubic Bézier Branch Edges */}
          {tree.nodeOrder.map((id) => {
            const pos = layout.positions[id];
            if (!pos || !pos.node.parentId) return null;
            const parentPos = layout.positions[pos.node.parentId];
            if (!parentPos) return null;
            const midX = (parentPos.x + pos.x) / 2;
            const stroke = MODALITY_STROKE[pos.node.modality];
            const isHighlighted =
              pos.node.id === selectedNode.id || pos.node.parentId === selectedNode.id;
            return (
              <path
                key={`edge-${id}`}
                d={`M ${parentPos.x} ${parentPos.y} C ${midX} ${parentPos.y}, ${midX} ${pos.y}, ${pos.x} ${pos.y}`}
                fill="none"
                stroke={stroke}
                strokeWidth={isHighlighted ? 2 : 1.15}
                opacity={isHighlighted ? 0.95 : 0.45}
              />
            );
          })}

          {/* Interactive Tree Nodes */}
          {tree.nodeOrder.map((id) => {
            const pos = layout.positions[id];
            if (!pos) return null;
            const { node, x, y } = pos;
            const isRoot = node.modality === 'ROOT';
            const isSelected = node.id === selectedNode.id;
            const stroke = MODALITY_STROKE[node.modality];
            return (
              <g
                key={`node-${id}`}
                role="button"
                tabIndex={0}
                aria-label={`${node.modality} node ${node.title} at depth ${node.depth}`}
                onClick={() => setSelectedNodeId(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedNodeId(node.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <circle
                  cx={x}
                  cy={y}
                  r={isRoot ? 15 : isSelected ? 10 : 7.5}
                  fill={isSelected || isRoot ? stroke : '#ffffff'}
                  stroke={stroke}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                <text
                  x={x}
                  y={isRoot ? y + 4 : y + 3}
                  textAnchor="middle"
                  fontSize={isRoot ? '9.5' : '7.5'}
                  fontWeight="700"
                  fill={isSelected || isRoot ? '#ffffff' : stroke}
                >
                  {isRoot ? node.fixedRoot : node.modality.slice(0, 1)}
                </text>
                {!isRoot && (
                  <text
                    x={x + 12}
                    y={y + 3}
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    className={
                      isSelected
                        ? 'fill-slate-900 font-semibold dark:fill-slate-100'
                        : 'fill-slate-500 dark:fill-slate-400'
                    }
                  >
                    {node.activeRoot} · {node.modality.toLowerCase()}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Node Artifact Inspector & Direct Sub-Branch Growth */}
      <div className="mt-3 rounded-lg border border-slate-200/90 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              Coord {selectedNode.coordinate} · Depth {selectedNode.depth} · Operator{' '}
              <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-700 dark:text-slate-300">
                {selectedNode.arabicOperatorRoot}
              </span>{' '}
              · Active Root{' '}
              <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-900 dark:text-slate-100">
                {selectedNode.activeRoot}
              </span>{' '}
              (Form {selectedNode.activeForm})
            </div>
            <div className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {selectedNode.title}
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleGrowSelected()}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-2.5 py-1 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-600/20 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
          >
            <Plus className="h-3 w-3" />
            Grow Selected (+1 Depth)
          </button>
        </div>

        {/* Modality-Specific Live Rendered Artifact */}
        <div className="mt-2.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
          {selectedNode.payload === null ? (
            <div className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
              <div>{selectedNode.summary}</div>
              <div className="text-slate-500 dark:text-slate-400">
                Genesis Seed: &ldquo;{tree.fixedRoot.initialSeedText}&rdquo; · Hash{' '}
                {tree.fixedRoot.genesisHash.slice(0, 14)}…
              </div>
            </div>
          ) : selectedNode.payload.kind === 'TEXT' ? (
            <div className="space-y-2 text-xs">
              <div
                dir="rtl"
                lang="ar"
                className="font-arabic text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                {selectedNode.payload.arabicClause}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                {selectedNode.payload.englishClause}
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                <div>
                  Past:{' '}
                  <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-900 dark:text-slate-100">
                    {selectedNode.payload.paradigm.past3ms}
                  </span>
                </div>
                <div>
                  Masdar:{' '}
                  <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-900 dark:text-slate-100">
                    {selectedNode.payload.paradigm.masdar}
                  </span>
                </div>
                <div>
                  Participle:{' '}
                  <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-900 dark:text-slate-100">
                    {selectedNode.payload.paradigm.activeParticiple}
                  </span>
                </div>
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                Next Child Seeds: {selectedNode.payload.childRoots.join(' · ')} ({selectedNode.payload.relationEdgeLabel})
              </div>
            </div>
          ) : selectedNode.payload.kind === 'TOOL' ? (
            <div className="space-y-2 font-mono text-[11px]">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedNode.payload.outputSummary}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                {selectedNode.payload.outputMetrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded border border-slate-200/80 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <span className="text-slate-500 dark:text-slate-400">{m.label}: </span>
                    <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                      {m.value}
                    </strong>
                  </div>
                ))}
              </div>
              <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2 text-[10px] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                {selectedNode.payload.toolCallJson}
              </pre>
            </div>
          ) : selectedNode.payload.kind === 'DESIGN' ? (
            <ParametricDesignPreview payload={selectedNode.payload} />
          ) : selectedNode.payload.kind === 'CODE' ? (
            <div className="space-y-2 font-mono text-[11px]">
              <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2.5 text-[10px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                {selectedNode.payload.snippet}
              </pre>
              <div className="space-y-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                {selectedNode.payload.invariants.map((inv, idx) => (
                  <div key={`inv-${idx}`}>• {inv}</div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="text-slate-900 dark:text-slate-100">
                {selectedNode.payload.formalRule}
              </div>
              <div className="text-emerald-700 dark:text-emerald-400">
                {selectedNode.payload.divisibilityProof} · B_χ ={' '}
                {selectedNode.payload.reflectionBalanceBChi.toFixed(4)}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                {selectedNode.payload.arabicAlgebraExpr}
              </div>
            </div>
          )}

          {/* Per-node Fixed-Root Divisibility Footer */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 font-mono text-[10px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              Invariant: p({tree.fixedRoot.root})={tree.fixedRoot.rootPrime.toString()} ∣ rad(v)=
              {selectedNode.radicalSignature.toString()}
            </span>
            <span>
              Modality Prime:{' '}
              {selectedNode.modality === 'ROOT'
                ? '1'
                : MODALITY_SPECS[selectedNode.modality].prime.toString()}{' '}
              · Merkle {selectedNode.merkleHash.slice(0, 10)}…
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
