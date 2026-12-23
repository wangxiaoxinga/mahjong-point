import { isStoredInput } from './storage';
import { validateInput } from './scoring';
import type { HandInput, ScoreResult } from './types';

export interface PracticeHand {
  input: HandInput;
  source: { platform: 'local' } | { platform: 'majsoul' | 'tenhou'; year: number; kyoku: number };
}
export interface PracticeAnswer {
  kind: 'normal' | 'yakuman';
  han: number;
  fu: number;
  yakumanCount: number;
  payments: number[];
}

export function compareAnswer(answer: PracticeAnswer, result: ScoreResult) {
  const rows: { label: string; actual: string; expected: string; correct: boolean }[] = [];
  function add(label: string, actual: string, expected: string) {
    rows.push({ label, actual, expected, correct: actual === expected });
  }
  const isYakuman = result.yakumanCount > 0;
  if ((answer.kind === 'yakuman') !== isYakuman) {
    add('和牌类型', answer.kind === 'yakuman' ? `${answer.yakumanCount}倍役满` : `${answer.han}番${answer.fu}符`,
      isYakuman ? `${result.yakumanCount}倍役满` : `${result.han}番${result.fu}符`);
  } else if (isYakuman) {
    add('役满倍数', `${answer.yakumanCount}倍`, `${result.yakumanCount}倍`);
  } else {
    add('番数', `${answer.han}番`, `${result.han}番`);
    add('符数', `${answer.fu}符`, `${result.fu}符`);
  }
  // The API expects dealer-first payments. Present them in the same order as ResultCard.
  result.payments.map((payment, index) => ({ payment, index })).reverse().forEach(({ payment, index }) => {
    add(payment.label + '付款', answer.payments[index].toLocaleString('zh-CN'), payment.withHonba.toLocaleString('zh-CN'));
  });
  return rows;
}

const KEY = 'mahjong-point:mistakes:v1';

export function isPracticeInput(value: unknown): value is HandInput {
  return isStoredInput(value) && !validateInput(value).length;
}

export function isPracticeHand(value: unknown): value is PracticeHand {
  if (!value || typeof value !== 'object') return false;
  const { input, source } = value as PracticeHand;
  if (!source || !isPracticeInput(input)) return false;
  return source.platform === 'local' || (['majsoul', 'tenhou'].includes(source.platform)
    && Number.isInteger(source.year) && [1, 2, 3, 4].includes(source.kyoku));
}

export function readMistakes(): { hands: PracticeHand[]; warning: string } {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (Array.isArray(value) && value.every(isPracticeHand)) return { hands: value, warning: '' };
  } catch { /* Inaccessible and malformed data must not be overwritten. */ }
  return { hands: [], warning: '无法读取本机错题，请检查浏览器存储。仍可随机练习或重练当前错题。' };
}

export function saveMistakes(hands: PracticeHand[]) {
  // A practice session ID expires. Keep only the reviewed input and its provenance.
  localStorage.setItem(KEY, JSON.stringify(hands.map(({ input, source }) => ({ input, source }))));
}
