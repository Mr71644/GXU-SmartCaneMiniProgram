// app.js
import config from './config';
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
  },
  
  // 净化后的全局变量，移除了 socket 和未读消息红点
  globalData: {
    userInfo: null,
  }
});
