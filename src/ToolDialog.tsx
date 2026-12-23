import { useLayoutEffect, useRef, useState } from 'react';
import type { HandInput, Rules } from './types';
import { pointSummary } from './points';
import Icon from './Icons';
import FuReference from './FuReference';
export type ToolTab = 'import' | 'rules' | 'quick' | 'table' | 'help';
const titles: Record<ToolTab, string> = { quick: '番符快速算点', table: '点数早见表', rules: '计算规则', import: '牌谱文本导入', help: '使用说明' };
const ruleLabels: { key: Exclude<keyof Rules, 'doubleWindPairFu'>; title: string; note: string }[] = [
  { key: 'openTanyao', title: '食断', note: '允许副露断幺九' },
  { key: 'redDora', title: '赤宝牌', note: '万、筒、索各1张赤五，替换一张普通五' },
  { key: 'kiriage', title: '切上满贯', note: '4番30符、3番60符按满贯计算' },
  { key: 'countedYakuman', title: '累计役满', note: '普通役与宝牌合计13番以上按役满计算；关闭后封顶三倍满' },
  { key: 'doubleYakuman', title: '双倍役满', note: '国士十三面、四暗刻单骑、纯正九莲、大四喜计双倍' },
  { key: 'stackYakuman', title: '役满复合', note: '多个役满可以累计' },
];
interface Props {
  tab: ToolTab;
  onTab: (tab: ToolTab) => void;
  onClose: () => void;
  input: HandInput;
  onRules: (rules: Rules) => void;
  onImport?: (text: string, winning: string) => string | null;
}
export default function ToolDialog({ tab, onTab, onClose, input, onRules, onImport }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(''), [winning, setWinning] = useState(''), [error, setError] = useState('');
  const [han, setHan] = useState(1), [fu, setFu] = useState(30), [dealer, setDealer] = useState(input.seatWind === 1), [tsumo, setTsumo] = useState(input.winType === 'tsumo');
  // Close while the dialog is still mounted so the browser restores focus to its trigger.
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  let quick: ReturnType<typeof pointSummary> | null = null, quickError = '';
  try { quick = pointSummary(han, fu, dealer, tsumo ? 'tsumo' : 'ron', input.rules); } catch (e) { quickError = (e as Error).message; }
  return <dialog ref={dialog} className={tab === 'quick' ? 'tool-dialog quick-dialog' : 'tool-dialog'} onCancel={onClose} onClick={e => { if (e.target === dialog.current) onClose(); }}>
    <div className="dialog-inner"><header><h2>{titles[tab]}</h2><button className="icon-button" aria-label="关闭工具" onClick={onClose}><Icon name="close" /></button></header>
      <nav className="dialog-tabs" aria-label="算点工具">
        {(Object.keys(titles) as ToolTab[]).map(key => (key !== 'import' || onImport) &&
          <button className={tab === key ? 'selected' : ''} key={key} aria-pressed={tab === key} onClick={() => onTab(key)}>
            {titles[key].replace('牌谱文本', '').replace('番符', '')}
          </button>)}
      </nav>
      <div className="dialog-body">
        {tab === 'import' && onImport && <form onSubmit={e => { e.preventDefault(); const message = onImport(text, winning); if (message) setError(message); else onClose(); }}><p>使用标准 MPSZ 记法输入暗手。m=万、p=筒、s=索、z=字牌，0=赤五；字牌1–7依次为东南西北白发中。</p><label className="field-label" htmlFor="notation-input">暗手 / 完整牌型</label><textarea id="notation-input" value={text} onChange={e => { setText(e.target.value); setError(''); }} placeholder="123456m23488p123s" rows={3} autoCapitalize="none" spellCheck={false} required /><label className="field-label" htmlFor="winning-input">和牌（可选）</label><input id="winning-input" value={winning} onChange={e => { setWinning(e.target.value); setError(''); }} placeholder="1m" autoCapitalize="none" spellCheck={false} /><p className="help-text">完整牌型未指定和牌时，最后一张作为和牌。只导入暗手时，在听牌区选择和牌。保留当前副露与局况。</p>{error && <div className="inline-error" role="alert">{error}</div>}<button className="primary-button" type="submit">导入牌型 <Icon name="arrow" /></button></form>}
        {tab === 'rules' && <>
          <p>{onImport ? '默认使用常见四人日麻规则。规则会随每条计算记录保存，修改后请重新计算。' : '这里的修改仅用于本次快速算点和查表，关闭后恢复，不影响练习判题和首页设置。'}</p>
          <div className="rule-list">{ruleLabels.map(rule => <label className="rule-row" key={rule.key}><div><strong>{rule.title}</strong><small>{rule.note}</small></div><input type="checkbox" className="switch" checked={input.rules[rule.key]} onChange={e => onRules({ ...input.rules, [rule.key]: e.target.checked })} /></label>)}<div className="rule-row"><div><strong>连风雀头</strong><small>雀头同时是场风与自风时的符数</small></div><select aria-label="连风雀头符数" value={input.rules.doubleWindPairFu} onChange={e => onRules({ ...input.rules, doubleWindPairFu: Number(e.target.value) as 2 | 4 })}><option value="4">4符</option><option value="2">2符</option></select></div></div><div className="info-box">本版本为四人日麻算点器，支持常规役与役满。振听、包牌责任支付、三麻、流局结算及地方役不在当前计算范围内。</div></>}
        {tab === 'quick' && <div className="quick-layout">
          <div className="quick-calculator">
            <div className="quick-controls">
              <label>番数<select value={han} onChange={e => setHan(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(n => <option key={n} value={n}>{n}番</option>)}
              </select></label>
              <label>符数<select value={fu} onChange={e => setFu(Number(e.target.value))}>
                {[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map(n => <option key={n} value={n}>{n}符</option>)}
              </select></label>
            </div>
            <div className="quick-controls">
              <div className="segmented" role="group" aria-label="身份">
                <button className={!dealer ? 'selected' : ''} aria-pressed={!dealer} onClick={() => setDealer(false)}>子家</button>
                <button className={dealer ? 'selected' : ''} aria-pressed={dealer} onClick={() => setDealer(true)}>亲家</button>
              </div>
              <div className="segmented" role="group" aria-label="和牌方式">
                <button className={!tsumo ? 'selected' : ''} aria-pressed={!tsumo} onClick={() => setTsumo(false)}>荣和</button>
                <button className={tsumo ? 'selected' : ''} aria-pressed={tsumo} onClick={() => setTsumo(true)}>自摸</button>
              </div>
            </div>
            <div className="quick-result" aria-live="polite" aria-atomic="true">
              {quick ? <>
                <span>{quick.limit || `${han}番${fu}符`}</span>
                <strong>{quick.label}</strong>
                <small>{tsumo && !dealer ? '其他子家 / 亲家 · ' : ''}共 {quick.total.toLocaleString()} 点</small>
              </> : <p>{quickError}</p>}
            </div>
            <p className="help-text">不检查牌型与役种，不含本场和供托。</p>
          </div>
          <FuReference doubleWindPairFu={input.rules.doubleWindPairFu} tsumo={tsumo} />
        </div>}
        {tab === 'table' && <><p>依照当前规则生成。荣和为放铳者支付；子家自摸为「其他子家 / 亲家」，亲家自摸为各家支付。</p><div className="quick-controls"><div className="segmented"><button className={!dealer ? 'selected' : ''} onClick={() => setDealer(false)}>子家</button><button className={dealer ? 'selected' : ''} onClick={() => setDealer(true)}>亲家</button></div><div className="segmented"><button className={!tsumo ? 'selected' : ''} onClick={() => setTsumo(false)}>荣和</button><button className={tsumo ? 'selected' : ''} onClick={() => setTsumo(true)}>自摸</button></div></div><div className="table-scroll"><table className="score-table"><thead><tr><th>符 / 番</th>{[1, 2, 3, 4].map(n => <th key={n}>{n}番</th>)}</tr></thead><tbody>{[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map(f => <tr key={f}><th>{f}符</th>{[1, 2, 3, 4].map(h => { let value = '—'; try { const p = pointSummary(h, f, dealer, tsumo ? 'tsumo' : 'ron', input.rules); value = p.limit || p.label.replace(' 点', ''); } catch { /* Impossible combinations are blank. */ } return <td key={h}>{value}</td>; })}</tr>)}</tbody></table></div><div className="limit-reference">{[[5, '满贯'], [6, '跳满'], [8, '倍满'], [11, '三倍满'], [13, input.rules.countedYakuman ? '累计役满' : '三倍满']] .map(([h, label]) => <div key={h}><span>{label}</span><strong>{pointSummary(Number(h), 30, dealer, tsumo ? 'tsumo' : 'ron', input.rules).label}</strong></div>)}</div></>}
        {tab === 'help' && <div className="guide"><ol><li><strong>先选牌型</strong><p>填满暗手后，在下方听牌区点选和牌。点其他候选可改选，再点已选牌可取消。未听牌时可查看有效进张，点暗手中的牌可移除。选牌区支持方向键移动，按回车录入。</p></li><li><strong>声明副露与杠</strong><p>选择吃、碰、明杠或暗杠，再点暗手里的牌。吃和碰可以用已有的两张补成一组，有多种顺子时可自行选择。暗手已满时可标记完整面子，或先移除要舍弃的牌。用下方牌区录入吃牌时点顺子最小的一张。碰牌旁可点“加杠”，暗杠保留门前清。点击副露中的五可切换赤牌。</p></li><li><strong>选择指示牌与条件</strong><p>输入宝牌指示牌而非实际宝牌，箭头右侧自动显示宝牌。自风东自动对应亲家。里宝牌只在立直时启用。</p></li><li><strong>查看点数与进张</strong><p>和牌结果列出成立役种及含本场的支付。暗手补齐后可查看向听数与形状听牌；可和的形状仍然需要至少一个役。</p></li></ol><h3>保存与恢复</h3><p>草稿和最近40条计算记录保存在当前浏览器。历史记录可恢复牌型与当时规则。可复制单次结果，也可导出 JSON 历史备份；换设备或清理浏览器数据前请先导出。</p><h3>算点引擎</h3><p>采用 <a href="https://github.com/kobalab/majiang-core" target="_blank" rel="noreferrer">@kobalab/majiang-core 1.4.1</a>，由 Satoshi Kobayashi 开发，MIT 许可。计算在本机浏览器完成。</p><p className="help-text">牌面复用本项目已有素材。应用保留原来的绿色牌桌与金色视觉风格。</p></div>}
      </div>
    </div>
  </dialog>;
}
