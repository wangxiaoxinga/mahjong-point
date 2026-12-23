import type { Rules, WinType } from './types';
export function pointSummary(han: number, fu: number, dealer: boolean, winType: WinType, rules: Rules) {
  if (!Number.isInteger(han) || han < 1 || han > 50 || ![20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].includes(fu)) throw new Error('番符组合无效。');
  if (fu === 20 && (han < 2 || winType === 'ron') || fu === 25 && (han < 2 || han === 2 && winType === 'tsumo') || fu === 110 && han === 1 && winType === 'tsumo') throw new Error('此番符组合不适用于所选和牌方式。');
  const raw = fu * 2 ** (han + 2);
  const base = han >= 13 && rules.countedYakuman ? 8000 : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000 : rules.kiriage && raw === 1920 ? 2000 : Math.min(raw, 2000);
  const ceil = (n: number) => Math.ceil(n / 100) * 100;
  const limit = base === 8000 ? '累计役满' : base === 6000 ? '三倍满' : base === 4000 ? '倍满' : base === 3000 ? '跳满' : base === 2000 ? '满贯' : '';
  const child = ceil(base), parent = ceil(base * 2);
  return { limit, total: winType === 'ron' ? ceil(base * (dealer ? 6 : 4)) : dealer ? parent * 3 : parent + child * 2,
    label: winType === 'ron' ? `${ceil(base * (dealer ? 6 : 4)).toLocaleString()} 点` : dealer ? `${parent.toLocaleString()} 点 all` : `${child.toLocaleString()} / ${parent.toLocaleString()} 点` };
}
