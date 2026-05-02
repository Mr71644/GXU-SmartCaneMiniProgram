const plugin = requirePlugin("WechatSI");
const manager = plugin.getRecordRecognitionManager();

Page({
  data: {
    inputValue: '',
    menuVisible: false,
    scrollToId: '',
    currentSessionId: '', // 当前会话的唯一标识
    historyList: [],      // 真实的本地历史列表
    messageList: [],      // 当前显示的聊天气泡
    isRecording: false,   // 是否正在录音中
    wantCancel: false,    // 上滑是否触发取消
    cursorPos: 0          // 光标位置，用于超行时自动滚动到底部
  },

  onLoad() {
    // 页面加载时，去手机内存里读取之前保存的历史记录清单
    const savedHistory = wx.getStorageSync('smartcane_history_list') || [];
    this.setData({ historyList: savedHistory });

    // 初始化语音识别管理器回调
    manager.onStop = (res) => {
      this.setData({ isRecording: false, wantCancel: false });
      if (this._voiceCancelled) {
        this._voiceCancelled = false;
        return;
      }
      const result = res.result || '';
      if (result) {
        this.setData({ inputValue: result, cursorPos: result.length });
      }
    };

    // 实时识别回调：录音过程中持续触发，逐字更新输入框
    manager.onRecognize = (res) => {
      const result = res.result || '';
      if (result) {
        this.setData({ inputValue: result, cursorPos: result.length });
      }
    };

    manager.onError = (res) => {
      this.setData({ isRecording: false, wantCancel: false });
      this._voiceCancelled = false;
      wx.showToast({ title: '识别失败，请重试', icon: 'none' });
    };

    // 默认开启一个新对话
    this.startNewChat();
  },
  // ⚠️ 新增：每次显示这个页面时，通知底部 TabBar 点亮 "AI问答" 图标
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        value: 'qa' // 注意：这个值必须和 custom-tab-bar/index.js 里的对应 value 保持一致
      });
      this.getTabBar().refreshAdminStatus();
    }
  },

  // --- 菜单与记录切换逻辑 ---
  showMenu() {
    this.setData({ menuVisible: true });
  },

  onMenuChange(e) {
    this.setData({ menuVisible: e.detail.visible });
  },

  startNewChat() {
    this.setData({
      menuVisible: false,
      currentSessionId: 'session_' + Date.now(), // 生成一个全新的会话 ID
      messageList: [{
        id: 'init_' + Date.now(),
        role: 'ai',
        text: '您好！我是西智蔗 AI 农业助手，请问有什么可以帮您的？'
      }]
    });
  },

  switchHistory(e) {
    const { id } = e.currentTarget.dataset;
    // 从本地缓存中捞出这通对话的所有气泡
    const savedMessages = wx.getStorageSync(id) || [];

    this.setData({
      menuVisible: false,
      currentSessionId: id,
      messageList: savedMessages,
      scrollToId: savedMessages.length > 0 ? `msg-${savedMessages[savedMessages.length - 1].id}` : ''
    });
    wx.showToast({ title: '记录已加载', icon: 'success' });
  },

  // --- 新增：核心存档函数 ---
  saveCurrentSession(firstUserQuestion) {
    const { currentSessionId, messageList, historyList } = this.data;

    // 1. 保存当前对话的所有气泡到手机内存
    wx.setStorageSync(currentSessionId, messageList);

    // 2. 如果这是一个全新的对话（侧边栏还没有），就生成标题并保存
    const exists = historyList.some(item => item.id === currentSessionId);
    if (!exists && firstUserQuestion) {
      // 截取用户的第一句话作为历史记录的标题（最多12个字）
      const title = firstUserQuestion.length > 12 ? firstUserQuestion.substring(0, 12) + '...' : firstUserQuestion;
      const newList = [{ id: currentSessionId, title }, ...historyList];

      this.setData({ historyList: newList });
      wx.setStorageSync('smartcane_history_list', newList);
    }
  },

  toggleThink(e) {
    const targetId = e.currentTarget.dataset.id;
    const updatedList = this.data.messageList.map(msg => {
      if (msg.id === targetId) return { ...msg, isThinkExpanded: !msg.isThinkExpanded };
      return msg;
    });
    this.setData({ messageList: updatedList });
    this.saveCurrentSession(); // 状态改变也存一下
  },

  // --- 语音交互 ---
  onVoiceStart(e) {
    this.setData({ isRecording: true, wantCancel: false });
    this._voiceCancelled = false;
    this._startTouchY = e.touches[0].clientY;
    manager.start({ lang: "zh_CN" });
  },

  onVoiceMove(e) {
    if (!this.data.isRecording) return;
    const moveY = e.touches[0].clientY;
    const deltaY = this._startTouchY - moveY; // 正值表示上滑
    const wantCancel = deltaY > 80; // 上滑超过80px视为取消
    if (wantCancel !== this.data.wantCancel) {
      this.setData({ wantCancel });
    }
  },

  onVoiceEnd() {
    if (this.data.wantCancel) {
      this._voiceCancelled = true;
    }
    manager.stop();
  },

  onInput(e) {
    this.setData({ inputValue: e.detail.value });
  },

  onSend() {
    const currentText = this.data.inputValue.trim();
    if (!currentText) return;

    this.data.inputValue = '';

    const newUserMsg = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      role: 'user',
      text: currentText
    };

    this.setData({
      messageList: [...this.data.messageList, newUserMsg],
      inputValue: '',
      scrollToId: `msg-${newUserMsg.id}`
    });

    // 判断是不是刚开口说话，触发保存记录和标题
    const isFirstQuestion = this.data.messageList.length === 2;
    this.saveCurrentSession(isFirstQuestion ? currentText : null);

    wx.showLoading({ title: '思考中...' });

    // 构建对话上下文：取最近5条消息，与Web端保持一致
    const chatData = this.data.messageList.slice(-5).map(msg => ({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: msg.text
    }));

    // 发起大模型请求
    const token = wx.getStorageSync('access_token');
    const header = { 'content-type': 'application/json' };
    if (token) header.Authorization = `Bearer ${token}`;

    wx.request({
      url: 'https://sugarcane.gxu.edu.cn/dev-api/agriculture/chat',
      method: 'POST',
      data: JSON.stringify(chatData),
      header,
      success: (res) => {
        wx.hideLoading();
        let finalAnswer = '';

        if (typeof res.data === 'string' && res.data.includes('data:')) {
          // SSE 格式：逐行提取 data: 后的纯文本（与 Web 端一致）
          const lines = res.data.split('\n');
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('data:')) {
              const data = line.substring(5);
              if (data === 'DONE' || data === '[DONE]') continue;
              finalAnswer += data;
            }
          }
        } else if (typeof res.data === 'object' && res.data !== null) {
          // JSON 错误响应（如未登录 401）
          if (res.data.code === 401) {
            wx.showToast({ title: '请先登录', icon: 'none' });
            return;
          }
          finalAnswer = res.data.msg || '服务异常，请稍后重试';
        } else {
          finalAnswer = String(res.data || '返回格式异常');
        }

        finalAnswer = finalAnswer.replace(/\[?DONE\]?/g, '').trim();

        let thinkText = "";
        let mainText = finalAnswer;
        const thinkRegex = /<think[^>]*>([\s\S]*?)<\/think\s*>/;
        const thinkMatch = finalAnswer.match(thinkRegex);
        if (thinkMatch) {
          thinkText = thinkMatch[1].trim();
          mainText = finalAnswer.replace(thinkRegex, '').trim();
        }

        // 清理残留标签和格式伪影
        mainText = mainText.replace(/<[^>]+>/g, '').replace(/###/g, '\n').trim();
        thinkText = thinkText.replace(/<[^>]+>/g, '').replace(/###/g, '\n').trim();

        const newAiMsg = {
          id: Date.now() + Math.floor(Math.random() * 1000),
          role: 'ai',
          think: thinkText,
          isThinkExpanded: false,
          text: mainText || '没有生成有效文字。'
        };

        this.setData({
          messageList: [...this.data.messageList, newAiMsg],
          scrollToId: `msg-${newAiMsg.id}`
        });

        // AI 回答完毕后，将最新的聊天记录存入手机
        this.saveCurrentSession();
      },
      fail: (err) => {
        wx.hideLoading();
        wx.showToast({ title: '网络开小差了', icon: 'none' });
      }

    });
  }
})
