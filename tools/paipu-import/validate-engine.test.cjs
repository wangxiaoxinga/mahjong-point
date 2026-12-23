const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {loadWebEngine, webPayments, validateRow} = require('./web-engine.cjs');
const {writeAtomic, recoverJournal} = require('./validate-engine.cjs');
const {analyzeGame} = require('./analyze-game.cjs');

const engine = loadWebEngine();

test('source vectors are reconstructed from webpage payment groups for all seats', () => {
  for (let dealer = 0; dealer < 4; dealer++) {
    for (let winner = 0; winner < 4; winner++) {
      const row = {winner, target: (winner + 1) % 4, input: {seatWind: (winner - dealer + 4) % 4 + 1, winType: 'tsumo'}};
      const expected = [0, 0, 0, 0];
      const payments = winner === dealer ? [{withHonba: 2100, count: 3}] : [{withHonba: 2100, count: 1}, {withHonba: 1100, count: 2}];
      for (let seat = 0; seat < 4; seat++) expected[seat] = seat === winner ? 7300 : seat === dealer || winner === dealer ? -2100 : -1100;
      assert.deepEqual(webPayments(row, {totalIncome: 7300, payments}), expected);
      row.input.winType = 'ron';
      const ron = [0, 0, 0, 0];
      ron[winner] = 9300;
      ron[row.target] = -8300;
      assert.deepEqual(webPayments(row, {totalIncome: 9300, payments: [{withHonba: 8300, count: 1}]}), ron);
    }
  }
});

test('checkpoint journal rolls back uncommitted mismatch suffix and resumes atomically', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-validation-test-'));
  try {
    const journal = path.join(directory, 'issues.jsonl');
    const checkpoint = path.join(directory, 'checkpoint.json');
    fs.writeFileSync(journal, 'committed\nuncommitted\n');
    writeAtomic(checkpoint, {cursor: 100, bytes: 10});
    writeAtomic(checkpoint, {cursor: 200, bytes: 10});
    recoverJournal(journal, JSON.parse(fs.readFileSync(checkpoint)).bytes);
    assert.equal(fs.readFileSync(journal, 'utf8'), 'committed\n');
    assert.equal(JSON.parse(fs.readFileSync(checkpoint)).cursor, 200);
    assert.throws(() => recoverJournal(journal, 100), /truncated/);
  } finally { fs.rmSync(directory, {recursive: true, force: true}); }
});

test('wrong payer split is detected even if winner income and computed fields still match', () => {
  const row = {eligible: true, winner: 1, target: 1, expected: [-4000, 8000, -2000, -2000], effectiveHonba: 0, sticks: 0,
    input: {seatWind: 2, winType: 'tsumo', honba: 0, rules: {doubleYakuman: true}},
    computed: {points: 8000, fu: 30, han: 4, yakuman: 0}};
  const result = {totalIncome: 8000, totalScore: 8000, fu: 30, han: 4, yakumanCount: 0, honbaTotal: 0, riichiPoints: 0,
    payments: [{amount: 4000, withHonba: 4000, count: 1}, {amount: 2000, withHonba: 2000, count: 2}]};
  assert.deepEqual(validateRow(row, 'majsoul', () => result).issues, []);
  const incorrect = {...result, payments: [{amount: 4200, withHonba: 4200, count: 1}, {amount: 1900, withHonba: 1900, count: 2}]};
  assert.deepEqual(validateRow(row, 'majsoul', () => incorrect).issues, ['web_source_payment']);
});

const {testGame} = require('./test-game.cjs');
for (const platform of ['majsoul', 'tenhou']) {
  test('validates synthetic game payments with ' + platform + ' rules', () => {
    const game = analyzeGame(testGame(), platform + '-synthetic', 'synthetic');
    for (const item of game.wins) {
      const row = {eligible: item.quizEligible, input: item.quizEligible ? item.questionInput : item.engineInput,
        winner: item.win.actor, target: item.win.target, expected: item.win.source_deltas,
        computed: {points: item.platform.points, fu: item.platform.fu, han: item.platform.han, yakuman: item.platform.yakuman},
        effectiveHonba: item.questionInput.honba, sticks: item.win.riichi_sticks};
      assert.deepEqual(validateRow(row, platform, engine.calculateScore).issues, []);
      const corrupted = {...row, expected: row.expected.map(value => value + 1)};
      assert(validateRow(corrupted, platform, engine.calculateScore).issues.some(issue => issue.endsWith('_source_payment')));
      const changedReference = {...row, computed: {...row.computed, points: row.computed.points + 1}};
      assert(validateRow(changedReference, platform, engine.calculateScore).issues.some(issue => issue.endsWith('_computed_regression')));
      if (row.eligible) assert.deepEqual(validateRow(row, platform, () => { throw new Error('simulated'); }).issues, ['web_exception']);
    }
  });
}
