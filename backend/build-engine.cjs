const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const output = path.join(__dirname, 'target/generated-resources/engine');
fs.mkdirSync(output, {recursive: true});
const result = esbuild.buildSync({entryPoints: [path.join(root, 'src/scoring.ts')], bundle: true, platform: 'browser', target: 'es2020', format: 'iife', globalName: 'MahjongScoring', write: false, legalComments: 'inline'});
const code = result.outputFiles[0].text + '\nglobalThis.scoreJson = text => JSON.stringify(MahjongScoring.calculateScore(JSON.parse(text)));\n';
fs.writeFileSync(path.join(output, 'scoring.js'), code);
const enginePackage = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/@kobalab/majiang-core/package.json'), 'utf8'));
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({engine: '@kobalab/majiang-core', version: enginePackage.version, sha256: crypto.createHash('sha256').update(code).digest('hex')}, null, 2));
fs.copyFileSync(path.join(root, 'node_modules/@kobalab/majiang-core/LICENSE'), path.join(output, 'MAJIANG-LICENSE.txt'));
console.log('Bundled actual src/scoring.ts into JAR resources; Node.js is not needed at runtime.');
