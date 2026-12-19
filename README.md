<div align="center">

<img src="src/apps/desktop/src-tauri/icons/icon.png" alt="Lerche Hub" width="84" height="84">

# Lerche Hub

**把你电脑上的多个 AI 助手，汇聚成一个安静、高效的桌面协作中枢。**

[![Release](https://img.shields.io/github/v/release/Suren-ViLL/Lerche-Hub?style=flat-square&color=181a1f)](https://github.com/Suren-ViLL/Lerche-Hub/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078d4?style=flat-square)](#快速安装)
[![License](https://img.shields.io/badge/License-Apache--2.0-22c55e?style=flat-square)](LICENSE)

[**下载安装包 (v0.2.5)**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.2.5-windows-x64-setup.exe) ·
[**绿色便携包**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.2.5-windows-x64-portable.zip) ·
[**最新版演示**](#界面与演示) ·
[**完整录像 (MP4)**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.1.9-Demo-v2.mp4) ·
[**变更日志**](LERCHE.md) ·
[**上游项目**](README.upstream.md)

</div>

<p align="center">
  <a href="docs/lerche/v025-demo.webm">
    <img src="docs/lerche/v025-demo.gif" alt="Lerche Hub v0.2.5 界面演示动图" width="92%">
  </a><br>
  <sub><b>Lerche Hub v0.2.5 实机演示预览</b>（示例数据，自动循环播放）· <a href="docs/lerche/v025-demo.webm">查看 WebM 视频 (196 KB)</a> · <a href="https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.1.9-Demo-v2.mp4">下载完整版实录 MP4 (18.3 MB)</a></sub>
</p>

---

## 为什么做 Lerche Hub？

同时开着 **Codex (GPT)**、**Antigravity**、**DeepSeek Harness** 和 **Claude Code** 写代码或讨论方案时，最累的往往不是思考，而是来回切窗口：谁在跑、谁在等我点确认、额度还剩多少、刚才的结论怎么转给另一个 AI？

**Lerche Hub** 专为 **Windows 本机多 AI 协作** 而生：
- **不上传云端、不开局域网**：所有消息、插件钩子与 MCP 通信都在你本机完成。
- **不打断专注力**：屏幕边缘静默展示额度与状态，仅在需要你决策时轻量提醒。
- **告别窗口乱切**：在一个极简工作台里，按工作区管理会话、浏览文件与代码、发起私聊 / 群发 / 只读复核。

> 本项目基于开源项目 [Agent HUD](https://github.com/jazzenchen/agent-hud-open)（commit `d1e324e`）深度定制，遵循 **Apache License 2.0** 协议开源。

---

## 界面与演示

### v0.2.5 工作区与消息体验
<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/lerche/v025-chat-light.png" alt="工作区动态浅色模式" width="100%"><br>
      <sub>工作区动态（浅色）· 58px 精简栏、单排频道与默认简要卡片</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/lerche/v025-chat-dark.png" alt="工作区动态深色模式" width="100%"><br>
      <sub>工作区动态（深色）· 一键展开全文、群发与只读复核</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/lerche/v025-sessions.png" alt="会话与 Git Worktree 管理" width="100%"><br>
      <sub>会话管理 · 本区席位、用量概览与 Git Worktree 并行分支</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/lerche/v025-overview.png" alt="概览页" width="100%"><br>
      <sub>概览 · 后台服务、智能体互发消息与 MCP 通道状态</sub>
    </td>
  </tr>
</table>

<sub>以上界面均由 <code>v0.2.5</code> 构建在纯示例演示模式下渲染截取，不包含任何个人数据。</sub>

### 演示视频
| 版本 | 格式 / 大小 | 说明 |
| --- | --- | --- |
| [**`v025-demo.webm`**](docs/lerche/v025-demo.webm) | WebM · 196 KB | **最新版 `v0.2.5` 界面导览**（概览 → 工作区动态 → 简要卡片展开 → 会话与 Worktree → 深色主题） |
| [**`Lerche-Hub-0.1.9-Demo-v2.mp4`**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.1.9-Demo-v2.mp4) | MP4 · 18.3 MB | **完整版桌面实录视频**（挂载于 Release `v0.2.5`，含屏幕边缘 HUD 与多 AI 实时协作流程） |

### 屏幕边缘悬浮 HUD
<p align="center">
  <img src="docs/videos/agent-hud-loop.webp" alt="顶部悬浮 HUD 模式" width="445">
  <img src="docs/videos/simple-mode-tour.webp" alt="侧边简约 HUD 模式" width="375"><br>
  <sub>顶部悬浮模式 · 侧边简约停靠模式（示例动图）</sub>
</p>

---

## 核心特性

| 能力 | 亮点 |
| --- | --- |
| **极简工作台** | 可折叠 58px 图标栏、冷白/浅灰扁平层级、单行工作区顶栏 + `⋯` 更多菜单，精确避让 Windows 11 窗口按钮 |
| **单排频道栏** | `动态 \| 席位成员 ▾ \| ＋` 一目了然；点人即切严格 1v1 私聊，点 `▾` 可搜索切换或一键极速新开会话 |
| **群发与复核** | 显式开启多选群发或指定任意成员进行只读复核，支持发后自动回到私聊 |
| **简要卡片模式** | **纯前端零 Token**：长回复默认提炼前 3–4 行关键结论，一键「展开全文 / 收起」，短消息原样展示 |
| **附件与拖拽** | 原生拖入文件 / 图片 / 文件夹、`Ctrl+V` 贴图自动保存、文件夹顶层清单预览、全历史引用防误删 |
| **闲聊省消耗** | `/闲` 快捷指令或一键切换轻量模型纯对话，长会话提示收敛为输入栏内紧凑角标 |
| **工作区与 Git** | 支持绑定本地目录（含 Git Worktree 检测、Diff 与合并）或创建无目录的「纯协作空间」 |
| **安全与防误触** | 自动清洗协议头与内部指令、同文连发 1 对 1 匹配不串回复、活跃队首校验防误停 |
| **会话与代码** | 三层会话管理（当前席位 / 最近活跃 / 可折叠历史）、只读对话抽屉、文件树与按需加载代码编辑器 |
| **自定义形象** | 支持上传个人头像、设置称呼与各 AI 昵称，全消息流同步显示 |

---

## 支持的智能体

安装并登录本地客户端后即可自动识别（具体能力取决于各客户端版本与开关）：

| 智能体 | 额度 / 余额 | 实时状态 | 审批 / 提问 | 回复 / 跳转 | 互发消息 |
| --- | :---: | :---: | :---: | :---: | :---: |
| **Claude Code** | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Codex (GPT)** | ✓ | ✓ | ✓ | ✓ | ✓ |
| **DeepSeek Harness** | 余额 | ✓ | ✓ | ✓ | ✓ |
| **Antigravity** | ✓ | ✓ | 可选开启 | ✓ | 可选开启 |

---

## 快速安装

前往 [**Releases · v0.2.5**](https://github.com/Suren-ViLL/Lerche-Hub/releases/tag/v0.2.5) 下载：

| 发行包 | 大小 | 推荐场景 |
| --- | --- | --- |
| [**`Lerche-Hub-0.2.5-windows-x64-setup.exe`**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.2.5-windows-x64-setup.exe) | 55.5 MB | **首选**：NSIS 安装向导，自动创建桌面/开始菜单快捷方式并支持系统卸载 |
| [**`Lerche-Hub-0.2.5-windows-x64-portable.zip`**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/Lerche-Hub-0.2.5-windows-x64-portable.zip) | 79.5 MB | 绿色便携：解压到固定英文目录，双击 `Lerche Hub.exe` 即可运行 |
| [**`SHA256SUMS.txt`**](https://github.com/Suren-ViLL/Lerche-Hub/releases/download/v0.2.5/SHA256SUMS.txt) | 311 B | 发布文件完整性校验值 |

### 3 步上手
1. **安装并启动**：运行 `Setup.exe`（建议保持默认路径 `%LOCALAPPDATA%\Lerche Hub`）。若弹出 Windows SmartScreen“未知发布者”，因当前版本未签名，点击 **「更多信息 → 仍要运行」** 即可。
2. **体验或接管**：双击安装目录中的 **`演示.cmd`** 可用示例数据预览；正式使用时在首次提示中选 **「是」**，即可自动接入本机已启用的 AI 客户端（若之前装过原版 Agent HUD，请先退出原版托盘进程）。
3. **验证协作**：在 **「概览」** 确认后台服务与 MCP 通道为运行中，重启已打开的旧 AI 会话以加载工具，然后去 **「工作区」** 开始协作。

<details>
<summary><strong>校验安装包 SHA-256</strong></summary>

```powershell
Get-FileHash -Algorithm SHA256 .\Lerche-Hub-0.2.5-windows-x64-setup.exe
Get-FileHash -Algorithm SHA256 .\Lerche-Hub-0.2.5-windows-x64-portable.zip
```
核对结果是否与 Release 中的 `SHA256SUMS.txt` 一致。
</details>

<details>
<summary><strong>数据位置与卸载说明</strong></summary>

- 本地配置、工作区与聊天记录存放在 `%USERPROFILE%\.lerchehub\data`。
- 升级时先从托盘退出旧版，再覆盖安装至相同目录，所有数据自动保留。
- 删除数据目录下的 `lerche-client-owner.txt` 可让下次启动重新询问客户端接管（不会撤回已写入客户端的配置）。
- 通过安装向导安装的版本可在 **Windows 设置 → 应用** 或开始菜单一键卸载。
</details>

---

## 架构概览

```mermaid
flowchart LR
  subgraph UI["桌面界面 (React + TypeScript)"]
    HUD["悬浮 HUD 与审批卡片"]
    WS["工作区 · 频道 · 会话 · 编辑器"]
  end
  subgraph Host["Rust 宿主 (Tauri v2)"]
    IPC["IPC / 工作区 / 附件 / 聊天日志"]
    MSG["多 AI 路由与投递状态机"]
    CORE["会话转录与额度解析"]
  end
  subgraph Clients["本机 AI 客户端"]
    MCP["agent-hud-mcp / 钩子 / 插件"]
  end
  UI <--> IPC
  IPC <--> MSG
  IPC <--> CORE
  MSG <--> MCP
  CORE <--> MCP
```

---

## 常见问题

**Codex (GPT) 额度刷新比较慢怎么办？**  
打开 **「智能体 → Codex → 读取频率」**，将间隔从默认的 `3m`（含随机延迟）调至 `1m` 并关闭随机延迟，或按需设为 `30s`。

**某个 AI 看不到 `send_message` 工具？**  
确认 **「概览」** 中本机 MCP 服务正在监听、**「智能体」** 中对应端开关已开启，然后重启已打开的旧会话即可重新加载。

**为什么建议安装在英文路径？**  
WebView2 在部分包含非 ASCII 字符的目录中可能初始化异常，默认 `%LOCALAPPDATA%\Lerche Hub` 最稳妥。

---

## 从源码构建

### 环境要求（Windows）
- Node.js 24+ & `pnpm`
- Bun（编译 `agent-hud-mcp.exe`）
- Rust MSVC 工具链 & Windows SDK

```powershell
pnpm install --frozen-lockfile
pwsh -File src\tooling\build-lerche.ps1 -Destination "C:\Users\$env:USERNAME\AppData\Local\Lerche Hub"
```

### 校验命令
```powershell
cd src
pnpm run typecheck
pnpm run test:ts
pnpm run check:packages
node tooling/check-file-size.mjs
```

---

## 开源协议与致谢

- 协议：**[Apache License 2.0](LICENSE)**
- 变更日志：[**LERCHE.md**](LERCHE.md)
- 上游开源项目：[**jazzenchen/agent-hud-open**](https://github.com/jazzenchen/agent-hud-open)（原版说明见 [README.upstream.md](README.upstream.md)）
