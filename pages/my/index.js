import request from '../../api/request'; 
import useToastBehavior from '../../behaviors/useToast'; 

Page({
  behaviors: [useToastBehavior],

  data: {
    isLoad: false, 
    personalInfo: {
      name: '',
      image: '',
      star: '暂无等级',
      city: '保密'
    },
    weatherData: {
      temp: '--',       // 温度
      text: '获取中...', // 天气描述（如晴、多云）
      humidity: '--',   // 湿度
      iconName: 'cloud' // 默认图标
    },
    calendarList: [],
    settingList: [
      { name: '联系客服', icon: 'service', type: 'service' },
      { name: '设置', icon: 'setting', type: 'setting', url: '/pages/setting/index' },
    ],

    // 修改密码弹窗的状态与数据
    showPwdDialog: false,
    oldPassword: '',
    newPassword: '',
    confirmNewPassword: '',
    showOldPwd: false,
    showNewPwd: false,
    showConfirmPwd: false
  },

  onLoad() {
    this.getServiceList();
  },

  async onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ value: 'my' });
      this.getTabBar().refreshAdminStatus();
    }

    const token = wx.getStorageSync('access_token');
    
    if (token) {
      this.setData({ isLoad: true });
      this.getPersonalInfo();
    } else {
      this.setData({ isLoad: false, personalInfo: {} });
    }
    this.getRealWeather();
    this.getCalendarData(); // 👇 新增：每次进入页面，刷新最新日历
  },

  getServiceList() {
    // 占位预留
  },

  async getPersonalInfo() {
    try {
      const res = await request('/getInfo', 'GET');
      if (res.user) {
        // console.log(res);
        this.setData({
          'personalInfo.name': res.user.nickName || res.user.userName,
          'personalInfo.image': res.user.avatar || 'https://tdesign.gtimg.com/mobile/demos/avatar1.png',
          'personalInfo.star': res.user.roles && res.user.roles.length > 0 ? res.user.roles[0].roleName : '普通用户',
          'personalInfo.city': res.user.phonenumber || '未绑定手机'
        });

        // 同步角色状态到全局
        if (res.user.roles && res.user.roles.length > 0) {
          const roleKey = res.user.roles[0].roleKey || '';
          getApp().setAdminStatus(roleKey);
          // 角色更新后刷新 TabBar 显示
          if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().refreshAdminStatus();
          }
        }
      }
    } catch (error) {
      console.error('获取用户信息失败', error);
      this.handleLogout(false); 
    }
  },

  onLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  handleLogout(showPrompt = true) {
    const doLogout = () => {
      wx.removeStorageSync('access_token');
      getApp().clearAdminStatus();
      if (typeof this.getTabBar === 'function' && this.getTabBar()) {
        this.getTabBar().refreshAdminStatus();
      }
      this.setData({ isLoad: false, personalInfo: {} });
    };

    if (showPrompt) {
      wx.showModal({
        title: '提示',
        content: '确定要退出登录吗？',
        success: (res) => {
          if (res.confirm) {
            doLogout();
            wx.showToast({ title: '已退出登录', icon: 'success' });
          }
        }
      });
    } else {
      doLogout();
    }
  },

  // ==============================
  // 修改密码相关逻辑
  // ==============================
  showPwdModal() {
    this.setData({ 
      showPwdDialog: true, 
      oldPassword: '', 
      newPassword: '', 
      confirmNewPassword: '',
      showOldPwd: false,
      showNewPwd: false,
      showConfirmPwd: false
    });
  },

  hidePwdModal() {
    this.setData({ showPwdDialog: false });
  },

  onPwdInput(e) {
    const { key } = e.currentTarget.dataset;
    this.setData({ [key]: e.detail.value });
  },

  togglePwdIcon(e) {
    const { key } = e.currentTarget.dataset;
    this.setData({ [key]: !this.data[key] });
  },

  async onConfirmUpdatePwd() {
    const { oldPassword, newPassword, confirmNewPassword } = this.data;

    if (!oldPassword) return wx.showToast({ title: '请输入原密码', icon: 'none' });
    if (!newPassword) return wx.showToast({ title: '请输入新密码', icon: 'none' });
    if (newPassword.length < 5 || newPassword.length > 20) return wx.showToast({ title: '新密码长度必须在5-20之间', icon: 'none' });
    if (newPassword !== confirmNewPassword) return wx.showToast({ title: '两次输入的新密码不一致', icon: 'none' });

    wx.showLoading({ title: '提交中...' });
    try {
      // 完美复刻 Vue 网页端：直接发送纯正的 JSON Body
      const res = await request(
        '/system/user/profile/updatePwd', 
        'PUT', 
        {
          oldPassword: oldPassword,
          newPassword: newPassword
        }
      );
      
      wx.hideLoading();
      this.setData({ showPwdDialog: false }); 
      
      wx.showModal({
        title: '成功',
        content: '密码修改成功，请重新登录',
        showCancel: false,
        success: () => {
          this.handleLogout(false); 
          wx.navigateTo({ url: '/pages/login/login' }); 
        }
      });
    } catch (error) {
      wx.hideLoading();
      // 遇到报错，request 工具会自动弹出后端提示的 Toast
    }
  },

  onNavigateTo() {
    wx.navigateTo({ url: `/pages/my/info-edit/index` });
  },

  onEleClick(e) {
    const { name, url } = e.currentTarget.dataset.data;
    if (url) return;
    this.onShowToast('#t-toast', name);
  },
  getRealWeather() {
    // ⚠️ 把这里的 KEY 换成在和风天气复制的那串Key
    const apiKey = '35a92368ebc3446fbc1eaa15746f3e0a'; 
    // 广西南宁的经纬度 (格式：经度,纬度)
    const location = '108.32,22.81'; 

    wx.request({
      url: `https://mb3md9rkg2.re.qweatherapi.com/v7/weather/now?location=${location}&key=${apiKey}`,
      method: 'GET',
      success: (res) => {

        if (res.data && res.data.code === '200') {
          const now = res.data.now;
          // 根据和风天气的代码，动态切换咱们 TDesign 的图标
          let tIcon = 'cloud'; 
          if (now.text.includes('晴')) tIcon = 'sunny';
          else if (now.text.includes('雨')) tIcon = 'rain';
          else if (now.text.includes('云')) tIcon = 'cloud-sun';

          this.setData({
            'weatherData.temp': now.temp,
            'weatherData.text': now.text,
            'weatherData.humidity': now.humidity,
            'weatherData.iconName': tIcon
          });
        }
      },
      fail: (err) => {
        console.error('天气获取失败', err);
      }
    });
  },
  // 👇 动态生成以“今天”为中心的 5 天日历
  getCalendarData() {
    const weekMap = ['日', '一', '二', '三', '四', '五', '六'];
    const today = new Date();
    const calendarList = [];

    // 循环 -2, -1, 0, 1, 2 （对应前天、昨天、今天、明天、后天）
    for (let i = -2; i <= 2; i++) {
      // 计算目标日期的时间戳
      const targetDate = new Date(today.getTime() + i * 24 * 60 * 60 * 1000);
      
      calendarList.push({
        id: i, // 用作循环的 key
        wk: weekMap[targetDate.getDay()], // 自动转换成周几
        dt: targetDate.getDate(),         // 获取几号
        isActive: i === 0                 // i 为 0 时，代表是今天
      });
    }

    this.setData({ calendarList });
  }
});