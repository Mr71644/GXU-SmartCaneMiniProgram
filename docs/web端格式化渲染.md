# AI 问答格式化渲染详解

> 本文档梳理了 AI 问答模块对后端返回回答的完整格式化渲染流程，涵盖 8 个 SSE 聊天模块的处理方式。

---

## 一、渲染管线总览

后端通过 SSE 返回的原始文本经过**三层处理**最终呈现在页面上：

```
后端 SSE 返回的原始文本
  例："甘蔗适宜在热带地区种植[8]。\n\n### 参考文献\n[8] 张三. 甘蔗种植技术."
    ↓
┌─────────────────────────────────────────────────┐
│  第一层：formatContent() 预处理                    │
│  对 Markdown 字符串进行操作：                      │
│  - 清理 ### 伪影                                  │
│  - 拆分正文与参考文献区                            │
│  - 重排引用序号                                    │
│  - 过滤伪文献（免责声明等）                        │
│  - 生成 <ol class="ref-list"> HTML               │
│  输出：处理后的 Markdown + HTML 混合字符串          │
└─────────────────────────────────────────────────┘
    ↓
┌─────────────────────────────────────────────────┐
│  第二层：marked() Markdown → HTML 转换             │
│  配置：sanitize: false, breaks: true, gfm: true   │
│  将 Markdown 语法转为 HTML 标签                    │
│  例：## 标题 → <h2>标题</h2>                       │
│     **加粗** → <strong>加粗</strong>               │
└─────────────────────────────────────────────────┘
    ↓
┌─────────────────────────────────────────────────┐
│  第三层：:deep(.markdown-body) CSS 样式            │
│  控制渲染后的 HTML 外观：                           │
│  - 中文排版：首行缩进 2em、两端对齐                 │
│  - 标题统一为 16px 加粗                             │
│  - 参考文献列表 CSS 计数器 [1] [2]...              │
│  - 代码块暗色主题                                   │
│  - 表格、链接等样式                                  │
└─────────────────────────────────────────────────┘
    ↓
  v-html 渲染到页面
```

**触发时机**：在 SSE 流式接收过程中，每收到新数据都会调用 `updateDisplayContent()`，实时执行这三层处理。

```javascript
const updateDisplayContent = () => {
  messages.value[responseIndex].finalContent = formatContent(finalContent)  // 第一层
  // 第二层和第三层在模板中完成：
  // v-html="marked(message.finalContent)"  → 第二层
  // class="markdown-body"                  → 第三层
}
```

---

## 二、第一层：formatContent() 预处理

8 个聊天模块使用了 **4 种不同复杂度**的 formatContent 实现：

### 2.1 完整版（agriculture / smartChat / alumni / paper）

> 使用模块：`agriculture/index.vue`、`smartChat/index.vue`、`alumni/index.vue`、`paper/index.vue`
>
> 这 4 个模块的 formatContent 代码**完全相同**，逐字复制。

#### 完整代码

```javascript
const formatContent = (content) => {
  if (!content) return '';

  // --- 步骤 0：预处理 ---
  // 清理 Markdown 常见伪影
  let formatted = content
    .replace(/---###/g, '\n')           // 合并的分隔线+标题 → 换行
    .replace(/###/g, '\n')             // ### 标记符号 → 换行（模型输出伪影）
    .replace(/\s?-{2,}\s?(\n|$)/g, '$1'); // 移除多余分隔线

  // --- 步骤 1：拆分正文与参考文献区 ---
  const refHeaderRegex = /([\n]|^)\s*(?:##|###|\*\*|Part\s*\d*[:：]?)?\s*(参考文献|References?|参考资料)(?:[:：]|\s)*/i;
  const parts = formatted.split(refHeaderRegex);

  // 没找到参考文献区 → 直接返回，仅做句后换行美化
  if (parts.length < 4) {
    return formatted.replace(/([。！？：])\s*\n(?!\n)/g, '$1\n\n');
  }

  let bodyText = parts[0];    // 正文部分
  const refTitle = parts[2];  // 标题（如"参考文献"）
  const refBody = parts[3];   // 文献列表内容

  // --- 步骤 2：解析参考文献，建立映射并过滤伪文献 ---
  const oldToNewMap = {};      // 旧序号 → 新序号
  const refItems = [];         // 真文献列表
  const footerNotes = [];      // 伪文献（注释/免责声明）
  let currentIndex = 1;

  const rawItems = refBody
    .split(/(?=\[\d+\]|\d+\.\s)/)     // 按 [N] 或 N. 拆分
    .map(item => item.trim())
    .filter(item => item.length > 5);  // 过滤过短项

  rawItems.forEach((item) => {
    const idMatch = item.match(/^\[?(\d+)\]?\.?\s*/);
    if (idMatch) {
      const oldId = idMatch[1];
      let cleanContent = item.replace(/^\[?\d+\]?\.?[\s:：]*/, '').trim();

      // 判断是否为"伪文献"
      const isFakeRef =
        /^(?:---|——|\*\*)\s*(注|注意|Note|Disclaimer)/i.test(cleanContent) ||
        cleanContent.includes('以上文献') ||
        cleanContent.includes('通过学术数据库');

      if (isFakeRef) {
        cleanContent = cleanContent.replace(/^(?:---|——)\s*/, '');
        footerNotes.push(cleanContent);       // 伪文献存入底部注释
      } else {
        oldToNewMap[oldId] = currentIndex;     // 建立旧→新映射
        refItems.push(cleanContent);           // 真文献加入列表
        currentIndex++;
      }
    }
  });

  // --- 步骤 3：根据映射重排正文中的引用序号 ---
  bodyText = bodyText.replace(/\[(\d+)\]/g, (wholeMatch, oldId) => {
    if (oldToNewMap[oldId]) return `[${oldToNewMap[oldId]}]`];  // 映射存在 → 替换
    return wholeMatch;                                           // 映射不存在 → 保留原样
  });

  // --- 步骤 4：重组 HTML ---
  const listHtml = refItems.map(item => `<li>${item}</li>`).join('\n');
  let notesHtml = '';
  if (footerNotes.length > 0) {
    notesHtml = footerNotes.map(note =>
      `<div style="font-size: 12px; color: #999; margin-top: 10px; font-style: italic;">${note}</div>`
    ).join('\n');
  }

  const finalOutput = `${bodyText}\n\n## ${refTitle}\n<ol class="ref-list">\n${listHtml}\n</ol>\n${notesHtml}`;

  // --- 步骤 5：基础格式美化 ---
  return finalOutput
    .replace(/([。！？：])\s*\n(?!\n)/g, '$1\n\n')    // 中文句号后加空行
    .replace(/(\])\s*\n(?!\n)/g, '$1\n\n');           // ] 后加空行
};
```

#### 处理示例

**输入**（AI 原始输出）：
```
甘蔗适宜在热带地区种植[8]，土壤pH值以6.5-7.5为宜[3]。
### 参考文献
[8] 张三. 甘蔗种植技术[M]. 北京: 农业出版社, 2023.
[3] 李四. 土壤酸碱度对甘蔗生长的影响[J]. 农业科学, 2022.
---注：以上内容仅供参考
```

**输出**（经过 formatContent 处理后）：
```html
甘蔗适宜在热带地区种植[1]，土壤pH值以6.5-7.5为宜[2]。

## 参考文献
<ol class="ref-list">
  <li>张三. 甘蔗种植技术[M]. 北京: 农业出版社, 2023.</li>
  <li>李四. 土壤酸碱度对甘蔗生长的影响[J]. 农业科学, 2022.</li>
</ol>
<div style="font-size: 12px; color: #999; margin-top: 10px; font-style: italic;">以上内容仅供参考</div>
```

#### 5 步处理流程图

```
输入：AI 原始 Markdown 文本
  │
  ├─ 步骤 0：预处理
  │   ---### → 换行
  │   ### → 换行
  │   -- → 移除
  │
  ├─ 步骤 1：拆分
  │   按"参考文献"/"References"/"参考资料"标题拆分
  │   → 正文 + 文献列表
  │
  ├─ 步骤 2：解析文献
  │   按 [N] 或 N. 拆分每条文献
  │   ├─ 真文献 → oldToNewMap 映射 + refItems 列表
  │   └─ 伪文献 → footerNotes 数组
  │
  ├─ 步骤 3：重排引用
  │   正文中 [8] → [1], [3] → [2]
  │
  ├─ 步骤 4：重组
  │   正文 + <ol class="ref-list"> + 底部注释
  │
  └─ 步骤 5：美化
      中文标点后加空行，] 后加空行
```

---

### 2.2 增强版（sugarcane）

> 使用模块：`sugarcane/index.vue`

在完整版的基础上**增加了粘性参考文献处理**。

#### 额外的预处理步骤

```javascript
// 处理"粘性参考文献"：标题与前文粘连，没有换行分隔
// 例："甘蔗种植技术。###参考文献[1] 张三..." → 拆开
const stickyRefRegex = /([^\n])\s*(?:##|###|\*\*|)?(参考文献|References?|参考资料|Bibliography)\s*[:：]?\s*(?=\[\d+\]|\d+\.)/gi;
if (stickyRefRegex.test(formatted)) {
  formatted = formatted.replace(stickyRefRegex, '$1\n\n## $2\n');
}

// 处理标点后紧跟的参考文献标题
// 例："...种植技术。参考文献" → "...种植技术。\n\n## 参考文献"
const generalStickyTitleRegex = /([。！？])\s*(?:##|###|\*\*)?(参考文献|References?|参考资料)/g;
formatted = formatted.replace(generalStickyTitleRegex, '$1\n\n## $2');
```

后续步骤 0-5 与完整版完全相同。

---

### 2.3 简化版（informatics / recommend）

> 使用模块：`informatics/index.vue`、`recommend/index.vue`

**一行代码**，仅清理 `###` 伪影，不做参考文献处理。

#### informatics 版

```javascript
const formatContent = (content) => (content || '').replace(/---###/g, '\n').replace(/###/g, '\n');
```

#### recommend 版（函数名不同）

```javascript
const processSpecialFormats = (text) => {
  if (!text) return '';
  return text.replace(/---###/g, '\n').replace(/###/g, '\n');
};
```

**注意**：informatics 的 `updateDisplayContent` 中**甚至没有调用 formatContent**，直接赋值 `finalContent`。`formatContent` 仅在 `mapHistoryMessage`（加载历史消息时）使用。

---

### 2.4 特殊版（therapist）

> 使用模块：`therapist/index.vue`

**没有 formatContent 函数**，使用完全不同的架构。

#### 模型身份过滤

```javascript
const filterModelIdentity = (content) => {
  const patterns = [
    /我是.*通义千问/i,
    /我是.*Qwen/i,
    /阿里巴巴.*大模型/i,
    /通义千问.*大模型/i,
    /我是.*语言模型/i,
    /我是.*AI助手/i,
    /我是.*人工智能/i,
  ];
  let filteredContent = content;
  patterns.forEach((pattern) => {
    filteredContent = filteredContent.replace(pattern, "我是你的心理咨询助手");
  });
  return filteredContent;
};
```

**作用**：将 AI 模型的自我介绍（如"我是通义千问"）替换为"我是你的心理咨询助手"。

#### 渲染函数

```javascript
const renderMarkdown = (content) => {
  if (!content) return "";
  return marked(content);  // 直接 marked()，无额外预处理
};
```

#### 处理流程

```
SSE 流式数据
  → filterModelIdentity() 替换模型身份文字
  → 直接存入 message.content
  → 模板中 renderMarkdown() 即 marked() 转 HTML
```

---

## 三、第二层：marked() Markdown → HTML 转换

### 配置

```javascript
marked.setOptions({
  sanitize: false,   // 允许原始 HTML（formatContent 生成的 <ol> 等）
  breaks: true,      // 单个换行 → <br>
  gfm: true          // GitHub Flavored Markdown（表格、任务列表等）
})
```

### 模板使用方式

7 个模块使用三元表达式：

```html
<div class="markdown-body" v-html="message.finalContent ? marked(message.finalContent) : marked(message.content)"></div>
```

- `finalContent` 存在（流式接收中或接收完毕）→ 渲染格式化后的内容
- `finalContent` 为空（占位状态）→ 渲染原始 content（显示"思考中..."）

### recommend 的条件分支方式

```html
<div v-if="message.finalContent" class="markdown-body" v-html="marked(message.finalContent)"></div>
<div v-else-if="!message.thinkingContent" class="markdown-body" v-html="marked(message.content)"></div>
```

### therapist 的不同类名

```html
<div v-if="message.role === 'bot'" class="bot-message-content" v-html="renderMarkdown(message.content)"></div>
<div v-else>{{ message.content }}</div>
```

---

## 四、第三层：CSS 样式控制

### 4.1 完整版 CSS（agriculture / smartChat / alumni / paper）

```scss
:deep(.markdown-body) {
  font-size: 15px;
  line-height: 1.8;
  color: #2c3e50;
  word-break: break-word;
  text-align: justify;          // 两端对齐（中文排版）

  // 正文首行缩进 2 字符
  p {
    text-indent: 2em;
    margin-bottom: 12px;
  }

  // 重置非段落元素的缩进
  li, li p, blockquote, h1, h2, h3, h4, h5, h6, pre, table {
    text-indent: 0 !important;
  }

  // 参考文献列表 CSS 计数器
  .ref-list {
    list-style-type: none;
    counter-reset: ref-counter;
    padding-left: 0;
  }
  .ref-list li {
    display: flex;
    align-items: flex-start;
    font-size: 14px;
    margin-bottom: 12px;
  }
  .ref-list li::before {
    counter-increment: ref-counter;
    content: "[" counter(ref-counter) "]";  // 自动生成 [1] [2] ...
    font-weight: bold;
    margin-right: 12px;
    min-width: 32px;
    flex-shrink: 0;
  }

  // 标题统一为 16px 加粗
  h1, h2, h3, h4, h5, h6 {
    font-size: 16px !important;
    font-weight: bold !important;
    margin: 12px 0 !important;
    border: none !important;
    line-height: 1.5 !important;
  }

  // 代码块暗色主题
  pre {
    background: #282c34;
    color: #abb2bf;
    padding: 16px;
    border-radius: 8px;
    overflow-x: auto;
    margin: 10px 0;
    code { background: transparent; padding: 0; color: inherit; }
  }

  // 行内代码
  code {
    background: #f3f4f4;
    padding: 2px 4px;
    border-radius: 4px;
    color: #c7254e;
  }

  // 表格
  table { display: block; width: 100%; overflow-x: auto; border-collapse: collapse; }
}
```

### 4.2 smartChat 额外样式

在完整版基础上增加：

```scss
th, td { border: 1px solid #dfe2e5; padding: 6px 13px; }
img { max-width: 100%; height: auto; }
```

### 4.3 sugarcane 额外样式

在完整版基础上增加：

```scss
th, td { border: 1px solid #dfe2e5; padding: 8px 13px; }
ul, ol { padding-left: 20px; margin-bottom: 12px; }
table { margin-bottom: 16px; }
```

### 4.4 简化版 CSS（informatics / recommend）

```scss
:deep(.markdown-body) {
  font-size: 15px;
  line-height: 1.7;        // 比完整版稍窄
  color: #2c3e50;
  word-break: break-word;
  // 注意：无 text-align、无 text-indent、无 .ref-list

  h1, h2, h3, h4, h5, h6 {
    font-size: 16px !important;
    font-weight: bold !important;
    margin: 12px 0 !important;
    border: none !important;
    line-height: 1.5 !important;
  }

  pre { background: #282c34; color: #abb2bf; padding: 16px; border-radius: 8px; overflow-x: auto; }
  table { display: block; width: 100%; overflow-x: auto; border-collapse: collapse; }
}
```

### 4.5 therapist CSS

使用 `.bot-message-content` 而非 `.markdown-body`，紫色主题：

```scss
.bot-message-content { word-wrap: break-word; }

:deep(.bot-message-content p) { margin: 0.8em 0; line-height: 1.6; }
:deep(.bot-message-content ul),
:deep(.bot-message-content ol) { margin: 0.5em 0; padding-left: 20px; }
:deep(.bot-message-content a) { color: #9b59b6; text-decoration: none; }   // 紫色链接
:deep(.bot-message-content strong) { font-weight: 600; }
```

---

## 五、思考过程的渲染

AI 回复中的 `<think...>...</think >` 标签内容被单独渲染为可折叠的"深度思考"块：

```html
<div v-if="message.thinkingContent" class="thinking-block">
  <div class="thinking-header" @click="toggleThinking(index)">
    <span :class="['status-dot', { 'finished': !message.isThinking }]"></span>
    <span class="thinking-text">
      {{ message.isThinking ? '深度思考中' : '已深度思考' }}
      {{ message.thinkingTime > 0 ? `(${message.thinkingTime}s)` : '' }}
    </span>
    <span class="collapse-arrow">{{ message.isThinkingCollapsed ? '▼' : '▲' }}</span>
  </div>
  <div class="thinking-body" v-show="!message.isThinkingCollapsed"
       v-html="marked(message.thinkingContent)"></div>
</div>
```

CSS 样式：

```scss
.thinking-block {
  margin-bottom: 12px;
  background-color: #f9fafc;
  border: 1px dashed #dcdfe6;    // 虚线边框
  border-radius: 8px;
  overflow: hidden;
}

.thinking-header {
  display: flex; align-items: center; justify-content: space-between;
  background: #f2f6fc;
  padding: 6px 12px;
  font-size: 12px; color: #666;
  cursor: pointer; user-select: none;
}

.status-dot {
  width: 8px; height: 8px;
  background: #409eff;              // 思考中：蓝色
  border-radius: 50%;
  margin-right: 8px;
  animation: pulse 1.5s infinite;   // 脉冲动画
}

.status-dot.finished {
  animation: none;
  background-color: #ccc;           // 思考完成：灰色
}

@keyframes pulse {
  0%   { opacity: 0.5; box-shadow: 0 0 0 0 rgba(64, 158, 255, 0.4); }
  50%  { opacity: 1;   box-shadow: 0 0 0 4px rgba(64, 158, 255, 0.1); }
  100% { opacity: 0.5; box-shadow: 0 0 0 0 rgba(64, 158, 255, 0.4); }
}

.thinking-body {
  padding: 12px;
  border-top: 1px dashed #e5e5e5;
  color: #888; font-size: 13px;
  line-height: 1.6;
}
```

---

## 六、推荐芯片渲染

AI 回复完成后，在气泡下方显示推荐问题（仅部分模块）：

```html
<div v-if="message.type === 'response' && message.isTypingDone && !message.isThinking"
     class="recommendations-container">
  <div v-for="(question, qIndex) in recommendations" :key="qIndex"
       class="recommendation-item" @click="handleRecommendation(question)">
    {{ question }}
  </div>
</div>
```

CSS：

```scss
.recommendations-container {
  margin-top: 15px;
  display: flex; flex-wrap: wrap; gap: 8px;
}

.recommendation-item {
  padding: 6px 14px;
  background-color: #f0f9ff;
  border: 1px solid #cceeff;
  border-radius: 16px;
  cursor: pointer;
  transition: all 0.2s;
  color: #006699;
  font-size: 13px;
  &:hover {
    background-color: #e0f2fe;
    border-color: #bae6fd;
  }
}
```

---

## 七、各模块差异对比总表

| 特性 | agriculture | smartChat | sugarcane | paper | alumni | informatics | recommend | therapist |
|------|-------------|-----------|-----------|-------|--------|-------------|-----------|-----------|
| **formatContent** | 完整版 | 完整版 | 增强版 | 完整版 | 完整版 | 简化版 | 简化版 | 无 |
| **参考文献解析** | 有 | 有 | 有 | 有 | 有 | 无 | 无 | 无 |
| **粘性文献修复** | 无 | 无 | 有 | 无 | 无 | 无 | 无 | 无 |
| **伪文献过滤** | 有 | 有 | 有 | 有 | 有 | 无 | 无 | 无 |
| **引用序号重排** | 有 | 有 | 有 | 有 | 有 | 无 | 无 | 无 |
| **模型身份过滤** | 无 | 无 | 无 | 无 | 无 | 无 | 无 | 有 |
| **思考内容显示** | 显示 | 显示 | 显示 | 显示 | 显示 | 显示 | 显示 | 隐藏 |
| **CSS 丰富度** | 完整 | 完整+ | 完整+ | 完整 | 完整 | 简化 | 简化 | 独立（紫色） |
| **首行缩进** | 2em | 2em | 2em | 2em | 2em | 无 | 无 | 无 |
| **两端对齐** | 有 | 有 | 有 | 有 | 有 | 无 | 无 | 无 |
| **`.ref-list` 计数器** | 有 | 有 | 有 | 有 | 有 | 无 | 无 | 无 |
| **推荐芯片** | 3 个 | 4 个 | 2 个 | 3 个 | 无 | 4 个 | 3 个 | 无 |
| **代码完全相同于** | — | agriculture | — | agriculture | agriculture | — | informatics | — |

---

## 八、关键文件索引

| 文件 | formatContent 行号 | updateDisplayContent 行号 | .markdown-body CSS 行号 |
|------|-------------------|--------------------------|------------------------|
| `views/ai/agriculture/index.vue` | 114-212 | 437-443 | 733-783 |
| `views/ai/smartChat/index.vue` | 144-242 | 497-504 | 854-945 |
| `views/ai/sugarcane/index.vue` | 111-203 | 445-452 | 751-843 |
| `views/ai/paper/index.vue` | 114-212 | 452-458 | 758-821 |
| `views/ai/alumni/index.vue` | 114-212 | 434-440 | 729-779 |
| `views/ai/informatics/index.vue` | 113（单行） | 337-342 | 627-644 |
| `views/ai/recommend/index.vue` | 89-92（processSpecialFormats） | 346-351 | 641-658 |
| `views/ai/therapist/index.vue` | 无（用 filterModelIdentity） | — | 540-565（.bot-message-content） |
