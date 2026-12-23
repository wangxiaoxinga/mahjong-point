// A self-contained, synthetic ron. No original match identifiers or user data.
function testGame(deltas = [-1000, 1000, 0, 0]) {
  const events = [
    {type: 'start_game', names: ['A', 'B', 'C', 'D']},
    {type: 'start_kyoku', bakaze: 'E', kyoku: 1, oya: 0, honba: 0, kyotaku: 0,
      scores: [25000, 25000, 25000, 25000], dora_marker: 'N',
      tehais: [
        '1m 2m 3m 4m 5m 6m 7m 8m 9m E P F C',
        '1m 2m 3m 4p 5p 6p 7s 8s 9s 2s 3s 8m 8m',
        '1p 2p 3p 4p 5p 6p 7p 8p 9p E P F C',
        '1s 2s 3s 4s 5s 6s 7s 8s 9s E P F C',
      ].map(row => row.split(' '))},
    {type: 'tsumo', actor: 0, pai: '4s'},
    {type: 'dahai', actor: 0, pai: '4s', tsumogiri: true},
    {type: 'hora', actor: 1, target: 0, pai: '4s', deltas},
    {type: 'end_kyoku'}, {type: 'end_game'},
  ];
  return Buffer.from(events.map(event => JSON.stringify(event)).join('\n'));
}

module.exports = {testGame};
