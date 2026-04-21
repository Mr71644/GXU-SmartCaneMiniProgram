// app.js
import config from './config';
import request from './api/request';
//import Mock from './mock/index'; // 保留：首页获取假数据需要用到它

// 启动 Mock 拦截
//if (config.isMock) {
//  Mock();
//}

App({
  onLaunch() {
    // 保留：微信官方的小程序版本更新检测
    const updateManager = wx.getUpdateManager();

    updateManager.onCheckForUpdate((res) => {
      // console.log(res.hasUpdate)
    });

    updateManager.onUpdateReady(() => {
      wx.showModal({
        title: '更新提示',
        content: '新版本已经准备好，是否重启应用？',
        success(res) {
          if (res.confirm) {
            updateManager.applyUpdate();
          }
        },
      });
    });

    // 初始化用户角色状态（冷启动恢复）
    this.initUserRole();
  },

  // 全局变量
  globalData: {
    userInfo: null,
    isAdmin: false,
  },

  /**
   * 冷启动时恢复角色状态
   * 优先从 storage 读取，无缓存但有 token 时异步请求 /getInfo
   */
  initUserRole() {
    const token = wx.getStorageSync('access_token');
    if (!token) {
      this.globalData.isAdmin = false;
      return;
    }

    const cachedRoleKey = wx.getStorageSync('user_role_key');
    if (cachedRoleKey) {
      this.globalData.isAdmin = (cachedRoleKey === 'admin');
      return;
    }

    // storage 无缓存，异步从后端获取
    request('/getInfo', 'GET').then((res) => {
      if (res.user && res.user.roles && res.user.roles.length > 0) {
        const roleKey = res.user.roles[0].roleKey || '';
        this.setAdminStatus(roleKey);
      }
    }).catch(() => {
      this.globalData.isAdmin = false;
    });
  },

  /**
   * 设置管理员状态并持久化
   */
  setAdminStatus(roleKey) {
    this.globalData.isAdmin = (roleKey === 'admin');
    wx.setStorageSync('user_role_key', roleKey);
  },

  /**
   * 清除管理员状态
   */
  clearAdminStatus() {
    this.globalData.isAdmin = false;
    wx.removeStorageSync('user_role_key');
  }
});
