# CLAUDE.md

本文件为 Claude Code (claude.ai/code) 在本仓库中工作时提供指导。

## 项目概述

SmartCane（西智蔗）是一个面向甘蔗农业的微信小程序，由广西大学开发。集成了物联网农田监控、AI 智能问答、病害图像识别、甘蔗品种浏览等功能。

- **框架**：微信小程序（原生）
- **UI 组件库**：TDesign Mini Program v1.11.2
- **AppID**：`wxeb02b24ec83f0be3`
- **基础库版本**：3.15.0
- **后端**：RuoYi Java 服务 + Python/FastAPI 病害识别 + 独立物联网平台

## 开发命令

```bash
npm install                    # 安装依赖
npm run lint                   # ESLint 检查
npm run lint:fix               # 自动修复 ESLint + Prettier 格式化
```

安装依赖后，在**微信开发者工具**中打开项目，执行 **工具 → 构建 npm** 将包编译到 `miniprogram_npm/`。无需单独的构建步骤，微信开发者工具会处理 ES6 转译、Less 编译和代码压缩。项目未配置测试套件。

## 架构

### 双重认证体系

应用管理两套独立的认证系统：
- **RuoYi JWT**：Token 存储在本地缓存的 `access_token` 中，由 `api/request.js` 注入为 `Authorization: Bearer <token>`。401 响应强制重新登录。
- **物联网平台**：`pages/mannger/index.js` 中使用硬编码凭据调用不同的 API 地址获取独立 Token。

### API 层

`api/request.js` 提供统一的 `request(url, method, data, options)` 函数，基础地址为 `https://subtropagri.gxu.edu.cn/dev-api`。无需认证的接口（验证码、登录、注册）需传入 `options.headers.isToken: false`。

部分页面绕过该封装直接调用 `wx.request`/`wx.uploadFile`：AI 问答页（SSE 流式传输）、病害识别页（文件上传）、管理页（物联网平台）、天气（和风天气 API）。

### 自定义 TabBar

五个标签页：首页(home)、AI问答(qa)、病害识别(disease)、管理(mannger)、我的(my)。每个标签页**必须**在 `onShow()` 中同步高亮状态：

```js
if (typeof this.getTabBar === 'function' && this.getTabBar()) {
  this.getTabBar().setData({ value: 'qa' });
}
```

TabBar 组件位于 `custom-tab-bar/`。注意 `mannger` 是 "manager" 的拼写错误，但已贯穿整个代码库，不要重命名。

### 分包结构

低频页面采用分包加载以加快首屏速度：login、loginCode、search、my/info-edit、dataCenter、setting、release，以及 packageAdmin（基于 ECharts 的数据分析页）。

### AI 问答 (pages/qa)

聊天界面通过 SSE 流式请求 `/ai/api/knowledge`。解析 `<think/>` 标签实现可折叠的推理过程展示。所有聊天记录存储在客户端本地缓存中，按会话 ID 索引——无服务端持久化。

### 病害识别 (pages/disease)

通过 `wx.uploadFile` 将图片上传至 Python/FastAPI 后端 `/image/api/image`。返回病害名称、置信度、症状、病因、后果及防治建议。

### 静态数据

首页的品种列表、公告列表及详情页内容均为 JavaScript 硬编码数据，非 API 获取。`mock/` 目录的基础设施已存在但处于禁用状态（在 `app.js` 中已注释）。

## 关键约定

- **ESLint**：airbnb-base + prettier 配置。`no-console` 为 error（请使用 `console.warn`/`console.error`）。`no-unused-vars` 和 `no-undef` 已关闭。微信全局变量（`wx`、`App`、`Page`、`Component`、`getApp`、`requirePlugin` 等）已加入白名单。
- **样式**：使用 Less，共享变量定义在 `/variable.less`。品牌蓝色 `#0052d9`。页面背景色 `#f3f3f3`，内容区背景 `#fff`。
- **路径别名**：`~/*` 映射到项目根目录（在 `app.json` 的 resolveAlias 中配置）。
- **Toast 行为**：需要 Toast 提示的页面引入 `behaviors/useToast.js` 中的 `useToastBehavior`，调用 `this.onShowToast('#t-toast', message)`。
- **CI**：GitHub Actions 仅运行 lint 检查，在 PR 到 `main` 和 `develop` 分支时触发（Node 18）。
