# Agriculture 农业知识问答模块 — 实现详解

> 本文档详细梳理了 `agriculture` 模块 AI 问答的完整实现，包括数据流、API 层、视图层逻辑、SSE 流式处理、参考文献格式化、会话持久化等。
>
> 涉及文件：
> - `src/api/ai/agriculture.js` — API 接口层
> - `src/views/ai/agriculture/index.vue` — 视图与交互层
>
> 依赖的共享模块：
> - `src/api/ai/conversations.js` — 会话历史 CRUD
> - `src/utils/request.js` — 共享 Axios 实例
> - `src/utils/auth.js` — Token 管理

---

## 一、整体数据流

```
┌─────────────────────────────────────────────────────────────────────┐
│  用户输入                                                            │
│    ↓                                                                │
│  submitInput()                                                      │
│    ├─ push 用户消息到 messages 数组                                   │
│    ├─ saveConversation('user', 内容) → 保存到后端                     │
│    ├─ 取最近 5 条消息构造请求体 [{ role, content }, ...]              │
│    ├─ push AI 占位消息（isThinking: true）                           │
│    ↓                                                                │
│  handleSSEStream(requestData)                                       │
│    ↓                                                                │
│  getAgricultureChat(requestData, { isStream: true, ... })           │
│    ↓  POST /dev-api/agriculture/chat                                │
│    ↓  独立 Axios 实例，responseType: 'text'                         │
│    ↓  onDownloadProgress 回调逐步接收                                │
│    ↓                                                                │
│  Vite 代理 → http://10.19.182.53:8080 → Java 后端 → 大语言模型       │
│    ↓  SSE 格式逐 token 返回：                                        │
│    ↓    data:Hello                                                  │
│    ↓    data:世界                                                    │
│    ↓    data:<think...>思考内容</think >                             │
│    ↓    data:最终回答                                                │
│    ↓    data:DONE                                                   │
│    ↓                                                                │
│  onProgress 回调                                                    │
│    ├─ 截取新数据，按行解析 data: 前缀                                 │
│    ↓                                                                │
│  processPendingData()                                               │
│    ├─ 扫描 <think...> 和 </think > 标签                              │
│    ├─ 思考内容 → thinkingContent                                     │
│    ├─ 最终回答 → finalContent                                        │
│    ↓                                                                │
│  updateDisplayContent()                                             │
│    ├─ finalContent → formatContent()（参考文献处理）                  │
│    ├─ → marked()（Markdown → HTML）                                  │
│    ├─ → v-html 渲染到模板                                            │
│    ├─ scrollToBottom() 自动滚动                                      │
│    ↓                                                                │
│  收到 data:DONE                                                     │
│    ├─ isProcessing = false                                          │
│    └─ saveConversation('assistant', accumulatedContent)             │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 二、API 层 (`src/api/ai/agriculture.js`)

### 函数签名

```javascript
export const getAgricultureChat = (chat, options = {}) => { ... }
```

### 参数

| 参数 | 类型 | 说明 |
|------|------|------|
| `chat` | object | 请求体，通常为 `[{ role: 'user'|'assistant', content: '...' }]` |
| `options.isStream` | boolean | 是否使用 SSE 流式模式 |
| `options.signal` | AbortSignal | 用于中断请求 |
| `options.onProgress` | Function | `onDownloadProgress` 回调，接收流式数据 |

### SSE 流式模式

当 `options.isStream === true` 时：

```javascript
// 1. 创建独立 Axios 实例（绕过共享 request 的响应拦截器）
const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_APP_BASE_API,  // '/dev-api'
  timeout: 300000,  // 5 分钟
})

// 2. 手动构建请求头
const headers = {
  'Content-Type': 'application/json',
}
if (getToken()) {
  headers['Authorization'] = 'Bearer ' + getToken()
}

// 3. 发送请求
return axiosInstance.post('/agriculture/chat', chat, {
  headers,
  signal: options.signal,            // AbortController 信号
  responseType: 'text',              // 接收原始文本（非 JSON）
  onDownloadProgress: options.onProgress  // 流式数据回调
})
```

**为什么不用共享 `request()`？**
共享 `request` 的响应拦截器会解析 JSON `{ code, data, msg }`，但 SSE 返回的是原始文本流，必须绕过拦截器。

### 普通 REST 模式

当 `options.isStream` 为 falsy 时：

```javascript
return request({
  url: '/agriculture/chat',
  method: 'post',
  data: chat
})
```

---

## 三、视图层 (`src/views/ai/agriculture/index.vue`)

### 3.1 响应式状态

```javascript
const userInput = ref('')          // 用户输入文本
const messages = ref([])           // 消息数组
const chatBoxRef = ref(null)       // 聊天区域 DOM 引用
const userScrolled = ref(false)    // 用户是否手动滚动过
const isProcessing = ref(false)    // 是否正在生成中
const abortController = ref(null)  // AbortController，用于中断请求
const conversationId = ref(...)    // 会话 UUID（从 localStorage 读取）
const conversationName = ref('')   // 会话名称
const recommendations = ref([...]) // 3 条推荐问题
```

### 消息对象结构

每条消息是一个普通对象，字段如下：

```javascript
{
  type: 'user' | 'response',       // 消息类型
  content: '',                      // 原始内容
  displayContent: '',               // 显示内容（用户消息用）
  isTypingDone: false,              // 是否生成完毕
  isThinking: false,                // 是否正在思考
  isThinkingCollapsed: false,       // 思考块是否折叠
  thinkingContent: '',              // 思考过程内容
  finalContent: '',                 // 最终回答内容（经 formatContent 处理）
  thinkingTime: 0                   // 思考耗时（秒）
}
```

---

### 3.2 页面初始化流程

```
onMounted()
  ↓
  resolveConversationId()
    → 检查路由参数 route.params.cid 或 route.query.cid
    → 有值：设置为当前 conversationId，返回 true
    → 无值：返回 false
  ↓
  ┌─ 有 cid ─────────────────────────┐
  │ getConversations(cid)            │
  │   → 成功：mapHistoryMessage()    │
  │     逐条解析历史消息               │
  │     还原 <think/> 标签内容         │
  │   → 失败或为空：                   │
  │     清除 cid，显示欢迎消息         │
  └──────────────────────────────────┘
  ┌─ 无 cid ─────────────────────────┐
  │ ensureConversationId()           │
  │   → 生成新 UUID                   │
  │   → 存入 localStorage             │
  │ showWelcomeMessage()             │
  │   → push 一条 AI 欢迎消息         │
  └──────────────────────────────────┘
```

### mapHistoryMessage — 历史消息解析

```javascript
const mapHistoryMessage = (item) => {
  const content = item?.content || ''

  // 用户消息：直接返回
  if (item?.role === 'user') {
    return { content, type: 'user', displayContent: content }
  }

  // AI 消息：检查是否包含思考过程
  const hasThinkingProcess = content.includes('<think') && content.includes('</think')

  if (hasThinkingProcess) {
    // 提取思考内容和最终回答
    const thinkingMatch = content.match(/<think([\s\S]*?)<\/think>/)
    const thinkingContent = thinkingMatch ? thinkingMatch[1] : ''
    const finalContent = content.replace(/<think[\s\S]*?<\/think>/, '').trim()

    return {
      content, type: 'response',
      isTypingDone: true, isThinking: false,
      isThinkingCollapsed: false,
      thinkingContent: formatContent(thinkingContent),
      finalContent: formatContent(finalContent),
      thinkingTime: 0
    }
  }

  // 无思考过程的消息
  return {
    content, type: 'response',
    displayContent: formatContent(content),
    isTypingDone: true, isThinking: false
  }
}
```

---

### 3.3 提交流程

```javascript
const submitInput = async () => {
  // 1. 校验
  if (!userInput.value.trim()) { ElMessage.error('请输入内容'); return }
  if (isProcessing.value) { ElMessage.warning('AI 正在思考'); return }

  // 2. 标记处理中
  isProcessing.value = true

  // 3. 保存并显示用户消息
  const userQuestion = userInput.value
  messages.value.push({ content: userQuestion, type: 'user', displayContent: userQuestion })
  saveConversation('user', userQuestion)

  // 4. 构造请求体：取最近 5 条消息作为上下文
  const requestData = messages.value.slice(-5).map(msg => ({
    role: msg.type === 'user' ? 'user' : 'assistant',
    content: msg.finalContent || msg.content
  }))

  // 5. 清空输入，push AI 占位消息
  userInput.value = ''
  messages.value.push({
    content: '思考中...',
    type: 'response',
    isTypingDone: false,
    isThinking: true,
    thinkingContent: '',
    finalContent: '',
    isThinkingCollapsed: false
  })

  // 6. 发起 SSE 流式请求
  await handleSSEStream(requestData)
}
```

---

### 3.4 SSE 流式处理核心（handleSSEStream）

#### 阶段一：排队安抚

```javascript
let queueTimer = setTimeout(() => {
  if (!hasReceivedData) {
    ElMessage({ message: '当前咨询人数较多', type: 'warning', duration: 5000 })
    // 注意：不中断请求，仅提示
  }
}, 30000)  // 30 秒超时
```

#### 阶段二：接收数据（onProgress 回调）

```javascript
const onProgress = (progressEvent) => {
  if (progressEvent.currentTarget.response.length > 0) {

    // 首次收到数据：清除排队定时器，初始化消息状态
    if (!hasReceivedData) {
      clearTimeout(queueTimer)
      hasReceivedData = true
      messages.value[responseIndex].isThinking = false
      messages.value[responseIndex].thinkingContent = ''
      messages.value[responseIndex].finalContent = ''
    }

    // 截取本次新增的数据
    const newData = progressEvent.currentTarget.response.substring(buffer.length)
    buffer = progressEvent.currentTarget.response

    // 按行解析 SSE 数据
    const lines = newData.split('\n')
    for (const line of lines) {
      if (line.startsWith('data:')) {
        const data = line.substring(5)
        if (data === 'DONE') {
          // 流结束
          messages.value[responseIndex].isTypingDone = true
          messages.value[responseIndex].isThinking = false
          isProcessing.value = false
          saveConversation('assistant', accumulatedContent)
        } else {
          // 累积内容并处理
          accumulatedContent += data
          pendingData += data
          processPendingData()
          updateDisplayContent()
        }
      }
    }
  }
}
```

#### 阶段三：分离思考与回答（processPendingData）

后端返回的文本中，思考过程被 `<think...>` 和 `</think >` 标签包裹：

```
data:<think type="deep">
data:让我分析一下这个问题...
data:首先需要考虑...
data:</think >
data:根据分析，以下是建议...
```

处理逻辑是一个状态机：

```javascript
const processPendingData = () => {
  // 1. 查找 <think 标签开始
  let thinkStartIndex = pendingData.indexOf('<think')
  while (thinkStartIndex !== -1) {
    isThinking = true
    messages.value[responseIndex].isThinking = true
    if (thinkingStartTime === 0) thinkingStartTime = Date.now()

    // 标签前的内容属于最终回答
    if (thinkStartIndex > 0)
      finalContent += pendingData.substring(0, thinkStartIndex).replace(/###/g, '\n')

    // 跳过 <think 标签（7 个字符）
    pendingData = pendingData.substring(thinkStartIndex + 7)
    thinkStartIndex = pendingData.indexOf('<think')
  }

  // 2. 查找 </think > 标签结束
  let thinkEndIndex = pendingData.indexOf('</think')
  while (thinkEndIndex !== -1) {
    // 标签前的内容属于思考过程
    if (thinkEndIndex > 0)
      thinkingContent += pendingData.substring(0, thinkEndIndex).replace(/###/g, '\n')

    // 跳过 </think > 标签（8 个字符）
    pendingData = pendingData.substring(thinkEndIndex + 8)
    isThinking = false
    messages.value[responseIndex].isThinking = false
    messages.value[responseIndex].isThinkingCollapsed = true  // 自动折叠

    // 计算思考耗时
    if (thinkingStartTime > 0)
      messages.value[responseIndex].thinkingTime = Math.round((Date.now() - thinkingStartTime) / 1000)

    thinkEndIndex = pendingData.indexOf('</think')
  }

  // 3. 剩余内容根据当前状态分配
  if (pendingData.length > 0) {
    let processed = pendingData.replace(/###/g, '\n')
    if (isThinking) thinkingContent += processed
    else finalContent += processed
    pendingData = ''
  }
}
```

状态转换图：

```
                  <think...>
  [非思考模式] ──────────────→ [思考模式]
       ↑                          │
       │    </think >             │
       └──────────────────────────┘
  
  非思考模式：内容 → finalContent
  思考模式：内容 → thinkingContent
```

#### 阶段四：格式化与渲染（updateDisplayContent）

```javascript
const updateDisplayContent = () => {
  if (finalContent.trim()) {
    messages.value[responseIndex].content = ''  // 清除占位文字
  }
  messages.value[responseIndex].thinkingContent = thinkingContent
  messages.value[responseIndex].finalContent = formatContent(finalContent)
  scrollToBottom()
}
```

模板中通过 `marked()` 渲染：

```html
<!-- 思考过程 -->
<div v-show="!message.isThinkingCollapsed" v-html="marked(message.thinkingContent)"></div>

<!-- 最终回答 -->
<div class="markdown-body" v-html="message.finalContent ? marked(message.finalContent) : marked(message.content)"></div>
```

#### 阶段五：流结束或中断

```javascript
// 正常结束（收到 data:DONE）已在 onProgress 中处理

// 用户手动停止
const stopGeneration = () => {
  if (abortController.value) {
    abortController.value.abort()  // 触发 CanceledError
    abortController.value = null
  }
  isProcessing.value = false
  const lastMsg = messages.value[messages.value.length - 1]
  if (lastMsg) {
    lastMsg.isTypingDone = true
    lastMsg.isThinking = false
  }
}

// 异常处理（在 handleSSEStream catch 中）
catch (error) {
  clearTimeout(queueTimer)
  if (error.name === 'CanceledError' || error.code === 'ERR_CANCELED') {
    console.log('生成已停止')
    return  // 用户主动中断，静默处理
  }
  console.error('请求失败', error)
  messages.value[messages.value.length - 1].content = '请求失败，请稍后重试'
  isProcessing.value = false
  abortController.value = null
}
```

---

### 3.5 参考文献格式化（formatContent）

这是 agriculture 模块独有的复杂格式化函数，处理 AI 回复中的学术引用。

#### 输入示例

```markdown
甘蔗适宜在热带和亚热带地区种植[8]，土壤pH值以6.5-7.5为宜[3]。

### 参考文献
[8] 张三. 甘蔗种植技术[M]. 北京: 农业出版社, 2023.
[3] 李四. 土壤酸碱度对甘蔗生长的影响[J]. 农业科学, 2022.
---注：以上内容仅供参考
```

#### 处理流程

```
1. 预处理
   清理 ### 伪影：### → 换行
   清理多余分隔线：-- → 移除

2. 拆分正文与参考文献区
   按"参考文献"/"References"/"参考资料"标题拆分
   结果：[正文, 分隔符, 标题, 文献列表]

3. 解析文献列表
   按 [N] 或 N. 拆分每条文献
   对每条文献判断是否为"伪文献"：
     - 以 "---注："、"注意"、"Note"、"Disclaimer" 开头
     - 包含"以上文献"、"通过学术数据库"
   伪文献 → 存入 footerNotes 数组（不编号）
   真文献 → 建立旧序号→新序号映射，存入 refItems

   示例映射：{ 8: 1, 3: 2 }
   footerNotes: ["以上内容仅供参考"]

4. 重排正文引用序号
   [8] → [1]  (映射存在)
   [3] → [2]  (映射存在)
   [5] → [5]  (映射不存在，保留原样)

5. 重组 HTML
   正文 + "## 参考文献" + <ol class="ref-list"> + 底部注释
```

#### 输出示例

```html
甘蔗适宜在热带和亚热带地区种植[1]，土壤pH值以6.5-7.5为宜[2]。

## 参考文献
<ol class="ref-list">
  <li>张三. 甘蔗种植技术[M]. 北京: 农业出版社, 2023.</li>
  <li>李四. 土壤酸碱度对甘蔗生长的影响[J]. 农业科学, 2022.</li>
</ol>
<div style="font-size: 12px; color: #999; font-style: italic;">以上内容仅供参考</div>
```

#### 配套 CSS

模板中的 `.ref-list` 使用 CSS 计数器生成 `[1]`、`[2]` 格式的编号：

```css
.ref-list {
  list-style-type: none;
  counter-reset: ref-counter;
  padding-left: 0;
}
.ref-list li::before {
  counter-increment: ref-counter;
  content: "[" counter(ref-counter) "]";
  font-weight: bold;
  margin-right: 12px;
  min-width: 32px;
}
```

---

### 3.6 会话持久化

#### 保存流程

```javascript
const saveConversation = (role, content) => {
  if (!content) return
  ensureConversationId()  // 确保 UUID 存在

  const name = conversationName.value || content  // 会话名取首条消息
  if (!conversationName.value) {
    conversationName.value = name
  }

  // 调用后端 API 保存
  addConversations({
    conversationId: conversationId.value,
    role,                     // 'user' 或 'assistant'
    content,                  // 消息原始内容（含 <think/> 标签）
    name,                     // 会话名称
    moduleType: 'AGRICULTURE_KNOWLEDGE'
  })
}
```

#### 会话 ID 管理

```javascript
// 生成新 UUID 并存入 localStorage
const ensureConversationId = () => {
  if (!conversationId.value) {
    conversationId.value = uuidv4()
    localStorage.setItem('agricultureConversationId', conversationId.value)
  }
}

// 从路由参数中解析会话 ID（用于从历史记录跳转）
const resolveConversationId = () => {
  const incomingCid = route.params.cid || route.query.cid
  if (incomingCid && incomingCid !== ':cid') {
    conversationId.value = incomingCid
    localStorage.setItem('agricultureConversationId', incomingCid)
    return true
  }
  return false
}
```

#### 存储位置

| 数据 | 存储位置 | 说明 |
|------|---------|------|
| 会话 ID | `localStorage('agricultureConversationId')` | 单条，当前会话 |
| 会话消息 | 后端数据库（`POST /ai/conversations`） | 每条消息单独保存 |
| 会话列表 | 后端数据库（`GET /ai/conversations/list`） | history 页面读取 |

---

### 3.7 UI 渲染结构

```
┌──────────────────────────────────────────┐
│  .gpt-container (全屏弹性布局)             │
│  背景图: agri2.jpg                         │
│  ┌──────────────────────────────────────┐ │
│  │  .chat-scroll-area (可滚动消息区)     │ │
│  │  半透明背景 rgba(244,248,251,0.7)    │ │
│  │                                      │ │
│  │  用户消息行 (.message-row.user)       │ │
│  │    ┌────┐  ┌──────────┐              │ │
│  │    │ 头像│  │ 白色气泡   │ (右对齐)    │ │
│  │    └────┘  └──────────┘              │ │
│  │                                      │ │
│  │  AI 消息行 (.message-row.response)    │ │
│  │    ┌────┐  ┌──────────────────┐      │ │
│  │    │校徽 │  │ .thinking-block  │      │ │
│  │    └────┘  │  ● 深度思考 (5s)  ▲ │      │ │
│  │            │  思考内容...       │      │ │
│  │            │ .markdown-body    │      │ │
│  │            │  最终回答内容      │      │ │
│  │            │ .recommendations   │      │ │
│  │            │  [推荐1] [推荐2]   │      │ │
│  │            └──────────────────┘      │ │
│  └──────────────────────────────────────┘ │
│  ┌──────────────────────────────────────┐ │
│  │  .footer-input-wrapper (固定底部)     │ │
│  │  ┌────────────────────────┬────┐     │ │
│  │  │  textarea (胶囊形输入框) │ 发送│     │ │
│  │  └────────────────────────┴────┘     │ │
│  │  农业建议由 AI 生成，请结合当地气候...  │ │
│  └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

---

## 四、与其他聊天模块的差异

| 特性 | agriculture | smartChat | therapist | informatics |
|------|-------------|-----------|-----------|-------------|
| **欢迎消息** | AI 欢迎语 | 昵称+建议卡片网格 | 免责声明 | 无 |
| **推荐芯片** | 3 个 | 4 个 | 无 | 4 个 |
| **formatContent** | 完整版（参考文献解析） | 完整版 | 无 | 简化版（仅 ### 替换） |
| **排队超时** | 30s | 30s | 20s | 10s |
| **moduleType** | `AGRICULTURE_KNOWLEDGE` | `SMART_CHAT` | 无（不保存） | `BIOINFORMATICS` |
| **背景** | `agri2.jpg` | 纯色 `#f4f7f9` | 紫色渐变 | `biology.jpg` |
| **上下文消息数** | 5 | 5 | 5 | 5 |
| **localStorage 降级** | 无 | 有（try-catch 写入） | 无 | 无 |
| **思考内容** | 显示 | 显示 | 隐藏（丢弃） | 显示 |
| **输入组件** | textarea | textarea | input | textarea |
| **新建对话按钮** | 无 | 有 | 无 | 无 |

---

## 五、关键文件索引

| 文件 | 行号范围 | 内容 |
|------|---------|------|
| `api/ai/agriculture.js` | 1-38 | API 接口定义 |
| `views/ai/agriculture/index.vue` | 1-70 | 模板（HTML 结构） |
| 同上 | 72-106 | 导入与状态定义 |
| 同上 | 107-111 | Enter 键处理 |
| 同上 | 113-212 | `formatContent()` 参考文献格式化 |
| 同上 | 214-243 | `mapHistoryMessage()` 历史消息解析 |
| 同上 | 245-260 | `ensureConversationId()` / `resolveConversationId()` |
| 同上 | 262-276 | `saveConversation()` 会话保存 |
| 同上 | 278-287 | `showWelcomeMessage()` 欢迎消息 |
| 同上 | 289-336 | 滚动控制与页面初始化 |
| 同上 | 344-466 | `handleSSEStream()` SSE 流式处理核心 |
| 同上 | 469-495 | `submitInput()` 提交逻辑 |
| 同上 | 497-509 | `stopGeneration()` 停止生成 |
| 同上 | 519-784 | SCSS 样式 |
