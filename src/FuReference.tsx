import type { Rules } from './types';

interface Props {
  doubleWindPairFu: Rules['doubleWindPairFu'];
  tsumo: boolean;
}

export default function FuReference({ doubleWindPairFu, tsumo }: Props) {
  return <section className="fu-reference" aria-labelledby="fu-reference-title">
    <h3 id="fu-reference-title">符数计算速查</h3>
    <p>底符 <strong>20 符</strong>，合计后向上取整至十位。</p>
    <dl className="fu-rules">
      <div><dt>和牌</dt><dd>
        <span>门前荣和 <b>+10</b></span><span>副露荣和 <b>+0</b></span><span>自摸 <b>+2</b></span>
      </dd></div>
      <div><dt>雀头</dt><dd>
        <span>三元牌、场风或自风 <b>+2</b></span><span>连风雀头 <b>+{doubleWindPairFu}</b></span><span>其余 <b>+0</b></span>
      </dd></div>
      <div><dt>听牌</dt><dd>
        <span>边张、嵌张、单骑 <b>+2</b></span><span>两面、双碰 <b>+0</b></span>
      </dd></div>
    </dl>
    <table className="fu-table" aria-label="每组刻子和杠子的加符">
      <thead><tr><th scope="col">每组加符</th><th scope="col">明刻</th><th scope="col">暗刻</th><th scope="col">明杠</th><th scope="col">暗杠</th></tr></thead>
      <tbody>
        <tr><th scope="row">2–8 数牌</th><td>2</td><td>4</td><td>8</td><td>16</td></tr>
        <tr><th scope="row">1、9、字牌</th><td>4</td><td>8</td><td>16</td><td>32</td></tr>
      </tbody>
    </table>
    <p className="fu-note">顺子不加符。双碰补成刻子时，荣和算明刻，自摸算暗刻。</p>
    <dl className="fu-rules">
      <div><dt>特例</dt><dd>
        <span>七对子固定 <b>25 符</b></span><span>平和自摸 <b>20 符</b></span><span>平和荣和 <b>30 符</b></span>
        <span>副露荣和无加符时按 <b>30 符</b> 计</span>
      </dd></div>
      <div><dt>示例</dt><dd>
        <span>门前{tsumo ? '自摸' : '荣和'}、一组中张暗刻、单骑</span>
        <span className="fu-example">{tsumo ? '20 + 2 + 4 + 2 = 28' : '20 + 10 + 4 + 2 = 36'} → <strong>{tsumo ? 30 : 40} 符</strong></span>
      </dd></div>
    </dl>
  </section>;
}
