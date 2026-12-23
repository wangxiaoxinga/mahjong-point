const path = require('node:path');
const Module = require('node:module');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const Majiang = require('@kobalab/majiang-core');
const {applyPlatformSettlement} = require('./replay-core.cjs');

function loadWebEngine() {
  const bundled = esbuild.buildSync({entryPoints: [path.resolve(__dirname, '../../src/scoring.ts')], bundle: true, platform: 'node', format: 'cjs', write: false});
  const source = bundled.outputFiles[0].text;
  const compiled = new Module(path.join(__dirname, 'full-validation-scoring.cjs'), module);
  compiled.filename = path.join(__dirname, 'full-validation-scoring.cjs');
  compiled.paths = module.paths;
  compiled._compile(source, compiled.filename);
  return {calculateScore: compiled.exports.calculateScore, fingerprint: crypto.createHash('sha256').update(source).digest('hex')};
}

function webPayments(row, result) {
  const input = row.input;
  const dealer = (row.winner - input.seatWind + 5) % 4;
  const deltas = [0, 0, 0, 0];
  deltas[row.winner] = result.totalIncome;
  if (input.winType === 'ron') {
    if (result.payments.length !== 1 || result.payments[0].count !== 1) throw new Error('Unexpected ron payment groups');
    deltas[row.target] = -result.payments[0].withHonba;
  } else if (row.winner === dealer) {
    if (result.payments.length !== 1 || result.payments[0].count !== 3) throw new Error('Unexpected dealer tsumo payment groups');
    for (let seat = 0; seat < 4; seat++) if (seat !== row.winner) deltas[seat] = -result.payments[0].withHonba;
  } else {
    if (result.payments.length !== 2 || result.payments[0].count !== 1 || result.payments[1].count !== 2) throw new Error('Unexpected child tsumo payment groups');
    deltas[dealer] = -result.payments[0].withHonba;
    for (let seat = 0; seat < 4; seat++) if (seat !== dealer && seat !== row.winner) deltas[seat] = -result.payments[1].withHonba;
  }
  return deltas;
}

function validateRow(row, platform, calculateScore) {
  const scope = row.eligible ? 'web' : 'native_only';
  const issues = [];
  let actual = null;
  try {
    let deltas;
    let fields;
    if (row.eligible) {
      if (row.input.rules.doubleYakuman !== (platform === 'majsoul')) issues.push('rule_profile');
      actual = calculateScore(row.input);
      deltas = webPayments(row, actual);
      fields = {points: actual.totalScore, fu: actual.fu, han: actual.han, yakuman: actual.yakumanCount};
      const principal = actual.payments.reduce((sum, payment) => sum + payment.amount * payment.count, 0);
      const income = actual.payments.reduce((sum, payment) => sum + payment.withHonba * payment.count, 0) + row.sticks * 1000;
      const honbaEach = row.input.honba * (row.input.winType === 'ron' ? 300 : 100);
      if (principal !== actual.totalScore || income !== actual.totalIncome || actual.honbaTotal !== row.effectiveHonba * 300 || actual.riichiPoints !== row.sticks * 1000
        || actual.payments.some(payment => payment.withHonba - payment.amount !== honbaEach)) issues.push('web_payment_display');
    } else {
      if (row.input.param.rule['ダブル役満あり'] !== (platform === 'majsoul')) issues.push('rule_profile');
      const scored = Majiang.Util.hule(Majiang.Shoupai.fromString(row.input.shoupai), row.input.rongpai, row.input.param);
      if (!scored?.hupai?.length || !scored.fenpei) throw new Error('No native scoring result');
      const dealer = (row.winner - row.input.param.menfeng + 4) % 4;
      const core = {points: scored.defen, yaku: scored.hupai, deltas: Array.from({length: 4}, (_, seat) => scored.fenpei[(seat - dealer + 4) % 4])};
      actual = applyPlatformSettlement({actor: row.winner, target: row.target, honba: row.effectiveHonba, priority: true, riichi_sticks: row.sticks}, core, platform);
      deltas = actual.deltas;
      fields = {points: scored.defen, fu: scored.fu ?? 0, han: scored.fanshu ?? 0, yakuman: scored.damanguan ?? 0};
    }
    if (!Array.isArray(row.expected) || row.expected.length !== 4 || !row.expected.every((value, seat) => value === deltas[seat])) issues.push(scope + '_source_payment');
    if (fields.points !== row.computed.points || fields.fu !== (row.computed.fu ?? 0) || fields.han !== (row.computed.han ?? 0) || fields.yakuman !== row.computed.yakuman) issues.push(scope + '_computed_regression');
  } catch (error) {
    issues.push(scope + '_exception');
    actual = {error: error.message};
  }
  return {scope, issues, actual: issues.length ? actual : null};
}

module.exports = {loadWebEngine, webPayments, validateRow};
