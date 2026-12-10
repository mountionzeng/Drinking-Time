---
name: verify-frontend-local
description: 在本地 3000 端口自己开浏览器验证前端改动是否真的可用：真实点击、视口可见性、音频视频真加载、控制台与网络错误区分，以及遇到阻碍时先自己绕再汇报。
whenToUse: 改完前端要确认入口、按钮、时间线或声音是否真的可用，或用户说「没看到 / 没切过去 / 按钮没反应」时。
---

适用：任何"改完要确认前端真的能用"的任务，包括用户说"没看到""没切过去""按钮没反应"。
目标：你自己操控浏览器访问 http://localhost:3000，拿到证据，不让用户点、刷新或截图。

## 先记住一件事

你不需要接入用户右侧的预览面板。面板和你自己开的 Chrome 访问的是同一个 localhost:3000，代码和数据完全一样。
所以"接不进面板"不是理由。自己开一个 Chrome，结论同样有效。

## 遇到阻碍时：先自己绕，绕不过才汇报

工具不通、端口接不进、环境缺东西，这些都是你要解决的问题，不是用户的问题。
处理顺序：

1. 说清楚卡在哪一步，错误原文是什么。
2. 想至少两个自己能做的替代办法（换工具、换端口、自己另开一个浏览器、写个小脚本），选最快的试。
3. 试过至少两种办法都失败，才可以向用户汇报，并且要写明：试了什么、各自的报错、还缺什么。
4. 任何时候都不能把"你来点一下""你发个截图"当作解决办法。

示例：用户的预览面板接不进，办法是自己开 Chrome 访问同一个 localhost:3000。这不需要问用户。

## 第一步：启动带调试端口的 Chrome（约 10 秒）

用独立的临时配置目录，不要用用户日常的 Chrome 配置。

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-verify \
  --window-size=1004,1652 \
  --no-first-run about:blank &
```

检查是否就绪：`curl -s http://127.0.0.1:9222/json/list`，能返回 type 为 page 的条目就可以了。
端口 9222 已被占用时，先 curl 看是不是已有可用的 Chrome，有就直接复用，不要再开。

## 第二步：用 CDP 驱动页面

直接复用已有的 `outputs/cdp.mjs` 和 `outputs/verify-user-path.mjs`。它们用 Node 内置的 fetch 和 WebSocket，不用装依赖。

常用命令：

- 读页面状态：`node outputs/cdp.mjs eval "document.body.innerText.slice(0,500)"`
- 截图：`node outputs/cdp.mjs shot outputs/shots/x.png`
- 设置视口：`Emulation.setDeviceMetricsOverride`，宽高取用户窗口的尺寸
- 打开页面：`Page.navigate`，之后等 5 到 9 秒让页面加载完
- 真实点击：先用 `getBoundingClientRect` 算出元素中心坐标，再发 `Input.dispatchMouseEvent`（mousePressed 加 mouseReleased）

## 第三步：验证规则

1. **用真实点击，不用 `element.click()`。** 遮罩层吞点击这类问题，只有真实坐标点击才能暴露。
2. **判断"可见"要看视口。** 元素存在且 `width > 0`、`height > 0`、在 innerWidth/innerHeight 范围内，才算看得见。DOM 里有但被遮住或在视口外，不算。
3. **声音和视频要真的加载。** 对 audio/video 元素读 `readyState`、`duration`、`currentTime`。调用 `play()` 后等 1 秒，`currentTime` 在前进才算能播放。同时用 `Network` 或 `performance.getEntriesByType('resource')` 查地址的状态码，要求 200 或 206。
4. **控制台异常要收集。** 监听 `Runtime.exceptionThrown`。
5. **ERR_ABORTED 要区分来源。** `preload="none"` 引起的取消不是错误，4xx 和 5xx 才是。
6. **验证要覆盖入口。** 要验证"按钮能用"，就从用户的第一步点起。要验证"功能生效"，可以直接用深链接，并在汇报里写明用了深链接。

## 已知的前端陷阱（《满城》验收实测）

1. **视频工作区带 `chapterId` 时，可见的分镜表是书稿章节，不是故事镜头。** 故事镜头的 `dialogue`、`shotType` 等字段不会显示在这张表里。看到旧文字不等于修改没生效。验证这类字段，先确认你看的是哪一份数据（书稿章节或故事镜头），再决定用什么证据。
2. **预览面板会锁在选中的故事镜头上。** 实测四种方式（矩阵单元格、时间线片段、素材缩略图、聊天聚焦）都没能把预览切到第 3 镜。遇到这种情况，不要重复尝试同一种办法。换用预览之外的证据（接口读回、时间线条目数、DOM 里的数据属性），并在汇报里写明"前端预览未能切到该镜，证据来自 X"。
3. **接口读回一致不等于前端可见。** 汇报里这两项必须分开写，不能合并成"已验证"。

## 第四步：失败了怎么办

- 页面打不开：先跑 `pnpm env:status`。端口 3000 没服务，就告诉用户"主仓库的 dev server 没启动"，不要在 worktree 里另起服务。
- Chrome 起不来：贴出错误原文，换一个端口重试一次。仍然失败，才汇报"我这边无法启动浏览器"和具体报错。
- 某一步失败：记录现象和原因，停下来汇报，不要自己扩大范围去修别的。

## 禁止事项

- 不许说"这一步得你点""请你刷新后截图发我"。
- 不许用"你的截图已经说明问题了"代替自己实测。
- 没复现问题之前不许改代码。
- 不许改与当前任务无关的文件。

## 汇报格式（总共 5 项）

1. 复现条件：窗口尺寸、起始 URL、起始状态
2. 操作步骤：每步点了什么
3. 每步结果：看到了什么（文本数据或截图路径）
4. 结论：可用或不可用，以及原因
5. 改动：改了哪些文件；没改就写"未改动"

## 为什么这样做能对应线上

本地验证的价值，在于线上用户也会走同一条路径：同样的入口、同样的窗口尺寸、同样的真实点击。
所以用户的窗口尺寸和入口要原样复现。只验证"默认桌面尺寸能用"，等于没有验证。

## 本项目实测可复用的流程（2026-12-09）

- 启动：`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --disable-gpu --no-first-run --no-sandbox --window-size=1004,1652 --remote-debugging-port=<空闲端口> --user-data-dir=<会话 outputs 下的临时目录> about:blank`（后台跑）。
- 驱动：Node 内置 `fetch` 取 `/json/list` 的 `webSocketDebuggerUrl`，Node 内置 `WebSocket` 发 CDP；不需要装依赖。顺序：`Page.enable` → `Runtime.enable`（要抓请求再加 `Network.enable`）→ `Emulation.setDeviceMetricsOverride` → `Page.navigate` → 等 9–11 秒 → 真实坐标 `Input.dispatchMouseEvent`（`mousePressed` + `mouseReleased`）→ `Runtime.evaluate` 读状态 / `Page.captureScreenshot` 存证。
- 抓请求用 `Network.requestWillBeSent`。注意 `Page.addScriptToEvaluateOnNewDocument` **只对新文档生效**：已经打开的页面要抓 fetch 就改用 Network 事件，或 reload。
- 进入视频页的稳定路径：关日签（`aria-label="收起回信"`）→ 若没有「剪辑与预览」就点「显示视频」→ 点「剪辑与预览」。版本选择器 `aria-label="切换视频版本"` 决定你看的是「当前剪辑」还是「分镜版 · 全片工作稿」投影。
- 陷阱（已实测）：① 视频页 `workspaceContext` 在投影下是 `book`；② 预览面板会锁在选中的故事镜头上——切不过去就换预览之外的证据；③ DOM 里存在但不在视口内不算可见；④ `playheadMs` 只在暂停/拖动结束时提交，播放中要看 `position.getPlaybackTimeMs()`。
- 汇报分开写三项：**接口读回一致 / 前端可见 / 最终请求文本里出现**。
