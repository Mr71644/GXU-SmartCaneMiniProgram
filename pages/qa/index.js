const plugin = requirePlugin("WechatSI");
const manager = plugin.getRecordRecognitionManager();

// ArrayBuffer → UTF-8 String（用于 onChunkReceived 的逐块解码）
function ab2str(buf) {
  const bytes = new Uint8Array(buf);
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      result += String.fromCharCode(b1);
    } else if ((b1 & 0xE0) === 0xC0) {
      result += String.fromCharCode(((b1 & 0x1F) << 6) | (bytes[i++] & 0x3F));
    } else if ((b1 & 0xF0) === 0xE0) {
      result += String.fromCharCode(((b1 & 0x0F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F));
    } else if ((b1 & 0xF8) === 0xF0) {
      const cp = ((b1 & 0x07) << 18) | ((bytes[i++] & 0x3F) << 12)
        | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F);
      if (String.fromCodePoint) {
        result += String.fromCodePoint(cp);
      } else {
        // surrogate pair fallback
        cp -= 0x10000;
        result += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
      }
    }
  }
  return result;
}

// HTML → Markdown（后端返回 <p>/<b> 等标签，t-chat-markdown 不支持 HTML）
function htmlToMarkdown(html) {
  if (!html) return '';
  let md = html;
  md = md.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, text) =>
    '\n' + '#'.repeat(parseInt(level)) + ' ' + text.trim() + '\n');
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
  md = md.replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');
  md = md.replace(/<(?:del|s)[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, '~~$1~~');
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  md = md.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  md = md.replace(/<\/?[uo]l[^>]*>/gi, '\n');
  md = md.replace(/<[^>]+>/g, '');
  return md;
}

// 格式化 AI 回答内容（对齐 web 端 agriculture 完整版 formatContent）
function formatContent(content) {
  if (!content) return '';

  let formatted = content
    .replace(/---###/g, '\n')
    .replace(/###/g, '\n')
    .replace(/\s?-{2,}\s?(\n|$)/g, '$1');

  const refHeaderRegex = /([\n]|^)\s*(?:##|###|\*\*|Part\s*\d*[:：]?)?\s*(参考文献|References?|参考资料)(?:[:：]|\s)*/i;
  const parts = formatted.split(refHeaderRegex);

  if (parts.length < 4) {
    return formatted;
  }

  let bodyText = parts[0];
  const refTitle = parts[2];
  const refBody = parts[3];

  const oldToNewMap = {};
  const refItems = [];
  const footerNotes = [];
  let currentIndex = 1;

  const rawItems = refBody
    .split(/(?=\[\d+\]|\d+\.\s)/)
    .map(item => item.trim())
    .filter(item => item.length > 5);

  rawItems.forEach((item) => {
    const idMatch = item.match(/^\[?(\d+)\]?\.?\s*/);
    if (idMatch) {
      const oldId = idMatch[1];
      let cleanContent = item.replace(/^\[?\d+\]?\.?[\s:：]*/, '').trim();

      const isFakeRef =
        /^(?:---|——|\*\*)\s*(注|注意|Note|Disclaimer)/i.test(cleanContent) ||
        cleanContent.includes('以上文献') ||
        cleanContent.includes('通过学术数据库');

      if (isFakeRef) {
        cleanContent = cleanContent.replace(/^(?:---|——)\s*/, '');
        footerNotes.push(cleanContent);
      } else {
        oldToNewMap[oldId] = currentIndex;
        refItems.push(cleanContent);
        currentIndex++;
      }
    }
  });

  bodyText = bodyText.replace(/\[(\d+)\]/g, (wholeMatch, oldId) => {
    if (oldToNewMap[oldId]) return `[${oldToNewMap[oldId]}]`;
    return wholeMatch;
  });

  const refListMd = refItems.map((item, idx) => `- **[${idx + 1}]** ${item}`).join('\n');
  let notesMd = '';
  if (footerNotes.length > 0) {
    notesMd = footerNotes.map(note => `*${note}*`).join('\n');
  }

  let result = `${bodyText}\n\n## ${refTitle}\n\n${refListMd}`;
  if (notesMd) result += `\n\n${notesMd}`;

  return result;
}

// Markdown → HTML（供 rich-text 组件渲染，原生支持 <strong> 加粗）
function markdownToHtml(md) {
  if (!md) return '';
  let html = md;
  html = html.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(?<!\*)\*([^*]+?)\*(?!\*)/g, '<em>$1</em>');
  html = html.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
  html = html.replace(/^#{1,6}\s+(.+)$/gm, '<strong>$1</strong>');
  html = html.replace(/^- (.+)$/gm, '• $1');
  html = html.replace(/`([^`]+)`/g, '<span style="background:#f3f3f3;padding:0 4px;border-radius:4px;font-size:0.85em">$1</span>');
  html = html.replace(/\n/g, '<br>');
  return html;
}

Page({
  data: {
    inputValue: '',
    menuVisible: false,
    scrollToId: '',
    currentSessionId: '',
    historyList: [],
    messageList: [],
    isRecording: false,
    wantCancel: false,
    cursorPos: 0,
    isStreaming: false
  },

  onLoad() {
    const savedHistory = wx.getStorageSync('smartcane_history_list') || [];
    this.setData({ historyList: savedHistory });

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

    this.startNewChat();
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ value: 'qa' });
      this.getTabBar().refreshAdminStatus();
    }
  },

  onUnload() {
    if (this._requestTask) {
      this._requestTask.abort();
      this._requestTask = null;
    }
  },

  showMenu() {
    this.setData({ menuVisible: true });
  },

  onMenuChange(e) {
    this.setData({ menuVisible: e.detail.visible });
  },

  startNewChat() {
    this.setData({
      menuVisible: false,
      currentSessionId: 'session_' + Date.now(),
      messageList: [{
        id: 'init_' + Date.now(),
        role: 'ai',
        text: '您好！我是西智蔗 AI 农业助手，请问有什么可以帮您的？'
      }]
    });
  },

  switchHistory(e) {
    const { id } = e.currentTarget.dataset;
    const savedMessages = wx.getStorageSync(id) || [];
    this.setData({
      menuVisible: false,
      currentSessionId: id,
      messageList: savedMessages,
      scrollToId: savedMessages.length > 0 ? `msg-${savedMessages[savedMessages.length - 1].id}` : ''
    });
    wx.showToast({ title: '记录已加载', icon: 'success' });
  },

  saveCurrentSession(firstUserQuestion) {
    const { currentSessionId, messageList, historyList } = this.data;
    wx.setStorageSync(currentSessionId, messageList);
    const exists = historyList.some(item => item.id === currentSessionId);
    if (!exists && firstUserQuestion) {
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
    this.saveCurrentSession();
  },

  onVoiceStart(e) {
    this.setData({ isRecording: true, wantCancel: false });
    this._voiceCancelled = false;
    this._startTouchY = e.touches[0].clientY;
    manager.start({ lang: "zh_CN" });
  },

  onVoiceMove(e) {
    if (!this.data.isRecording) return;
    const moveY = e.touches[0].clientY;
    const deltaY = this._startTouchY - moveY;
    const wantCancel = deltaY > 80;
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
    if (!wx.getStorageSync('access_token')) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    if (this.data.isStreaming) {
      wx.showToast({ title: 'AI 正在回复中', icon: 'none' });
      return;
    }

    this.data.inputValue = '';

    const newUserMsg = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      role: 'user',
      text: currentText
    };

    const aiMsgId = Date.now() + Math.floor(Math.random() * 1000) + 1;
    const newAiMsg = {
      id: aiMsgId,
      role: 'ai',
      think: '',
      isThinkExpanded: false,
      text: '思考中...'
    };

    const newList = [...this.data.messageList, newUserMsg, newAiMsg];
    const aiIdx = newList.length - 1;

    this.setData({
      messageList: newList,
      inputValue: '',
      scrollToId: `msg-${aiMsgId}`,
      isStreaming: true
    });

    const isFirstQuestion = newList.filter(m => m.role === 'user').length === 1;
    this.saveCurrentSession(isFirstQuestion ? currentText : null);

    // 构建对话上下文
    const chatData = newList.slice(-5).map(msg => ({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: msg.text
    }));

    const token = wx.getStorageSync('access_token');
    const header = { 'content-type': 'application/json' };
    if (token) header.Authorization = `Bearer ${token}`;

    // 流式状态（闭包变量）
    let lineBuffer = '';
    let thinkContent = '';
    let mainContent = '';
    let isInThink = false;
    let hasReceivedData = false;
    let updateTimer = null;

    const self = this;

    // 节流更新 UI（80ms 一次）
    function scheduleUpdate() {
      if (updateTimer) return;
      updateTimer = setTimeout(() => {
        updateTimer = null;
        self.setData({
          [`messageList[${aiIdx}].text`]: markdownToHtml(formatContent(htmlToMarkdown(mainContent))),
          [`messageList[${aiIdx}].think`]: htmlToMarkdown(thinkContent).replace(/###/g, '\n\n'),
          [`messageList[${aiIdx}].isThinkExpanded`]: isInThink && thinkContent.length > 0,
          scrollToId: `msg-${aiMsgId}`
        });
      }, 80);
    }

    // 处理 <think/> 标签的状态机
    function processTags(data) {
      let remaining = data;
      while (remaining.length > 0) {
        if (!isInThink) {
          const thinkStart = remaining.indexOf('<think');
          if (thinkStart !== -1) {
            mainContent += remaining.substring(0, thinkStart);
            const afterTag = remaining.substring(thinkStart + 6);
            const gtIdx = afterTag.indexOf('>');
            if (gtIdx !== -1) {
              isInThink = true;
              remaining = afterTag.substring(gtIdx + 1);
            } else {
              remaining = '';
            }
          } else {
            mainContent += remaining;
            remaining = '';
          }
        } else {
          const thinkEnd = remaining.indexOf('</think');
          if (thinkEnd !== -1) {
            thinkContent += remaining.substring(0, thinkEnd);
            const afterTag = remaining.substring(thinkEnd + 7);
            const gtIdx = afterTag.indexOf('>');
            if (gtIdx !== -1) {
              isInThink = false;
              remaining = afterTag.substring(gtIdx + 1);
            } else {
              remaining = '';
            }
          } else {
            thinkContent += remaining;
            remaining = '';
          }
        }
      }
    }

    // 处理 SSE 数据行
    function processLines(text) {
      lineBuffer += text;
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop();

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.substring(5);
        if (data === 'DONE' || data === '[DONE]' || data === '') continue;
        // console.warn('[SSE data]', data);
        if (!hasReceivedData) {
          hasReceivedData = true;
          mainContent = '';
          self.setData({ [`messageList[${aiIdx}].text`]: '' });
        }

        processTags(data);
        scheduleUpdate();
      }
    }

    // 最终清理并保存
    function finalize() {
      clearTimeout(updateTimer);
      updateTimer = null;

      mainContent = markdownToHtml(formatContent(htmlToMarkdown(mainContent))).trim();
      thinkContent = htmlToMarkdown(thinkContent).replace(/###/g, '\n\n').trim();

      self.setData({
        [`messageList[${aiIdx}].text`]: mainContent || '没有生成有效文字。',
        [`messageList[${aiIdx}].think`]: thinkContent,
        [`messageList[${aiIdx}].isThinkExpanded`]: false,
        scrollToId: `msg-${aiMsgId}`,
        isStreaming: false
      });

      self._requestTask = null;
      self.saveCurrentSession();
    }

    this._requestTask = wx.request({
      url: 'https://subtropagri.gxu.edu.cn/dev-api/agriculture/chat',
      method: 'POST',
      data: JSON.stringify(chatData),
      header,
      enableChunked: true,
      success(res) {
        if (!hasReceivedData) {
          // 没有收到 SSE 数据，检查是否为 JSON 错误响应
          if (res.data && typeof res.data === 'object') {
            if (res.data.code === 401) {
              clearTimeout(updateTimer);
              self.setData({
                [`messageList[${aiIdx}].text`]: '',
                isStreaming: false
              });
              wx.showToast({ title: '请先登录', icon: 'none' });
              self._requestTask = null;
              return;
            }
          }
        }
        finalize();
      },
      fail() {
        clearTimeout(updateTimer);
        updateTimer = null;
        self.setData({
          [`messageList[${aiIdx}].text`]: '网络开小差了',
          isStreaming: false
        });
        self._requestTask = null;
      }
    });

    this._requestTask.onChunkReceived((res) => {
      const text = ab2str(res.data);
      processLines(text);
    });
  }
})
