# 译范 · 四标准翻译工作台

一个运行在本机的翻译工作台：输入一份源文件，分别按四套翻译质量体系生成译文，并把模型识别出的关键差异同时标回原文与译文。

## 四种标准

| 卡片 | 标准 | 在平台中的执行方式 |
| --- | --- | --- |
| CN | **GB/T 19363.1—2022**《翻译服务 第1部分：笔译服务要求》 | 译前分析 → 翻译 → 自检 → 独立审校 → 终检；记录术语、完整性与审校修正 |
| EU | **EN 15038:2006**《Translation services — Service requirements》 | 翻译 → 自检 → 第二译者独立审校 → 领域审阅/校对 → 最终验证 |
| US | **ASTM F2575**《Standard Practice for Language Translation》 | 先形成翻译规范与项目假设 → 翻译生产 → 逐项验证 → 风险记录 |
| JP | **日本翻译联盟（JTF）《翻訳品質評価ガイドライン》v1** | 按准确性、流畅性、文体、术语、地区惯例、版式、事实性做错误评估与修正 |

> 说明：这些提示词是把公开标准的原则操作化，不是标准原文，也不等于认证、法律意见或第三方人工审校。GB/T 19363.1—2022 等同采用 ISO 17100:2015；EN 15038:2006 已被 ISO 17100:2015 取代；ASTM F2575 现行版为 F2575-25，早期版本名为《翻译质量保证指南》；JTF 指南主要面向日语译文设计，本平台将其原则适配到所选目标语。

## 已支持

- 源语：自动检测，或阿拉伯语、中文、英语、法语、俄语、西班牙语、德语、意大利语、日语、朝鲜语（韩语）。
- 目标语：同上十种语言（不含自动检测）。
- 源文件：TXT、Markdown、CSV、TSV、JSON、DOCX、PDF（最大 30 MB）。
- 四张标准卡可单独生成，也可“一键生成四版”。
- 每张卡有三个视图：
  - **译文**：带差异高亮，点击高亮可查看说明。
  - **原文差异**：在生成时的原文快照上高亮对应位置。
  - **质量记录**：按标准流程记录假设、术语、检查与遗留风险。
- 差异标注由模型返回 JSON（原文引文、译文引文、类型、严重度、说明），再由前端做定位与高亮。若模型引文无法精确定位，差异清单仍会保留并标注“未精确定位”。这些差异是每个标准版本在自身翻译 / 审校流程中识别出的关键处理与风险，不是四版译文之间的自动横向文本 diff。
- 支持复制译文、单版 Markdown 导出、四版合集导出。
- 浅蓝 + 莫兰迪深灰蓝配色，默认跟随系统深色/浅色模式，也可手动切换。
- 演示模式：不调用 API，只展示界面、流式输出与差异高亮流程；演示输出明确标注“非真实翻译”。

## 启动

双击项目目录中的 `start-yifan.bat`，或桌面上的“译范 · 四标准翻译工作台”快捷方式。

- 首次启动会自动检查依赖；如缺失会执行 `npm install`。
- 本地服务默认监听 `http://127.0.0.1:4173`，并自动打开默认浏览器。
- 关闭启动窗口或按 `Ctrl+C` 可停止服务；也可运行 `stop-yifan.bat`。
- 如果 4173 端口已被其他程序占用，服务会自动尝试下一个端口。

## 手动配置 API

本版本**没有内置任何 API 密钥**。首次打开且本机未配置密钥时，首屏会出现“手动配置翻译 API”面板：

1. 填写 API Base URL（Anthropic 官方 `https://api.anthropic.com`；OpenAI 兼容端点通常保留 `/v1`）。
2. 填写 API 密钥。
3. 填写模型 ID（Claude 默认 `claude-opus-5-5`；其他服务填对方提供的模型 ID，例如 `deepseek-chat`、`Qwen4-35B-A3B`）。
4. 选择“接口类型”：不确定时保持“自动识别”。含 `/anthropic` 的地址走 Anthropic Messages；以 `/v1`、`/v4` 等版本路径结尾的地址走 OpenAI 兼容（Chat Completions）。
5. 点“保存并测试”。只有连接测试成功才会保存。
6. 也可以点“先用演示模式”浏览界面，或“暂时跳过”稍后在右上角“设置”中配置。

常见配置示例：

| 服务 | Base URL | 模型 ID | 接口类型 |
| --- | --- | --- | --- |
| Anthropic 官方 | `https://api.anthropic.com` | `claude-opus-5-5` | Anthropic（自动识别也可） |
| DeepSeek（Anthropic 兼容） | `https://api.deepseek.com/anthropic` | `deepseek-chat` | Anthropic |
| DeepSeek（OpenAI 兼容） | `https://api.deepseek.com/v1` | `deepseek-chat` | OpenAI 兼容 |
| AMD Radeon 开发云 | `https://developer.amd.com.cn/radeon/api/v1` | 控制台给出的模型 ID | OpenAI 兼容 |
| 其他 OpenAI 兼容服务 | 服务商给出的 `/v1` 地址 | 服务商模型 ID | OpenAI 兼容 |

密钥只写入本机浏览器 `localStorage`；本机 Node 服务在每次翻译时读取并转发。它不会写入 F 盘文件，也不会发送给本平台之外的其他服务（除了你填写的 API 端点）。

### 更多设置

点击右上角“设置”，可以调整推理强度、安全回退、主题，并使用常见 Claude 模型选择器。若使用代理或兼容端点：

- Anthropic 兼容端点：填根地址，不要以 `/v1` 结尾（SDK 会自动补全）。例如 DeepSeek 填 `https://api.deepseek.com/anthropic`，模型选“自定义模型 ID”并填 `deepseek-chat`。
- OpenAI 兼容端点：填服务商给出的 `/v1` 地址，并在“接口类型”中选择“OpenAI 兼容”，或保持“自动识别”。例如 `https://api.deepseek.com/v1`、`https://developer.amd.com.cn/radeon/api/v1`。
- 两种协议都支持流式输出。Anthropic 协议优先使用 `count_tokens` 做连接测试；若端点未实现该接口，会自动改用一次最小 Messages 请求。OpenAI 协议使用 `/chat/completions`。
- 不同供应商对 `output_config`、prompt caching、`max_tokens` 等扩展参数可能忽略或拒绝；平台会自动降级重试（去掉不支持的参数、降低或省略输出上限）。
- OpenAI 兼容协议下，部分服务不返回 token 用量，界面会留空，不影响译文生成。

也可以通过环境变量提供服务器端凭据：

- `ANTHROPIC_API_KEY`：作为 `x-api-key` 发送。
- `ANTHROPIC_AUTH_TOKEN`：作为 Bearer 令牌发送（当未提供 API 密钥时）。
- `ANTHROPIC_BASE_URL`：代理 / 兼容端点的根地址。
- `ANTHROPIC_MODEL`：服务器端默认模型；设置页会显示“本机环境模型”选项。
- `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`：作为上述变量的补充；当协议自动识别为 OpenAI 兼容时使用。

## 部署为在线版本（可选）

除了本机运行，本目录也可以直接部署到支持 Node 长连接的托管平台，获得一个可以分享的网址。

- 服务端会读取平台注入的 `PORT`；在 Render、Railway、Fly.io、Zeabur、Koyeb、Heroku 等环境中自动监听 `0.0.0.0`。
- 设置 `NO_OPEN=1` 可避免在服务器上尝试打开浏览器。
- `render.yaml` 是 Render 的 Blueprint（免费实例、新加坡区域）；`Dockerfile` 可用于任何容器托管平台。
- 没有内置密钥时，访客需要在首屏填写自己的 API Base URL、密钥和模型，或使用演示模式。

常用环境变量：

| 变量 | 作用 |
| --- | --- |
| `PORT` | 监听端口，通常由平台自动注入 |
| `HOST` | 监听地址，默认本机 `127.0.0.1`，云端自动为 `0.0.0.0` |
| `NO_OPEN=1` | 不自动打开浏览器 |
| `NODE_ENV=production` | 让服务按生产模式监听 `0.0.0.0` |

> **重要**：不要把 `ANTHROPIC_API_KEY`、`OPENAI_API_KEY` 等服务器端密钥配置在公开托管的实例上。否则所有访客都会共用你的密钥并消耗你的额度。在线版本应保持“访客自填密钥”的模式。

Render 免费实例在 15 分钟无访问后会休眠，下一次访问需要约 1 分钟冷启动；升级为付费实例可保持常驻。各平台对免费实例的地区、配额与数据政策不同，请自行确认。

## 数据与隐私

- 本机运行时，上传的文件由本机 Node 服务解析，不上传到第三方服务器；在线部署时，文件会先上传到你自己的托管实例解析。
- 但翻译时，源文本、项目简报和术语表会发送到你配置的翻译 API（Anthropic 官方、代理或兼容端点）进行处理；请遵守相应服务的数据政策，不要翻译你不被允许外发的材料。
- 在线部署时，访客填写的 API 密钥会经过托管实例转发给所填写的 API 端点；服务端不写入磁盘、不记录日志。请只分享给你信任的人。
- 本平台不建立数据库，不保存源文与译文；页面刷新后结果会清空。设置保存在浏览器本地。
- 页面引用的脚本、样式、图标全部来自本地目录，不使用外部 CDN。

## 限制

- 超过 120,000 字符的源文会被拒绝，请分段翻译，以免单次输出上限导致截断。
- 旧版 `.doc` 不支持，请在 Word 中另存为 `.docx`。
- 扫描版 PDF 没有文字层，需先 OCR。
- DOCX 通过 Mammoth 转 Markdown，PDF 通过文字层提取；复杂版式、表格样式、脚注和图片可能无法完整保留。
- 差异标注是模型对自身翻译决策的解释，用于辅助审校，不应被当作自动、权威的差异检测结论。
- API 输出可能因模型、推理强度、术语表与文本长度而变化；重要文件仍应由合格译者终审。

## 目录

```
TranslationStandardsStudio/
├─ start-yifan.bat
├─ stop-yifan.bat
├─ server.js              # 本机 HTTP 服务、文件解析、Claude API 流式转发
├─ lib/
│  ├─ standards.js        # 四种标准的元数据与提示词
│  ├─ extract.js          # TXT / DOCX / PDF 文本提取
│  └─ demo.js             # 演示模式输出
├─ public/
│  ├─ index.html
│  ├─ styles.css
│  ├─ app.js              # 交互、SSE、差异定位与高亮、导出
│  ├─ theme-init.js       # 首屏主题（避免闪烁）
│  └─ assets/
│     ├─ icon.ico
│     └─ icon-256.png
├─ tools/                 # 图标与快捷方式生成脚本（可选）
├─ package.json
└─ README.md
```

## 依据与参考

- GB/T 19363.1—2022《翻译服务 第1部分：笔译服务要求》（等同采用 ISO 17100:2015）。
- EN 15038:2006《Translation services — Service requirements》。
- ASTM F2575《Standard Practice for Language Translation》（现行版 F2575-25；早期版本 F2575-14 为《Standard Guide for Quality Assurance in Translation》）。
- 日本翻訳連盟《翻訳品質評価ガイドライン》v1：<https://www.jtf.jp/pdf/jtf_translation_quality_guidelines_v1.pdf>
- Anthropic API 文档：<https://platform.claude.com/docs/>
