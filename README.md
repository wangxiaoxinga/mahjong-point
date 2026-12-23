# 麻雀之数几何

## 开源许可

本项目的原创代码采用 [MIT 许可](LICENSE)。算点引擎使用 [kobalab/majiang-core 1.4.1](https://github.com/kobalab/majiang-core)，牌面来自 [lietxia/mahjong_graphic](https://github.com/lietxia/mahjong_graphic)。题库数据、牌面、第三方依赖与可选模型的许可范围见[第三方与数据说明](THIRD_PARTY_NOTICES.md)。

## 下载离线版

**[下载 mahjong-point.html](https://github.com/wangxiaoxinga/mahjong-point/releases/latest/download/mahjong-point.html)** · [查看发行说明和校验文件](https://github.com/wangxiaoxinga/mahjong-point/releases/latest)

下载后用浏览器打开这个 HTML 文件，就能手动算点、练习番符和支付，或比较不同切法。文件已内置两份题库，断网也能使用，无需安装 Node.js 或启动后端。

![算点练习页面，左侧展示手牌、局况和宝牌，右侧选择番符并填写支付](docs/practice.png)

## 从源码运行

使用 Node.js 24 和 npm。在仓库根目录执行以下命令。

```sh
npm ci
npm run dev
```

在浏览器打开终端输出的本地地址。想带到别的设备上使用时，运行 `npm run build`，复制生成的 **`dist/index.html`**，双击打开即可。页面已包含样式、牌面图片、算点引擎、两份题库和许可说明。仓库根目录的 `index.html` 是开发入口。

## 三种用法

### 点数计算

1. 手动录入暗手，或点「文本导入」试用暗手 `123456m23488p123s` 和和牌 `1m`。示例中暗手栏包含和牌，导入时会单独取出。数字 `0` 代表赤五，`m/p/s/z` 分别对应万、筒、索、字。
2. 选择副露、和牌方式、场风和自风。宝牌栏填写**指示牌**。默认东场南家荣和、不加宝牌时，示例结果为平和 1 番 30 符，放铳者支付 1,000 点。
3. 点「计算点数」查看支付、役种和符数。右上角的「算点工具」提供快速算点、点数早见表和规则设置。

### 算点练习

内置 500 道算点练习题，可按荣和、自摸筛选。选择番符或役满倍数，再按提示输入各家支付。支付包含本场，供托单列。点「先看解析」不会计入成绩。错题可在浏览器中收藏、重做或删除。

### 何切训练

内置 500 道何切练习题，可按打牌后的向听数筛选。选择一张牌并确认，比较自己、牌效最优和原谱的选择。展开排名可看有效进张和未见枚数。四家的可见舍牌已按牌面排序，无法据此推断先后顺序。

![何切练习中选中摸牌，右侧按座位显示可见舍牌](docs/discard.png)

「自由分析」允许自行录入 14 张牌并补充可见牌。排名先比较向听数，再比较进张的未见枚数。同分并列。结果只反映当前牌效，不考虑危险度、役种或预期打点。原谱舍牌仅作对照。

## 自建题库与可选服务

- [使用自己的 MJAI 归档生成两份题库，或导入 MySQL](tools/paipu-import/README.md)
- [单独启用 Java 后端与同源代理](backend/README.md)
- [何切题库的 JSON 格式与远程接入](backend/deploy/discard-bank.md)
- [拍照接口、模型来源和本机转换脚本](backend/deploy/photo-model-deploy.md)

默认值写在 [index.html](index.html)。三个开关独立生效。更改后重新构建，并通过 HTTP 或 HTTPS 提供页面和同源服务。

| 配置项 | 默认模式 | 启用可选服务 |
| --- | --- | --- |
| `practice` | `'local'` 本机抽题与判题 | `'remote'` 使用 `/api/practice/question` 与 `/api/practice/answer` |
| `discard` | `'local'` 内置何切题库 | `'remote'` 从 `/api/discard/questions` 读入题库，浏览器计算牌效 |
| `photo` | `false` 隐藏拍照入口 | `true` 显示拍照入口，需要 `/api/photo/recognize` |

拍照录牌默认关闭，仓库不含模型权重。启用后，选择照片或拍照会将整张图片发给所配置的同源后端，请避免拍入无关人员和个人信息。

## 计算与数据边界

- 仅支持四人日麻。包牌、三麻、拔北、地方役和流局结算不在手动算点范围内。振听、立直合法性和一发等时机条件需自行核对。
- 有效进张只扣除已知牌，未见枚数不等于牌山剩余数。形状听牌不保证有役。
- 题库保留解题需要的牌面和规则。没有玩家账号、昵称、对局编号、完整事件流或原始牌谱。算点题已核对原谱的支付变化，符、番、役种由引擎推算。
- 草稿、最近 40 条算点记录、错题与收藏保存在当前浏览器。更换设备、移动本地文件或清除站点数据可能影响读取。算点历史可通过 JSON 导出和恢复。

## 验证

```sh
npm test
npm run test:tools
npm run build
npm run test:e2e
```

浏览器测试需要本机安装 Google Chrome。测试自行启动 Vite，使用回环地址的 5180 端口，可通过 `E2E_PORT` 改用空闲端口。请先构建，便携版测试会断开浏览器网络并直接打开生成的 HTML。Java 测试见[后端说明](backend/README.md)。
