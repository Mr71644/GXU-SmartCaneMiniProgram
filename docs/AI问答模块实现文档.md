# AI 问答模块实现文档

## 概述

AI 问答是 SmartCane 小程序的五个主 Tab 页之一（路径 `pages/qa/index`），提供农业领域的 AI 对话能力。核心特性包括：

- SSE 流式传输，逐字输出 AI 回答
- 深度思考过程展示（解析 `<think/>` 标签，可折叠）
- 语音输入（微信同声传译插件）
- 多会话管理与本地持久化
- AI 回答 Markdown 格式化渲染

---

## 涉及文件

| 文件 | 作用 |
|------|------|
| `pages/qa/index.js` | 全部逻辑：SSE 请求、流式解析、格式化、会话管理 |
| `pages/qa/index.wxml` | 页面模板：消息列表、输入区、历史侧栏 |
| `pages/qa/index.less` | 样式：气泡、布局、录音动画 |
| `pages/qa/index.json` | 组件注册：8 个 TDesign 组件 |
| `miniprogram_npm/tdesign-miniprogram/chat-markdown/` | TDesign Markdown 渲染组件（`marked.Lexer` → WXML） |
| `api/request.js` | 通用请求工具（**QA 页面未使用**，独立调用 `wx.request`） |

---

## 1. 请求发送

### 1.1 API 端点

```
POST https://sugarcane.gxu.edu.cn/dev-api/agriculture/chat
```

> 注意：该地址与 `api/request.js` 中的 `BASE_URL`（`https://subtropagri.gxu.edu.cn/dev-api`）不同。QA 页面绕过了统一的请求封装，直接使用 `wx.request`。

### 1.2 请求构建（`onSend` 方法，第 265-468 行）

```
用户点击发送 → 输入校验 → 构建消息列表 → 构建上下文 → 发起 wx.request
```

**输入校验：**

```js
// 空内容检查
if (!currentText) return;
// 登录检查
if (!wx.getStorageSync('access_token')) { /* 提示请先登录 */ return; }
// 防止重复发送
if (this.data.isStreaming) { /* 提示 AI 正在回复中 */ return; }
```

**请求头构建：**

```js
const token = wx.getStorageSync('access_token');
const header = { 'content-type': 'application/json' };
if (token) header.Authorization = `Bearer ${token}`;
```

直接从本地缓存读取 RuoYi JWT Token，注入 `Authorization` 头。

**请求参数：**

```js
wx.request({
  url: 'https://sugarcane.gxu.edu.cn/dev-api/agriculture/chat',
  method: 'POST',
  data: JSON.stringify(chatData),   // 序列化的对话上下文
  header,
  enableChunked: true,              // 关键：启用 SSE 流式接收
  success(res) { ... },
  fail() { ... }
});
```

`enableChunked: true` 是微信小程序启用 SSE 的关键参数，使 `onChunkReceived` 回调逐块接收 `ArrayBuffer`。

---

## 2. 上下文与记忆

### 2.1 对话上下文

```js
const chatData = newList.slice(-5).map(msg => ({
  role: msg.role === 'user' ? 'user' : 'assistant',
  content: msg.text
}));
```

- **滑动窗口**：仅取最近 **5 条消息**发送给后端（`.slice(-5)`）
- **格式**：标准 OpenAI 兼容的 `[{ role, content }]` 数组
- **角色映射**：`user` 保持不变，`ai` 映射为 `assistant`
- **无系统提示词**：`chatData` 中不含 `system` 消息，由后端控制 System Prompt

### 2.2 多会话管理

**会话标识：**

```js
currentSessionId: 'session_' + Date.now()
```

每次新建对话生成唯一 Session ID。

**会话存储结构：**

| 存储键 | 内容 |
|--------|------|
| `session_<timestamp>` | 该会话的完整 `messageList` 数组 |
| `smartcane_history_list` | 所有会话的索引数组 `[{ id, title }]` |

**消息对象结构：**

```js
// 用户消息
{ id: <timestamp+random>, role: 'user', text: '<用户输入>' }

// AI 消息
{ id: <timestamp+random>, role: 'ai', text: '<AI回答>', think: '<思考过程>', isThinkExpanded: false }
```

### 2.3 会话生命周期

```
onLoad()
  ├── 加载 smartcane_history_list → historyList
  ├── 初始化语音识别回调
  └── startNewChat() → 生成新 sessionId + 初始问候消息

用户发送第一条消息
  └── saveCurrentSession(首条问题) → 创建历史记录条目（标题取前12字）

流式回答完成
  └── saveCurrentSession() → 更新本地存储中的消息列表

切换历史会话
  └── switchHistory() → 从本地存储加载该会话的 messageList

新建对话
  └── startNewChat() → 重置 sessionId 和 messageList
```

**注意**：所有会话数据存储在客户端 `wx.setStorageSync` 中，**无服务端持久化**。

---

## 3. SSE 流式传输

### 3.1 数据流总览

```
wx.request (enableChunked: true)
       │
       ▼ onChunkReceived(ArrayBuffer)
  ab2str() ─── UTF-8 解码为字符串
       │
       ▼
  processLines() ─── 解析 SSE "data:" 协议行
       │
       ▼
  processTags() ─── 状态机分离 <think/> 与正文
       │
       ├── thinkContent（思考过程）
       └── mainContent（正文回答）
       │
       ▼
  scheduleUpdate() ─── 80ms 节流更新 UI
       │
       ▼
  finalize() ─── 最终格式化 + 保存会话
```

### 3.2 二进制解码：`ab2str(buf)`（第 5-30 行）

微信 `onChunkReceived` 返回原始 `ArrayBuffer`，需手动 UTF-8 解码：

```js
function ab2str(buf) {
  // 遍历字节流，根据 UTF-8 首字节判断字符长度（1-4 字节）
  // 手动处理：ASCII (1B)、中文 (3B)、emoji/生僻字 (4B + surrogate pair)
}
```

支持完整的 Unicode 范围，包括 BMP 之外的四字节字符（使用代理对降级）。

### 3.3 SSE 行解析：`processLines(text)`（第 382-407 行）

```
lineBuffer 累积原始文本
  → split('\n') 按行切割，保留未完成的尾部
  → 逐行处理：
      跳过非 "data:" 开头的行
      → 提取 data: 后的内容
      → 忽略终止信号 "DONE" / "[DONE]"
      → 首次收到数据时清除 "思考中..." 占位文本
      → 空字符串 → 段落分隔（\n\n）
      → 非空 → 传入 processTags()
      → scheduleUpdate() 节流更新 UI
```

### 3.4 Think 标签状态机：`processTags(data)`（第 342-379 行）

后端在回答中嵌入 `<think ...>推理过程</think/>` 标签，用于展示 AI 的思考过程。状态机处理跨 Chunk 的标签分割：

```
状态：isInThink = false（默认）
  │
  ├── 遇到 "<think" → 之前的内容 → mainContent，进入 think 状态
  │
  └── 无 "<think" → 全部内容 → mainContent

状态：isInThink = true
  │
  ├── 遇到 "</think" → 之前的内容 → thinkContent，退出 think 状态
  │
  └── 无 "</think" → 全部内容 → thinkContent
```

`while (remaining.length > 0)` 循环确保一段文本中的多个标签都能被正确处理。

### 3.5 UI 节流更新：`scheduleUpdate()`（第 328-339 行）

```js
// 每 80ms 最多执行一次 setData
function scheduleUpdate() {
  if (updateTimer) return;
  updateTimer = setTimeout(() => {
    updateTimer = null;
    self.setData({
      [`messageList[${aiIdx}].text`]: formatContent(htmlToMarkdown(mainContent)),
      [`messageList[${aiIdx}].think`]: htmlToMarkdown(thinkContent).replace(/###/g, '\n\n'),
      [`messageList[${aiIdx}].isThinkExpanded`]: isInThink && thinkContent.length > 0,
      scrollToId: `msg-${aiMsgId}`
    });
  }, 80);
}
```

- 使用路径表达式 `messageList[${aiIdx}].text` 实现**局部更新**，避免整个列表的 diff 开销
- 思考内容在流式阶段自动展开，完成后折叠
- 自动滚动到最新消息

### 3.6 流结束处理：`finalize()`（第 410-427 行）

```
1. 清除节流定时器
2. 对 mainContent 执行最终格式化：formatContent(htmlToMarkdown(mainContent))
3. 对 thinkContent 执行最终格式化：htmlToMarkdown(thinkContent)
4. 空回答降级为 "没有生成有效文字。"
5. 折叠思考区域（isThinkExpanded = false）
6. 重置 isStreaming = false
7. 保存会话到本地存储
```

`success` 回调中：若未收到任何 SSE 数据，检查是否为 401 错误；否则调用 `finalize()`。

`fail` 回调中：显示 "网络开小差了"，重置状态。

---

## 4. 返回格式化

### 4.1 HTML → Markdown：`htmlToMarkdown(html)`（第 33-49 行）

后端返回的内容可能包含 HTML 标签，而渲染组件 `t-chat-markdown` 仅支持 Markdown，因此需要先转换：

| HTML 标签 | 转换为 |
|-----------|--------|
| `<h1>` ~ `<h6>` | `#` ~ `######` |
| `<p>` | 内容 + 双换行 |
| `<br>` | `\n` |
| `<strong>` / `<b>` | 纯文本（已去除 `**`） |
| `<em>` / `<i>` | `*斜体*` |
| `<del>` / `<s>` | `~~删除线~~` |
| `<code>` | `` `代码` `` |
| `<a href>` | `[文字](链接)` |
| `<li>` | `- 列表项` |
| `<ul>` / `<ol>` | 换行 |
| 其他所有标签 | 移除 |

### 4.2 内容后处理：`formatContent(content)`（第 52-121 行）

在 `htmlToMarkdown` 之后执行，处理以下场景：

```
1. 清理分隔符 → "---###" 和 "###" 替换为换行
2. 去除水平线 → "--" 替换为换行
3. 去除 ** 加粗标记
4. 检测参考文献段落 → 匹配 "参考文献"/"References" 等标题
5. 分离正文和参考文献
6. 过滤虚假引用 → 去除"注"、"注意"、免责声明等
7. 重编号引用 → 正文中的 [N] 映射到新序号
8. 重建参考文献列表 → "- [1] 文献内容"
9. 中文排版优化 → 在 。！？： 后添加段落间距
```

### 4.3 Markdown 渲染：`t-chat-markdown` 组件

最终处理后的 Markdown 字符串传递给 TDesign 的 `<t-chat-markdown>` 组件：

```
Markdown 字符串
  → marked.Lexer 解析为 AST（token 数组）
  → chat-markdown-node 递归渲染为原生 WXML 组件

支持的节点类型：
  heading / paragraph / list / text / em / del / link
  code / codespan / blockquote / table / image / hr / br
```

每个节点渲染为带 CSS 类的 `<view>` 或 `<text>`，而非微信的 `<rich-text>`。加粗通过 `font-weight: 700` 实现，斜体通过 `font-style: italic`。

### 4.4 思考内容渲染

思考过程的格式化较简单：

```js
htmlToMarkdown(thinkContent).replace(/###/g, '\n\n')
```

仅做 HTML → Markdown 转换和标题清理，不做参考文献等复杂处理。

---

## 5. 语音输入

### 5.1 插件与初始化

```js
// 页面顶部（第 1-3 行）
const plugin = requirePlugin('WechatSI');
const manager = plugin.getRecordRecognitionManager();
```

使用微信同声传译插件（`app.json` 中声明版本 0.3.1），获取录音识别管理器。

### 5.2 交互流程

```
长按麦克风 → onVoiceStart()
  ├── 设置 isRecording = true
  ├── 记录触摸起始 Y 坐标
  └── manager.start({ lang: 'zh_CN' })

手指滑动 → onVoiceMove()
  └── 上滑 > 80px → wantCancel = true → 显示取消提示

手指松开 → onVoiceEnd()
  ├── wantCancel → _voiceCancelled = true（忽略识别结果）
  └── manager.stop()

识别回调：
  manager.onRecognize → 实时中间结果 → 更新输入框
  manager.onStop → 最终结果 → 更新输入框
  manager.onError → 提示"识别失败，请重试"
```

### 5.3 视觉反馈

- 长按时：麦克风按钮出现绿色脉冲光环动画（CSS `micPulse` 关键帧）
- 识别中：浮层显示波形动画（7 个 `wave-dot` 条形，交错缩放动画）
- 上滑取消：显示红色"松开手指取消识别"提示

---

## 6. 页面结构（WXML）

```
qa-container
├── t-navbar（标题栏，左侧"历史"按钮）
├── t-popup（左侧滑出历史面板）
│   ├── 新对话按钮
│   └── 历史记录列表（t-cell-group）
├── scroll-view.chat-list（消息滚动区）
│   └── wx:for messageList
│       ├── AI 消息：头像（左）+ 气泡（白色）
│       │   ├── think-box（可折叠思考过程）
│       │   └── t-chat-markdown（正文）
│       └── 用户消息：气泡（绿色）+ 头像（右）
├── recording-overlay（录音波形浮层，条件显示）
└── .input-area（底部输入栏，fixed 定位）
    ├── 麦克风按钮（长按触发）
    ├── textarea（自动增高）
    └── 发送按钮
```

---

## 7. 关键设计决策

| 决策 | 说明 |
|------|------|
| 绕过 `api/request.js` | SSE 需要 `enableChunked` 和 `onChunkReceived`，通用请求工具不支持 |
| 硬编码 API 地址 | `sugarcane.gxu.edu.cn` 与通用 `subtropagri.gxu.edu.cn` 不同，可能是 AI 服务独立部署 |
| 滑动窗口 5 条上下文 | 平衡上下文质量与请求体积，避免超出 Token 限制 |
| 客户端持久化 | 所有会话存在 `wx.setStorageSync`，无服务端数据库 |
| 80ms 节流更新 | SSE 高频推送时避免 `setData` 过载 |
| 手写 UTF-8 解码器 | 微信 `onChunkReceived` 返回 `ArrayBuffer`，无内置文本解码 |
| 闭包变量管理流状态 | `mainContent`、`thinkContent`、`isInThink` 等通过闭包在 `onSend` 内共享 |
