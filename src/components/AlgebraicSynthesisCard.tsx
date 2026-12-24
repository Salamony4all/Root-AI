import { SelfComposedBlueprint } from '../engine/selfComposingAlgebra';

interface AlgebraicSynthesisCardProps {
  blueprint: SelfComposedBlueprint;
}

export function AlgebraicSynthesisCard({ blueprint }: AlgebraicSynthesisCardProps) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
        <div className="min-w-0">
          <div className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {blueprint.title}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {blueprint.subtitle}
          </div>
        </div>
        <div
          dir="rtl"
          lang="ar"
          className="font-arabic text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          {blueprint.operatorArabicLabel}
        </div>
      </div>

      {/* Live Parametric Dual-Pole SVG Geometry */}
      <div className="flex items-center justify-center bg-white/80 px-3 py-3 dark:bg-slate-950/60">
        <svg
          viewBox={blueprint.svgViewBox}
          role="img"
          aria-label={`Algebraic root synthesis diagram for ${blueprint.title}`}
          className="h-auto w-full max-w-[360px]"
        >
          {blueprint.svgPrimitives.map((prim, idx) => {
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
                  strokeDasharray={prim.dashArray}
                />
              );
            }
            if (prim.shape === 'polygon') {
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
            }
            if (prim.shape === 'path') {
              return (
                <path
                  key={`d-${idx}`}
                  d={prim.d}
                  stroke={prim.stroke}
                  fill={prim.fill}
                  strokeWidth={prim.strokeWidth}
                  opacity={prim.opacity}
                />
              );
            }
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
          })}

          {/* Left Fixed Root Anchor */}
          <text
            x="96"
            y="114"
            textAnchor="middle"
            fill={blueprint.accentLeftHex}
            fontSize="11"
            fontWeight="700"
            className="font-arabic"
          >
            {blueprint.leftRoot}
          </text>
          <text
            x="96"
            y="188"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11"
            fontWeight="600"
            className="fill-slate-700 dark:fill-slate-300"
          >
            {blueprint.leftTerm}
          </text>

          {/* Center Classical Arabic Operator */}
          <text
            x="180"
            y="114"
            textAnchor="middle"
            fill={blueprint.bridgeHex}
            fontSize="11"
            fontWeight="700"
            className="font-arabic"
          >
            {blueprint.operatorPatternAr}
          </text>
          <text
            x="180"
            y="34"
            textAnchor="middle"
            fill="currentColor"
            fontSize="10"
            className="fill-slate-500 dark:fill-slate-400"
          >
            {`${Math.round(blueprint.couplingScore * 100)}% resonance`}
          </text>

          {/* Right Fixed Root Anchor */}
          <text
            x="264"
            y="114"
            textAnchor="middle"
            fill={blueprint.accentRightHex}
            fontSize="11"
            fontWeight="700"
            className="font-arabic"
          >
            {blueprint.rightRoot}
          </text>
          <text
            x="264"
            y="188"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11"
            fontWeight="600"
            className="fill-slate-700 dark:fill-slate-300"
          >
            {blueprint.rightTerm}
          </text>
        </svg>
      </div>

      {/* Emergent Compositional Traits */}
      {blueprint.emergentCapabilities.length > 0 && (
        <div className="space-y-1 border-t border-slate-200/80 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800/80 dark:text-slate-300">
          {blueprint.emergentCapabilities.map((cap, idx) => (
            <div key={`cap-${idx}`} className="flex items-start gap-2 leading-relaxed">
              <svg viewBox="0 0 8 8" aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0">
                <circle
                  cx="4"
                  cy="4"
                  r="3"
                  fill={
                    idx === 0
                      ? blueprint.bridgeHex
                      : idx === 1
                        ? blueprint.accentLeftHex
                        : blueprint.accentRightHex
                  }
                />
              </svg>
              <span>{cap}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
