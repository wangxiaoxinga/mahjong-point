import rawBank from './practiceBank.json?raw';
import { isPracticeInput } from './practiceReview';
import type { HandInput } from './types';

// Keep the bank in the portable HTML, but decode it only when local practice starts.
let bank: HandInput[] | undefined;

export function parsePracticeBank(text: string): HandInput[] {
  let rows: unknown;
  try { rows = JSON.parse(text); }
  catch { throw new Error('无法解析本地题库，请检查题库文件。'); }
  if (!Array.isArray(rows) || !rows.every(isPracticeInput)) throw new Error('本地题库格式有误，请检查题目数据。');
  if (!rows.length) throw new Error('本地题库为空，请检查题库文件。');
  return rows;
}

export function getPracticeBank() {
  return bank ??= parsePracticeBank(rawBank);
}

export function drawPracticeQuestion(bank: HandInput[], filter: string, previous?: HandInput | null) {
  const pool = filter === 'all' ? bank : bank.filter(input => input.winType === filter);
  if (!pool.length) throw new Error('本地题库没有符合条件的题目，请切换和牌方式。');
  // A review restored from browser storage has a different object identity.
  const last = previous && JSON.stringify(previous);
  const choices = last ? pool.filter(input => JSON.stringify(input) !== last) : pool;
  const candidates = choices.length ? choices : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}
