const app = getApp();

Component({
  data: {
    value: '', // 初始值设置为空，由各个页面的 onShow 来接管高亮状态
    showManagerTab: false,
    baseList: [
      { icon: 'home', value: 'home', label: '首页' },
      { icon: 'chat', value: 'qa', label: 'AI问答' },
      { icon: 'scan', value: 'disease', label: '病害识别' },
      { icon: 'user', value: 'my', label: '我的' },
    ],
    managerItem: { icon: 'dashboard', value: 'mannger', label: '管理' },
    list: [
      { icon: 'home', value: 'home', label: '首页' },
      { icon: 'chat', value: 'qa', label: 'AI问答' },
      { icon: 'scan', value: 'disease', label: '病害识别' },
      { icon: 'user', value: 'my', label: '我的' },
    ],
  },

  methods: {
    refreshAdminStatus() {
      const isAdmin = app.globalData.isAdmin === true;
      if (isAdmin !== this.data.showManagerTab) {
        this.setData({ showManagerTab: isAdmin });
        this.rebuildList(isAdmin);
      }
    },

    rebuildList(isAdmin) {
      const base = this.data.baseList;
      const mgr = this.data.managerItem;
      const list = isAdmin
        ? [...base.slice(0, 3), mgr, ...base.slice(3)]
        : [...base];
      this.setData({ list });
    },

    handleChange(e) {
      const { value } = e.detail;
      wx.switchTab({
        url: `/pages/${value}/index`,
        fail: (err) => {
          console.error('跳转失败，请检查 app.json 中是否注册了该 tabBar 页面:', err);
        }
      });
    }
  }
});
