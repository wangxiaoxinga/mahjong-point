# 启用拍照录牌

拍照识别默认关闭。仓库和生成的 JAR 都不含模型权重，构建和启动服务也不会下载模型。准备好两个模型后，Java 服务可以在 CPU 上使用 ONNX Runtime 推理，无需 MySQL。启用前请阅读[第三方说明](../../THIRD_PARTY_NOTICES.md)和模型发布方的使用条款。

选择照片或拍摄后，浏览器将整张 JPEG 上传到同源 Java 服务。应用在内存中检测、校正、分类和分组，不将原图写入数据库或应用文件。请避免记录上传正文，并在页面上线前向使用者说明照片处理方式。

## 1. 安装检测器

在仓库根目录运行[检测器安装脚本](../../scripts/prepare-photo-detector.mjs)。

```sh
node scripts/prepare-photo-detector.mjs
```

脚本从 [Mahjong-YOLO nano](https://github.com/nikmomo/Mahjong-YOLO/blob/main/models/nano/mahjong-yolon-best.onnx) 获取 `backend/local/mahjong-yolon-best.onnx`。已有文件只校验 SHA-256，不覆盖。若离线部署，可在联网机器上运行脚本，再复制该文件到目标机器。校验失败时先核对来源和文件完整性。

## 2. 转换分类器

从 [HaseLab 发布的分类器检查点](https://huggingface.co/HaseLab/mahjong-models/blob/db01725eaa2b40c160282b0f582d22f4c0333150/classifier-resnet50.pt) 下载 `classifier-resnet50.pt`，放在 `backend/local/`。使用 Python 3.12 在独立环境中安装转换依赖。以下命令在仓库根目录运行。

```sh
python -m venv backend/local/photo-venv
. backend/local/photo-venv/bin/activate
python -m pip install torch==2.11.0 torchvision==0.26.0 onnx==1.20.1
python scripts/export-haselab-classifier.py backend/local/classifier-resnet50.pt backend/local/haselab-classifier.onnx
```

Windows PowerShell 将激活命令替换为 `.\backend\local\photo-venv\Scripts\Activate.ps1`。[转换脚本](../../scripts/export-haselab-classifier.py) 校验检查点的 SHA-256、类别顺序和图像尺寸，再导出带类别元数据的 ONNX 文件。若输出文件已有同名模型，请先备份，或另选输出路径。部署时只需要转换好的两个 ONNX 文件。

可选的模型回归测试会用本项目的牌面素材生成测试照片。先从仓库根目录运行 `npm ci`，然后执行以下命令。

```sh
cd backend
mvn -gs .mvn/settings.xml -s .mvn/settings.xml "-Dphoto.testModelDir=local" "-Dtest=PhotoPipelineTest" test
```

## 3. 配置和启动

按[后端说明](../README.md)打包。从仓库根目录设置两个模型的路径并启动服务。

```sh
export PHOTO_DETECTOR_PATH="$PWD/backend/local/mahjong-yolon-best.onnx"
export PHOTO_MODEL_PATH="$PWD/backend/local/haselab-classifier.onnx"
java -jar backend/target/mahjong-practice.jar
```

Windows PowerShell 可以使用以下命令。

```powershell
$env:PHOTO_DETECTOR_PATH = (Resolve-Path .\backend\local\mahjong-yolon-best.onnx).Path
$env:PHOTO_MODEL_PATH = (Resolve-Path .\backend\local\haselab-classifier.onnx).Path
.\backend\start-local.ps1 -ApiOnly
```

访问 `GET http://127.0.0.1:8787/api/photo/status`。只有两个模型都已加载时才会返回 `{"available":true}`。启动日志应包含 `Mahjong YOLO detector ready` 和 `HaseLab photo classifier ready`。检查成功后将根目录 [index.html](../../index.html) 中的 `photo: false` 改为 `photo: true`，再运行 `npm run dev` 或重新构建前端。使用同源 HTTPS 站点或本机开发环境访问。

线上部署时将两个模型置于静态目录外，在 [backend.env](backend.env.example) 中配置服务用户可读的绝对路径。按 [Nginx 示例](nginx.conf.example) 原样转发 `/api/photo/`，保留 `client_max_body_size 6m`、`proxy_http_version 1.1` 和 `proxy_request_buffering off`。修改路径或更新权重后重启 Java。停用时前端恢复 `photo: false`，清空两个路径并重启服务。

## 4. 验收和排障

在算点页选取一张仅包含麻将牌的照片，核对识别框、牌面和归属，校正后再导入。`POST /api/photo/recognize` 接收 `image/jpeg` 二进制正文，最大 6 MiB。宽度至少 320 像素，高度至少 180 像素，最长边不超过 2560 像素。

响应的 `tiles` 数组包含每张牌的 `zone`、归一化坐标 `rect`、`label`、`confidence`、`margin` 和 `uncertain`。低置信度、`0z` 和 `back` 需要手动确认。空数组表示没有找到牌面。

| 现象 | 排查方向 |
| --- | --- |
| `available=false` 或识别返回 503 | 检查两条路径、读取权限和 Java 启动日志。Windows 上若本地运行库加载失败，检查 JDK 与 Visual C++ 运行库兼容性 |
| 模型签名错误 | 检测器输入 `images [1,3,640,640]`、输出 `output0 [1,41,8400]`。分类器输入 `faces [-1,3,224,224]`、输出 `logits [-1,39]`，并须包含 `mahjong.classes` 元数据 |
| 400 或 415 | 检查 JPEG 可读性、图片尺寸和 `Content-Type` |
| 403 | 将页面的实际来源加入 `PRACTICE_ALLOWED_ORIGINS`，包含协议和端口 |
| 413 | 检查代理及服务的上传限制，裁去多余背景后重试 |
| 422 | 超过 32 个候选框，移除背景杂牌后重拍 |
| 429 | 同一时间处理一张照片。每个 IP 每分钟最多上传 12 次，且不超过 `PRACTICE_RATE_LIMIT`，状态查询单独计数 |
