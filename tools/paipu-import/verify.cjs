const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const Majiang = require('@kobalab/majiang-core');
const {DATABASE, MysqlClient, sqlText} = require('./mysql-cli.cjs');
const {analyzeGame} = require('./analyze-game.cjs');

async function main() {
  const client = new MysqlClient(DATABASE);
  try {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const datasets = (await client.query("SELECT JSON_OBJECT('id',id,'dataset',dataset_key,'expected',expected_games,'processed',processed_games,'accepted',accepted_games,'rejected',rejected_games,'rounds',accepted_rounds,'wins',accepted_wins,'questions',eligible_questions,'status',status,'reasons',rejection_counts) FROM datasets ORDER BY id")).map(line => JSON.parse(line));
    for (const dataset of datasets) {
      assert.equal(dataset.processed, dataset.accepted + dataset.rejected);
      if (!process.argv.includes('--allow-partial')) {
        assert.equal(dataset.status, 'complete', dataset.dataset + ' has not completed');
        assert.equal(dataset.processed, dataset.expected);
      }
      const counts = JSON.parse((await client.query("SELECT JSON_OBJECT('games',(SELECT COUNT(*) FROM games WHERE dataset_id=" + dataset.id + "),'rejections',(SELECT COUNT(*) FROM rejection_summary WHERE dataset_id=" + dataset.id + '))'))[0]);
      assert.equal(counts.games, dataset.accepted);
      assert.equal(counts.rejections, dataset.rejected);
      assert.equal(Object.values(dataset.reasons).reduce((sum, count) => sum + count, 0), dataset.rejected);
    }
    const totals = JSON.parse((await client.query("SELECT JSON_OBJECT('games',(SELECT COUNT(*) FROM games),'rounds',(SELECT COUNT(*) FROM rounds),'wins',(SELECT COUNT(*) FROM wins),'questions',(SELECT COUNT(*) FROM wins WHERE quiz_eligible=1),'invented_source_answers',(SELECT COUNT(*) FROM wins WHERE source_fu IS NOT NULL OR source_han IS NOT NULL OR source_yaku IS NOT NULL))"))[0]);
    for (const [field, column] of [['games', 'accepted'], ['rounds', 'rounds'], ['wins', 'wins'], ['questions', 'questions']]) assert.equal(totals[field], datasets.reduce((sum, item) => sum + item[column], 0));
    assert.equal(totals.invented_source_answers, 0);
    const bundled = esbuild.buildSync({entryPoints: [path.resolve(__dirname, '../../src/scoring.ts')], bundle: true, platform: 'node', format: 'cjs', write: false});
    const scoringModule = new Module(path.join(__dirname, 'verified-scoring.cjs'), module);
    scoringModule.filename = path.join(__dirname, 'verified-scoring.cjs');
    scoringModule.paths = module.paths;
    scoringModule._compile(bundled.outputFiles[0].text, scoringModule.filename);
    const sample = [];
    const originals = [];
    const engineSamples = [];
    for (const dataset of datasets) {
      const range = 'id>=' + dataset.id * 1000000000000 + ' AND id<' + (dataset.id + 1) * 1000000000000;
      const fields = "SELECT JSON_OBJECT('id',id,'input',question_input,'points',computed_points,'fu',computed_fu,'han',computed_han,'winner',winner,'deltas',expected_deltas) FROM wins WHERE quiz_eligible=1 AND ";
      sample.push(...await client.query(fields + range + ' AND MOD(id,97)=0 ORDER BY id LIMIT 200'));
      sample.push(...await client.query(fields + range + ' AND computed_yakuman>0 ORDER BY id LIMIT 50'));
      originals.push(...await client.query("SELECT JSON_OBJECT('file',source_file,'dataset'," + sqlText(dataset.dataset) + ",'sha256',source_sha256,'raw',HEX(original_compressed),'wins',win_count) FROM games FORCE INDEX(PRIMARY) WHERE id>=" + dataset.id * 1000000000 + ' AND id<' + (dataset.id + 1) * 1000000000 + ' AND MOD(id,997)=0 ORDER BY id LIMIT 2'));
      engineSamples.push(...await client.query("SELECT JSON_OBJECT('id',id,'winner',winner,'input',engine_input,'result',engine_core_result) FROM wins WHERE " + range + ' AND MOD(id,193)=0 ORDER BY id LIMIT 100'));
    }
    for (const line of sample) {
      const stored = JSON.parse(line);
      const result = scoringModule.exports.calculateScore(stored.input);
      assert.equal(result.totalScore, stored.points, 'Question basic score differs: ' + stored.id);
      assert.equal(result.totalIncome, stored.deltas[stored.winner], 'Question income differs: ' + stored.id);
      assert.equal(result.fu, stored.fu ?? 0, 'Question fu differs: ' + stored.id);
      assert.equal(result.han, stored.han ?? 0, 'Question han differs: ' + stored.id);
    }
    for (const line of engineSamples) {
      const stored = JSON.parse(line);
      const result = Majiang.Util.hule(Majiang.Shoupai.fromString(stored.input.shoupai), stored.input.rongpai, stored.input.param);
      assert.equal(result.defen, stored.result.points, 'Stored engine input differs: ' + stored.id);
      assert.equal(result.fu ?? null, stored.result.fu);
      assert.equal(result.fanshu ?? null, stored.result.han);
      assert.deepEqual(result.hupai, stored.result.yaku);
      const dealer = (stored.winner - stored.input.param.menfeng + 4) % 4;
      assert.deepEqual(Array.from({length: 4}, (_, seat) => result.fenpei[(seat - dealer + 4) % 4]), stored.result.deltas);
    }
    for (const line of originals) {
      const stored = JSON.parse(line);
      const recovered = analyzeGame(Buffer.from(stored.raw, 'hex'), stored.dataset, stored.file);
      assert.equal(recovered.sha256, stored.sha256);
      assert.equal(recovered.wins.length, stored.wins);
    }
    await client.query('COMMIT');
    const result = {datasets, totals, verifiedQuestionSamples: sample.length, verifiedEngineSamples: engineSamples.length, verifiedOriginalSamples: originals.length, verifiedAt: new Date().toISOString()};
    fs.mkdirSync(path.join(__dirname, 'output'), {recursive: true});
    fs.writeFileSync(path.join(__dirname, 'output/verification.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await client.close(); }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
