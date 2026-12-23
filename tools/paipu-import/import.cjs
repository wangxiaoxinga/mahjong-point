const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const Majiang = require('@kobalab/majiang-core');
const {DATABASE, MysqlClient, sqlText, sqlJson, sqlBinary} = require('./mysql-cli.cjs');
const {TarReader, hashArchive} = require('./tar-reader.cjs');
const {analyzeGame, PARSER_VERSION} = require('./analyze-game.cjs');

function inspectArchive(input, id) {
  const archive = path.resolve(input);
  const key = path.basename(archive, '.tar');
  if (!/^majsoul-[a-z0-9-]+-\d{4}\.tar$/.test(path.basename(archive)) || key.length > 96) {
    throw new Error('Use --input <path>/majsoul-<name>-YYYY.tar');
  }
  if (!Number.isInteger(id) || id < 1 || id > 255) throw new Error('Use --id 1..255');
  const reader = new TarReader(archive);
  let expected = 0;
  try {
    let member;
    while ((member = reader.next())) {
      if (!member.name.startsWith(key + '/') || !member.name.endsWith('.mjai.json.zst')) {
        throw new Error('Unexpected archive structure, expected ' + key + '/<game>.mjai.json.zst');
      }
      expected++;
    }
  } finally { reader.close(); }
  if (!expected || expected >= 1000000000) throw new Error('Empty archive or too many games');
  return {id, key, expected, archive, profile: 1};
}

async function initialize(dataset) {
  const {archive} = dataset;
  const stat = fs.statSync(archive);
  const hash = hashArchive(archive);
  const admin = new MysqlClient();
  try {
    const existing = await admin.query('SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME=' + sqlText(DATABASE));
    if (existing.length) {
      const marker = await admin.query("SELECT meta_value FROM `" + DATABASE + "`.corpus_meta WHERE meta_key='owner'");
      if (!marker.length || JSON.parse(marker[0]) !== 'paipu-import-v1') throw new Error('Refusing to use a database without this importer ownership marker');
    }
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await admin.query(schema.replaceAll('mahjong_corpus_v1', '`' + DATABASE + '`'));
    await admin.query("INSERT INTO corpus_meta(meta_key,meta_value) VALUES ('owner'," + sqlJson('paipu-import-v1') + ") ON DUPLICATE KEY UPDATE meta_key=meta_key");
    await admin.query("INSERT INTO corpus_meta(meta_key,meta_value) VALUES ('contract'," + sqlJson({schemaVersion: 1, parserVersion: PARSER_VERSION,
      engineVersion: '1.4.1', discardedGamePolicy: 'any malformed, incomplete, unbalanced or payment-mismatching game is excluded entirely',
      validationScope: 'original four-player payment vectors and source score timeline',
      originalFuHanYaku: 'not available in the source; nullable and never inferred as ground truth',
      quizContract: 'question_input matches src/types.ts HandInput; hidden answers and raw other-player information are separate'}) + ") ON DUPLICATE KEY UPDATE meta_key=meta_key");
    const rule = Majiang.rule({'ダブル役満あり': true, '役満パオあり': true});
    const policy = {priorityHonba: true, priorityRiichiPot: true, liability: 'core engine liability for marked yakuman',
      quizExcluded: ['pao', 'simultaneous_wins'], sourcePlatform: 'majsoul'};
    await admin.query('INSERT INTO rule_profiles(id,profile_key,engine_version,parser_version,engine_rule,settlement_policy) VALUES (' +
      [1, sqlText('majsoul_four_player_ranked_v1'), sqlText('1.4.1'), sqlText(PARSER_VERSION), sqlJson(rule), sqlJson(policy)].join(',') + ') ON DUPLICATE KEY UPDATE id=id');
    const existingDataset = await admin.query("SELECT JSON_OBJECT('id', id, 'name', dataset_key, 'hash', archive_sha256, 'bytes', archive_bytes, 'expected', expected_games) FROM datasets WHERE id=" +
      dataset.id + ' OR dataset_key=' + sqlText(dataset.key));
    if (existingDataset.length) {
      const old = JSON.parse(existingDataset[0]);
      if (existingDataset.length !== 1 || old.id !== dataset.id || old.name !== dataset.key || old.hash !== hash ||
          Number(old.bytes) !== stat.size || old.expected !== dataset.expected) {
        throw new Error('Dataset key, ID, or archive changed. Use an unused ID and unique archive name.');
      }
    } else {
      await admin.query('INSERT INTO datasets(id,dataset_key,rule_profile_id,archive_path,archive_sha256,archive_bytes,expected_games,rejection_counts,status) VALUES (' +
        [dataset.id, sqlText(dataset.key), dataset.profile, sqlText(path.basename(archive)), sqlText(hash), stat.size, dataset.expected, sqlJson({}), sqlText('ready')].join(',') + ')');
    }
  } finally { await admin.close(); }
}

function row(values) { return '(' + values.join(',') + ')'; }
function insert(table, columns, values) { return values.length ? 'INSERT INTO ' + table + '(' + columns + ') VALUES ' + values.join(',') + ';\n' : ''; }

function serializeGame(dataset, ordinal, member, analyzed) {
  const gameId = dataset.id * 1000000000 + ordinal;
  if (analyzed.rounds.length >= 1000 || analyzed.wins.length >= 1000) throw new Error('Round or win count exceeds ID allocation');
  const games = row([gameId, dataset.id, sqlText(path.posix.basename(member.name)), sqlText(analyzed.sha256), member.headerOffset,
    sqlJson(analyzed.layers), sqlBinary(member.payload), sqlJson(analyzed.header), analyzed.eventCount, analyzed.rounds.length, analyzed.wins.length]);
  const rounds = analyzed.rounds.map(round => row([gameId * 1000 + round.sequence, gameId, round.sequence, round.startLine, round.endLine,
    sqlJson(round.initial), sqlJson(round.finalScores), round.finalPot, sqlText(round.endType), round.wins]));
  const wins = analyzed.wins.map((item, index) => {
    const win = item.win;
    return row([gameId * 1000 + index + 1, gameId, gameId * 1000 + win.round_sequence, dataset.profile, win.line, win.actor, win.target,
      sqlText(win.actor === win.target ? 'tsumo' : 'ron'), win.honba, win.priority ? win.honba : 0, win.riichi_sticks,
      sqlText(win.winning_tile), sqlJson(win.source_hora), sqlJson(win.source_deltas), 'NULL', 'NULL', 'NULL',
      sqlJson(item.engineInput), sqlJson(item.corePlatform), sqlJson({deltas: item.platform.deltas, adapter: item.platform.settlement_adapter || null}),
      item.platform.fu ?? 'NULL', item.platform.han ?? 'NULL', item.platform.yakuman, item.platform.points, sqlJson(item.platform.yaku),
      sqlJson(item.questionInput), sqlJson(item.tags), item.quizEligible ? 1 : 0, sqlText('payment_vector_and_source_timeline')]);
  });
  return {games, rounds, wins, size: games.length + rounds.reduce((sum, value) => sum + value.length, 0) + wins.reduce((sum, value) => sum + value.length, 0)};
}

async function runDataset(dataset, limit = Infinity) {
  const client = new MysqlClient(DATABASE);
  let reader;
  try {
    await client.query("SET SESSION time_zone='+00:00'; SET NAMES utf8mb4");
    const checkpoint = await client.query("SELECT JSON_OBJECT('offset',checkpoint_offset,'processed',processed_games,'accepted',accepted_games,'rejected',rejected_games,'rounds',accepted_rounds,'wins',accepted_wins,'questions',eligible_questions,'reasons',rejection_counts,'status',status) FROM datasets WHERE id=" + dataset.id);
    if (!checkpoint.length) throw new Error('Dataset has not been initialized');
    const state = JSON.parse(checkpoint[0]);
    if (state.status === 'complete') { console.log('ALREADY COMPLETE ' + dataset.key); return; }
    state.reasons = typeof state.reasons === 'string' ? JSON.parse(state.reasons) : state.reasons;
    reader = new TarReader(dataset.archive, Number(state.offset));
    let batch = {games: [], rounds: [], wins: [], rejections: [], size: 0};
    let newlyProcessed = 0;
    let lastPrinted = 0;
    const started = Date.now();
    await client.query("UPDATE datasets SET status='running' WHERE id=" + dataset.id);
    console.log('START ' + dataset.key + ' checkpoint=' + state.processed);
    async function flush(status = 'running') {
      let sql = 'START TRANSACTION;\n';
      sql += insert('games', 'id,dataset_id,source_file,source_sha256,archive_header_offset,compression_layers,original_compressed,initial_header,event_count,round_count,win_count', batch.games);
      sql += insert('rounds', 'id,game_id,round_sequence,start_line,end_line,initial_event,final_scores,remaining_riichi_sticks,end_type,win_count', batch.rounds);
      sql += insert('wins', 'id,game_id,round_id,rule_profile_id,source_line,winner,target,win_type,actual_honba,effective_honba,allocated_riichi_sticks,winning_tile,source_hora,expected_deltas,source_fu,source_han,source_yaku,engine_input,engine_core_result,platform_settlement,computed_fu,computed_han,computed_yakuman,computed_points,computed_yaku,question_input,question_tags,quiz_eligible,validation_scope', batch.wins);
      sql += insert('rejection_summary', 'dataset_id,source_ordinal,source_file,reason_code,source_line,detail', batch.rejections);
      sql += 'UPDATE datasets SET checkpoint_offset=' + state.offset + ',processed_games=' + state.processed + ',accepted_games=' + state.accepted +
        ',rejected_games=' + state.rejected + ',accepted_rounds=' + state.rounds + ',accepted_wins=' + state.wins + ',eligible_questions=' + state.questions +
        ',rejection_counts=' + sqlJson(state.reasons) + ',status=' + sqlText(status) + ' WHERE id=' + dataset.id + '; COMMIT';
      await client.query(sql);
      batch = {games: [], rounds: [], wins: [], rejections: [], size: 0};
      if (state.processed - lastPrinted >= 1000 || status !== 'running') {
        lastPrinted = state.processed;
        console.log('PROGRESS ' + dataset.key + ' ' + state.processed + '/' + dataset.expected + ' accepted=' + state.accepted + ' rejected=' + state.rejected +
          ' wins=' + state.wins + ' questions=' + state.questions + ' elapsed=' + Math.round((Date.now() - started) / 1000) + 's reasons=' + JSON.stringify(state.reasons));
      }
    }
    while (newlyProcessed < limit) {
      const member = reader.next();
      if (!member) {
        if (state.processed !== dataset.expected) throw new Error('Archive member census differs: ' + state.processed + ' vs ' + dataset.expected);
        await flush('complete');
        console.log('COMPLETE ' + dataset.key);
        return;
      }
      if (!member.name.startsWith(dataset.key + '/') || !member.name.endsWith('.mjai.json.zst')) throw new Error('Unexpected archive member: ' + member.name);
      const ordinal = state.processed + 1;
      let analyzed;
      let rejection;
      try {
        analyzed = analyzeGame(member.payload, dataset.key, path.posix.basename(member.name));
      } catch (error) {
        rejection = {code: error.code || 'DECODE_OR_ANALYSIS_ERROR', line: error.line || null, message: error.message};
      }
      if (!rejection) {
        const serialized = serializeGame(dataset, ordinal, member, analyzed);
        if (batch.size + serialized.size > 6000000 && (batch.games.length || batch.rejections.length)) await flush();
        batch.games.push(serialized.games);
        batch.rounds.push(...serialized.rounds);
        batch.wins.push(...serialized.wins);
        batch.size += serialized.size;
        state.accepted++;
        state.rounds += analyzed.rounds.length;
        state.wins += analyzed.wins.length;
        state.questions += analyzed.wins.filter(item => item.quizEligible).length;
      } else {
        state.rejected++;
        state.reasons[rejection.code] = (state.reasons[rejection.code] || 0) + 1;
        batch.rejections.push(row([dataset.id, ordinal, sqlText(path.posix.basename(member.name)), sqlText(rejection.code), rejection.line ?? 'NULL', sqlText(rejection.message.slice(0, 1800))]));
      }
      state.processed++;
      state.offset = member.nextOffset;
      newlyProcessed++;
      if (batch.games.length + batch.rejections.length >= 100 || batch.size >= 5000000) await flush();
    }
    await flush('ready');
  } finally {
    reader?.close();
    await client.close();
  }
}

async function main() {
  const {values} = parseArgs({options: {
    input: {type: 'string'}, id: {type: 'string', default: '1'}, limit: {type: 'string'},
    init: {type: 'boolean'}, check: {type: 'boolean'},
  }});
  if (!values.input) throw new Error('Provide --input <path>/majsoul-<name>-YYYY.tar');
  if (!require('node:zlib').zstdDecompressSync) throw new Error('Use Node.js 24 with Zstandard support.');
  const limit = values.limit === undefined ? Infinity : Number(values.limit);
  if (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) throw new Error('Invalid --limit');
  const dataset = inspectArchive(values.input, Number(values.id));
  console.log('Archive ' + dataset.key + ': ' + dataset.expected + ' games');
  if (values.check) return;
  if (!process.env.MYSQL_PWD) throw new Error('Set MYSQL_PWD for this process; credentials are not stored in project files');
  await initialize(dataset);
  if (!values.init) await runDataset(dataset, limit);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {DATABASE, inspectArchive, serializeGame};
