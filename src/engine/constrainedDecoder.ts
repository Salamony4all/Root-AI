/**
 * Mīzān Verifier-Guided Constrained Beam Decoder (Zero-LLM, CPU Deterministic)
 *
 * Replaces unconstrained greedy/random sampling with token-by-token symbolic constraint
 * masking over the Root-Graph Neural Transformer's logits:
 *   1. CFG / Morphological Transition Mask (script coherence, role transitions, no dangling function words)
 *   2. Ontology OPPOSES & Contradiction Mask (blocks conflicting Arabic roots before softmax)
 *   3. Closed-World Verified Fact Grounding Boost (anchors beams to active VerifiedFactStore triples)
 *   4. Beam Ranking combining sequence log-probability and 10-Rule Fluency Critique score
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { critiqueResponseDraft } from './fluencyLoop';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { SeedKnowledgeStore } from './seedGenerator';
import { translateArabicEntityToEnglish } from './uxBridge';

export interface DecoderMorphologicalFactor {
  root: string | null;
  rootBucket: number;
  patternName: string;
  patternBucket: number;
  roleName: string;
  roleBucket: number;
}

export interface DecoderAttentionEdge {
  fromToken: string;
  toToken: string;
  fromRoot: string | null;
  toRoot: string | null;
  weight: number;
  graphRelation: 'SAME_ROOT' | 'ENTAILS' | 'IS_A' | 'OPPOSES' | 'CONTEXT';
}

export interface ConstrainedTransformerModel {
  readonly config: {
    maxSeqLen: number;
  };
  getVocabulary(): readonly string[];
  getTokenRoot(tokenId: number): string | null;
  getTokenFactors(tokenId: number): DecoderMorphologicalFactor;
  encodeTextWithFactors(
    text: string,
    corpus: LexiconCorpus,
    addBos?: boolean,
    addEos?: boolean
  ): { ids: number[]; factors: DecoderMorphologicalFactor[] };
  forward(
    inputIds: number[],
    ontology?: ArabicOntologyPack,
    seedStore?: SeedKnowledgeStore,
    overrideFactors?: DecoderMorphologicalFactor[]
  ): {
    logits: Float32Array;
    activeV: number;
    lastAttentionEdges: DecoderAttentionEdge[];
  };
}

export interface ConstrainedDecodingParams {
  model: ConstrainedTransformerModel;
  prompt: string;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  facts?: VerifiedFact[];
  seedStore?: SeedKnowledgeStore;
  beamWidth?: number;
  maxNewTokens?: number;
}

export interface ConstrainedBeamCandidate {
  generatedText: string;
  fullSequenceText: string;
  score: number;
  fluencyScore: number;
  perplexity: number;
}

export interface ConstrainedBeamResult {
  generatedText: string;
  fullSequenceText: string;
  perplexity: number;
  attentionEdges: DecoderAttentionEdge[];
  promptRoots: string[];
  maskedGrammarCount: number;
  maskedOpposesCount: number;
  kbBoostedCount: number;
  beamCandidates: ConstrainedBeamCandidate[];
}

const PAD_ID = 0;
const BOS_ID = 1;
const EOS_ID = 2;
const SEP_ID = 3;

function detokenizeBeam(tokens: string[]): string {
  const out: string[] = [];
  for (const tok of tokens) {
    if (!tok || tok.startsWith('<')) continue;
    if (/^[.,،؛?!]$/.test(tok)) {
      if (out.length > 0) {
        out[out.length - 1] += tok;
      } else {
        out.push(tok);
      }
    } else {
      out.push(tok);
    }
  }
  return out.join(' ').trim();
}

export function runVerifierGuidedBeamDecoding(
  params: ConstrainedDecodingParams
): ConstrainedBeamResult {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const enriched = buildDictionaryEnrichedCorpus(params.corpus);
  const beamWidth = Math.max(2, Math.min(4, params.beamWidth ?? 3));
  const maxNewTokens = Math.max(4, Math.min(18, params.maxNewTokens ?? 14));
  const vocabTokens = params.model.getVocabulary();
  const promptIsArabic = /[\u0600-\u06FF]/.test(params.prompt);
  const language: 'EN' | 'AR' = promptIsArabic ? 'AR' : 'EN';

  const encoded = params.model.encodeTextWithFactors(params.prompt, enriched, true, false);
  const promptIds = encoded.ids;
  const promptFactors = encoded.factors;
  const promptRoots = Array.from(
    new Set(
      promptFactors
        .map((f) => f.root)
        .filter((r): r is string => Boolean(r))
    )
  );

  // Build Ontology OPPOSES blacklist + ENTAILS whitelist from prompt roots
  const opposesRoots = new Set<string>();
  const entailsRoots = new Set<string>();
  for (const bridge of ontology.verbBridges) {
    const fromBare = stripDiacritics(bridge.fromRoot);
    const toBare = stripDiacritics(bridge.toRoot);
    if (promptRoots.includes(fromBare)) {
      if (bridge.kind === 'OPPOSES') opposesRoots.add(toBare);
      else entailsRoots.add(toBare);
    }
    if (promptRoots.includes(toBare)) {
      if (bridge.kind === 'OPPOSES') opposesRoots.add(fromBare);
      else entailsRoots.add(fromBare);
    }
  }

  // Extract KB entity/object grounding tokens + negative polarity opposes from VerifiedFactStore
  const kbGroundedTokens = new Set<string>();
  const kbGroundedRoots = new Set<string>();
  for (const fact of params.facts ?? []) {
    const factRoots = [fact.verbRoot, fact.subjectRoot, fact.objectRoot]
      .filter(Boolean)
      .map((r) => stripDiacritics(r));
    const sharesPromptRoot = factRoots.some((r) => promptRoots.includes(r));
    const promptLower = params.prompt.toLowerCase();
    const subjEn = translateArabicEntityToEnglish(fact.subject, false).toLowerCase();
    const objEn = translateArabicEntityToEnglish(fact.object, true).toLowerCase();
    if (sharesPromptRoot || promptLower.includes(subjEn) || params.prompt.includes(stripDiacritics(fact.subject))) {
      for (const r of factRoots) kbGroundedRoots.add(r);
      for (const word of `${subjEn} ${objEn}`.toLowerCase().split(/\s+/)) {
        if (word.length >= 3) kbGroundedTokens.add(word);
      }
      if (fact.polarity === 'POSITIVE') {
        for (const bridge of ontology.verbBridges) {
          const fromB = stripDiacritics(bridge.fromRoot);
          const toB = stripDiacritics(bridge.toRoot);
          if (bridge.kind === 'OPPOSES' && fromB === stripDiacritics(fact.verbRoot)) {
            opposesRoots.add(toB);
          } else if (bridge.kind === 'OPPOSES' && toB === stripDiacritics(fact.verbRoot)) {
            opposesRoots.add(fromB);
          }
        }
      }
    }
  }

  const DETERMINERS = new Set(['a', 'an', 'the']);
  const FUNC_NO_END = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'to', 'of', 'in', 'and', 'on', 'for', 'with', 'into', 'from', 'by', 'that', 'which',
    'في', 'من', 'إلى', 'على', 'عن', 'و', 'أن',
  ]);
  const promptContentIds = new Set(
    promptIds.filter((id) => {
      const tok = (vocabTokens[id] ?? '').toLowerCase();
      return tok.length > 2 && !FUNC_NO_END.has(tok) && !/^[.,،؛?!]$/.test(tok);
    })
  );

  interface BeamState {
    seq: number[];
    factors: DecoderMorphologicalFactor[];
    generatedIds: number[];
    logProb: number;
    ended: boolean;
    maskedGrammar: number;
    maskedOpposes: number;
    kbBoosts: number;
    lastEdges: DecoderAttentionEdge[];
  }

  let beams: BeamState[] = [
    {
      seq: [...promptIds],
      factors: [...promptFactors],
      generatedIds: [],
      logProb: 0,
      ended: false,
      maskedGrammar: 0,
      maskedOpposes: 0,
      kbBoosts: 0,
      lastEdges: [],
    },
  ];

  for (let step = 0; step < maxNewTokens; step++) {
    const nextBeams: BeamState[] = [];
    let anyActive = false;

    for (const beam of beams) {
      if (beam.ended || beam.seq.length >= params.model.config.maxSeqLen) {
        nextBeams.push(beam);
        continue;
      }
      anyActive = true;

      const fwd = params.model.forward(beam.seq, ontology, params.seedStore, beam.factors);
      const T = beam.seq.length;
      const lBase = (T - 1) * fwd.activeV;
      const prevId = beam.seq[T - 1];
      const prevTok = (vocabTokens[prevId] ?? '').toLowerCase();
      const prevFactor = beam.factors[T - 1] ?? params.model.getTokenFactors(prevId);

      const adjLogits = new Float32Array(fwd.activeV);
      let maxLogit = -Infinity;
      let stepMaskedGrammar = 0;
      let stepMaskedOpposes = 0;
      let stepKbBoosts = 0;

      for (let v = 0; v < fwd.activeV; v++) {
        let l = fwd.logits[lBase + v];
        const tok = vocabTokens[v] ?? '';
        const lowTok = tok.toLowerCase();
        const factor = params.model.getTokenFactors(v);

        if (v === PAD_ID || v === BOS_ID || v === SEP_ID) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (v === EOS_ID && (beam.generatedIds.length < 3 || FUNC_NO_END.has(prevTok))) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (promptIsArabic && /^[A-Za-z0-9_-]+$/.test(tok)) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (!promptIsArabic && /[\u0600-\u06FF]/.test(tok)) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (!promptIsArabic && (tok === '،' || tok === '؛' || tok === '؟')) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (promptIsArabic && tok === ',') {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (
          DETERMINERS.has(prevTok) &&
          (DETERMINERS.has(lowTok) ||
            FUNC_NO_END.has(lowTok) ||
            factor.roleName === 'VERB' ||
            factor.roleName === 'COPULA')
        ) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (FUNC_NO_END.has(prevTok) && (FUNC_NO_END.has(lowTok) || /^[.,،؛?!]$/.test(tok))) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (
          (prevFactor.roleName === 'PREP' || prevFactor.roleName === 'VERB' || prevFactor.roleName === 'COPULA') &&
          factor.roleName === 'COPULA'
        ) {
          l = -1e9;
          stepMaskedGrammar++;
        } else if (factor.root && opposesRoots.has(stripDiacritics(factor.root))) {
          // Strict Ontology & Closed-World OPPOSES mask BEFORE softmax
          l = -1e9;
          stepMaskedOpposes++;
        } else if (beam.generatedIds.slice(-3).includes(v)) {
          l = -1e9;
          stepMaskedGrammar++;
        } else {
          if (beam.generatedIds.length < 4 && promptContentIds.has(v)) {
            l -= 2.2;
          }
          if (beam.generatedIds.length === 0 && /^[.,،؛?!]$/.test(tok)) {
            l = -1e9;
            stepMaskedGrammar++;
          } else {
            if (factor.root && promptRoots.includes(stripDiacritics(factor.root))) {
              l += 0.65;
            }
            if (factor.root && entailsRoots.has(stripDiacritics(factor.root))) {
              l += 0.85;
            }
            if (
              kbGroundedTokens.has(lowTok) ||
              (factor.root && kbGroundedRoots.has(stripDiacritics(factor.root)))
            ) {
              l += 1.15;
              stepKbBoosts++;
            }
          }
        }
        adjLogits[v] = l;
        if (l > maxLogit) maxLogit = l;
      }

      let sumExp = 0;
      for (let v = 0; v < fwd.activeV; v++) {
        const e = adjLogits[v] <= -1e8 ? 0 : Math.exp(adjLogits[v] - maxLogit);
        adjLogits[v] = e;
        sumExp += e;
      }
      if (sumExp <= 0) {
        nextBeams.push({ ...beam, ended: true, lastEdges: fwd.lastAttentionEdges });
        continue;
      }

      const invSum = 1 / sumExp;
      const topTokenProbs: Array<{ id: number; prob: number }> = [];
      for (let v = 2; v < fwd.activeV; v++) {
        if (adjLogits[v] > 0) {
          topTokenProbs.push({ id: v, prob: adjLogits[v] * invSum });
        }
      }
      topTokenProbs.sort((a, b) => b.prob - a.prob);

      const branchCount = Math.min(beamWidth, topTokenProbs.length);
      for (let b = 0; b < branchCount; b++) {
        const cand = topTokenProbs[b];
        const logP = Math.log(Math.max(1e-7, cand.prob));
        if (cand.id === EOS_ID) {
          nextBeams.push({
            ...beam,
            logProb: beam.logProb + logP,
            ended: true,
            maskedGrammar: beam.maskedGrammar + stepMaskedGrammar,
            maskedOpposes: beam.maskedOpposes + stepMaskedOpposes,
            kbBoosts: beam.kbBoosts + stepKbBoosts,
            lastEdges: fwd.lastAttentionEdges,
          });
          continue;
        }
        const tokStr = vocabTokens[cand.id] ?? '';
        const shouldEnd = (tokStr === '.' || tokStr === '؟') && beam.generatedIds.length + 1 >= 4;
        nextBeams.push({
          seq: [...beam.seq, cand.id],
          factors: [...beam.factors, params.model.getTokenFactors(cand.id)],
          generatedIds: [...beam.generatedIds, cand.id],
          logProb: beam.logProb + logP,
          ended: shouldEnd,
          maskedGrammar: beam.maskedGrammar + stepMaskedGrammar,
          maskedOpposes: beam.maskedOpposes + stepMaskedOpposes,
          kbBoosts: beam.kbBoosts + stepKbBoosts,
          lastEdges: fwd.lastAttentionEdges,
        });
      }
    }

    if (!anyActive) break;

    // Deduplicate beams by generated sequence and keep top beamWidth by normalized log-prob
    const dedup = new Map<string, BeamState>();
    for (const nb of nextBeams) {
      const key = nb.generatedIds.join(',');
      const prev = dedup.get(key);
      if (!prev || nb.logProb > prev.logProb) {
        dedup.set(key, nb);
      }
    }
    beams = Array.from(dedup.values())
      .sort((a, b) => {
        const aNorm = a.logProb / Math.max(1, a.generatedIds.length);
        const bNorm = b.logProb / Math.max(1, b.generatedIds.length);
        return bNorm - aNorm;
      })
      .slice(0, beamWidth);
  }

  const promptTokens = promptIds.slice(1).map((id) => vocabTokens[id] ?? '');
  const evaluatedBeams = beams.map((beam) => {
    const genToks = beam.generatedIds.map((id) => vocabTokens[id] ?? '');
    const generatedText = detokenizeBeam(genToks);
    const fullSequenceText = detokenizeBeam([...promptTokens, ...genToks]);
    const perplexity = Number(
      Math.exp(-beam.logProb / Math.max(1, beam.generatedIds.length)).toFixed(2)
    );
    const critique = critiqueResponseDraft(fullSequenceText || params.prompt, {
      language,
      intent: 'GENERAL_RESPONSE',
      userPrompt: params.prompt,
      rawDraft: fullSequenceText || params.prompt,
      ontology,
    });
    const combinedScore = critique.score - perplexity * 1.5 + beam.kbBoosts * 0.25;
    return {
      beam,
      generatedText,
      fullSequenceText,
      perplexity,
      fluencyScore: critique.score,
      combinedScore,
    };
  });

  evaluatedBeams.sort((a, b) => b.combinedScore - a.combinedScore);
  const winner = evaluatedBeams[0];

  return {
    generatedText: winner?.generatedText ?? '',
    fullSequenceText: winner?.fullSequenceText ?? params.prompt,
    perplexity: winner?.perplexity ?? 1.0,
    attentionEdges: winner?.beam.lastEdges ?? [],
    promptRoots,
    maskedGrammarCount: winner?.beam.maskedGrammar ?? 0,
    maskedOpposesCount: winner?.beam.maskedOpposes ?? 0,
    kbBoostedCount: winner?.beam.kbBoosts ?? 0,
    beamCandidates: evaluatedBeams.map((e) => ({
      generatedText: e.generatedText,
      fullSequenceText: e.fullSequenceText,
      score: Number(e.combinedScore.toFixed(2)),
      fluencyScore: e.fluencyScore,
      perplexity: e.perplexity,
    })),
  };
}
