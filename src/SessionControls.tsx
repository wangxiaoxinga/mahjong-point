import type { Conditions, HandInput } from './types';
import { WIND_NAMES } from './tiles';
import { isClosed } from './scoring';
interface Props { input: HandInput; onChange: (patch: Partial<HandInput>) => void; onConditions: (patch: Partial<Conditions>) => void }
export default function SessionControls({ input, onChange, onConditions }: Props) {
  const c = input.conditions, closed = isClosed(input), hasKan = input.melds.some(m => m.type === 'kan' || m.type === 'ankan');
  return <section className="panel context-panel" aria-labelledby="context-heading">
    <div className="section-heading"><div className="heading-title"><h2 id="context-heading">和牌条件</h2></div></div>
    <div className="context-grid">
      <div className="control-group"><label>和牌方式</label><div className="segmented"><button aria-pressed={input.winType === 'ron'} className={input.winType === 'ron' ? 'selected' : ''} onClick={() => onChange({ winType: 'ron' })}>荣和</button><button aria-pressed={input.winType === 'tsumo'} className={input.winType === 'tsumo' ? 'selected' : ''} onClick={() => onChange({ winType: 'tsumo' })}>自摸</button></div></div>
      <div className="control-group"><label>立直状态</label><div className="segmented">{([0, 1, 2] as const).map((value, i) => <button key={value} disabled={!closed && value !== 0} aria-pressed={c.riichi === value} className={c.riichi === value ? 'selected' : ''} onClick={() => onConditions({ riichi: value })}>{['未立直', '立直', '两立直'][i]}</button>)}</div></div>
      <div className="control-group"><label>场风</label><div className="wind-options">{WIND_NAMES.map((name, i) => <button key={name} aria-pressed={input.fieldWind === i + 1} className={input.fieldWind === i + 1 ? 'selected' : ''} aria-label={`场风${name}`} onClick={() => onChange({ fieldWind: i + 1 })}>{name}</button>)}</div></div>
      <div className="control-group"><label>自风 <span className="inline-note">{input.seatWind === 1 ? '亲家' : '子家'}</span></label><div className="wind-options">{WIND_NAMES.map((name, i) => <button key={name} aria-pressed={input.seatWind === i + 1} className={input.seatWind === i + 1 ? 'selected' : ''} aria-label={`自风${name}`} onClick={() => onChange({ seatWind: i + 1 })}>{name}</button>)}</div></div>
    </div>
    <div className="special-conditions">
      <label className={`check-pill ${!c.riichi || c.rinshan || c.heavenly ? 'disabled' : ''}`}><input type="checkbox" checked={c.ippatsu} disabled={!c.riichi || c.rinshan || !!c.heavenly} onChange={e => onConditions({ ippatsu: e.target.checked })} />一发</label>
      <label className="check-pill"><input type="checkbox" checked={c.lastTile} onChange={e => onConditions({ lastTile: e.target.checked })} />{input.winType === 'tsumo' ? '海底捞月' : '河底捞鱼'}</label>
      <label className="check-pill"><input type="checkbox" checked={c.chankan} onChange={e => onConditions({ chankan: e.target.checked })} />抢杠</label>
      <label className={`check-pill ${!hasKan ? 'disabled' : ''}`} title={!hasKan ? '请先声明一个杠' : '杠后补牌自摸'}><input type="checkbox" checked={c.rinshan} disabled={!hasKan} onChange={e => onConditions({ rinshan: e.target.checked })} />岭上开花</label>
      <label className={`check-pill ${input.melds.length ? 'disabled' : ''}`}><input type="checkbox" checked={!!c.heavenly} disabled={!!input.melds.length} onChange={e => onConditions({ heavenly: e.target.checked ? input.seatWind === 1 ? 1 : 2 : 0 })} />{input.seatWind === 1 ? '天和' : '地和'}</label>
    </div>
    <div className="counter-row">{(['honba', 'riichiSticks'] as const).map((key, i) => <div className="counter-control" key={key}><div><label>{i === 0 ? '本场' : '供托'}</label><small>{i === 0 ? '每本 +300 点' : '每根 +1000 点'}</small></div><div className="stepper"><button aria-label={`减少${i === 0 ? '本场' : '供托'}`} disabled={input[key] === 0} onClick={() => onChange({ [key]: input[key] - 1 })}>−</button><input aria-label={i === 0 ? '本场数' : '供托数'} inputMode="numeric" type="number" min="0" max="999" value={input[key]} onChange={e => onChange({ [key]: Math.max(0, Math.min(999, Math.trunc(Number(e.target.value) || 0))) })} /><button aria-label={`增加${i === 0 ? '本场' : '供托'}`} disabled={input[key] === 999} onClick={() => onChange({ [key]: input[key] + 1 })}>＋</button></div></div>)}</div>
  </section>;
}
