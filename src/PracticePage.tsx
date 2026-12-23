import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { HandInput, ScoreResult } from './types';
import { sortTiles, WIND_NAMES } from './tiles';
import MahjongTile from './MahjongTile';
import PracticePicker from './PracticePicker';
import AppHeader from './AppHeader';
import { ResultCard, resultSummary } from './ResultCard';
import { calculateScore } from './scoring';
import { features } from './features';
import { drawPracticeQuestion, getPracticeBank } from './practiceBank';
import { compareAnswer, isPracticeHand, readMistakes, saveMistakes, type PracticeAnswer, type PracticeHand } from './practiceReview';
import './practice.css';

const remote = features.practice === 'remote';

interface RemoteQuestion extends PracticeHand {
  id: string;
  expiresInSeconds: number;
}
interface Judgment { correct: boolean | null; result: ScoreResult }
class PracticeError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options).catch(() => { throw new Error('无法连接练习服务，请检查网络后重试。'); });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new PracticeError(body?.error || '练习服务暂时不可用，请稍后重试。', response.status);
  if (!body) throw new Error('练习服务返回了无效内容，请确认已启动本机练习服务。');
  return body as T;
}

function reviewLabel({ input, source }: PracticeHand) {
  const wind = WIND_NAMES[input.fieldWind - 1];
  if (remote && source.platform !== 'local') return wind + source.kyoku + '局';
  return wind + '场 · ' + (input.winType === 'ron' ? '荣和' : '自摸');
}

export default function PracticePage() {
  const [filter, setFilter] = useState('all');
  const [reload, setReload] = useState(0);
  const [drawn, setDrawn] = useState<PracticeHand | RemoteQuestion | null>(null);
  const previous = useRef<HandInput | null>(null);
  const [review, setReview] = useState<PracticeHand | null>(null);
  const [mistakes, setMistakes] = useState(readMistakes);
  const [saveError, setSaveError] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const question = review ?? drawn;
  const remoteSource = remote && question && question.source.platform !== 'local' ? question.source : null;
  const [judgment, setJudgment] = useState<Judgment | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [kind, setKind] = useState<PracticeAnswer['kind']>('normal');
  const [han, setHan] = useState('');
  const [fu, setFu] = useState('');
  const [yakuman, setYakuman] = useState('1');
  const [payments, setPayments] = useState<string[]>([]);
  const [stats, setStats] = useState({ answered: 0, correct: 0 });
  const verdictRef = useRef<HTMLElement>(null), questionRef = useRef<HTMLHeadingElement>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  useEffect(() => {
    if (review) return;
    if (!remote) {
      try {
        const input = drawPracticeQuestion(getPracticeBank(), filter, previous.current);
        setDrawn({ input, source: { platform: 'local' } });
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '无法读取本地题库。');
      }
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    requestJson<RemoteQuestion>('/api/practice/question?platform=' + filter, {signal: controller.signal})
      .then(value => {
        if (controller.signal.aborted) return;
        if (!isPracticeHand(value) || value.source.platform === 'local' || typeof value.id !== 'string' || !value.id) {
          throw new Error('练习服务返回的题目无效，请重新抽题。');
        }
        setDrawn(value);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '无法获取题目，请检查练习服务。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filter, reload, review]);

  useEffect(() => {
    if (!reload || !question) return;
    questionRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [question, reload]);
  useEffect(() => {
    if (!judgment) return;
    verdictRef.current?.focus({ preventScroll: true });
    verdictRef.current?.scrollIntoView({ block: 'nearest' });
  }, [judgment]);
  useEffect(() => {
    if (!copyNotice) return;
    const timer = setTimeout(() => setCopyNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [copyNotice]);

  const input = question?.input;
  const labels = !input ? [] : input.winType === 'ron' ? ['放铳者付款'] : input.seatWind === 1 ? ['每位子家付款'] : ['亲家付款', '每位其他子家付款'];
  const paymentFields = labels.map((label, index) => ({ label, index })).reverse();
  const answer: PracticeAnswer = { kind, han: Number(han), fu: Number(fu), yakumanCount: Number(yakuman), payments: labels.map((_, i) => Number(payments[i])) };
  const savedIndex = useMemo(() => {
    if (!question) return -1;
    const current = JSON.stringify({ input: question.input, source: question.source });
    return mistakes.hands.findIndex(item => JSON.stringify(item) === current);
  }, [question, mistakes.hands]);
  const hasNextReview = mistakes.hands.length > (savedIndex < 0 ? 0 : 1);
  const conditions = input ? [input.conditions.riichi === 2 ? '两立直' : input.conditions.riichi ? '立直' : '',
    input.conditions.ippatsu ? '一发' : '', input.conditions.rinshan ? '岭上开花' : '', input.conditions.chankan ? '抢杠' : '',
    input.conditions.lastTile ? input.winType === 'tsumo' ? '海底捞月' : '河底捞鱼' : '', input.conditions.heavenly === 1 ? '天和' : input.conditions.heavenly === 2 ? '地和' : ''].filter(Boolean) : [];

  function changeQuestion(nextReview: PracticeHand | null = null, nextFilter = filter) {
    const started = kind === 'yakuman' || han || fu || payments.some(Boolean);
    if (submitting || (!expired && !judgment && started && !window.confirm('切换题目会丢弃尚未提交的答案，继续吗？'))) return;
    setError(''); setExpired(false); setJudgment(null); setSaveError(''); setCopyNotice('');
    setKind('normal'); setHan(''); setFu(''); setPayments([]); setYakuman('1');
    previous.current = question?.input ?? null;
    setDrawn(null); setReview(nextReview); setLoading(!nextReview);
    setFilter(nextFilter); setReload(value => value + 1);
  }
  function nextQuestion() {
    if (!review || !mistakes.hands.length) changeQuestion();
    else changeQuestion(mistakes.hands[(savedIndex + 1) % mistakes.hands.length]);
  }
  function toggleSaved() {
    if (!question || !judgment || mistakes.warning || (savedIndex < 0 && judgment.correct !== false)) return;
    const hands = savedIndex < 0 ? [{ input: question.input, source: question.source }, ...mistakes.hands]
      : mistakes.hands.filter((_, index) => index !== savedIndex);
    try {
      saveMistakes(hands); setMistakes({ hands, warning: '' }); setSaveError('');
    } catch { setSaveError('无法更新错题本，请检查浏览器存储空间和权限。'); }
  }
  async function copyResult() {
    if (!input || !judgment) return;
    try { await navigator.clipboard.writeText(resultSummary(input, judgment.result)); setCopyNotice('计算结果已复制。'); }
    catch { setCopyNotice('无法访问剪贴板，请手动复制结果。'); }
  }
  async function submit(reveal: boolean) {
    if (!question || submitting || judgment || expired) return;
    setSubmitting(true); setError('');
    try {
      let value: Judgment;
      if (!remote || review) {
        const result = calculateScore(question.input);
        value = { result, correct: reveal ? null : compareAnswer(answer, result).every(row => row.correct) };
      } else {
        if (!drawn || !('id' in drawn)) throw new Error('题目编号无效，请重新抽题。');
        value = await requestJson<Judgment>('/api/practice/answer', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ id: drawn.id, reveal, answer })});
      }
      if (!active.current) return;
      setJudgment(value);
      if (!review && value.correct !== null) setStats(previous => ({answered: previous.answered + 1, correct: previous.correct + Number(value.correct)}));
    } catch (reason) {
      if (!active.current) return;
      setExpired(reason instanceof PracticeError && reason.status === 410);
      setError(reason instanceof Error ? reason.message : '提交失败，请重试。');
    }
    finally { if (active.current) setSubmitting(false); }
  }

  function onSubmit(event: FormEvent) { event.preventDefault(); void submit(false); }

  return <div className="app-shell practice-shell">
    <AppHeader active="practice" input={input} />
    <main>
      <div className="practice-toolbar">
        {review ? <>
          {hasNextReview ? <label>错题重练 <select value={savedIndex} onChange={event => changeQuestion(mistakes.hands[Number(event.target.value)])}>
            {savedIndex < 0 && <option value={-1} disabled>当前题目</option>}
            {mistakes.hands.map((hand, index) => <option key={index} value={index}>第 {index + 1} 题 · {reviewLabel(hand)}</option>)}
          </select></label> : <strong>错题重练</strong>}
          <span>不计入本次答题</span>
          <button className="text-button" onClick={() => changeQuestion()}>返回随机练习</button>
        </> : <>
          <label>{remote ? '牌谱来源' : '和牌方式'} <select value={filter} disabled={submitting} onChange={event => changeQuestion(null, event.target.value)}>
            {remote ? <><option value="all">全部来源</option><option value="majsoul">雀魂 · 王座间</option><option value="tenhou">天凤 · 凤凰桌</option></>
              : <><option value="all">全部</option><option value="ron">荣和</option><option value="tsumo">自摸</option></>}
          </select></label>
          {mistakes.hands.length > 0 && <button className="text-button" disabled={submitting} onClick={() => changeQuestion(mistakes.hands[0])}>错题本（{mistakes.hands.length}）</button>}
          <span aria-live="polite">本次答对 <b>{stats.correct}</b> / {stats.answered}</span>
        </>}
        {(!review || hasNextReview) && <button className="text-button" disabled={loading || submitting} onClick={nextQuestion}>{judgment ? '下一题 →' : '换一题 ↻'}</button>}
      </div>
      {mistakes.warning && <p className="inline-error" role="alert">{mistakes.warning}</p>}
      {loading && <section className="panel practice-notice" role="status">{remote ? '正在随机抽取牌谱…首次启动需等待本机题库索引就绪。' : '正在读取本地题库…'}</section>}
      {error && !question && <div className="inline-error practice-notice" role="alert"><span>{error}</span><button onClick={() => changeQuestion()}>{remote ? '重新连接' : '重新抽题'}</button></div>}
      {input && question && <div className="practice-grid"><section className="panel practice-question" aria-labelledby="practice-hand-title">
        <div className="section-heading"><h2 id="practice-hand-title" tabIndex={-1} ref={questionRef}>和牌现场</h2><span className="subtle">
          {remoteSource ? <>{remoteSource.platform === 'majsoul' ? '王座间' : '凤凰桌'} · {remoteSource.year}</>
            : question.source.platform === 'local' ? '本地题库' : '本地错题'}
        </span></div>
        <div className="practice-question-body">
          <section className="practice-situation" aria-label="本题局况">
            <dl className="practice-situation-main">
              <div><dt>{remoteSource ? '局次' : '场风'}</dt><dd>{WIND_NAMES[input.fieldWind - 1]}{remoteSource ? ['一', '二', '三', '四'][remoteSource.kyoku - 1] + '局' : '风'}</dd></div>
              <div className={input.seatWind === 1 ? 'is-dealer' : ''}><dt>自风</dt><dd><span>{WIND_NAMES[input.seatWind - 1]}风</span><span className="practice-seat-role">{input.seatWind === 1 ? '亲家' : '子家'}</span></dd></div>
              <div className={input.winType === 'tsumo' ? 'is-tsumo' : 'is-ron'}><dt>和牌方式</dt><dd>{input.winType === 'ron' ? '荣和' : '自摸'}</dd></div>
            </dl>
            <dl className="practice-situation-counters"><div><dt>本场</dt><dd>{input.honba} 本场</dd></div><div><dt>供托</dt><dd>{input.riichiSticks} 根{input.riichiSticks > 0 && <small>（{(input.riichiSticks * 1000).toLocaleString('zh-CN')} 点）</small>}</dd></div></dl>
          </section>
          <section className={`practice-conditions-panel${conditions.length ? ' has-conditions' : ''}`} aria-labelledby="practice-conditions-title">
            <h3 id="practice-conditions-title">额外条件</h3>
            {conditions.length ? <ul className="practice-condition-list">{conditions.map(condition => <li key={condition}>{condition}</li>)}</ul> : <p className="practice-no-conditions">无额外特殊条件</p>}
          </section>
          <div className="practice-hand-row">
            <div><h3>暗手</h3><div className="practice-tiles" data-testid="practice-hand">{sortTiles(input.hand).map((tile, index) => <MahjongTile key={index} tile={tile} />)}</div></div>
            <div className="practice-winning"><h3>和牌</h3>{input.winningTile && <MahjongTile tile={input.winningTile} />}</div>
          </div>
          {input.melds.length > 0 && <><h3>副露与暗杠</h3><div className="practice-melds">{input.melds.map((meld, index) => <div className="meld-chip" key={index}><span className="meld-name">{{chi: '吃', pon: '碰', kan: '明杠', ankan: '暗杠'}[meld.type]}</span>{meld.tiles.map((tile, tileIndex) => <MahjongTile key={tileIndex} tile={tile} small />)}</div>)}</div></>}
          <div className="practice-indicators"><div><h3>宝牌指示牌 <small>不是宝牌本身</small></h3><div className="practice-tiles">{input.doraIndicators.map((tile, index) => <MahjongTile key={index} tile={tile} small />)}</div></div>{input.conditions.riichi > 0 && <div><h3>里宝牌指示牌</h3><div className="practice-tiles">{input.uraDoraIndicators.map((tile, index) => <MahjongTile key={index} tile={tile} small />)}</div></div>}</div>
          <details className="practice-rules"><summary>本题采用的规则</summary><p>食断、赤牌、累计役满和役满复合开启，切上满贯关闭，连风雀头{input.rules.doubleWindPairFu}符。特殊双倍役满{input.rules.doubleYakuman ? '开启' : '关闭'}。本题无包牌、无多响。</p></details>
        </div>
      </section><div className="practice-answer-column">
        {!judgment ? <section className="panel practice-answer" aria-labelledby="practice-answer-title"><div className="section-heading"><h2 id="practice-answer-title">你的计算</h2><span className="subtle">{review ? '本机重练' : '点选数字或左右滑动'}</span></div>
          <form onSubmit={onSubmit} className="practice-answer-body"><fieldset disabled={submitting || expired}><legend>和牌类型</legend><div className="practice-kind"><label><input type="radio" name="hand-kind" value="normal" checked={kind === 'normal'} onChange={() => setKind('normal')} />普通和牌 / 累计役满</label><label><input type="radio" name="hand-kind" value="yakuman" checked={kind === 'yakuman'} onChange={() => setKind('yakuman')} />役满</label></div>
            <div className="practice-pickers">
              {kind === 'normal' ? <>
                <PracticePicker type="han" value={han} onChange={setHan} />
                <PracticePicker type="fu" value={fu} onChange={setFu} />
              </> : <PracticePicker type="yakuman" value={yakuman} onChange={setYakuman} />}
            </div>
            <p className="practice-help">付款<b>包含本场，不含供托</b>。</p>
            <div className="practice-payment-fields">{paymentFields.map(({ label, index }) => <label key={label}>{label}（点）
              <input aria-label={label} type="number" min="0" max="1000000" step="100" required inputMode="numeric" value={payments[index] ?? ''}
                onChange={event => setPayments(labels.map((_, i) => i === index ? event.target.value : payments[i] ?? ''))} />
            </label>)}</div>
          </fieldset>
          {error && <div className="inline-error practice-submit-error" role="alert">{error}</div>}
          <div className="practice-actions">
            {expired ? <button type="button" className="primary-button" onClick={() => changeQuestion()}>重新抽题</button> : <>
              <button className="primary-button" disabled={submitting} type="submit">{submitting ? '正在判题…' : '提交答案'}</button>
              <button className="text-button" type="button" disabled={submitting} onClick={() => void submit(true)}>先看解析</button>
            </>}
          </div></form>
        </section> : <>
          <section className={`panel practice-verdict ${judgment.correct ? 'is-correct' : ''}`} ref={verdictRef} tabIndex={-1} aria-labelledby="verdict-title">
            <h2 id="verdict-title">{judgment.correct === null ? '答案解析' : judgment.correct ? '回答正确！' : '还差一点，再看看解析'}</h2>
            {judgment.correct !== null && <table className="practice-comparison" aria-label="答案对照">
              <thead><tr><th>项目</th><th>我的答案</th><th>正确答案</th></tr></thead>
              <tbody>{compareAnswer(answer, judgment.result).map(row => <tr key={row.label} className={row.correct ? 'is-match' : 'is-miss'}>
                <th scope="row">{row.label}</th>
                <td>{row.actual} <span role="img" aria-label={row.correct ? '正确' : '错误'}>{row.correct ? '✓' : '✕'}</span></td>
                <td>{row.expected}</td>
              </tr>)}</tbody>
            </table>}
            <p>{judgment.result.yakumanCount ? `${judgment.result.yakumanCount}倍役满，不计普通番符` : `${judgment.result.han}番 ${judgment.result.fu}符`} · {review ? '本机重新计算' : remote ? '引擎计算值，已核对原谱支付' : '本地引擎计算'}</p>
            {(judgment.correct === false || savedIndex >= 0) && <div className="practice-review-actions">
              {judgment.correct === false && <button className="text-button" onClick={() => changeQuestion({ input, source: question.source })}>重新练习</button>}
              {!mistakes.warning && <button className="text-button" onClick={toggleSaved}>{savedIndex >= 0 ? '取消收藏' : '收藏错题'}</button>}
            </div>}
            {saveError && <div className="inline-error" role="alert">{saveError}</div>}
          </section>
          <ResultCard input={input} result={judgment.result} stale={false} onCopy={copyResult} />
          {copyNotice && <div className="toast visible" role="status">{copyNotice}</div>}
          {review && !hasNextReview
            ? <button className="primary-button" onClick={() => changeQuestion()}>继续随机练习 →</button>
            : <button className="primary-button" onClick={nextQuestion}>继续下一题 →</button>}
        </>}
      </div></div>}
      <p className="practice-footnote">{remote ? '随机题来自已验证的四人日麻牌谱，排除包牌和多响。番符与役种由引擎计算。' : '番符和支付由本地引擎计算。'}错题仅保存在当前浏览器，重练不计入本次答题。</p>
    </main>
  </div>;
}
