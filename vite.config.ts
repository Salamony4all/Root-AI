import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 750,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('tesseract')) return 'vendor-ocr';
              if (id.includes('lucide-react') || id.includes('motion')) return 'vendor-ui';
              return 'vendor-react';
            }
            if (id.includes('/src/engine/')) {
              if (
                /\/(lexicon|lexiconIndex|dictionary|morphology|fstMorphology|phonology|phraseParser|unvoweledBeam|verifier|unzipper|proof|arabicOntology|morphologicalAlgebra|rootMatrix|rootDimensions|clitics|v7DialectBridge|v7Kernels|v7Commonsense|v7CausalFrames|canonicalEntity|dialectNormalizer|correspondence)\./.test(
                  id
                )
              ) {
                return 'engine-spec-core';
              }
              if (
                /\/(situationEngine|unifiedBrain|generalReasoner|worldClosure|abduction|pragmatics|quantTemporal|multiClause|factStore|ruleCompiler|reasoner|epistemicGuard|branchGenerator|astIrParser|domainPacks)\./.test(
                  id
                )
              ) {
                return 'engine-reasoning';
              }
              if (
                /\/(craftRuntime|craftSynthesizers|craftInspector|craftGrounder|craftPlanner|craftMcpBridge|svgVisualParser|tinyOcr|codeSynthesizer|agenticAdapter|jsonToolAgent|tools|commandRouter)\./.test(
                  id
                )
              ) {
                return 'engine-craft';
              }
              if (
                /\/(rootGraphTransformer|curriculumTrainer|selfDevelopLoop|seedGenerator|fluencyLoop|fluencyBenchmark|nlg|uxBridge|losslessFrontend|constrainedDecoder|synthesizer|frontierSolver|frontierBenchmark)\./.test(
                  id
                )
              ) {
                return 'engine-neural-nlg';
              }
              return 'engine-dialogue';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
