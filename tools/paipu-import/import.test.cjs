const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {TarReader} = require('./tar-reader.cjs');
const {analyzeGame, uiMeld, checkScoreTimeline} = require('./analyze-game.cjs');
const {selfTest} = require('./replay-core.cjs');
const {sqlText} = require('./mysql-cli.cjs');
const {annotatedSchema} = require('./apply-comments.cjs');
const databaseComments = require('./comments.cjs');

test('schema includes every table and column comment and annotation is idempotent', () => {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(annotatedSchema(schema), schema);
  for (const specification of Object.values(databaseComments)) {
    assert(schema.includes("COMMENT='" + specification.comment.replaceAll("'", "''") + "'"));
    for (const comment of Object.values(specification.columns)) assert(schema.includes("COMMENT '" + comment.replaceAll("'", "''") + "'"));
  }
});

test('all database comments fit MySQL UTF-8 metadata limits', () => {
  for (const specification of Object.values(databaseComments)) {
    assert(Buffer.byteLength(specification.comment, 'utf8') <= 2048);
    for (const comment of Object.values(specification.columns)) assert(Buffer.byteLength(comment, 'utf8') <= 1024);
  }
});

test('honors, exact red tiles, all special double yakuman and liability settlement', () => {
  selfTest();
  assert.deepEqual(uiMeld('p55+05').tiles.map(tile => tile.red), [false, false, true, false]);
  assert.equal(uiMeld('p55+05').type, 'kan');
});

test('SQL text values use hex encoding rather than interpolated quotes', () => {
  const malicious = "'; DROP DATABASE example; --";
  const encoded = sqlText(malicious);
  assert(!encoded.includes('DROP DATABASE'));
  assert(encoded.includes(Buffer.from(malicious).toString('hex')));
  assert.equal(sqlText(null), 'NULL');
});

test('missing accepted riichi is detected from the next round score timeline', () => {
  const initial = {type: 'start_kyoku', scores: [25000, 25000, 25000, 25000], kyotaku: 0, tehais: [[], [], [], []], dora_marker: '1m'};
  const events = [initial, {type: 'reach_accepted', actor: 0}, {type: 'ryukyoku', deltas: [0, 0, 0, 0]}, {type: 'end_kyoku'},
    {...initial, scores: [24000, 24000, 25000, 25000], kyotaku: 2}];
  assert.throws(() => checkScoreTimeline(events, []), error => error.code === 'SCORE_TRANSITION' && error.line === 5);
});

function tarMember(name, payload) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(payload.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(32, 148, 156);
  header[156] = 48;
  header.write('ustar\0', 257, 6, 'ascii');
  const checksum = header.reduce((sum, value) => sum + value, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return Buffer.concat([header, payload, Buffer.alloc((512 - payload.length % 512) % 512)]);
}

test('TAR payload remains stable and checkpoint resumes at the next member', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paipu-import-test-'));
  const filename = path.join(directory, 'two.tar');
  try {
    fs.writeFileSync(filename, Buffer.concat([tarMember('first', Buffer.from('first payload')), tarMember('second', Buffer.from('second payload')), Buffer.alloc(1024)]));
    const reader = new TarReader(filename);
    const first = reader.next();
    const checkpoint = first.nextOffset;
    const second = reader.next();
    assert.equal(first.payload.toString(), 'first payload');
    assert.equal(second.payload.toString(), 'second payload');
    assert.equal(reader.next(), null);
    reader.close();
    const resumed = new TarReader(filename, checkpoint);
    assert.equal(resumed.next().name, 'second');
    resumed.close();
  } finally {
    fs.rmSync(directory, {recursive: true, force: true});
  }
});

const {testGame} = require('./test-game.cjs');
const {parseOptions, buildBanks, quotas} = require('./export-banks.cjs');

test('synthetic game reconstructs pinfu and rejects nonconserving payments', () => {
  const analyzed = analyzeGame(testGame(), 'majsoul-demo-2026', 'synthetic');
  assert.equal(analyzed.rawWins, 1);
  const [item] = analyzed.wins;
  assert(item.quizEligible && item.exact);
  assert.equal(item.questionInput.hand.length, 13);
  assert.deepEqual([item.platform.fu, item.platform.han, item.platform.points], [30, 1, 1000]);
  assert.throws(() => analyzeGame(testGame([-1000, 2000, 0, 0]), 'majsoul-demo-2026', 'synthetic'),
    error => error.code === 'SOURCE_SCORE_NONCONSERVATION');
});

test('export accepts only Mahjong Soul sources and bounded nonempty requests', () => {
  const input = ['--input', 'majsoul-local-2026.tar'];
  assert.throws(() => parseOptions(['--input', 'tenhou-example-2020.tar']), /Mahjong Soul/);
  assert.throws(() => parseOptions([...input, '--practice', '5001']), /5000/);
  assert.throws(() => parseOptions([...input, '--practice', '0', '--discard', '0']), /at least/);
  assert.deepEqual(quotas(500), [100, 150, 150, 100]);
  assert.equal(quotas(9).reduce((a,b) => a + b), 9);
});

const zlib = require('node:zlib');
test('a one-game export removes private fields and fails explicitly on insufficient data',
  {skip: !zlib.zstdCompressSync}, () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-test-'));
    const name = 'majsoul-local-2026';
    try {
      const input = path.join(directory, name + '.tar');
      const member = tarMember(name + '/private-id.mjai.json.zst', zlib.zstdCompressSync(testGame()));
      fs.writeFileSync(input, Buffer.concat([member, Buffer.alloc(1024)]));
      const options = {input, practice: 1, discard: 0};
      const result = buildBanks(options);
      assert.equal(result.practiceBank.length, 1);
      assert(!/names|private-id|2026|tehais|scores|player|source|deltas/.test(JSON.stringify(result)));
      assert.throws(() => buildBanks({...options, practice: 2}), /Insufficient/);
    } finally { fs.rmSync(directory, {recursive: true, force: true}); }
  });
