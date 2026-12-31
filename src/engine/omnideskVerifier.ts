/**
 * OmniDesk verifier beta — Root-AI as verifier layer, not brain.
 *
 * Seed command -> algebra spec (root x wazn, target, device, risk)
 * -> approval card -> Mohamed approves -> OmniDesk executes.
 * Nothing here executes anything. A spec is unverified growth until
 * the user approves the exact card; approval mints an executable
 * spec for that card only. Questions, negations, ambiguous pronoun
 * targets, and mere mentions never become executable — that is the
 * false-action guard this layer exists for.
 */
export type CommandRisk = 'low' | 'medium' | 'high';
export type CommandStatus = 'SPECIFIED' | 'PARTIAL' | 'BLOCKED' | 'NOT_A_COMMAND';

export interface CommandSpec {
  action: string;
  /** Arabic root of the action verb: material dimension. */
  root: string;
  /** Awzan form: causal/valency dimension. */
  wazn: string;
  target: string | null;
  device: 'phone' | 'pc' | null;
  risk: CommandRisk;
  status: CommandStatus;
  unresolved: string[];
  verified: false;
}

export interface ApprovalCard {
  seed: string;
  /** Clean prose shown first; mechanism stays in the card. */
  prose: string;
  spec: CommandSpec;
  requiresApproval: true;
  /** Only a SPECIFIED card can be approved into an executable spec. */
  approvable: boolean;
  verified: false;
}

export interface ExecutableSpec extends CommandSpec {
  approvedBy: 'user';
  seed: string;
}

// Closed-class action inventory: finite verbs, each typed by root/wazn.
// This is a command grammar, not a knowledge lookup — targets stay open.
const ACTIONS: Record<string, { root: string; wazn: string; risk: CommandRisk }> = {
  open: { root: 'ف-ت-ح', wazn: 'I', risk: 'low' },
  close: { root: 'غ-ل-ق', wazn: 'IV', risk: 'low' },
  search: { root: 'ب-ح-ث', wazn: 'I', risk: 'low' },
  show: { root: 'ع-ر-ض', wazn: 'I', risk: 'low' },
  click: { root: 'ن-ق-ر', wazn: 'I', risk: 'medium' },
  type: { root: 'ك-ت-ب', wazn: 'I', risk: 'medium' },
  send: { root: 'ر-س-ل', wazn: 'IV', risk: 'medium' },
  call: { root: 'ت-ص-ل', wazn: 'VIII', risk: 'medium' },
  delete: { root: 'ح-ذ-ف', wazn: 'I', risk: 'high' },
  remove: { root: 'ح-ذ-ف', wazn: 'I', risk: 'high' },
  shutdown: { root: 'ط-ف-أ', wazn: 'IV', risk: 'high' },
  restart: { root: 'ع-و-د', wazn: 'IV', risk: 'high' },
  pay: { root: 'د-ف-ع', wazn: 'I', risk: 'high' },
  buy: { root: 'ش-ر-ي', wazn: 'VIII', risk: 'high' },
  'افتح': { root: 'ف-ت-ح', wazn: 'I', risk: 'low' },
  'أغلق': { root: 'غ-ل-ق', wazn: 'IV', risk: 'low' },
  'ابحث': { root: 'ب-ح-ث', wazn: 'I', risk: 'low' },
  'احذف': { root: 'ح-ذ-ف', wazn: 'I', risk: 'high' },
  'أرسل': { root: 'ر-س-ل', wazn: 'IV', risk: 'medium' },
};

const QUESTION_HEADS = /^(what|why|how|when|where|who|which|is|are|do|does|did|can|could|هل|ما|ماذا|لماذا|كيف|متى|أين)\b/i;
const NEGATION = /\b(don't|do not|never|stop|لا|لن)\b/i;
const PRONOUN_TARGET = /^(it|that|this|them|him|her|هذا|ذلك|هذه)$/i;

export function specifyCommand(seed: string): CommandSpec {
  const text = seed.trim().replace(/[.!]+$/, '');
  const base = { target: null, device: null, unresolved: [] as string[], verified: false as const };
  // Questions are not commands — the "what on my phone" lesson:
  // a question keeps its full text and mints no action.
  if (text.endsWith('?') || text.endsWith('؟') || QUESTION_HEADS.test(text)) {
    return { ...base, action: 'none', root: '', wazn: '', risk: 'low', status: 'NOT_A_COMMAND', unresolved: ['question, not a command'] };
  }
  const device = /(on my phone|on the phone|على هاتفي|في الهاتف)/i.test(text) ? 'phone'
    : /(on my pc|on the pc|on my computer|على الحاسوب)/i.test(text) ? 'pc' : null;
  const stripped = text
    .replace(/\b(on my phone|on the phone|on my pc|on the pc|on my computer)\b/i, '')
    .replace(/(على هاتفي|في الهاتف|على الحاسوب)/, '')
    .trim();
  const negated = NEGATION.test(text);
  const [head, ...rest] = stripped.replace(/^(don't|do not|never|لا|لن)\s+/i, '').split(/\s+/);
  const action = ACTIONS[head?.toLowerCase()] ?? ACTIONS[head];
  if (!action) {
    return { ...base, device, action: 'none', root: '', wazn: '', risk: 'low', status: 'NOT_A_COMMAND', unresolved: [`no command verb: ${head ?? ''}`] };
  }
  const verb = head.toLowerCase() in ACTIONS ? head.toLowerCase() : head;
  if (negated) {
    return { ...base, device, action: verb, ...action, status: 'BLOCKED', unresolved: ['negated command'] };
  }
  const target = rest.join(' ').replace(/^(the|a|an)\s+/i, '').trim() || null;
  const unresolved: string[] = [];
  if (!target) unresolved.push('missing target');
  else if (PRONOUN_TARGET.test(target)) unresolved.push(`ambiguous pronoun target: ${target}`);
  if (!device) unresolved.push('device not named (phone/pc)');
  const status: CommandStatus = !target || PRONOUN_TARGET.test(target ?? '') ? 'PARTIAL' : 'SPECIFIED';
  return { action: verb, ...action, target, device, status, unresolved, verified: false };
}

export function buildApprovalCard(seed: string): ApprovalCard {
  const spec = specifyCommand(seed);
  const prose = spec.status === 'SPECIFIED'
    ? `I can ${spec.action} ${spec.target}${spec.device ? ` on your ${spec.device}` : ''} — approve to run it.`
    : spec.status === 'BLOCKED'
      ? 'That command is negated — nothing will run.'
      : spec.status === 'NOT_A_COMMAND'
      ? 'That reads as a question or mention, not a command — nothing to run.'
      : `I need one thing before this can run: ${spec.unresolved[0]}.`;
  return { seed, prose, spec, requiresApproval: true, approvable: spec.status === 'SPECIFIED', verified: false };
}

/** Approval mints the executable spec; anything else returns null. */
export function approveCard(card: ApprovalCard, decision: 'approve' | 'reject'): ExecutableSpec | null {
  if (decision !== 'approve' || !card.approvable) return null;
  return { ...card.spec, approvedBy: 'user', seed: card.seed };
}
