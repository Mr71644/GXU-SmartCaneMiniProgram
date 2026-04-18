const app = getApp();

Component({
  data: {
    value: '', // 初始值设置为空，由各个页面的 onShow 来接管高亮状态
    unreadNum: 0, 
    list: [
      {
        icon: 'home',
        value: 'home',
        label: '首页',
      },
      {
        icon: 'chat',
        value: 'qa',
        label: 'AI问答',
      },
      {
        icon: 'scan', 
        value: 'disease', 
        label: '病害识别',
      },
      {
        icon: 'dashboard',
        value: 'mannger', // 注意：请确保你的 pages 目录下有一个叫 mannger 的文件夹
        label: '管理',
      },
      {
        icon: 'user',
        value: 'my',
        label: '我的',
      },
    ],
  },

  // 👇 这里是你丢失的核心逻辑区块
  methods: {
    handleChange(e) {
      // 获取你点击的那个 tab 的 value 值（比如 'qa', 'disease'）
      const { value } = e.detail;

      // 使用微信专属的底部导航跳转 API
      wx.switchTab({
        // 动态拼接你要跳转的页面路径
        url: `/pages/${value}/index`,
        fail: (err) => {
          console.error('跳转失败，请检查 app.json 中是否注册了该 tabBar 页面:', err);
        }
      });
    }
  }
});