# 自建何切题库

想从服务器提供自选题目时，把一个公开可读的 JSON 数组交给 Java 服务即可。默认的本地题库随前端构建，切换到远程题库无需重新导入数据库。**接口会一次返回全部题目。** 只使用有权向站点访问者提供的数据，不要把原始牌谱、个人信息或私有标识放进文件。

## 1. 准备文件

先用仓库中的 [src/discardBank.json](../../src/discardBank.json) 做本机联调。若有自己的四人雀魂 MJAI 归档，可按[牌谱工具说明](../../tools/paipu-import/README.md)生成 `discardBank.json`。也可以手写题目。下面是一道示例。

```json
[
  {
    "id": "demo-1",
    "fieldWind": 1,
    "seatWind": 4,
    "hand": "123456m123p456s1z",
    "draw": "2z",
    "dora": "9p",
    "rivers": ["", "0p", "2s", ""],
    "original": "2z",
    "shanten": 0
  }
]
```

使用 UTF-8 JSON，根数组包含 1 至 5000 题，整个文件不超过 4 MiB。每道题只能有以下九个字段，字段名不能重复。多余的来源、年份、分数等字段会导致整份题库被拒绝。

| 字段 | 要求 |
| --- | --- |
| `id` | 全库唯一的字符串，长度 1 至 64，只允许英文字母、数字、下划线和短横线。收藏通过此值识别题目，替换题库时避免同一个 ID 指向不同题目 |
| `fieldWind`、`seatWind` | 场风、自风，用整数 1 至 4 依次表示东、南、西、北 |
| `hand` | 摸牌前的 13 张暗手 |
| `draw` | 摸到的 1 张牌 |
| `dora` | 1 张宝牌指示牌 |
| `rivers` | 东、南、西、北四家的牌河，按此顺序填写四个字符串。每家 0 至 24 张，空牌河用 `""` |
| `original` | 一张参考舍牌，必须在 `hand` 或 `draw` 中，赤五与普通五分开匹配 |
| `shanten` | 切牌后可达到的最小向听数，整数 0 至 6。服务端核对取值范围，前端打开题目时根据实际牌型复核 |

牌面使用小写紧凑记法。`m`、`p`、`s`、`z` 分别表示万、筒、索、字，数字在前，例如 `123m405p67z`。字牌只用 1 至 7。数牌的 0 表示赤五。手牌、摸牌、指示牌和四家牌河合计，每种牌面最多四张，其中每门普通五至多三张、赤五至多一张。参考舍牌已包含在手牌或摸牌中，不再重复计数。

## 2. 启动和接入

先按[后端说明](../README.md)构建 JAR。从仓库根目录启动，仅设置何切路径，保留 `PRACTICE_ENABLED=false`。

```sh
export DISCARD_BANK_PATH="$PWD/src/discardBank.json"
java -jar backend/target/mahjong-practice.jar
```

Windows PowerShell 可使用以下命令。

```powershell
$env:DISCARD_BANK_PATH = (Resolve-Path .\src\discardBank.json).Path
.\backend\start-local.ps1 -ApiOnly
```

在另一个终端检查 `GET http://127.0.0.1:8787/api/discard/questions`，成功时正文就是上述格式的数组。将根目录 [index.html](../../index.html) 中的 `window.MAHJONG_CONFIG.discard` 设置为 `'remote'`，再运行 `npm run dev` 或重新构建并通过同源站点访问何切练习。

线上建议把题库放在静态目录外，例如 `/opt/mahjong-practice/data/discardBank.json`，并在 [backend.env](backend.env.example) 中配置绝对路径。按 [Nginx 示例](nginx.conf.example) 原样转发 `/api/discard/questions`。

## 3. 更新与排错

- 服务仅在启动时读取配置的本地文件，HTTP 请求不能改变文件路径。更新题库后重启 JAR。需要回退时恢复之前的文件并重启。
- 503 表示未配置、文件不可读、JSON 无效或题目未通过校验。检查服务日志中含 `DISCARD_BANK_PATH` 的提示，逐项核对文件权限、大小、题号和格式。服务不会发布部分有效题目。接口错误正文不包含文件路径、题库内容或堆栈。
- 403 表示页面来源不在允许列表中。429 表示触发限流。若收到 HTML，请检查代理是否将 API 请求转发到了 Java 服务。
- 要恢复离线使用，把前端 `discard` 改回 `'local'` 并重新构建。服务端移除 `DISCARD_BANK_PATH` 后重启即可停用此接口。
