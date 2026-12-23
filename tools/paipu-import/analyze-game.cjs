const crypto = require('node:crypto');
const zlib = require('node:zlib');
const Majiang = require('@kobalab/majiang-core');
const {inspectGame, tileCode} = require('./replay-core.cjs');

const PARSER_VERSION = 'independent-corpus-v1';

function fail(code, message, line = null) {
  const error = new Error(message);
  error.code = code;
  error.line = line;
  throw error;
}

function checkedVector(value, label, line) {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isSafeInteger)) fail('INVALID_SCORE_VECTOR', label, line);
  return value;
}

function uiTile(code) {
  return {suit: code[0], value: code[1] === '0' ? 5 : Number(code[1]), red: code[1] === '0'};
}

function uiMeld(encoded) {
  const digits = encoded.match(/\d/g);
  const called = /[+=-]/.test(encoded);
  const type = digits.length === 4 ? called ? 'kan' : 'ankan'
    : digits.map(digit => digit === '0' ? '5' : digit).every(digit => digit === (digits[0] === '0' ? '5' : digits[0])) ? 'pon' : 'chi';
  return {type, tiles: digits.map(digit => uiTile(encoded[0] + digit))};
}

function makeEngineInput(win, platform) {
  const hand = Majiang.Shoupai.fromString([win.concealed.slice().sort().join(''), ...win.melds].join(','));
  const tsumo = win.actor === win.target;
  if (tsumo) hand.zimo(win.winning_tile);
  const param = Majiang.Util.hule_param({
    rule: Majiang.rule({'クイタンあり': true, '連風牌は2符': false, '切り上げ満貫あり': false,
      '数え役満あり': true, 'ダブル役満あり': platform === 'majsoul', '役満の複合あり': true, '役満パオあり': true}),
    zhuangfeng: Number(win.bakaze[1]) - 1, menfeng: (win.actor - win.dealer + 4) % 4,
    lizhi: win.riichi, yifa: win.ippatsu, lingshang: win.rinshan, qianggang: win.chankan,
    haidi: win.haidi, tianhu: win.heavenly, baopai: win.dora,
    fubaopai: win.riichi ? win.ura : null, changbang: win.priority ? win.honba : 0,
    lizhibang: win.riichi_sticks,
  });
  return {shoupai: hand.toString(), rongpai: tsumo ? null : win.winning_tile + {1: '+', 2: '=', 3: '-'}[(win.target - win.actor + 4) % 4], param};
}

function makeQuestionInput(win, platform) {
  return {
    hand: win.concealed.map(uiTile), winningTile: uiTile(win.winning_tile), melds: win.melds.map(uiMeld),
    fieldWind: Number(win.bakaze[1]), seatWind: (win.actor - win.dealer + 4) % 4 + 1,
    winType: win.actor === win.target ? 'tsumo' : 'ron',
    doraIndicators: win.dora.map(uiTile), uraDoraIndicators: win.riichi ? win.ura.map(uiTile) : [],
    honba: win.priority ? win.honba : 0, riichiSticks: win.riichi_sticks,
    conditions: {riichi: win.riichi, ippatsu: win.ippatsu, lastTile: win.haidi > 0,
      chankan: win.chankan, rinshan: win.rinshan, heavenly: win.heavenly},
    rules: {openTanyao: true, redDora: true, kiriage: false, countedYakuman: true,
      doubleYakuman: platform === 'majsoul', stackYakuman: true, doubleWindPairFu: 4},
  };
}

function emptyStats(dataset) {
  return {dataset, raw_wins: 0, processed_wins: 0, unreached_wins: 0, rounds: 0,
    scored_wins: 0, replay_error_games: 0, file_errors: 0, win_errors: 0, incomplete_wins: 0,
    platform_exact: 0, platform_mismatch: 0, core_profile_exact: 0, current_exact: 0, current_mismatch: 0,
    nonwinner_exact: 0, profile_changes: 0, features: {}, event_types: {}, mismatch_reasons: {}, examples: {}};
}

function checkScoreTimeline(events, wins) {
  const byLine = new Map(wins.map(item => [item.win.line, item.win]));
  const rounds = [];
  let scores = null;
  let pot = 0;
  let round = null;
  let ended = true;
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    const line = index + 1;
    if (event.type === 'start_kyoku') {
      const incoming = checkedVector(event.scores, 'Invalid round starting scores', line);
      if (!ended) fail('UNCLOSED_ROUND', 'New round before previous round ended', line);
      if (scores && (!scores.every((value, seat) => value === incoming[seat]) || pot !== event.kyotaku)) fail('SCORE_TRANSITION', 'Next round scores or riichi pot disagree with event timeline', line);
      if (!Number.isSafeInteger(event.kyotaku) || event.kyotaku < 0 || incoming.reduce((sum, value) => sum + value, 0) + event.kyotaku * 1000 !== 100000) fail('ROUND_SCORE_BALANCE', 'Round points plus riichi pot do not total 100000', line);
      scores = incoming.slice();
      pot = event.kyotaku;
      round = {sequence: rounds.length + 1, startLine: line, endLine: null, initial: event,
        finalScores: null, finalPot: null, endType: null, wins: 0};
      rounds.push(round);
      ended = false;
      const inventory = {};
      for (const tile of [...event.tehais.flat(), event.dora_marker]) {
        const code = tileCode(tile).replace('0', '5');
        inventory[code] = (inventory[code] || 0) + 1;
        if (inventory[code] > 4) fail('INITIAL_TILE_INVENTORY', 'More than four copies in initial hands and indicator', line);
      }
    } else if (event.type === 'reach_accepted') {
      scores[event.actor] -= 1000;
      pot++;
    } else if (event.type === 'hora') {
      checkedVector(event.deltas, 'Missing or invalid win deltas', line);
      const win = byLine.get(line);
      if (!win) fail('UNPROCESSED_WIN', 'Win was not independently reconstructed', line);
      if (event.deltas.reduce((sum, value) => sum + value, 0) !== win.riichi_sticks * 1000) fail('SOURCE_SCORE_NONCONSERVATION', 'Win deltas do not conserve points and allocated riichi pot', line);
      for (let seat = 0; seat < 4; seat++) scores[seat] += event.deltas[seat];
      pot -= win.riichi_sticks;
      if (pot < 0) fail('NEGATIVE_RIICHI_POT', 'Riichi pot allocated more than once', line);
      round.endType = 'hora';
      round.wins++;
    } else if (event.type === 'ryukyoku') {
      checkedVector(event.deltas, 'Missing or invalid draw deltas', line);
      if (event.deltas.reduce((sum, value) => sum + value, 0) !== 0) fail('DRAW_SCORE_NONCONSERVATION', 'Draw deltas do not sum to zero', line);
      for (let seat = 0; seat < 4; seat++) scores[seat] += event.deltas[seat];
      round.endType = 'ryukyoku';
    } else if (event.type === 'end_kyoku') {
      if (!round || ended || !round.endType) fail('INVALID_ROUND_END', 'Round end without a settlement', line);
      round.endLine = line;
      round.finalScores = scores.slice();
      round.finalPot = pot;
      if (scores.reduce((sum, value) => sum + value, 0) + pot * 1000 !== 100000) fail('END_SCORE_BALANCE', 'Round end does not conserve points', line);
      ended = true;
    }
  }
  if (!ended || !rounds.length) fail('INCOMPLETE_GAME', 'Game contains an unfinished round');
  return rounds;
}

function analyzeGame(compressed, dataset, filename) {
  let raw = compressed;
  const layers = [];
  for (let layer = 0; layer < 4; layer++) {
    if (raw[0] === 40 && raw[1] === 181) { raw = zlib.zstdDecompressSync(raw); layers.push('zstd'); }
    else if (raw[0] === 31 && raw[1] === 139) { raw = zlib.gunzipSync(raw); layers.push('gzip'); }
    else break;
  }
  const text = new TextDecoder('utf-8', {fatal: true}).decode(raw);
  const events = text.trim().split('\n').map((line, index) => {
    try { return JSON.parse(line); } catch { return fail('INVALID_JSON', 'Invalid JSON event', index + 1); }
  });
  if (events[0]?.type !== 'start_game' || events.at(-1)?.type !== 'end_game') fail('INCOMPLETE_GAME', 'Missing start_game or end_game');
  const rawWins = events.filter(event => event.type === 'hora').length;
  const sha256 = crypto.createHash('sha256').update(compressed).digest('hex');
  const identity = {dataset, file: filename, sha256};
  const stats = emptyStats(dataset);
  const wins = [];
  inspectGame(events, stats, identity, item => wins.push(item));
  if (stats.replay_error_games || stats.unreached_wins) fail('REPLAY_ERROR', JSON.stringify(stats.examples.replay_errors?.[0] || stats.examples), stats.examples.replay_errors?.[0]?.line);
  if (stats.incomplete_wins) fail('INCOMPLETE_WIN', 'Missing independently usable winning tile, dora, ura or deltas', stats.examples.incomplete?.[0]?.line);
  if (stats.win_errors) fail('SCORING_INPUT_ERROR', JSON.stringify(stats.examples.win_errors?.[0]), stats.examples.win_errors?.[0]?.line);
  if (wins.length !== rawWins || stats.raw_wins !== rawWins) fail('WIN_CENSUS', 'Raw and reconstructed win counts differ');
  for (const item of wins) {
    if (!item.sourceBalanced) fail('SOURCE_SCORE_NONCONSERVATION', 'Win deltas do not conserve points and allocated riichi pot', item.win.line);
    if (!item.exact) fail('PAYMENT_MISMATCH', 'Independent engine and platform settlement disagree with original deltas', item.win.line);
  }
  const rounds = checkScoreTimeline(events, wins);
  const platform = dataset.startsWith('majsoul') ? 'majsoul' : 'tenhou';
  for (const item of wins) {
    item.engineInput = makeEngineInput(item.win, platform);
    item.questionInput = makeQuestionInput(item.win, platform);
    item.hasLiability = item.platform.yaku.some(yaku => yaku.baojia);
    item.quizEligible = !item.hasLiability && !item.win.simultaneous;
    item.tags = [item.win.actor === item.win.target ? 'tsumo' : 'ron', item.win.melds.some(meld => /[+=-]/.test(meld)) ? 'open' : 'closed'];
    for (const flag of ['ippatsu', 'rinshan', 'chankan', 'haidi', 'heavenly', 'simultaneous']) if (item.win[flag]) item.tags.push(flag);
    if (item.win.riichi) item.tags.push(item.win.riichi === 2 ? 'double_riichi' : 'riichi');
    if (item.hasLiability) item.tags.push('pao');
    if (item.platform.yakuman) item.tags.push('yakuman');
  }
  return {sha256, rawWins, eventCount: events.length, header: events[0], layers, rounds, wins, stats};
}

module.exports = {analyzeGame, makeEngineInput, makeQuestionInput, uiTile, uiMeld, checkScoreTimeline, PARSER_VERSION};
