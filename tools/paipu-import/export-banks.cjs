const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {parseArgs} = require('node:util');
const {createHash} = require('node:crypto');
const {TarReader} = require('./tar-reader.cjs');
const {readGame, collectDiscards} = require('./discard-bank.cjs');
const {loadWebEngine, webPayments} = require('./web-engine.cjs');

function quotas(total) {
  const portions = [0, .2, .5, .8, 1].map(p => Math.round(p * total));
  return portions.slice(1).map((end, i) => end - portions[i]);
}

function parseOptions(args) {
  const {values} = parseArgs({args, options: {
    input: {type: 'string'}, out: {type: 'string', default: 'tools/paipu-import/output/banks'},
    practice: {type: 'string', default: '500'}, discard: {type: 'string', default: '500'},
  }});
  const input = values.input;
  if (!input || !/^majsoul-[a-z0-9-]+-\d{4}\.tar$/.test(path.basename(input))) {
    throw new Error('Use --input <path>/majsoul-<name>-YYYY.tar (four-player Mahjong Soul MJAI only).');
  }
  for (const name of ['practice', 'discard']) {
    if (!/^\d+$/.test(values[name]) || Number(values[name]) > 5000) throw new Error(name + ' must be 0..5000');
  }
  if (!Number(values.practice) && !Number(values.discard)) throw new Error('Request at least one question.');
  return {input, out: values.out, practice: Number(values.practice), discard: Number(values.discard)};
}

// A temporary game contains the four players' private information. Export only
// the reconstructed HandInput after comparing web payments to the recorded deltas.
function practiceInput(item, calculateScore) {
  if (!item.quizEligible) return null;
  const {win, questionInput: input} = item;
  const result = calculateScore(input);
  const payments = webPayments({winner: win.actor, target: win.target, input}, result);
  if (!payments.every((amount, seat) => amount === win.source_deltas[seat])) {
    throw new Error('Inconsistent web payment; export aborted.');
  }
  return input;
}

function buildBanks({input, practice, discard}) {
  if (!zlib.zstdDecompressSync) throw new Error('Use Node.js 24 with Zstandard support.');
  const dataset = path.basename(input, '.tar');
  const practiceBank = [], discardBank = [];
  const difficulties = quotas(discard);
  const seenHands = new Set(), seenWins = new Set();
  const {calculateScore} = loadWebEngine();
  const reader = new TarReader(input);
  let games = 0, rejected = 0;
  try {
    while (practiceBank.length < practice || discardBank.length < discard) {
      const member = reader.next();
      if (!member) break;
      if (!member.name.startsWith(dataset + '/') || !member.name.endsWith('.mjai.json.zst')) {
        throw new Error('Expected only ' + dataset + '/<game>.mjai.json.zst entries.');
      }
      games++;
      let game;
      try {
        game = readGame(member, dataset);
      } catch (error) {
        if (!error.code || !Object.hasOwn(error, 'line')) throw error;
        rejected++;
        continue;
      }
      if (practiceBank.length < practice) {
        // Rotate the first candidate to sample different rounds. Keep a single win per game.
        for (let i = 0; i < game.wins.length; i++) {
          const item = game.wins[(games + i) % game.wins.length];
          const question = practiceInput(item, calculateScore);
          if (!question) continue;
          const key = JSON.stringify(question);
          if (seenWins.has(key)) continue;
          seenWins.add(key);
          practiceBank.push(question);
          break;
        }
      }
      if (discardBank.length < discard) {
        discardBank.push(...collectDiscards(game, difficulties, seenHands, games));
      }
    }
  } finally {
    reader.close();
  }
  if (practiceBank.length < practice || discardBank.length < discard) {
    throw new Error('Insufficient valid games. Practice ' + practiceBank.length + '/' + practice +
      ', discard ' + discardBank.length + '/' + discard + ', missing by shanten ' + difficulties.join(',') +
      '. Use a larger archive or reduce the requested counts.');
  }
  // Canonical order depends only on public fields, never on archive position or original IDs.
  const ordered = bank => bank.map(q => JSON.stringify(q)).sort().map(line => JSON.parse(line));
  return {
    practiceBank: ordered(practiceBank),
    // Stable across rebuilds, so a saved exercise cannot silently point to another hand.
    discardBank: ordered(discardBank).map(q => ({
      id: 'd' + createHash('sha256').update(JSON.stringify(q)).digest('hex').slice(0, 12), ...q,
    })),
    games, rejected,
  };
}

function main(args) {
  const options = parseOptions(args);
  const {out} = options;
  if (fs.existsSync(out)) throw new Error('Choose a new output directory with --out. No files were changed.');
  const {games, rejected, practiceBank, discardBank} = buildBanks(options);
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.mkdirSync(out);
  for (const [name, bank] of Object.entries({practiceBank, discardBank})) {
    if (bank.length) fs.writeFileSync(path.join(out, name + '.json'),
      '[\n' + bank.map(q => JSON.stringify(q)).join(',\n') + '\n]\n', {flag: 'wx'});
  }
  console.log({games, rejected, practice: practiceBank.length, discard: discardBank.length, out});
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = {parseOptions, buildBanks, quotas, practiceInput};
