const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const {DATABASE, MysqlClient} = require('./mysql-cli.cjs');
const {loadWebEngine, validateRow} = require('./web-engine.cjs');


function argument(name, fallback) {
  const position = process.argv.indexOf(name);
  return position < 0 ? fallback : process.argv[position + 1];
}

function writeAtomic(filename, value) {
  const temporary = filename + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), {flush: true});
  fs.renameSync(temporary, filename);
}

function recoverJournal(filename, bytes) {
  if (!fs.existsSync(filename)) {
    assert.equal(bytes, 0, 'Mismatch journal missing');
    fs.writeFileSync(filename, '');
  }
  assert(fs.statSync(filename).size >= bytes, 'Mismatch journal truncated outside validator');
  fs.truncateSync(filename, bytes);
}

async function readManifest(client, webFingerprint) {
  await client.query('SET SESSION TRANSACTION READ ONLY');
  const owner = await client.query("SELECT meta_value FROM corpus_meta WHERE meta_key='owner'");
  assert.equal(JSON.parse(owner[0]), 'paipu-import-v1');
  const datasets = (await client.query("SELECT JSON_OBJECT('id',id,'dataset',dataset_key,'hash',archive_sha256,'wins',accepted_wins,'questions',eligible_questions,'profile',rule_profile_id,'status',status) FROM datasets ORDER BY id")).map(JSON.parse);
  for (const dataset of datasets) assert.equal(dataset.status, 'complete', dataset.dataset + ' is not fully imported');
  const digest = crypto.createHash('sha256').update(webFingerprint);
  for (const file of ['validate-engine.cjs', 'web-engine.cjs', 'replay-core.cjs']) digest.update(fs.readFileSync(path.join(__dirname, file)));
  digest.update(JSON.stringify(datasets));
  return {fingerprint: digest.digest('hex'), webFingerprint, database: DATABASE, datasets};
}

async function runDataset(dataset, manifest, directory, calculateScore, limit) {
  const filename = path.join(directory, dataset.dataset + '.json');
  const journal = path.join(directory, dataset.dataset + '.mismatches.jsonl');
  let state = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {
    fingerprint: manifest.fingerprint, dataset: dataset.dataset, status: 'ready', cursor: dataset.id * 1000000000000 - 1,
    expected: dataset.wins, processed: 0, web: 0, nativeOnly: 0, passed: 0, failed: 0,
    issueCounts: {}, journalBytes: 0, startedAt: new Date().toISOString(), durationSeconds: 0,
  };
  assert.equal(state.fingerprint, manifest.fingerprint, 'Code or corpus changed; choose a new --run-name');
  recoverJournal(journal, state.journalBytes);
  if (state.status === 'complete') { console.log('ALREADY COMPLETE ' + dataset.dataset); return; }
  const client = new MysqlClient(DATABASE);
  const descriptor = fs.openSync(journal, 'a');
  const started = Date.now();
  const priorDuration = state.durationSeconds;
  let newlyProcessed = 0;
  let lastPrinted = state.processed;
  try {
    assert.equal((await readManifest(client, manifest.webFingerprint)).fingerprint, manifest.fingerprint);
    console.log('START ' + dataset.dataset + ' checkpoint=' + state.processed);
    while (newlyProcessed < limit) {
      const batchSize = Math.min(2000, limit - newlyProcessed);
      const rows = await client.query("SELECT JSON_OBJECT('winId',id,'gameId',game_id,'roundId',round_id,'sourceLine',source_line,'winner',winner,'target',target,'eligible',quiz_eligible,'input',CAST(IF(quiz_eligible=1,question_input,engine_input) AS JSON),'expected',expected_deltas,'computed',JSON_OBJECT('points',computed_points,'fu',computed_fu,'han',computed_han,'yakuman',computed_yakuman),'effectiveHonba',effective_honba,'sticks',allocated_riichi_sticks) FROM wins FORCE INDEX(PRIMARY) WHERE id>" + state.cursor + ' AND id<' + (dataset.id + 1) * 1000000000000 + ' ORDER BY id LIMIT ' + batchSize);
      if (!rows.length) {
        assert.equal(state.processed, dataset.wins, 'Win census differs: ' + dataset.dataset);
        assert.equal(state.web, dataset.questions, 'Quiz census differs: ' + dataset.dataset);
        state.status = 'complete';
        break;
      }
      let journalText = '';
      for (const line of rows) {
        const row = JSON.parse(line);
        const result = validateRow(row, dataset.profile === 1 ? 'majsoul' : 'tenhou', calculateScore);
        if (result.issues.length) {
          state.failed++;
          for (const issue of result.issues) state.issueCounts[issue] = (state.issueCounts[issue] || 0) + 1;
          journalText += JSON.stringify({dataset: dataset.dataset, ...row, ...result}) + '\n';
        } else state.passed++;
        if (row.eligible) state.web++;
        else state.nativeOnly++;
        state.processed++;
        newlyProcessed++;
        state.cursor = row.winId;
      }
      if (journalText) {
        fs.writeSync(descriptor, journalText);
        fs.fsyncSync(descriptor);
        state.journalBytes += Buffer.byteLength(journalText, 'utf8');
      }
      state.status = 'running';
      state.durationSeconds = priorDuration + Math.round((Date.now() - started) / 1000);
      state.updatedAt = new Date().toISOString();
      writeAtomic(filename, state);
      if (state.processed - lastPrinted >= 50000) {
        lastPrinted = state.processed;
        console.log('PROGRESS ' + dataset.dataset + ' ' + state.processed + '/' + dataset.wins + ' failed=' + state.failed + ' elapsed=' + state.durationSeconds + 's');
      }
    }
    if (state.status !== 'complete') state.status = 'paused';
    state.durationSeconds = priorDuration + Math.round((Date.now() - started) / 1000);
    state.updatedAt = new Date().toISOString();
    writeAtomic(filename, state);
    console.log(state.status.toUpperCase() + ' ' + dataset.dataset + ' checked=' + state.processed + ' web=' + state.web + ' nativeOnly=' + state.nativeOnly + ' failed=' + state.failed);
  } finally {
    fs.closeSync(descriptor);
    await client.close();
  }
}

async function main() {
  if (!process.env.MYSQL_PWD) throw new Error('Set MYSQL_PWD temporarily; credentials are never stored in reports or frontend code');
  const name = argument('--run-name', 'full-engine-validation-v1');
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(name)) throw new Error('Invalid run name');
  const jobs = Number(argument('--jobs', 3));
  const limit = Number(argument('--limit', Infinity));
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 3) throw new Error('jobs must be 1..3');
  if (!(limit === Infinity || Number.isSafeInteger(limit) && limit > 0)) throw new Error('limit must be a positive integer');
  const directory = path.join(__dirname, 'output', name);
  const engine = loadWebEngine();
  const client = new MysqlClient(DATABASE);
  let manifest;
  try { manifest = await readManifest(client, engine.fingerprint); }
  finally { await client.close(); }
  fs.mkdirSync(directory, {recursive: true});
  const manifestFile = path.join(directory, 'manifest.json');
  if (fs.existsSync(manifestFile)) assert.equal(JSON.parse(fs.readFileSync(manifestFile, 'utf8')).fingerprint, manifest.fingerprint, 'Code or data changed; use a new --run-name');
  else writeAtomic(manifestFile, manifest);
  const worker = argument('--worker', null);
  if (worker) {
    const dataset = manifest.datasets.find(item => item.dataset === worker);
    assert(dataset, 'Unknown dataset');
    await runDataset(dataset, manifest, directory, engine.calculateScore, limit);
    return;
  }
  const queue = manifest.datasets.slice();
  let failure = null;
  async function consumer() {
    while (queue.length && !failure) {
      const dataset = queue.shift();
      const args = [__filename, '--worker', dataset.dataset, '--run-name', name];
      if (Number.isFinite(limit)) args.push('--limit', String(limit));
      await new Promise(resolve => {
        const child = spawn(process.execPath, args, {stdio: 'inherit', windowsHide: true, env: process.env});
        child.on('error', error => { failure = error; resolve(); });
        child.on('exit', code => { if (code) failure = new Error('Worker failed: ' + dataset.dataset + ' exit=' + code); resolve(); });
      });
    }
  }
  await Promise.all(Array.from({length: jobs}, consumer));
  if (failure) throw failure;
  const datasets = manifest.datasets.map(dataset => JSON.parse(fs.readFileSync(path.join(directory, dataset.dataset + '.json'), 'utf8')));
  const totals = Object.fromEntries(['expected', 'processed', 'web', 'nativeOnly', 'passed', 'failed'].map(field => [field, datasets.reduce((sum, dataset) => sum + dataset[field], 0)]));
  const result = {database: DATABASE, fingerprint: manifest.fingerprint, complete: datasets.every(dataset => dataset.status === 'complete'),
    validationScope: 'All original payment vectors; webpage calculateScore for quiz-eligible rows; native engine plus platform settlement only for pao/multiple wins. Computed fu/han/yakuman regression is not independent ground truth.',
    totals, datasets, verifiedAt: new Date().toISOString()};
  writeAtomic(path.join(directory, 'report.json'), result);
  console.log(JSON.stringify({complete: result.complete, ...totals}, null, 2));
  if (totals.failed) process.exitCode = 1;
}

if (require.main === module) main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });

module.exports = {writeAtomic, recoverJournal};
