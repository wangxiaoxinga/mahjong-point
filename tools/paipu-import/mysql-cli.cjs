const {spawn} = require('node:child_process');
const readline = require('node:readline');

const DATABASE = process.env.MYSQL_DATABASE || 'mahjong_corpus_v1';
if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(DATABASE) ||
    /^(mysql|sys|information_schema|performance_schema)$/i.test(DATABASE)) throw new Error('Invalid MYSQL_DATABASE');

class MysqlClient {
  constructor(database = null) {
    const executable = process.env.MYSQL_CLIENT || 'mysql';
    const {MYSQL_HOST = '127.0.0.1', MYSQL_PORT = '3306', MYSQL_USER} = process.env;
    if (!MYSQL_USER) throw new Error('Set MYSQL_USER to your local importer account.');
    if (!/^\d{1,5}$/.test(MYSQL_PORT) || Number(MYSQL_PORT) < 1 || Number(MYSQL_PORT) > 65535) throw new Error('Invalid MYSQL_PORT');
    const args = ['--protocol=TCP', '--host=' + MYSQL_HOST, '--port=' + MYSQL_PORT, '--user=' + MYSQL_USER,
      '--batch', '--raw', '--skip-column-names', '--unbuffered', '--binary-mode', '--default-character-set=utf8mb4'];
    if (database) args.push('--database=' + database);
    this.pending = [];
    this.sequence = 0;
    this.buffer = [];
    this.stderr = '';
    this.child = spawn(executable, args, {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: process.env});
    readline.createInterface({input: this.child.stdout}).on('line', line => {
      const request = this.pending[0];
      if (request && line === request.marker) {
        this.pending.shift();
        const output = this.buffer;
        this.buffer = [];
        request.resolve(output);
      } else this.buffer.push(line);
    });
    this.child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk.toString()).slice(-12000); });
    this.child.on('error', error => this.fail(error));
    this.child.on('exit', code => {
      this.exited = true;
      if (code || this.pending.length) this.fail(new Error('MySQL client exited: ' + code + ' ' + this.stderr));
    });
    this.child.stdin.on('error', error => this.fail(error));
  }

  fail(error) {
    this.error = error;
    for (const request of this.pending.splice(0)) request.reject(error);
  }

  query(sql) {
    if (this.error) return Promise.reject(this.error);
    if (this.exited) return Promise.reject(new Error('MySQL client already exited'));
    const marker = '__PAIPU_ACK_' + process.pid + '_' + (++this.sequence) + '__';
    return new Promise((resolve, reject) => {
      this.pending.push({marker, resolve, reject});
      this.child.stdin.write(sql + ";\nSELECT '" + marker + "';\n", error => {
        if (error) this.fail(error);
      });
    });
  }

  async close() {
    if (!this.exited) this.child.stdin.end();
  }
}

function sqlText(value) {
  if (value === null || value === undefined) return 'NULL';
  return "CONVERT(X'" + Buffer.from(String(value), 'utf8').toString('hex') + "' USING utf8mb4)";
}

function sqlJson(value) {
  return value === null || value === undefined ? 'NULL' : 'CAST(' + sqlText(JSON.stringify(value)) + ' AS JSON)';
}

function sqlBinary(value) {
  return "X'" + value.toString('hex') + "'";
}

module.exports = {DATABASE, MysqlClient, sqlText, sqlJson, sqlBinary};
