const test = require('node:test');
const assert = require('node:assert/strict');
const {Shoupai, Util} = require('@kobalab/majiang-core');
const {positions, codes, isInteresting} = require('./discard-bank.cjs');
const bank = require('../../src/discardBank.json');

test('snapshot is from the drawing seat, ordered by wind, before the discard and any declaration', () => {
  const initial = {
    type: 'start_kyoku', oya: 2, bakaze: 'S', kyoku: 3, honba: 2, kyotaku: 1,
    scores: [25000, 20000, 24000, 30000], dora_marker: 'N',
    tehais: ['m', 'p', 's', 'm'].map(suit =>
      [...Array.from({length: 9}, (_, i) => (i + 1) + suit), 'E', 'P', 'F', 'C']),
  };
  initial.tehais[2][4] = '5sr';
  const events = [initial,
    {type: 'tsumo', actor: 2, pai: '5s'}, {type: 'dahai', actor: 2, pai: '5sr'},
    {type: 'tsumo', actor: 3, pai: 'W'}, {type: 'dahai', actor: 3, pai: 'W'},
    {type: 'tsumo', actor: 0, pai: '1m'}, {type: 'reach', actor: 0}, {type: 'dahai', actor: 0, pai: '1m'},
    {type: 'tsumo', actor: 1, pai: '2m'}, {type: 'dahai', actor: 1, pai: '2m'},
  ];
  const result = [...positions(events, {initial, startLine: 1, endLine: events.length})];
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    fieldWind: 2, seatWind: 1,
    hand: '123406789s1567z', draw: '5s', dora: '4z', original: '0s', rivers: ['', '', '', ''],
  });
  assert.equal(result[1].seatWind, 2);
  assert.deepEqual(result[1].rivers, ['0s', '', '', '']);
});

test('all packaged positions are unique, solvable and free of source metadata', () => {
  const seen = new Set(), ids = new Set();
  assert(bank.length > 0);
  for (const q of bank) {
    assert(!ids.has(q.id));
    ids.add(q.id);
    const hand = codes(q.hand + q.draw), visible = codes(q.dora + q.rivers.join(''));
    assert.equal(hand.length, 14);
    assert(hand.includes(codes(q.original)[0]));
    const key = hand.map(code => code.replace('0', '5')).sort().join('');
    assert(!seen.has(key));
    seen.add(key);
    assert.deepEqual(Object.keys(q).sort(), ['dora', 'draw', 'fieldWind', 'hand', 'id', 'original', 'rivers', 'seatWind', 'shanten']);
    assert.match(q.id, /^d[a-f0-9]{12}$/);
    for (const river of q.rivers) assert.equal((river.match(/../g) || []).sort().join(''), river);
    const turns = q.rivers[q.seatWind - 1].length / 2;
    q.rivers.forEach((river, i) => assert.equal(river.length / 2, turns + Number(i < q.seatWind - 1)));
    for (const suit of 'mps') {
      const tiles = [...hand, ...visible];
      assert(tiles.filter(t => t === suit + '0').length <= 1);
      assert(tiles.filter(t => t === suit + '5').length <= 3);
    }
    assert(q.shanten >= 0);
    assert.equal(Util.xiangting(Shoupai.fromString(hand.join(''))), q.shanten);
    const after = hand.map((_, i) => Shoupai.fromString(hand.filter((_, j) => i !== j).join('')));
    assert.equal(Math.min(...after.map(h => Util.xiangting(h))), q.shanten);
    assert(isInteresting(hand, visible, q.shanten));
  }
});
