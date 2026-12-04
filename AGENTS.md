# AGENTS.md — LiteGram（Python 版 Telegram 去广告客户端）

> 给接手的编码代理（Codex 等）看的说明。项目 2026-11-28 起在 Hark 里开发，2026-12-04 起改在 Codex 里继续。
> ⚠️ 本仓库是**公开**仓库，不要提交 Telegram session、api_id/api_hash、AI Key 或任何账号信息。

## 项目目标与现状
LiteGram 是一个轻量、无广告的 Telegram Windows 客户端，有两条线：

| 仓库 | 技术 | 状态 |
|---|---|---|
| **learningman852/litegram（本仓库）** | Python 3.12 + Telethon + pywebview(WebView2) + PyInstaller，MIT | v1.13.0，功能最全，但用户嫌**卡顿/不流畅**，2026-12-03 起不再是主线 |
| [learningman852/litegram-desktop](https://github.com/learningman852/litegram-desktop) | C++ / Qt，基于 AstraGram-Desktop（tdesktop 系），GPLv3 | **当前主线**（默认分支 `main`），见下文 |

### 本仓库（Python 版）已有功能（详见 README / CHANGELOG）
不请求赞助消息；关键词/正则过滤（隐藏或折叠，相册整组过滤）；AI 识别广告（默认 TypeSafe Jev，可换 DeepSeek/OpenAI 兼容接口，只判群和评论区，手动标记优先）；按人屏蔽、白名单、评论区隐藏纯媒体；TMPlayer 风格播放器（右侧竖排控制栏、倍速、按住 Z 临时 2 倍速、画中画、连播）；视频墙（识别 S02E04 集数）；继续观看；看图看视频统一界面；多路下载加速；防撤回 + 编辑历史（SQLite）；幽灵模式；防截屏；防骚扰；机器人自动签到（右键签到按钮设定每天时间）；置顶消息栏（v1.13.0）；聊天列表右键置顶/归档/文件夹/删除。

### C++ 版（litegram-desktop）现状（2026-12-04）
- `main` = Kindness-Net/AstraGram-Desktop 全历史 + LiteGram 提交。AstraGram 自带：防撤回/编辑历史（持久化）、幽灵模式分项开关、去广告、正则过滤、自定义应用名。
- LiteGram 已加：窗口标题默认 LiteGram；隐藏的开发者功能默认解锁；右键「屏蔽这条」自动选关键词并预填过滤器，过滤器默认开启；Python 版样式的消息过滤页（规则列表，文本/正则，折叠或隐藏），折叠显示为灰色胶囊可点开；窗口内查看器改为右侧竖排控制栏 + 缩略图条 + 底部细进度条、背景半透明；AI 识别广告（`extras/features/ai_ads/`，默认关，Jev/OpenAI 兼容，缓存 `tdata/extras_ai_ads.json`）；修复「显示更多」后公开帖子结果点不开。
- CI：`.github/workflows/litegram.yml`（Windows x64，push main 触发），产物 `LiteGram-Desktop-x64.zip`（便携模式，含 `TelegramForcePortable`），发 prerelease，tag `litegram-YYYYMMDD-<sha7>`。首跑全量编依赖可能接近 6 小时上限，之后命中缓存。
- 旧 `dev` 分支（官方 tdesktop + 早期补丁）仅存档。
- 待移植（从 Python 版）：机器人自动签到、评论区隐藏纯媒体、视频墙/继续观看。已知问题：折叠消息不显示日期分隔线；过滤页点「添加」会立即存一条空规则。
- 同步上游：`git remote add astra https://github.com/Kindness-Net/AstraGram-Desktop.git && git fetch astra main`，再 rebase/merge LiteGram 提交。

## 技术栈（本仓库）
- Python 3.12：`telethon==1.42.0`、`cryptg`、`python-socks`、`pywebview>=5.3`、`pystray`、`pillow`、`requests[socks]`、`windows-toasts`、`pyinstaller`。
- 前端 UI：`app/ui/`（原生 HTML/CSS/JS，`mock.js` 可脱离后端预览界面）。
- 安装包：Inno Setup（`installer/litegram.iss` + 简体中文语言文件）。

## 目录结构
```
app/main.py      入口（pywebview 窗口 + JS API）
app/core.py      Telethon 客户端、过滤、防撤回、签到等核心逻辑；配置与 session 存在用户数据目录（不在仓库）
app/tray.py      托盘
app/version.py   版本号
app/ui/          index.html / app.js / style.css / icons.js / mock.js
installer/       Inno Setup 脚本
ios/             iOS 分支实验（已停，见下）
docs/            README 截图
.github/workflows/build.yml   push main / tag v* 构建 Windows 单文件版 + 安装包并发布 Release
.github/workflows/ios.yml     iOS 构建（仅 ios/** 变动触发）
```

## 构建 / 运行
```bash
pip install -r requirements.txt
python app/main.py            # Windows；首次需在设置里填 Telegram api_id / api_hash 并登录
```
- **需自行配置**：Telegram `api_id`/`api_hash`（在 my.telegram.org 申请，填在软件设置里，存本机配置文件）；AI 识别广告的 API Key（软件设置里填）；iOS CI 用仓库 Secrets `TG_API_ID` / `TG_API_HASH`。
- 发版：改 `app/version.py` 和 `CHANGELOG.md`，打 `v*` tag 推送，CI 出 `LiteGram-Setup.exe` 等并发布 Release。push main 也会触发构建；纯文档改动可在提交信息加 `[skip ci]`。
- `dist/`、`build/`、`*.spec`、`__pycache__/` 不入库；安装包（20–25 MB）只在 Release 里。

## iOS 分支（已停）
用户 2026-11-29 说「ios 不用弄了，我就用 turrit 就行」——**不要再推进，也不要再提**。代码留在 `ios/`（基于 Telegram-iOS，patch.py 打补丁；`ios/profiles/` 是 Telegram-iOS 上游自带的假签名描述文件）。

## 用户偏好
- 只用 **Windows**。
- 主要诉求：去广告、流畅；Python 版卡顿是换 C++ 底的原因。
- 指令短、给截图，期待端到端改好并直接出可下载的包；说明简短（版本 + 改了什么 + 怎么用）。
- 回复用简体中文。
