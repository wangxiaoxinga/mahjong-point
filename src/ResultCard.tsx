import type { EffectiveTile, HandAnalysis, HandInput, ScoreResult } from './types';
import { HONOR_NAMES, SUIT_NAMES, tileCode, exactTileEqual, toNotation, WIND_NAMES, tileToString } from './tiles';
import MahjongTile from './MahjongTile';
import Icon from './Icons';
import './result.css';

const number = (n: number) => n.toLocaleString('zh-CN');
// 口头报点先说子家、再说亲家。保留判题用的原始付款顺序。
function displayPayments(result: ScoreResult) {
  return [...result.payments].sort((a, b) => b.count - a.count);
}

function groupName(group: string) {
  const plain = group.replace(/[+\-=_!]/g, '');
  const suit = plain[0], values = plain.slice(1);
  if (suit === 'z') return [...values].map(value => HONOR_NAMES[Number(value)]).join('');
  if (suit === 'm' || suit === 'p' || suit === 's') return values + SUIT_NAMES[suit];
  return plain;
}

export function resultSummary(input: HandInput, result: ScoreResult): string {
  const title = `麻雀之数几何 · ${input.seatWind === 1 ? '亲家' : '子家'}${input.winType === 'ron' ? '荣和' : '自摸'}`;
  return [title, `暗手 ${toNotation(input.hand)} · 和牌 ${toNotation([input.winningTile!])}`,
    ...input.melds.map(m => `${{ chi: '吃', pon: '碰', kan: '明杠', ankan: '暗杠' }[m.type]} ${toNotation(m.tiles)}`),
    `场风${WIND_NAMES[input.fieldWind - 1]} · 自风${WIND_NAMES[input.seatWind - 1]}`,
    `${result.limitType || `${result.han}番${result.fu}符`} · 和牌点数 ${number(result.totalScore)}`,
    ...result.yaku.map(y => `${y.name} ${y.isYakuman ? `${y.yakumanCount}倍役满` : `${y.han}番`}`),
    ...displayPayments(result).map(p => `${p.label} ${number(p.withHonba)}点${p.count > 1 ? ` × ${p.count}` : ''}（含本场）`),
    `${input.honba}本场 · ${input.riichiSticks}根供托 · 总收入 ${number(result.totalIncome)}点`,
  ].join('\n');
}

interface ResultProps {
  result: ScoreResult | null;
  input: HandInput;
  stale: boolean;
  onCopy: () => void;
  onEdit?: () => void;
  onNext?: () => void;
}

function Settlement({ input, result }: { input: HandInput; result: ScoreResult }) {
  return <>
    <div className="score-hero">
      <div className="result-meta">
        <span>{input.seatWind === 1 ? '亲家' : '子家'}{input.winType === 'ron' ? '荣和' : '自摸'} · {WIND_NAMES[input.fieldWind - 1]}场{WIND_NAMES[input.seatWind - 1]}家</span>
        <div className="score-class">
          {!result.yakumanCount && <><strong>{result.han}</strong> 番 <span>/</span> <strong>{result.fu}</strong> 符</>}
          {result.limitType && <strong className="score-limit">{result.limitType}</strong>}
        </div>
      </div>
      <dl className="payment-list" aria-label="支付明细">
        {displayPayments(result).map(p => <div className="payment-row" key={p.label}>
          <dt>{p.count > 1 ? <>子家各付<span>（{p.count}人）</span></> : `${p.label}付`}</dt>
          <dd className="score-number">{number(p.withHonba)}<small>点</small></dd>
        </div>)}
      </dl>
      {input.honba > 0 && <p>已含 {input.honba} 本场（{input.winType === 'tsumo' ? '每人 ' : ''}{number(result.payments[0].withHonba - result.payments[0].amount)} 点）</p>}
    </div>
    <dl className="result-ledger">
      <div><dt>和牌点数</dt><dd data-testid="total-score">{number(result.totalScore)}<small>点</small></dd></div>
      {result.honbaTotal > 0 && <div><dt>本场加算</dt><dd>+{number(result.honbaTotal)}<small>点</small></dd></div>}
      {result.riichiPoints > 0 && <div><dt>供托 · {input.riichiSticks} 根</dt><dd>+{number(result.riichiPoints)}<small>点</small></dd></div>}
      <div className="income-row"><dt>总收入</dt><dd data-testid="total-income">{number(result.totalIncome)}<small> 点</small></dd></div>
    </dl>
  </>;
}

export function ResultCard({ result, input, stale, onCopy, onEdit, onNext }: ResultProps) {
  return <section className={`panel result-card${result ? ' has-result' : ''}${stale ? ' is-stale' : ''}`} aria-labelledby="result-heading">
    <div className="section-heading">
      <div className="heading-title"><h2 id="result-heading">{stale ? '上次结果' : '计算结果'}</h2></div>
      {result && <button className="result-copy" disabled={stale} onClick={onCopy} aria-label="复制计算结果"
        title={stale ? '重新计算后可复制' : '复制计算结果'}><Icon name="copy" />复制</button>}
    </div>
    {!result ? <p className="result-empty">输入牌型后计算</p> : <>
      {stale && <div className="stale-notice" role="status"><Icon name="info" />输入已变化，以下为上次计算结果。</div>}
      <div className="result-content">
        <Settlement input={input} result={result} />
        <div className="result-section">
          <h3>成立役种 <span>{result.yakumanCount ? '役满不计普通役与宝牌' : `${result.han - result.doraHan} 番役 + ${result.doraHan} 番宝牌`}</span></h3>
          <div className="yaku-list">{result.yaku.map((y, i) => <div className={`yaku-row${y.isDora ? ' dora-yaku' : ''}`} key={i}>
            <span>{y.isDora ? <span className="yaku-dot" /> : <Icon name="check" />}{y.name}</span>
            <strong>{y.isYakuman ? y.yakumanCount > 1 ? `${y.yakumanCount}倍役满` : '役满' : `${y.han}番`}</strong>
          </div>)}</div>
        </div>
        <details className="calculation-details"><summary>计算依据与拆牌 <Icon name="info" /></summary><div>
          <p>{result.yakumanCount ? `${result.yakumanCount}倍役满，基本点为 8000 × ${result.yakumanCount}。` : result.limitType ? `${result.han}番${result.fu}符达到${result.limitType}，基本点为${number(result.basePoints)}。` : `基本点 = ${result.fu} × 2^(${result.han} + 2) = ${number(result.basePoints)}。各家支付乘对应倍率后，向上进位至百位。`}</p>
          {!result.yakumanCount && <p>{result.yaku.some(y => y.name === '七对子') ? '七对子固定25符，不再加符或进位。' : result.yaku.some(y => y.name === '平和') && input.winType === 'tsumo' ? '平和自摸固定20符，不加自摸符。' : '符数由雀头、刻杠、等待方式及和牌方式组成，最后向上进位至十位。'}</p>}
          <p>已比较 {result.shapeCount} 种拆牌与和牌位置，按最高得点计算。标记“和”的组包含和牌。</p>
          <ol className="shape-list">{result.shapes.slice(0, 8).map((shape, i) => <li key={i}>
            <div className="shape-row">{shape.map((group, j) => <span key={j}>
              {groupName(group)}{group.includes('!') && <b> · 和</b>}
            </span>)}</div>
          </li>)}</ol>
          {result.shapes.length > 8 && <p>其余 {result.shapes.length - 8} 种结构已纳入计算。</p>}
          <small>本工具不根据弃牌判断振听，也不处理责任支付。役满需要包牌时，请按实际对局规则另行结算。</small>
        </div></details>
      </div>
      {(onEdit || onNext) && !stale && <div className="result-actions">
        {onEdit && <button onClick={onEdit}>修改牌型</button>}
        {onNext && <button onClick={onNext} title="清空牌型，保留局况和规则">下一手 <Icon name="arrow" /></button>}
      </div>}
    </>}
  </section>;
}

interface AnalysisProps {
  analysis: HandAnalysis;
  choices: EffectiveTile[];
  winningTile: HandInput['winningTile'];
  onSelect: (tile: EffectiveTile['tile']) => void;
}

export function AnalysisCard({ analysis, choices, winningTile, onSelect }: AnalysisProps) {
  const ready = analysis.shanten === 0;
  const status = !ready ? '有效进张' : winningTile ? `和牌 · ${tileToString(winningTile)}` : analysis.remaining ? '点选和牌' : '无剩余和牌';
  return <section className="panel analysis-card" aria-label="听牌与向听" tabIndex={-1}>
    <div className="analysis-main" aria-live="polite">
      <h2>{ready ? '听牌' : `${analysis.shanten} 向听`}</h2>
      <span>{status}</span>
      <span>{analysis.effective.length} 种 · {analysis.remaining} 枚未见</span>
    </div>
    <div className="effective-tiles">{(ready ? choices : analysis.effective).map(({ tile, remaining }) => {
      const selected = !!winningTile && exactTileEqual(winningTile, tile);
      const content = <><MahjongTile tile={tile} small /><span>{selected ? '已选' : `${remaining}枚`}</span></>;
      return ready
        ? <button key={tileCode(tile)} aria-label={`用${tileToString(tile)}作为和牌`} aria-pressed={selected}
          title={selected ? `还有${remaining}枚未见，再次点击取消和牌` : remaining ? `选择${tileToString(tile)}` : '这张牌已用尽'}
          disabled={!remaining && !selected} onClick={() => onSelect(tile)}>{content}</button>
        : <div key={tileCode(tile)} className={!remaining ? 'exhausted' : ''}>{content}</div>;
    })}</div>
    <div className="shanten-types">
      <span>一般型 <b>{analysis.standard}</b></span>
      {analysis.sevenPairs !== null && <span>七对子 <b>{analysis.sevenPairs}</b></span>}
      {analysis.orphans !== null && <span>国士 <b>{analysis.orphans}</b></span>}
    </div>
  </section>;
}
