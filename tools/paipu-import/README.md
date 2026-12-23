# 用自己的雀魂牌谱制作题库

仓库自带两份题库，直接运行前端无需执行以下步骤。重新选题只需要 Node.js 24 和有权使用的四人雀魂 MJAI 归档。只有自建远程算点服务才需要 MySQL。

命令均在项目根目录执行。首次使用先运行 `npm ci`。工具在本机读取数据，不连接游戏账号，不从平台抓取牌谱。

## 1. 准备归档

已有 MJAI 数据可直接从这一步开始。工具不能直接解析网页链接或游戏客户端的原生牌谱。使用自己有权处理的来源，在本地转换为下方结构。

- 一个归档对应一个未压缩的 TAR，命名为 `majsoul-名称-年份.tar`。名称使用小写英文字母、数字或短横线，年份为四位数字。
- TAR 顶层目录与文件主名相同。每个文件包含一场完整的四人对局。每行一条 UTF-8 JSON 事件，按发生顺序排列，再使用 Zstandard 压缩。
- 对局从 `start_game` 到 `end_game`。每局提供起始四家手牌、分数、宝牌指示牌、摸打和鸣牌事件、和牌或流局结算及 `end_kyoku`。结算需要原始四家支付变化。可参考[合成测试对局](test-game.cjs)。

```text
tools/mjai_data/majsoul-local-2026.tar
└── majsoul-local-2026/
    ├── game-001.mjai.json.zst
    └── game-002.mjai.json.zst
```

若只有已转换好的压缩成员，先把它们放进同名目录，再创建归档。第二条命令检查目录、成员名、TAR 校验和及场数，不连接数据库。

```sh
tar -cf tools/mjai_data/majsoul-local-2026.tar -C tools/mjai_data majsoul-local-2026
node tools/paipu-import/import.cjs --input tools/mjai_data/majsoul-local-2026.tar --check
```

## 2. 导出离线题库

```sh
npm run data:export -- --input tools/mjai_data/majsoul-local-2026.tar --practice 100 --discard 100 --out tools/paipu-import/output/demo
```

| 参数 | 含义 |
| --- | --- |
| `--practice` | 算点题数，默认 500，每场最多取一题 |
| `--discard` | 何切题数，默认 500，按 0、1、2、3 及以上向听尽量分配为 20%、30%、30%、20% |
| `--out` | 新建输出目录，默认 `tools/paipu-import/output/banks`。已存在时停止，不覆盖文件 |

每种题可指定 0 至 5000 道。设为 0 可跳过其中一种。归档较小时先尝试 `--practice 1 --discard 0`。题目或某一向听档不足时，工具报告缺口并停止，可降低数量或使用更多完整对局。

导出完成后，检查以下文件的字段和使用授权，再按需替换 `src/` 下对应的文件，先保留旧版本以便回退。

| 文件 | 保留的内容 |
| --- | --- |
| `practiceBank.json` | [HandInput](../../src/types.ts) 数组，包括和牌前手牌、副露、和牌、宝牌指示牌、风位、本场、供托、和牌条件和规则 |
| `discardBank.json` | [何切字段说明](../../backend/deploy/discard-bank.md)。题号根据公开题面生成，舍牌按每家重新排序，保留原谱切牌供比较 |

两份题库只包含解题需要的局面，不附带玩家昵称、账号、原始对局编号、时间戳、其他玩家暗手或完整事件。输出仍可被前端使用者读取。发布前需自行确认授权范围，不要将原始归档、私有题库和验证日志提交到仓库。

```sh
npm test
npm run test:tools
npm run build
```

打开 `dist/index.html` 验证算点与何切。远程何切可把导出的文件直接交给 [DISCARD_BANK_PATH](../../backend/deploy/discard-bank.md)，无需数据库。

## 3. 可选的 MySQL 算点练习

**这个流程会把原始压缩对局和四家开局手牌存到自建数据库。** 请为导入使用独立数据库、专用账号和本地受保护的存储。不要把数据库备份或导入报告放入静态网站。只需要离线题库时请停在上一步。

安装 MySQL 8.0 和对应的 `mysql` 命令行客户端。使用进程环境或本机凭据管理工具提供连接信息。不要在命令行参数、Git 文件或截图中写入密码。

| 环境变量 | 用途 |
| --- | --- |
| `MYSQL_USER`、`MYSQL_PWD` | 导入账号和仅供本次进程使用的密码。账号需能在目标库建库、建表、查询、插入与更新 |
| `MYSQL_HOST`、`MYSQL_PORT` | 默认 `127.0.0.1` 和 `3306` |
| `MYSQL_DATABASE` | 默认 `mahjong_corpus_v1`。可填独立库名，英文字母开头，只含英文字母、数字、下划线 |
| `MYSQL_CLIENT` | 默认从 PATH 调用 `mysql`，也可填写客户端程序的绝对路径 |

首次导入选择尚未创建的数据库。导入器按[建表脚本](schema.sql)创建结构，并记录库的归属。已有库缺少导入器的归属标识时会停止。新数据集使用独立的 `--id`（1 至 255，默认 1）和不同文件主名。

```sh
node tools/paipu-import/import.cjs --input tools/mjai_data/majsoul-local-2026.tar --id 1
node tools/paipu-import/verify.cjs
node tools/paipu-import/validate-engine.cjs --jobs 1
```

- 加 `--init` 只初始化元数据。加 `--limit 100` 可试导入，分批暂停的库暂不能出题。去掉限制重新执行原命令即可按事务断点续传。请勿并发导入同一数据集。
- 导入器核对标识、归档哈希及场数。已完成的数据集会跳过。替换过的归档需使用新名称和新编号。
- 解析、事件重放、库存、支付或分数时间线校验失败时整场舍弃。包牌和多响保留在分析库，排除在普通练习题池之外。可用于独立比对的是支付变化，原谱没有独立的符番答案。
- 核对 `verify.cjs` 的汇总与 `validate-engine.cjs` 的失败数。全量验证报告写入本机 `tools/paipu-import/output/`。数据或代码更新后可加 `--run-name check-v2` 使用新的验证目录。
- 全部数据集状态须为 `complete`，可用题数大于 0 且与明细一致。参考[只读账号示例](../../backend/deploy/mysql-readonly.sql.example)为后端另设账号，按实际库名和主机调整。不要在应用里复用导入账号。

按[后端说明](../../backend/README.md)设置 `PRACTICE_ENABLED=true` 和相应的 `DB_*` 环境变量，特别注意让 `DB_NAME` 对应导入时的 `MYSQL_DATABASE`。前端将 `practice` 改为 `'remote'`，以 HTTP 或 HTTPS 重新打开。默认端口下可通过 `GET /api/practice/health` 检查服务状态。
