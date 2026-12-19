<h1 align="center">Lerche Hub</h1>

<p align="center">
  <strong>Windows 本机多 AI 协作桌面中枢 · 悬浮 HUD · 工作区会话与群聊</strong><br>
  基于开源项目 <a href="https://github.com/jazzenchen/agent-hud-open">Agent HUD</a>（Apache License 2.0）深度定制
</p>

<p align="center">
  <a href="https://github.com/Suren-ViLL/Lerche-Hub/releases/latest"><strong>下载最新版（v0.2.5）</strong></a> ·
  <a href="#安装与使用">安装指南</a> ·
  <a href="#演示视频">演示视频</a> ·
  <a href="#核心功能">核心功能</a> ·
  <a href="#从源码构建">从源码构建</a> ·
  <a href="LERCHE.md">变更日志</a> ·
  <a href="README.upstream.md">上游原版说明</a>
</p>

---

## 简介

**Lerche Hub** 是一个面向 **Windows 本机多 AI 协作场景** 的桌面应用。它把你电脑上正在运行的多个 AI 客户端（**Antigravity**、**Codex / GPT**、**DeepSeek Harness**、Claude Code 等）统一汇聚到一个清爽的现代白灰工作台中：

- 屏幕边缘 **悬浮 HUD**：实时查看各端额度、余额、Token 消耗与待审批请求，一键批准/拒绝/回答。
- **工作区 + 多 AI 聊天中心**：按项目空间（或无目录纯协作空间）管理会话、Git Worktree、文件预览，并在单排频道栏中与多个 AI 私聊、群发、指定只读复核。
- **100% 本机优先**：仅通过本机 MCP 服务与各客户端插件/钩子交换消息，无需开放局域网或云端中转；已移除远程同步、手机配对、订阅和自动更新入口。

> **开源声明与致谢**：本项目基于 [jazzenchen/agent-hud-open](https://github.com/jazzenchen/agent-hud-open)（commit `d1e324e`）修改而来，遵循 **Apache License 2.0** 协议开源，完整许可证见 [LICENSE](LICENSE)。飞鸟图标与本地定制功能归本仓库维护，原项目版权归原作者所有。

---

## 下载与安装包

前往 [Releases · v0.2.5](https://github.com/Suren-ViLL/Lerche-Hub/releases/tag/v0.2.5) 下载：

| 文件 | 大小 | 说明 |
| --- | --- | --- |
| **`Lerche-Hub-0.2.5-windows-x64-setup.exe`** | ~58 MB | **推荐**：Windows 安装向导（NSIS MUI2），默认安装到 `%LOCALAPPDATA%\Lerche Hub`，自动创建桌面与开始菜单快捷方式，支持控制面板卸载 |
| **`Lerche-Hub-0.2.5-windows-x64-portable.zip`** | ~83 MB | 绿色便携包，解压到固定目录（建议不含中文路径）后双击 `Lerche Hub.exe` 即可运行 |
| **`Lerche-Hub-0.1.9-Demo-v2.mp4`** | ~19 MB | 功能演示视频（基于 0.1.9 实机录制；0.2.x 新增单排频道栏、简要卡片与白灰极简布局，见下文更新说明） |
| **`SHA256SUMS.txt`** | — | 以上所有发布文件的 SHA-256 校验值 |

> **提示**：当前二进制未进行代码签名，Windows SmartScreen 首次运行可能会提示“未知发布者”，点击「更多信息 → 仍要运行」即可。建议从固定路径（如 `%LOCALAPPDATA%\Lerche Hub\Lerche Hub.exe`）启动，以便稳定管理各 AI 客户端的 MCP / 钩子入口。

---

## 演示视频

在 [Releases · v0.2.5](https://github.com/Suren-ViLL/Lerche-Hub/releases/tag/v0.2.5) 中可直接下载或在线预览 **`Lerche-Hub-0.1.9-Demo-v2.mp4`**。

> 视频录制于 `0.1.9` 版本，展示了桌面 HUD、多 AI 互发、工作区与自然语言消息等核心流程；`0.2.0 – 0.2.5` 在此基础上完成了拖拽/粘贴附件、群发与复核、单排频道栏、简要卡片模式及现代白灰极简 GUI 重构。

---

## 核心功能

### 1. 现代白灰极简工作台（v0.2.4 – v0.2.5）
- **可折叠精简图标栏**：左侧主导航默认收起为 **58px 图标栏**（支持悬浮提示与底部一键展开/收起，记忆折叠状态），工作区页贴边铺满。
- **单行精简顶栏 + `⋯` 更多菜单**：整合工作区名称、视图切换（`会话 / 消息 / 文件 / 成员`）、`简要 / 完整` 切换、搜索框及 `⋯` 菜单（显示原文、本地记录正文、打开目录/终端、复制路径、备注、置顶、归档、清空记录），并精确适配 Windows 11 右上角窗口控制按钮，避免重叠。
- **冷白/浅灰扁平层级**：去除多余水印和套娃边框，支持浅色/深色主题自动切换。

### 2. 工作区、单排频道栏与多 AI 协作（v0.2.0 – v0.2.3）
- **可选目录工作区**：支持关联本地文件夹（含 **Git Worktree** 并行分支检测、Diff 预览与合并）以及无目录的「纯协作空间」。
- **单排极简频道栏**：顶部仅保留 `动态 | 席位成员 ▾ | ＋`，点击成员立即切入 1v1 专属对话（自动退出群发与引用锁定），点 `▾` 可搜索切换已有会话或一键「极速新开」；「动态」汇总本区所有消息与 AI 互发，不会默认全选成员。
- **群发与只读复核**：显式点击「群发 / 复核」可同时向多个在线席位发送消息或指定任意成员只读复核，支持发后自动回到私聊。
- **默认「简要卡片」模式（纯前端零 Token）**：长消息自动提炼前 3–4 行关键结论/要点（跳过协议头与代码块），一键「展开全文 / 收起为简要版」；短消息原样展示，不修改发送给 AI 的提示词。
- **附件与拖拽增强**：支持 Tauri Windows 原生拖放文件/图片/文件夹（左侧工作区栏仅接文件夹，右侧消息区接附件）、`Ctrl+V` 剪贴板截图自动保存、文件夹顶层清单预览、灯箱看图，以及 Rust 侧全历史引用检查防止误删托管附件。
- **自然语言消息与防误停/防串回复**：自动清洗 `[Lerche Hub]` / `[工作区]` / `[闲聊模式]` / Codex 指令等协议头；「原文 / 自然语言」切换标识清晰；基于 `turnId` 稳定认领回复，同文连发 1 对 1 匹配不串线；气泡停止按钮仅对轮次明确的活跃队首消息开放。
- **闲聊省消耗模式 & `/` 快捷指令**：输入 `/闲` 或点击「闲聊」优先切换轻量模型并约束纯对话；一体化输入卡片将长会话 Token 提示收敛为工具栏内的紧凑角标（`XX · 换新`）。
- **自定义用户头像与昵称**：支持上传自定义头像与设置称呼，全消息流同步显示。

### 3. 桌面悬浮 HUD 与审批提醒
- 边缘悬浮窗实时展示各 AI 的额度百分比、重置时间、余额和近期 Token 曲线。
- **前台窗口抑制**：当你正在查看某会话窗口时抑制重复自动弹出，同时保留待审批角标计数。
- **灵活的额度读取频率**：可在「智能体 → Codex → 读取频率」自由调节轮询间隔（`15s` / `30s` / `1m` / `3m` / `5m` ...）。

### 4. 三层会话管理 & 代码预览
- 会话管理页按 **「当前本区席位（去重置顶） → 最近活跃会话 → 可折叠空会话/历史」** 清晰分层。
- 集成只读对话抽屉、文件树浏览器与按需加载的 CodeMirror 编辑器（`ChatPane` 主块约 172 kB）。

---

## 安装与使用

### 方式一：安装包（推荐）
1. 下载 `Lerche-Hub-0.2.5-windows-x64-setup.exe` 并运行向导。
2. 保持默认安装路径 `%LOCALAPPDATA%\Lerche Hub`。
3. 完成后从桌面或开始菜单启动 **Lerche Hub**。

### 方式二：绿色便携包
1. 下载 `Lerche-Hub-0.2.5-windows-x64-portable.zip`。
2. 解压到不含中文的固定目录（如 `C:\Lerche Hub\`）。
3. 确保 `Lerche Hub.exe` 与同目录的 `agent-hud-engine.exe`、`agent-hud-acp.exe`、`agent-hud-mcp.exe` 放在一起，双击 `Lerche Hub.exe` 启动。

### 先体验演示模式
双击目录中的 **`演示.cmd`**（或运行 `Lerche Hub.exe --demo`），仅加载示例数据，不会改动任何本机客户端配置。

### 开启多 AI 协作（MCP / 插件接入）
1. 如果之前运行过原版 Agent HUD，请先在托盘菜单退出原版。
2. 启动 Lerche Hub，首次接管弹窗选择「是」即可为已启用的智能体安装/更新本机钩子、插件与 MCP 入口。
3. 在「概览」确认后台服务、互发消息和 MCP 通道状态；在「智能体」检查各端开关并按提示重启旧会话以加载新工具。

### 数据目录与卸载
- 用户设置与本地聊天记录位于：`%USERPROFILE%\.lerchehub\data`
- 删除该目录下的 `lerche-client-owner.txt` 可在下次启动时重新询问客户端接管选项（不会自动撤回已写入客户端的配置）。
- 通过安装包安装的版本可在 Windows「设置 → 应用 → 已安装的应用」或开始菜单中的「卸载 Lerche Hub」一键卸载。

---

## 常见问题

**Q：为什么 GPT（Codex）额度更新看起来比较慢？**  
A：请在 **「智能体 → Codex → 读取频率」** 检查轮询间隔。默认可能为 `3m` 并开启随机延迟（最慢需等待约 4 分钟），调至 `1m` 并关闭随机延迟（或按需设为 `30s`）即可显著加快刷新。

**Q：升级后某些 AI 找不到 `send_message` 工具？**  
A：请确认「概览」中本机 MCP 服务正在监听，并在「智能体」中确认对应客户端开关已开启，然后重启已打开的旧会话以重新加载 MCP。

**Q：为什么从带中文的路径直接启动偶尔异常？**  
A：WebView2 在部分带非 ASCII 字符的目录中可能出现初始化问题，因此推荐安装至 `%LOCALAPPDATA%\Lerche Hub`。

**Q：校验安装包完整性**  
```powershell
Get-FileHash -Algorithm SHA256 .\Lerche-Hub-0.2.5-windows-x64-setup.exe
Get-FileHash -Algorithm SHA256 .\Lerche-Hub-0.2.5-windows-x64-portable.zip
```
对比 Release 中附带的 `SHA256SUMS.txt` 即可。

---

## 目录结构（核心）

```text
src/
├── apps/
│   ├── desktop/        # Tauri v2 桌面壳层与配置
│   ├── mcp/            # 内置本机 MCP Server（agent-hud-mcp）
│   └── acp/            # ACP 辅助进程（agent-hud-acp）
├── crates/
│   ├── host/           # Rust 宿主（IPC、工作区、附件、聊天日志、Windows 壳层）
│   ├── messaging/      # 多 AI 路由、插话/排队/中断回执状态机
│   ├── agents/         # 各客户端能力表、额度与会话解析
│   ├── core/           # 会话转录与核心数据模型
│   └── platform/       # 本机投递与平台适配
└── packages/
    ├── app/            # 设置窗口、工作区与多 AI 聊天界面（React + TS）
    ├── hud/            # 桌面边缘悬浮 HUD 与提醒卡片
    ├── protocol/       # 前后端共享类型协议
    └── ui/             # 通用基础 UI 组件
```

---

## 从源码构建

### 环境要求（Windows）
- Node.js 24+ 与 `pnpm`
- Bun（编译 `agent-hud-mcp.exe`）
- Rust MSVC 工具链 + Windows SDK

### 构建步骤
```powershell
pnpm install --frozen-lockfile
pwsh -File src\tooling\build-lerche.ps1 -Destination "C:\Users\$env:USERNAME\AppData\Local\Lerche Hub"
```

### 常用校验命令
```powershell
cd src
pnpm run typecheck
pnpm run test:ts
pnpm run check:packages
node tooling/check-file-size.mjs
```

---

## 版本历史与许可证

- 详细变更记录见 [LERCHE.md](LERCHE.md)（当前版本 **`v0.2.5`**）。
- 开源协议：**[Apache License 2.0](LICENSE)**。
- 上游项目：[jazzenchen/agent-hud-open](https://github.com/jazzenchen/agent-hud-open)（原版说明见 [README.upstream.md](README.upstream.md)）。
