<div align="center">

# LiteGram

**一个轻量、好看、没有广告的 Telegram Windows 客户端**

关键词 + AI 双重去广告 · TMPlayer 风格播放器 · 防撤回 · 幽灵模式 · 机器人自动签到

[![Release](https://img.shields.io/github/v/release/learningman852/litegram?label=%E4%B8%8B%E8%BD%BD&color=4f7cff)](https://github.com/learningman852/litegram/releases/latest)
![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-0078d4)
![Python](https://img.shields.io/badge/Python-3.12-3776ab)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[下载安装包](https://github.com/learningman852/litegram/releases/latest/download/LiteGram-Setup.exe) · [更新日志](CHANGELOG.md)

<img src="docs/main.jpg" width="860" alt="LiteGram 主界面">

</div>

---

## 为什么做它

官方客户端的频道里有赞助广告，群里也满是刷屏的推广。LiteGram 想解决的就是这些：

- 打开就是干净的聊天；
- 看视频像在用播放器，不像在翻聊天记录；
- 常用的增强功能（防撤回、幽灵模式、自动签到）都在里面，不用另装插件。

安装包大约 40 MB，界面基于系统自带的 WebView2，后台跑的是 Telethon。

## 功能

### 🧹 去广告与过滤
- **不显示赞助消息**：客户端从来不请求频道赞助消息，所以它们根本不会出现。
- **关键词 / 正则过滤**：命中的消息可以直接隐藏，也可以折叠成一行，点开再看。多图消息会整组一起过滤。
- **AI 识别广告**：默认用 TypeSafe Jev，也可以换成 DeepSeek、OpenAI 或任何兼容接口。
  - 只判断群聊和评论区里的消息，不会误判频道自己发的帖子。
  - 手动「标为广告 / 不是广告」永远优先，而且会从你的标记里学习，越用越准。
- **按人屏蔽**：可以在单个群里屏蔽某人，也可以全局屏蔽。
- **评论区过滤**：默认隐藏只有图片、没有文字的评论。
- **白名单**：放进白名单的聊天、发送者或关键词，不受任何过滤影响。

### 🎬 视频与图片
- **TMPlayer 风格播放器**：
  - 外观：毛玻璃背景，画面铺满，控制栏竖着放在右侧。
  - 播放：0.5–3 倍速，按住 Z 临时 2 倍速，可以 ±10 秒、画中画、全屏，看完自动播下一个。
  - 快捷键齐全。
- **视频墙**：把一个聊天里的所有视频排成网格，可以按最新、最早、集数或大小排序，能认出 S02E04 这类集数格式。
- **继续观看**：自动记住看到哪里，下次接着播。
- **看图和看视频是同一个界面**：左右箭头、方向键或滚轮都能翻页，翻到视频直接播放。
- **相册**：多张图拼成九宫格，和手机上看到的一样。
- **大文件下载加速**：多路并行下载。

### 🔒 隐私
- **防撤回 + 编辑历史**：别人撤回或改过的消息都保留在本地，数据库是 SQLite。
- **幽灵模式**：不发已读回执，不显示「正在输入」，保持离线状态。
- **防截屏**：开启后，别的软件截屏或录屏时，LiteGram 的窗口会变成一片黑。
- **防骚扰**：一键设置陌生人不能拉你进群、隐藏手机号、陌生人私信自动归档并静音（同步到账号，手机上也生效）。

### 💬 聊天体验
- **同步 Telegram 文件夹**，按手机上的规则显示聊天，分组多时可以放到左侧竖栏。
- **聊天列表右键**：置顶、归档、静音、标为已读、添加到或移出文件夹、删除聊天。
- **置顶消息**：聊天顶部显示置顶消息栏，点一下跳到那条，再点切到上一条置顶；右键消息可以置顶或取消置顶。
- **从第一条未读开始显示**，滚动经过才标为已读；双击聊天直接跳到最新。
- **频道评论区**：铺满聊天区域，从最早一条开始显示，评论里的视频也能直接播放。
- **机器人**：
  - 支持 inline 按钮、命令菜单和回复键盘。
  - **自动签到**：在签到按钮上右键选「每天自动点…」，之后每天到点自动点，签完弹通知告诉你结果。
- **频道订阅流**：把所有频道的新帖合成一个时间线来看。
- **翻译**：可以翻译别人发来的消息，也可以把自己要发的话翻译后再发。
- **发图发文件**：粘贴或拖进窗口就能发送。
- **链接**：`tg://` 和 `t.me` 链接直接在 LiteGram 里打开，可设为系统默认的 Telegram 客户端。
- 其他：转发时可以隐藏原作者、复读、转发到收藏、按人搜索消息、显示消息 ID 和精确到秒的时间。

### 🖥️ 桌面集成
- **系统通知**：带对方头像，点通知会打开对应聊天，并把窗口切到最前面。
- **托盘**：关闭窗口时缩到托盘，图标上不显示未读红点。
- **自动更新**：在软件里点一下就能升级。
- **外观**：深色、浅色模式，7 种主题色，标题栏颜色跟随主题。
- **代理**：支持 HTTP 和 SOCKS5。
- **登录**：支持扫码或手机号登录，也支持两步验证。

<div align="center">
<img src="docs/dark.jpg" width="49%" alt="深色模式">
<img src="docs/settings.jpg" width="49%" alt="设置">
</div>

## 安装

1. 到 [Releases](https://github.com/learningman852/litegram/releases/latest) 下载 `LiteGram-Setup.exe`，装完就能用。也有免安装的便携版 `LiteGram-Portable.exe`。
2. 首次打开时，扫码或输入手机号登录。国内网络需要先在「设置 → 网络与翻译」里填好代理。
3. 以后有新版本，在「设置 → 存储与账号」里点「检查更新」即可。

> 需要 Windows 10 或 11，以及 Microsoft Edge WebView2 Runtime（Win11 和更新过的 Win10 都自带）。

## 数据存在哪里

| 内容 | 位置 |
| --- | --- |
| 登录会话、设置、过滤规则 | `%APPDATA%\LiteGram` |
| 防撤回 / 编辑历史数据库 | `%APPDATA%\LiteGram\archive.db` |
| 日志（报问题时用） | `%APPDATA%\LiteGram\litegram.log`，也可以在设置里点「复制诊断日志」 |
| 下载的文件 | `下载\LiteGram` |

所有数据都只存在你自己的电脑上。只有在你开启 AI 识别广告后，消息文字才会发给你自己配置的 AI 服务。

## 从源码运行

```bash
git clone https://github.com/learningman852/litegram
cd litegram
pip install -r requirements.txt
python -m app.main
```

- 如果只想改界面，可以在浏览器里打开 `app/ui/index.html?mock`，用假数据预览。参数可以叠加：加 `&dark` 看深色模式，加 `&auth` 看登录页。
- 打包：用 GitHub Actions（`.github/workflows/build.yml`）。这一步先用 PyInstaller 打包，再用 Inno Setup 做安装包；推送到 main 后会自动编译，版本号变化时自动发布 Release。

### 项目结构

```
app/
  core.py      # Telethon 后端：登录、聊天、过滤、AI、流媒体、下载、更新……
  main.py      # pywebview 窗口、托盘、单实例、暴露给前端的接口
  tray.py      # 系统托盘
  ui/          # 原生 HTML/CSS/JS 前端（index.html · app.js · style.css · icons.js · mock.js）
installer/     # Inno Setup 脚本
```

## 已知限制

- 播放器使用 WebView2 内置的解码器，播不了 MKV、HEVC (H.265)，也不支持内嵌字幕和多音轨。遇到这些格式会提示你下载后用本地播放器打开。
- 目前只有 Windows 版。

## 致谢

很多想法参考了 [AyuGram](https://github.com/AyuGram/AyuGramDesktop)、[Nagram](https://github.com/NextAlone/Nagram)、64Gram 和 Turrit。底层用到 [Telethon](https://github.com/LonamiWebs/Telethon) 和 [pywebview](https://github.com/r0x0r/pywebview)。

LiteGram 是第三方客户端，与 Telegram 官方无关。以 [MIT 协议](LICENSE) 开源。
