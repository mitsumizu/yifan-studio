# 在线部署说明（Render 免费版）

目标：把这个目录部署成 `https://<服务名>.onrender.com` 的公开网址，任何人打开链接即可使用演示模式，或填写自己的 API 密钥。

## 前置

- 一个 GitHub 账号（免费注册：https://github.com/signup）
- 一个 Render 账号（免费注册：https://dashboard.render.com ，可直接用 GitHub 登录，无需绑卡）

## 步骤

1. 代码推到 GitHub 公共仓库（无任何密钥，可以公开）。
2. 在 Render 控制台点 **New → Blueprint**，选择该仓库。
3. Render 会自动读取仓库根目录的 `render.yaml`，确认服务名后点 **Deploy**。
4. 等待首次构建完成（约 2–5 分钟），得到 `https://<服务名>.onrender.com`。

## 已内置的部署配置

- `render.yaml`：免费实例、新加坡区域、健康检查 `/api/health`。
- `Dockerfile`：可迁移到其他容器平台（Railway、Fly.io 等）。
- 服务端自动读取平台注入的 `PORT`，云端监听 `0.0.0.0`。
- `NO_OPEN=1`：服务器上不尝试打开浏览器。
- `.node-version`：Node 22。

## 免费实例的行为

- 15 分钟无访问会自动休眠，下一次访问需要约 1 分钟冷启动。
- 每月 750 实例小时；休眠期间不计时。
- 文件系统是临时的，服务重启后上传的临时文件丢失（应用本来也不保存数据）。
- 升级 Render Starter（约 $7/月）可保持常驻、不休眠。

## 安全与隐私

- **不要在 Render 环境变量里配置 `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`**：公开网址上的所有访客会共用你的密钥并消耗你的额度。
- 保持“访客自填密钥”：密钥只存在访客自己的浏览器 localStorage，翻译时经你的 Render 实例转发到访客填写的 API 端点，服务端不落盘、不记日志。
- 提醒分享对象：源文会发送到其自己配置的翻译 API，不要翻译不允许外发的材料。
- 如需限制访问范围，可在 Render 前面加 Cloudflare Access，或自行加访问口令（需要改代码）。

## 自定义域名（可选）

Render 免费版支持绑定自己的域名并自动签发 HTTPS 证书。在服务页 **Settings → Custom Domains** 添加域名，再按提示配置 CNAME。
