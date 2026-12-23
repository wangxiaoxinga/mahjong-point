import rawBank from './discardBank.json?raw';
import { analyzeDiscards, validateDiscardTiles, type DiscardOption } from './discardAnalysis';
import { parseNotation, exactTileEqual, sortTiles, type Tile } from './tiles';

export interface DiscardQuestion {
  id: string;
  fieldWind: number;
  seatWind: number;
  hand: string;
  draw: string;
  dora: string;
  rivers: [string, string, string, string];
  original: string;
  shanten: number;
}

// The generated bank is part of the portable HTML. Decode it only on entering this module.
let bank: DiscardQuestion[] | undefined;
export function getDiscardBank(): DiscardQuestion[] {
  if (bank) return bank;
  let parsed: unknown;
  try { parsed = JSON.parse(rawBank); }
  catch { throw new Error('本地何切题库的 JSON 无效，请检查文件后重新构建。'); }
  return bank = parseRemoteBank(parsed, '本地题库');
}

function readTiles(text: string, min: number, max = min) {
  if (min === 0 && text === '') return [];
  if (typeof text !== 'string' || text.length > max * 2 || !/^(?:[0-9]+[mpsz])+$/.test(text)) {
    throw new Error('牌面格式无效。');
  }
  const tiles = parseNotation(text);
  if (tiles.length < min || tiles.length > max) throw new Error('牌面数量无效。');
  return tiles;
}

function readPosition(question: DiscardQuestion) {
  const tiles = [...readTiles(question.hand, 13), ...readTiles(question.draw, 1)];
  const rivers = question.rivers.map(river => readTiles(river, 0, 24));
  const [dora] = readTiles(question.dora, 1);
  const [original] = readTiles(question.original, 1);
  return { tiles, rivers, dora, original };
}

const questionFields = new Set(['id', 'fieldWind', 'seatWind', 'hand', 'draw', 'dora', 'rivers', 'original', 'shanten']);

export function parseRemoteBank(value: unknown, label = '远程题库'): DiscardQuestion[] {
  if (!Array.isArray(value)) throw new Error(`${label}格式无效，请检查题库配置。`);
  if (value.length > 5000) throw new Error(`${label}超过 5000 题，请缩小题库。`);
  const ids = new Set<string>();
  return value.map((q, index) => {
    const invalid = () => new Error(`${label}第 ${index + 1} 题格式无效，请检查题目数据。`);
    if (!q || typeof q.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(q.id) || ids.has(q.id)
      || ![1, 2, 3, 4].includes(q.fieldWind) || ![1, 2, 3, 4].includes(q.seatWind)
      || !Number.isInteger(q.shanten) || q.shanten < 0 || q.shanten > 6
      || !Array.isArray(q.rivers) || q.rivers.length !== 4 || Object.keys(q).some(key => !questionFields.has(key))) throw invalid();
    ids.add(q.id);
    // Check physical tiles up front. Computing all discards for up to 5000 hands would block the UI.
    let position;
    try { position = readPosition(q); } catch { throw invalid(); }
    const { tiles, rivers, dora, original } = position;
    if (!tiles.some(tile => exactTileEqual(tile, original)) || validateDiscardTiles(tiles, [dora, ...rivers.flat()])) throw invalid();
    return q;
  });
}

export async function fetchDiscardBank(signal: AbortSignal) {
  const response = await fetch('/api/discard/questions', { signal, mode: 'same-origin', redirect: 'error' })
    .catch(() => { throw new Error('无法连接远程题库，请检查网络后重试。'); });
  if (!response.ok) throw new Error(`远程题库暂时不可用（HTTP ${response.status}），请稍后重试。`);
  const json: unknown = await response.json().catch(() => { throw new Error('远程题库未返回有效的 JSON，请检查服务配置。'); });
  return parseRemoteBank(json);
}

export function openQuestion(question: DiscardQuestion) {
  const { tiles, rivers, dora, original } = readPosition(question);
  const options = analyzeDiscards(tiles, [dora, ...rivers.flat()]);
  const originalCut = options.find(option => exactTileEqual(option.discard, original));
  if (!originalCut || options[0].analysis.shanten !== question.shanten) throw new Error('题目与牌效分析不一致。');
  return { tiles, rivers: rivers.map(sortTiles), dora, options, originalCut };
}

export function filterQuestions(questions: DiscardQuestion[], difficulty: string) {
  return difficulty === 'all' ? questions : questions.filter(q => Math.min(q.shanten, 3) === Number(difficulty));
}

export function drawQuestion(pool: DiscardQuestion[], previous?: DiscardQuestion) {
  if (!pool.length) return undefined;
  const choices = pool.length > 1 ? pool.filter(item => item !== previous) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function evaluateChoice(options: DiscardOption[], choice: DiscardOption) {
  const winners = options.filter(option => option.rank === 1);
  const extra = choice.analysis.shanten - winners[0].analysis.shanten;
  const loss = winners[0].analysis.remaining - choice.analysis.remaining;
  const label = choice.rank === 1 ? (winners.length > 1 ? '并列最优' : '牌效最优')
    : extra ? `向听数多 ${extra}` : `进张少 ${loss} 枚`;
  return { winners, label, extra, loss };
}

const savedKeys = {
  local: 'mahjong-point:discard:saved:v1',
  remote: 'mahjong-point:discard:saved:remote:v1',
};
const draftKey = 'mahjong-point:discard:hand:v1';

export function loadSaved(questions: DiscardQuestion[], source: keyof typeof savedKeys = 'local') {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(savedKeys[source]) ?? '[]');
    if (Array.isArray(ids) && ids.every(id => typeof id === 'string')) {
      const byId = new Map(questions.map(q => [q.id, q]));
      const unique = [...new Set<string>(ids)];
      const saved = unique.flatMap(id => byId.get(id) ?? []);
      // A different offline build may still include these questions.
      const missing = unique.filter(id => !byId.has(id));
      return { saved, missing, warning: '' };
    }
  } catch { /* Keep the original data intact when local storage is unavailable. */ }
  return { saved: [] as DiscardQuestion[], missing: [], warning: '无法读取何切收藏，请检查浏览器存储。仍可练习和分析。' };
}

export function saveQuestions(questions: DiscardQuestion[], missing: string[] = [], source: keyof typeof savedKeys = 'local') {
  localStorage.setItem(savedKeys[source], JSON.stringify([...questions.map(q => q.id), ...missing]));
}

export function loadHand(): { tiles: Tile[]; warning: string } {
  try {
    const tiles = JSON.parse(localStorage.getItem(draftKey) ?? '[]');
    if (!validateDiscardTiles(tiles)) return { tiles, warning: '' };
  } catch { /* A malformed draft must not prevent manual entry. */ }
  return { tiles: [], warning: '无法读取本机何切草稿，重新录牌会尝试保存新的手牌。' };
}

export function saveHand(tiles: Tile[]) {
  localStorage.setItem(draftKey, JSON.stringify(tiles));
}
