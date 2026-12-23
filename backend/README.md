# 可选 Java 后端

算点、算点练习和何切练习默认都能离线使用。需要自建题库或拍照识别时，按下表只开启用得到的服务。三个功能可以独立组合。**只用何切或拍照时，保持 `PRACTICE_ENABLED=false`，无需安装 MySQL。**

| 功能 | 服务端设置 | 根目录 [index.html](../index.html) 的 `window.MAHJONG_CONFIG` |
| --- | --- | --- |
| 数据库算点练习 | `PRACTICE_ENABLED=true` 并配置只读 MySQL 账号 | `practice: 'remote'` |
| [自定义何切题库](deploy/discard-bank.md) | `DISCARD_BANK_PATH` 指向本地 JSON 文件 | `discard: 'remote'` |
| [整图拍照识别](deploy/photo-model-deploy.md) | 同时配置 `PHOTO_DETECTOR_PATH` 和 `PHOTO_MODEL_PATH` | `photo: true` |

服务端开关控制资源加载和接口可用性，前端开关控制浏览器使用哪些接口。未启用的前端项保留原值。修改 `index.html` 后重新构建静态页面或重启开发服务器。修改环境变量、题库或模型后重启 JAR。数据库、原始牌谱、模型和本地配置都不打包进 JAR。

## 构建和首次启动

安装 JDK 17、Maven 3.6.3+ 和 Node.js。推荐 Node.js 24，可同时用于题库工具。从仓库根目录执行以下命令。

```sh
npm ci
cd backend
mvn -gs .mvn/settings.xml -s .mvn/settings.xml package
java -jar target/mahjong-practice.jar
```

Maven 在 `generate-resources` 阶段运行 [build-engine.cjs](build-engine.cjs)，把 [src/scoring.ts](../src/scoring.ts)、引擎许可和校验清单打进 JAR。Node.js 不在 `PATH` 时可指定 `-Dnode.executable=/absolute/path/to/node`。仓库的 Maven 设置直接使用 Maven Central，已有内部镜像时可省略 `-gs` 和 `-s`。部署时只需 Java、`backend/target/mahjong-practice.jar` 及所选功能的数据文件。

默认环境下可先检查进程是否启动。

```sh
curl http://127.0.0.1:8787/api/photo/status
```

未加载模型时返回 `{"available":false}`。此时 `/api/practice/*` 返回 404，未配置的 `GET /api/discard/questions` 返回 503。服务器不会为关闭的练习功能创建 JDBC 连接池、构建题目索引或启动 GraalJS。

## 本地联调

1. 在启动 Java 的终端设置所需的环境变量，按上表修改前端配置。
2. 从仓库根目录在另一个终端运行 `npm run dev`，打开 Vite 输出的地址。开发服务器把三个 `/api/` 路径代理到 `127.0.0.1:8787`。
3. Java 改用其他端口时设置 `SERVER_PORT`，同时在运行 Vite 的终端把 `PRACTICE_PORT` 设为同一值。如果页面来源变了，将完整的协议、域名和端口加入 `PRACTICE_ALLOWED_ORIGINS`。调用这些接口时请通过同源的 HTTP 或 HTTPS 站点打开前端。

Windows 也可在打包后从仓库根目录启动后台进程。脚本依次查找 `backend/local/settings.json` 中的 `javaHome`、`JAVA_HOME` 和 `PATH` 中的 `java.exe`。脚本使用包内配置和环境变量，固定监听本机环回地址。无需创建本地配置文件。

```powershell
.\backend\start-local.ps1 -ApiOnly
# 结束本地调试后执行
.\backend\stop-local.ps1
```

需要 Windows Nginx 静态预览时，先运行 `npm run build`，再创建仅保存在本机的 `backend/local/settings.json`，填写 Nginx 安装目录。例如 `{"nginxHome":"C:/nginx","previewPort":8080}`。运行 `.\backend\start-local.ps1` 并访问 [本地预览](http://127.0.0.1:8080/)。未指定 `nginxHome` 时只启动 Java。脚本会复用已启动的当前副本进程，改配置后应先停止再启动。日志位于 `backend/local/`，停止脚本按 PID 和命令行核对进程身份。

## 数据库算点练习

使用自备的兼容 MySQL 8 数据库。建表、导入和验证步骤见[牌谱工具说明](../tools/paipu-import/README.md)。应用不会自动建表、迁移或导入数据。启用前确认 `datasets.status` 全部为 `complete`，`eligible_questions` 的合计与 `wins.quiz_eligible=1` 的数量一致且大于零，保留 `idx_quiz` 索引。支持雀魂与天凤规则配置。无需准备两个平台的数据，缺少某个平台时对应筛选会返回 503。

1. 参照 [mysql-readonly.sql.example](deploy/mysql-readonly.sql.example) 为服务单独创建只读账号，只授权查询 `datasets`、`games`、`rounds`、`wins`。将示例主机、库名和密码占位符替换成部署值。
2. 通过服务环境设置 `PRACTICE_ENABLED=true`、`DB_HOST`、`DB_USER`、`DB_PASSWORD`。密码须非空，不要放入前端或提交到 Git。默认 `DB_PORT=3306`、`DB_NAME=mahjong_corpus_v1`、`DB_USER=mahjong_practice`、`DB_POOL_SIZE=6`。
3. 默认 `DB_SSL_MODE=VERIFY_IDENTITY`，需让 Java 信任数据库的证书链，连接主机名应与证书匹配。`DB_ALLOW_PUBLIC_KEY_RETRIEVAL` 默认关闭。
4. 启动 Java 后确认日志出现 `Read-only question index ready`，再检查 `GET /api/practice/health` 返回 `{"ready":true,"failed":false}`。显式启用后，连接、表结构或题目计数异常会阻止服务启动。排查时可暂时关闭 `PRACTICE_ENABLED` 来单独运行其余模块。

| 请求 | 结果 |
| --- | --- |
| `GET /api/practice/question?platform=all` | 随机取题，可筛选 `majsoul` 或 `tenhou`。返回题号、有效期、输入和来源信息 |
| `POST /api/practice/answer` | 发送 JSON `{"id":"题号","reveal":true}` 查看解析，或提交 `id` 与 `answer` 判题 |

算点练习在 GraalJS 中调用与前端相同的算点核心，并核对已存的计算值和四家支付。首次提交或查看解析后结果固定。题目保存在单实例内存中，默认有效期 20 分钟。过期或重启后返回 410，需重新抽题。更新算点逻辑后请一起重建前端和后端。

## 部署与访问控制

- 在仓库根目录运行 `npm run build`，将 `dist/` 作为静态站点根目录。仅将待公开的静态文件放进站点目录。题库文件、模型和账号配置留在目录外。
- [backend.env.example](deploy/backend.env.example) 给出了同机反向代理的环境示例。复制到 `/etc/mahjong-practice/backend.env`，按需启用各节，将 `PRACTICE_ALLOWED_ORIGINS` 改为实际 HTTPS 来源。限制文件读取权限，例如仅 root 可读的 `0600`。此文件由 systemd 读取，单独运行 `java -jar` 时请直接设置环境变量。
- [mahjong-practice.service](deploy/mahjong-practice.service) 使用专门的 `mahjong` 用户和组，JAR 位于 `/opt/mahjong-practice/mahjong-practice.jar`。预先创建用户和目录，并保证服务可以读取已配置的文件。示例启用 `ProtectHome`，请将数据放在服务目录下。
- 将 [nginx.conf.example](deploy/nginx.conf.example) 引入 Nginx 的 `http` 配置段，替换域名、证书路径和站点路径。`proxy_pass` 保留原始 API 路径。反向代理覆盖 `X-Real-IP` 后再打开 `PRACTICE_TRUST_PROXY`。对外仅提供站点入口，Java 默认绑定 `127.0.0.1:8787`。
- 所有接口都没有账号鉴权。来源检查和限流无法限制只允许特定用户访问题库。需要私有访问时，在代理层增加身份验证或限制访问网络。

放好服务文件并检查配置后，可在目标服务器执行以下命令。

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now mahjong-practice
sudo systemctl status mahjong-practice
sudo nginx -t
sudo systemctl reload nginx
```

| 可调参数 | 默认值与作用 |
| --- | --- |
| `PRACTICE_ALLOWED_ORIGINS` | 允许 `127.0.0.1` 和 `localhost` 的 5173、8080、8787 端口上的 HTTP 页面。多项用逗号分开，拒绝 `*` |
| `PRACTICE_TRUST_PROXY` | `false`，开启后只信任环回代理提供的 `X-Real-IP` |
| `PRACTICE_RATE_LIMIT`、`PRACTICE_MAX_CLIENTS` | 每 IP 每分钟 60 次，限流缓存最多 10000 项。拍照状态、拍照上传分别计数 |
| `PRACTICE_QUESTION_TTL`、`PRACTICE_MAX_QUESTIONS` | `20m`、`10000`，只控制服务器端算点练习 |
| `PRACTICE_ENGINE_CONTEXTS` | `2`，算点引擎并发上下文数量，范围 1 至 16 |

非拍照的 POST 正文上限为 8 KiB。格式错误返回 400，来源被拒绝返回 403，超出大小限制返回 413，限流或服务繁忙返回 429。更多配置见 [application.yml](src/main/resources/application.yml)。
