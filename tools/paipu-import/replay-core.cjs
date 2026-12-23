const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const Majiang = require('@kobalab/majiang-core');

const HONORS = {E: 'z1', S: 'z2', W: 'z3', N: 'z4', P: 'z5', F: 'z6', C: 'z7'};
const DIRECTIONS = {1: '+', 2: '=', 3: '-'};

function tileCode(tile) {
  if (HONORS[tile]) return HONORS[tile];
  if (/^[1-9][mps]r?$/.test(tile) && (!tile.endsWith('r') || tile[0] === '5')) return tile[1] + (tile.endsWith('r') ? '0' : tile[0]);
  throw new Error('Invalid or unknown tile: ' + tile);
}

function removeExact(hand, tile) {
  const index = hand.indexOf(tile);
  if (index < 0) throw new Error('Exact tile missing: ' + tile + ' in ' + hand.join(' '));
  hand.splice(index, 1);
}

function sameTile(left, right) {
  return left.replace('0', '5') === right.replace('0', '5');
}

function direction(actor, target) {
  const result = DIRECTIONS[(target - actor + 4) % 4];
  if (!result) throw new Error('Invalid relative seat');
  return result;
}

function makeMeld(event) {
  const consumed = event.consumed.map(tileCode);
  let raw;
  if (event.type === 'ankan') raw = consumed[0][0] + consumed.map(tile => tile[1]).join('');
  else {
    const called = tileCode(event.pai);
    raw = called[0] + consumed.map(tile => tile[1]).join('') + called[1] + direction(event.actor, event.target);
  }
  const valid = Majiang.Shoupai.valid_mianzi(raw);
  if (!valid) throw new Error('Invalid meld encoding: ' + raw);
  return valid;
}

function decodeRecord(filename) {
  const compressed = fs.readFileSync(filename);
  let raw = compressed;
  const layers = [];
  for (let layer = 0; layer < 4; layer++) {
    if (raw[0] === 40 && raw[1] === 181) {
      raw = zlib.zstdDecompressSync(raw);
      layers.push('zstd');
    } else if (raw[0] === 31 && raw[1] === 139) {
      raw = zlib.gunzipSync(raw);
      layers.push('gzip');
    } else break;
  }
  const events = raw.toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  return {events, layers, sha256: crypto.createHash('sha256').update(compressed).digest('hex')};
}

function newRound(event, sequence) {
  if (event.tehais.length !== 4 || event.tehais.some(hand => hand.length !== 13)) throw new Error('Unsupported initial hand cardinality');
  return {
    sequence, bakaze: tileCode(event.bakaze), kyoku: event.kyoku, honba: event.honba,
    pot: event.kyotaku, oya: event.oya, hands: event.tehais.map(hand => hand.map(tileCode)),
    melds: [[], [], [], []], riichi: [0, 0, 0, 0], pendingReach: [0, 0, 0, 0],
    ippatsu: [false, false, false, false], discarded: [0, 0, 0, 0],
    dora: [tileCode(event.dora_marker)], kanCount: 0, draws: 0, interrupted: false,
    lastDraw: null, lastDiscard: null, pendingKan: null, winsSeen: 0,
  };
}

function constructWin(round, event, line, events) {
  const actor = event.actor;
  const tsumo = actor === event.target;
  const robbedKan = !tsumo && round.pendingKan?.actor === event.target && round.pendingKan.kind === 'kakan';
  let winningTile;
  if (event.pai) winningTile = tileCode(event.pai);
  else if (tsumo && round.lastDraw?.actor === actor) winningTile = round.lastDraw.tile;
  else if (robbedKan) winningTile = round.pendingKan.tile;
  else if (round.lastDiscard?.actor === event.target) winningTile = round.lastDiscard.tile;
  else throw new Error('No independently identifiable winning tile');
  const hand = round.hands[actor].slice();
  if (tsumo) removeExact(hand, winningTile);
  const melds = round.melds[actor].slice();
  if (hand.length !== 13 - 3 * melds.length) throw new Error('Pre-win cardinality: ' + hand.length + ', melds: ' + melds.length);
  const inventory = {};
  for (const tile of [...hand, winningTile]) {
    const key = tile.replace('0', '5');
    inventory[key] = (inventory[key] || 0) + 1;
  }
  for (const meld of melds) {
    for (const digit of meld.match(/\d/g)) {
      const key = meld[0] + (digit === '0' ? '5' : digit);
      inventory[key] = (inventory[key] || 0) + 1;
    }
  }
  if (Object.values(inventory).some(count => count > 4)) throw new Error('Winner has more than four copies of a tile');
  let groupStart = line;
  let groupEnd = line + 1;
  while (groupStart > 0 && events[groupStart - 1].type === 'hora') groupStart--;
  while (groupEnd < events.length && events[groupEnd].type === 'hora') groupEnd++;
  const group = events.slice(groupStart, groupEnd);
  const priority = tsumo || group.every(other => (actor - event.target + 4) % 4 <= (other.actor - event.target + 4) % 4);
  const riichi = round.riichi[actor];
  const rinshan = tsumo && !!round.lastDraw?.rinshan;
  const heavenly = tsumo && !round.interrupted && round.discarded[actor] === 0 ? (actor === round.oya ? 1 : 2) : 0;
  const dora = robbedKan ? round.dora.slice(0, round.pendingKan.doraLength) : round.dora.slice();
  const kanCount = round.kanCount - (robbedKan ? 1 : 0);
  const ippatsu = riichi > 0 && (robbedKan ? round.pendingKan.ippatsuBefore[actor] : round.ippatsu[actor]);
  return {
    line: line + 1, round_sequence: round.sequence, bakaze: round.bakaze, kyoku: round.kyoku,
    actor, target: event.target, dealer: round.oya, winning_tile: winningTile, concealed: hand,
    melds, dora, ura: (event.ura_markers || []).map(tileCode),
    source_deltas: event.deltas ?? null, honba: round.honba, riichi_sticks: priority ? round.pot : 0,
    priority, simultaneous: group.length > 1,
    riichi, ippatsu: ippatsu && !rinshan, rinshan, chankan: robbedKan,
    haidi: round.draws === 70 && !rinshan && !robbedKan ? (tsumo ? 1 : 2) : 0,
    heavenly, kan_count: kanCount, source_hora: event,
    delayed_kan_dora: rinshan && ['kakan', 'daiminkan'].includes(round.lastDraw.kanKind) && dora.length === kanCount,
    missing_dora: dora.length !== kanCount + 1 && !(rinshan && ['kakan', 'daiminkan'].includes(round.lastDraw.kanKind) && dora.length === kanCount),
    missing_ura: riichi > 0 && (!Array.isArray(event.ura_markers) || event.ura_markers.length !== dora.length),
    draws: round.draws,
  };
}

function scoreWin(win, options) {
  const rawHand = win.concealed.slice().sort().join('');
  const hand = Majiang.Shoupai.fromString([rawHand, ...win.melds].join(','));
  if (hand._fulou.length !== win.melds.length) throw new Error('Engine discarded a meld');
  const tsumo = win.actor === win.target;
  if (tsumo) hand.zimo(win.winning_tile);
  const honba = options.priorityHonba && !win.priority ? 0 : win.honba;
  const params = Majiang.Util.hule_param({
    rule: Majiang.rule({'クイタンあり': true, '連風牌は2符': false,
      '切り上げ満貫あり': false, '数え役満あり': true,
      'ダブル役満あり': options.doubleYakuman, '役満の複合あり': true, '役満パオあり': options.pao}),
    zhuangfeng: Number(win.bakaze[1]) - 1, menfeng: (win.actor - win.dealer + 4) % 4,
    lizhi: win.riichi, yifa: win.ippatsu, lingshang: win.rinshan, qianggang: win.chankan,
    haidi: win.haidi, tianhu: win.heavenly, baopai: win.dora,
    fubaopai: win.riichi ? win.ura : null, changbang: honba, lizhibang: win.riichi_sticks,
  });
  const result = Majiang.Util.hule(hand, tsumo ? null : win.winning_tile + direction(win.actor, win.target), params);
  if (!result?.fenpei || !result?.hupai?.length) throw new Error('No legal scoring result');
  const deltas = Array.from({length: 4}, (_, seat) => result.fenpei[(seat - win.dealer + 4) % 4]);
  return {deltas, fu: result.fu ?? null, han: result.fanshu ?? null, yakuman: result.damanguan ?? 0,
    yaku: result.hupai, points: result.defen, params: params.hupai};
}

function equalVector(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function applyPlatformSettlement(win, core, platform) {
  if (platform !== 'tenhou') return core;
  const liableYaku = core.yaku.find(yaku => yaku.baojia);
  if (!liableYaku) return core;
  const liable = (win.actor + {'+': 1, '=': 2, '-': 3}[liableYaku.baojia]) % 4;
  const deltas = [0, 0, 0, 0];
  const honba = win.priority ? win.honba * 300 : 0;
  deltas[win.actor] = core.points + honba + win.riichi_sticks * 1000;
  if (win.actor === win.target || liable === win.target) deltas[liable] -= core.points + honba;
  else {
    deltas[liable] -= core.points / 2 + honba;
    deltas[win.target] -= core.points / 2;
  }
  return {...core, deltas, settlement_adapter: 'tenhou_full_yakuman_liability_and_honba'};
}

function bump(target, key) {
  target[key] = (target[key] || 0) + 1;
}

function recordExample(result, kind, value, limit = 15) {
  result.examples[kind] ||= [];
  if (result.examples[kind].length < limit) result.examples[kind].push(value);
}

function inspectGame(events, result, identity, onWin = null) {
  let round = null;
  let roundSequence = 0;
  let processed = 0;
  const sourceWinCount = events.filter(event => event.type === 'hora').length;
  result.raw_wins += sourceWinCount;
  let currentLine = 0;
  try {
    for (let index = 0; index < events.length; index++) {
      currentLine = index + 1;
      const event = events[index];
      bump(result.event_types, event.type);
      switch (event.type) {
        case 'start_game':
        case 'end_game':
        case 'none':
          break;
        case 'start_kyoku':
          round = newRound(event, ++roundSequence);
          result.rounds++;
          break;
        case 'tsumo': {
          if (!round) throw new Error('Draw outside round');
          const tile = tileCode(event.pai);
          const rinshan = round.pendingKan?.actor === event.actor;
          round.hands[event.actor].push(tile);
          round.lastDraw = {actor: event.actor, tile, rinshan, kanKind: round.pendingKan?.kind};
          round.draws++;
          round.pendingKan = null;
          break;
        }
        case 'dahai':
          removeExact(round.hands[event.actor], tileCode(event.pai));
          round.lastDiscard = {actor: event.actor, tile: tileCode(event.pai)};
          round.discarded[event.actor]++;
          if (!round.pendingReach[event.actor]) round.ippatsu[event.actor] = false;
          break;
        case 'reach':
          round.pendingReach[event.actor] = round.discarded[event.actor] === 0 && !round.interrupted ? 2 : 1;
          break;
        case 'reach_accepted':
          if (!round.pendingReach[event.actor]) throw new Error('Accepted riichi without declaration');
          round.riichi[event.actor] = round.pendingReach[event.actor];
          round.pendingReach[event.actor] = 0;
          round.ippatsu[event.actor] = true;
          round.pot++;
          break;
        case 'chi':
        case 'pon':
        case 'daiminkan':
        case 'ankan': {
          if (!Array.isArray(event.consumed)) throw new Error('Missing consumed tiles');
          for (const tile of event.consumed) removeExact(round.hands[event.actor], tileCode(tile));
          round.melds[event.actor].push(makeMeld(event));
          const ippatsuBefore = round.ippatsu.slice();
          round.ippatsu.fill(false);
          round.interrupted = true;
          if (event.type === 'daiminkan' || event.type === 'ankan') {
            round.kanCount++;
            round.pendingKan = {actor: event.actor, kind: event.type, ippatsuBefore, doraLength: round.dora.length};
          }
          break;
        }
        case 'kakan': {
          const tile = tileCode(event.pai);
          removeExact(round.hands[event.actor], tile);
          const melds = round.melds[event.actor];
          const meldIndex = melds.findIndex(meld => /^.[0-9]{3}[+=-]$/.test(meld) && sameTile(meld.slice(0, 2), tile));
          if (meldIndex < 0) throw new Error('Added kan without matching pon');
          const original = melds[meldIndex];
          const upgraded = Majiang.Shoupai.valid_mianzi(original + tile[1]);
          if (!upgraded) throw new Error('Invalid added-kan encoding');
          melds[meldIndex] = upgraded;
          round.pendingKan = {actor: event.actor, kind: 'kakan', tile, ippatsuBefore: round.ippatsu.slice(), doraLength: round.dora.length};
          round.ippatsu.fill(false);
          round.interrupted = true;
          round.kanCount++;
          break;
        }
        case 'dora':
          round.dora.push(tileCode(event.dora_marker));
          break;
        case 'hora': {
          processed++;
          result.processed_wins++;
          try {
            const win = constructWin(round, event, index, events);
            win.source = identity;
            for (const feature of ['simultaneous', 'ippatsu', 'rinshan', 'chankan', 'haidi', 'heavenly', 'delayed_kan_dora']) if (win[feature]) bump(result.features, feature);
            if (win.riichi === 2) bump(result.features, 'double_riichi');
            if (win.missing_dora || win.missing_ura || !Array.isArray(win.source_deltas)) {
              result.incomplete_wins++;
              recordExample(result, 'incomplete', win);
              break;
            }
            const majsoul = result.dataset.startsWith('majsoul');
            const platformOptions = {doubleYakuman: majsoul, pao: true, priorityHonba: true};
            const corePlatform = scoreWin(win, platformOptions);
            const platform = applyPlatformSettlement(win, corePlatform, majsoul ? 'majsoul' : 'tenhou');
            const current = onWin ? null : scoreWin(win, {doubleYakuman: true, pao: false, priorityHonba: true});
            const sourceBalanced = win.source_deltas.reduce((sum, value) => sum + value, 0) === win.riichi_sticks * 1000;
            if (!sourceBalanced) bump(result, 'source_balance_errors');
            result.scored_wins++;
            if (equalVector(corePlatform.deltas, win.source_deltas)) result.core_profile_exact++;
            const exact = equalVector(platform.deltas, win.source_deltas);
            const currentExact = current ? equalVector(current.deltas, win.source_deltas) : false;
            if (exact) result.platform_exact++;
            else result.platform_mismatch++;
            if (currentExact) result.current_exact++;
            else result.current_mismatch++;
            const losersAgree = win.source_deltas.every((value, seat) => seat === win.actor || platform.deltas[seat] === value);
            if (losersAgree) result.nonwinner_exact++;
            if (platform.yakuman && !onWin) {
              bump(result.features, 'yakuman');
              const doubleDisabled = scoreWin(win, {...platformOptions, doubleYakuman: false});
              const doubleEnabled = scoreWin(win, {...platformOptions, doubleYakuman: true});
              if (doubleDisabled.points !== doubleEnabled.points) bump(result.features, 'special_double_yakuman_shape');
              recordExample(result, 'yakuman', {win, platform, current, doubleDisabled, doubleEnabled}, 100);
            }
            if (platform.yaku.some(yaku => yaku.baojia)) bump(result.features, 'pao');
            if (current && !equalVector(platform.deltas, current.deltas)) {
              result.profile_changes++;
              recordExample(result, 'profile_changes', {win, platform, corePlatform, current}, 100);
            }
            if (!exact) {
              const alternative = scoreWin(win, {...platformOptions, priorityHonba: !platformOptions.priorityHonba});
              const reason = !sourceBalanced ? 'source_score_nonconservation'
                : equalVector(alternative.deltas, win.source_deltas) ? 'multiple_win_honba_policy'
                : losersAgree ? 'winner_credit_only' : 'unresolved';
              bump(result.mismatch_reasons, reason);
              recordExample(result, 'mismatch', {reason, win, platform, corePlatform, current, alternative}, 120);
            }
            if (onWin) onWin({win, platform, corePlatform, sourceBalanced, exact});
          } catch (error) {
            result.win_errors++;
            recordExample(result, 'win_errors', {source: identity, line: index + 1, error: error.message}, 50);
          } finally {
            round.winsSeen++;
          }
          break;
        }
        case 'ryukyoku':
        case 'end_kyoku':
          break;
        default:
          throw new Error('Unknown event type: ' + event.type);
      }
    }
  } catch (error) {
    result.replay_error_games++;
    result.unreached_wins += sourceWinCount - processed;
    recordExample(result, 'replay_errors', {source: identity, line: currentLine, error: error.message}, 50);
  }
}

function selfTest() {
  assert.equal(tileCode('P'), 'z5');
  assert.equal(tileCode('F'), 'z6');
  assert.equal(tileCode('C'), 'z7');
  assert.equal(tileCode('5mr'), 'm0');
  assert.throws(() => removeExact(['m5'], 'm0'));
  assert.equal(makeMeld({type: 'chi', actor: 1, target: 0, pai: '3m', consumed: ['1m', '2m']}), 'm123-');
  assert.equal(makeMeld({type: 'pon', actor: 0, target: 1, pai: 'P', consumed: ['P', 'P']}), 'z555+');
  const win = {actor: 1, target: 2, dealer: 0, bakaze: 'z1', concealed: ['m1','m1','m1','p2','p2','p2','s3','s3','s3','z5','z5','z5','z1'], winning_tile: 'z1', melds: [], dora: ['p8'], ura: [], honba: 0, riichi_sticks: 0, priority: true, riichi: 0, ippatsu: false, rinshan: false, chankan: false, haidi: 0, heavenly: 0};
  assert.equal(scoreWin(win, {doubleYakuman: true, pao: false}).points, 64000);
  assert.equal(scoreWin(win, {doubleYakuman: false, pao: false}).points, 32000);
  const specialHands = [
    {...win, concealed: ['m1','m9','p1','p9','s1','s9','z1','z2','z3','z4','z5','z6','z7'], winning_tile: 'z7'},
    {...win, concealed: ['m1','m1','m1','m2','m3','m4','m5','m6','m7','m8','m9','m9','m9'], winning_tile: 'm5'},
    {...win, concealed: ['z4','z4','z4','m5'], winning_tile: 'm5', melds: ['z111+', 'z222=', 'z333-']},
  ];
  for (const special of specialHands) {
    assert.equal(scoreWin(special, {doubleYakuman: true, pao: false}).points, 64000);
    assert.equal(scoreWin(special, {doubleYakuman: false, pao: false}).points, 32000);
  }
  const paoWin = {...win, actor: 3, target: 1, honba: 1};
  const settled = applyPlatformSettlement(paoWin, {points: 32000, yaku: [{name: '大三元', baojia: '+'}]}, 'tenhou');
  assert.deepEqual(settled.deltas, [-16300, -16000, 0, 32300]);
  assert.deepEqual(applyPlatformSettlement(paoWin, {points: 64000, yaku: [{name: '大三元', baojia: '+'}, {name: '字一色'}]}, 'tenhou').deltas, [-32300, -32000, 0, 64300]);
}

module.exports = {tileCode, removeExact, makeMeld, scoreWin, inspectGame, applyPlatformSettlement, selfTest};
