const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const comments = require('./comments.cjs');
const {DATABASE, MysqlClient, sqlJson} = require('./mysql-cli.cjs');

const literal = value => "'" + value.replaceAll("'", "''") + "'";
const withoutComment = definition => definition.replace(/ COMMENT '(?:\\.|''|[^'])*'/g, '');

function annotatedSchema(source) {
  let table = null;
  const seen = new Set();
  return source.split('\n').map(line => {
    const start = line.match(/^CREATE TABLE IF NOT EXISTS (\w+) \(/);
    if (start) table = start[1];
    if (!table) return line;
    const column = line.match(/^    (\w+) (.+?)(,?)\r?$/);
    if (column && comments[table]?.columns[column[1]]) {
      seen.add(table + '.' + column[1]);
      return '    ' + column[1] + ' ' + withoutComment(column[2]) + ' COMMENT ' + literal(comments[table].columns[column[1]]) + column[3];
    }
    if (/^\) ENGINE=InnoDB/.test(line)) {
      const result = ') ENGINE=InnoDB COMMENT=' + literal(comments[table].comment) + ';';
      for (const name of Object.keys(comments[table].columns)) assert(seen.has(table + '.' + name), 'Missing schema column: ' + table + '.' + name);
      table = null;
      return result;
    }
    return line;
  }).join('\n');
}

async function main() {
  if (process.argv.includes('--schema-patch')) {
    const filename = path.join(__dirname, 'schema.sql');
    const original = fs.readFileSync(filename, 'utf8').replaceAll('\r\n', '\n');
    const updated = annotatedSchema(original);
    console.log('*** Begin Patch\n*** Update File: ' + filename.replaceAll('\\', '/') + '\n@@\n' +
      original.trimEnd().split('\n').map(line => '-' + line).join('\n') + '\n' +
      updated.trimEnd().split('\n').map(line => '+' + line).join('\n') + '\n*** End Patch');
    return;
  }
  if (!process.env.MYSQL_PWD) throw new Error('Set MYSQL_PWD temporarily; credentials are not stored in project files');
  const client = new MysqlClient(DATABASE);
  try {
    await client.query("SET SESSION lock_wait_timeout=15; SET NAMES utf8mb4");
    const owner = await client.query("SELECT meta_value FROM corpus_meta WHERE meta_key='owner'");
    assert.equal(JSON.parse(owner[0]), 'paipu-import-v1');
    const statements = [];
    let columnCount = 0;
    for (const [table, specification] of Object.entries(comments)) {
      assert(Buffer.byteLength(specification.comment, 'utf8') <= 2048);
      const definition = (await client.query('SHOW CREATE TABLE `' + table + '`')).join('\n');
      const columns = new Map([...definition.matchAll(/^\s+`(\w+)` (.+?)(?:,)?$/gm)].map(match => [match[1], match[2].replace(/,$/, '')]));
      assert.equal(columns.size, Object.keys(specification.columns).length, 'Unexpected column count: ' + table);
      const modifications = [];
      for (const [column, comment] of Object.entries(specification.columns)) {
        assert(columns.has(column), 'Unknown column: ' + table + '.' + column);
        assert(Buffer.byteLength(comment, 'utf8') <= 1024, 'Column comment too long: ' + table + '.' + column);
        modifications.push('MODIFY COLUMN `' + column + '` ' + withoutComment(columns.get(column)) + ' COMMENT ' + literal(comment));
        columnCount++;
      }
      modifications.push('COMMENT=' + literal(specification.comment));
      statements.push({table, sql: 'ALTER TABLE `' + table + '` ' + modifications.join(',\n') + ', ALGORITHM=INPLACE, LOCK=NONE'});
    }
    for (const statement of statements) {
      await client.query(statement.sql);
      console.log('COMMENTED ' + statement.table);
    }
    await client.query("INSERT INTO corpus_meta(meta_key,meta_value) VALUES ('database_description'," + sqlJson({
      description: '四人日麻牌谱验证、原文存档及算点练习资料库',
      database: DATABASE, originalContent: '仅保存通过验证对局的原始压缩成员；异常整场舍弃，只留最小审计元数据',
      independentReference: '原始四家支付向量及分数供托时间线；源文件没有独立符番役答案',
      seatConvention: '原始座位为 0..3；engine_input.param.menfeng 为相对庄家的自风 0..3；引擎原生 fenpei 需转换座标',
      tileConvention: '引擎 m/p/s=万筒索，0=赤五，z1..z7=东南西北白发中；原 MJAI 的 P/F/C=白发中',
      safety: '数据库管理员密码不得进入前端；原始全谱和计算答案不可直接下发给练习用户',
      documentation: 'tools/paipu-import/README.md；comments.cjs 为表和字段注释的唯一维护源',
    }) + ') ON DUPLICATE KEY UPDATE meta_value=VALUES(meta_value)');
    const tables = (await client.query("SELECT JSON_OBJECT('table',TABLE_NAME,'comment',TABLE_COMMENT) FROM information_schema.TABLES WHERE TABLE_SCHEMA='" + DATABASE + "' ORDER BY TABLE_NAME")).map(JSON.parse);
    const columns = (await client.query("SELECT JSON_OBJECT('table',TABLE_NAME,'column',COLUMN_NAME,'comment',COLUMN_COMMENT) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='" + DATABASE + "' ORDER BY TABLE_NAME,ORDINAL_POSITION")).map(JSON.parse);
    for (const item of tables) assert.equal(item.comment, comments[item.table].comment);
    for (const item of columns) assert.equal(item.comment, comments[item.table].columns[item.column]);
    assert.equal(columns.length, columnCount);
    const result = {database: DATABASE, tables: tables.length, columns: columns.length, emptyComments: columns.filter(item => !item.comment).length, verifiedAt: new Date().toISOString()};
    fs.mkdirSync(path.join(__dirname, 'output'), {recursive: true});
    fs.writeFileSync(path.join(__dirname, 'output/comments-verification.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await client.close(); }
}

if (require.main === module) main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });

module.exports = {annotatedSchema};
