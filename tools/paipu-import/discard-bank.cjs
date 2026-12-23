const zlib = require('node:zlib');
const {Shoupai, Util} = require('@kobalab/majiang-core');
const {analyzeGame} = require('./analyze-game.cjs');
const {tileCode, removeExact} = require('./replay-core.cjs');

const normalize = code => code.replace('0', '5');
const single = code => code[1] + code[0];
const notation = hand => Shoupai.fromString(hand.join('')).toString().replace(/([mpsz])(\d+)/g, '$2$1');
const codes = text => [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, digits, suit]) =>
  digits.split('').map(digit => suit + digit));

// Only ordinary draws before the first call, kan or riichi. Snapshot the river
// before appending the recorded discard, which may be a concealed red five.
function* positions(events, round) {
  const start = round.initial;
  const hands = start.tehais.map(tiles => tiles.map(tileCode));
  const rivers = ['', '', '', ''];
  for (let index = round.startLine; index + 1 < round.endLine; index += 2) {
    const draw = events[index], discard = events[index + 1];
    if (draw.type !== 'tsumo' || discard.type !== 'dahai') break;
    const actor = draw.actor, seat = (actor - start.oya + 4) % 4;
    if (actor !== discard.actor || seat !== ((index - round.startLine) / 2) % 4) {
      throw new Error('Draw/discard seat mismatch at line ' + (index + 1));
    }
    const tile = tileCode(draw.pai), original = tileCode(discard.pai);
    const before = hands[actor].slice();
    hands[actor].push(tile);
    removeExact(hands[actor], original);
    yield {
      fieldWind: Number(tileCode(start.bakaze)[1]), seatWind: seat + 1,
      hand: notation(before), draw: single(tile), dora: single(tileCode(start.dora_marker)),
      rivers: rivers.map(river => (river.match(/../g) || []).sort().join('')), original: single(original),
    };
    rivers[seat] += single(original);
  }
}

function readGame(member, dataset) {
  const game = analyzeGame(member.payload, dataset, member.name);
  const raw = game.layers.reduce((data, layer) =>
    layer === 'zstd' ? zlib.zstdDecompressSync(data) : zlib.gunzipSync(data), member.payload);
  return {rounds: game.rounds, wins: game.wins, events: raw.toString('utf8').trim().split('\n').map(line => JSON.parse(line))};
}

// Require a meaningful choice even after finding minimum shanten. Count the
// proposed discard as visible, and do not treat red/normal as different shapes.
function isInteresting(hand, visible, shanten) {
  const stock = new Map();
  for (const tile of [...hand, ...visible].map(normalize)) {
    stock.set(tile, (stock.get(tile) ?? 0) + 1);
    if (stock.get(tile) > 4) throw new Error('Invalid visible tile count: ' + tile);
  }
  const counts = [];
  const normal = hand.map(normalize);
  for (const tile of new Set(normal)) {
    const after = normal.slice();
    removeExact(after, tile);
    const shape = Shoupai.fromString(after.join(''));
    if (Util.xiangting(shape) !== shanten) continue;
    const waits = Util.tingpai(shape);
    counts.push(waits.reduce((sum, t) => sum + 4 - (stock.get(t) ?? 0), 0));
  }
  const best = Math.max(...counts);
  return new Set(counts).size > 1 && counts.filter(n => n === best).length <= 3;
}

// Retain one decision per round and at most one of each difficulty per game.
function collectDiscards(game, quotas, seen, ordinal) {
  const used = new Set(), result = [];
  for (const round of game.rounds) {
    const candidates = [];
    for (const q of positions(game.events, round)) {
      const hand = codes(q.hand + q.draw);
      const shanten = Util.xiangting(Shoupai.fromString(hand.join('')));
      const bucket = Math.min(3, shanten);
      if (shanten < 0 || !quotas[bucket] || used.has(bucket)) continue;
      candidates.push({q, hand, shanten, bucket});
    }
    if (!candidates.length) continue;
    const offset = (ordinal + round.sequence) % candidates.length;
    candidates.push(...candidates.splice(0, offset));
    candidates.sort((a, b) => a.bucket - b.bucket);
    for (const {q, hand, shanten, bucket} of candidates) {
      const key = hand.map(normalize).sort().join('');
      if (seen.has(key) || !isInteresting(hand, codes(q.dora + q.rivers.join('')), shanten)) continue;
      result.push({...q, shanten});
      seen.add(key);
      used.add(bucket);
      quotas[bucket]--;
      break;
    }
    if (quotas.every((left, bucket) => !left || used.has(bucket))) break;
  }
  return result;
}

module.exports = {positions, readGame, collectDiscards, isInteresting, codes};
