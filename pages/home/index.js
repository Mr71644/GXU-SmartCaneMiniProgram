Page({
  data: {
    activeTab: 0, 
    
    // 甘蔗品种数据（保持不变）
    varietyList: [
      { id: 1, title: '桂柳05136', image: 'https://subtropagri.gxu.edu.cn/images/gl05136.png', tag1: '品种', tag2: '柳城甘蔗中心' },
      { id: 2, title: '桂柳07150', image: 'https://subtropagri.gxu.edu.cn/images/gl07150.png', tag1: '品种', tag2: '早中熟高糖' },
      { id: 3, title: '柳城1541', image: 'https://subtropagri.gxu.edu.cn/images/lc1541.png', tag1: '品种', tag2: '广西大学选育' },
      { id: 4, title: '中蔗1号', image: 'https://subtropagri.gxu.edu.cn/images/zz1h.png', tag1: '品种', tag2: '中晚熟' },
      { id: 5, title: '中蔗9号', image: 'https://subtropagri.gxu.edu.cn/images/zz9h.png', tag1: '品种', tag2: '大茎种' },
      { id: 6, title: '中蔗14号', image: 'https://subtropagri.gxu.edu.cn/images/zz14h.png', tag1: '品种', tag2: '抗倒伏' },
      { id: 7, title: '桂糖42号', image: 'https://subtropagri.gxu.edu.cn/images/gt42h.png', tag1: '品种', tag2: '农科院甘蔗所' },
      { id: 8, title: '新台糖22号', image: 'https://subtropagri.gxu.edu.cn/images/xtt22h.png', tag1: '品种', tag2: '台湾糖业研究所' },
      { id: 9, title: '福果1号', image: 'https://subtropagri.gxu.edu.cn/images/fg1h.png', tag1: '果用甘蔗', tag2: '耐冷性强' },
      { id: 10, title: '中蔗福农48号', image: 'https://subtropagri.gxu.edu.cn/images/zzfn48h.png', tag1: '品种', tag2: '福建农林大学' }
    ],

    // 去掉序号的公告数据
    noticeList: [
      {
        id: 101,
        title: '广西大学举行甘蔗生物育种研究中心揭牌仪式',
        image: 'https://subtropagri.gxu.edu.cn/images/jpys.jpg', 
        tag1: '研究动态',
        tag2: '平台建设'
      },
      {
        id: 102,
        title: '广西大学，重磅Science！',
        image: 'https://subtropagri.gxu.edu.cn/images/zbScience.png',
        tag1: '科研突破',
        tag2: 'Science'
      },
      {
        id: 103,
        title: '美国科学院院士在Science专文评论广西大学甘蔗泛基因组研究成果',
        image: 'https://subtropagri.gxu.edu.cn/images/mgyspl.jpg',
        tag1: '国际影响',
        tag2: '专家点评'
      },
      {
        id: 104,
        title: '宁旭初副书记调研指导广西大学甘蔗南繁基地建设工作',
        image: 'https://subtropagri.gxu.edu.cn/images/nxc.jpg',
        tag1: '考察调研',
        tag2: '基地建设'
      },
      {
        id: 105,
        title: '央视主播说三农 | 首次突破！我国破解全球最精密的甘蔗基因迷宫',
        image: 'https://subtropagri.gxu.edu.cn/images/yszbssn.jpg',
        tag1: '媒体报道',
        tag2: '央视新闻'
      },
      {
        id: 106,
        title: '亚热带国重室第五届学术委员会暨广西甘蔗生物育种实验室第一届学术委员会/理事会会议召开',
        image: 'https://subtropagri.gxu.edu.cn/images/xswyh.jpg',
        tag1: '学术会议',
        tag2: '国重室'
      }
    ]
  },

  onShow: function () {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        value: 'home'
      })
      this.getTabBar().refreshAdminStatus();
    }
  },

  switchTab(e) {
    const index = parseInt(e.currentTarget.dataset.index);
    this.setData({
      activeTab: index
    });
  },

  goToDetail(e) {
    const { id, type } = e.currentTarget.dataset;
    wx.navigateTo({
      url: `/pages/detail/index?id=${id}&type=${type}`
    });
  }
});