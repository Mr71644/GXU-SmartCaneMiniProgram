// ⚠️ 极其重要：后端地址配置
const BASE_URL = 'https://subtropagri.gxu.edu.cn/dev-api';
// const BASE_URL = 'http://172.31.221.53:8080';
// const BASE_URL = 'http://10.62.19.53:8080';
function request(url, method = 'GET', data = {}, options = {}) {
  return new Promise((resolve, reject) => {
    // 构造请求头
    const header = {
      'content-type': 'application/json;charset=utf-8',
      ...options.headers // 允许传入自定义头
    };
    
    // 获取本地存储的 Token
    const tokenString = wx.getStorageSync('access_token');
    
    // 判断是否需要携带 Token（对应 RuoYi 前端的 isToken: false 逻辑，登录/获取验证码时不需要带）
    const isToken = (options.headers || {}).isToken === false;
    if (tokenString && !isToken) {
      header.Authorization = `Bearer ${tokenString}`;
    }

    // 发起真实的微信网络请求
    wx.request({
      url: BASE_URL + url,
      method: method.toUpperCase(),
      data: data,
      header: header,
      timeout: 10000,
      success(res) {
        // 微信 API 会在外面包一层，所以真实的后端数据在 res.data 里
        const result = res.data;
        const code = result.code || 200;
        const msg = result.msg || '系统未知错误';

        // 状态码拦截判断（完美复刻你的 Vue request.js）
        if (code === 401) {
          wx.showModal({
            title: '提示',
            content: '登录状态已过期，请重新登录',
            showCancel: false,
            success: () => {
              wx.removeStorageSync('access_token');
              const app = getApp();
              if (app && app.clearAdminStatus) {
                app.clearAdminStatus();
              }
              wx.reLaunch({ url: '/pages/login/index' }); // 踢回登录页
            }
          });
          reject('会话过期');
        } else if (code === 500) {
          wx.showToast({ title: msg, icon: 'none' });
          reject(new Error(msg));
        } else if (code !== 200) {
          wx.showToast({ title: msg, icon: 'none' });
          reject(result);
        } else {
          // HTTP 200 且 业务 code 200，说明大功告成，直接返回数据给页面
          resolve(result);
        }
      },
      fail(err) {
        wx.showToast({ title: '网络连接异常，请检查后端是否启动', icon: 'none' });
        reject(err);
      }
    });
  });
}

// 导出请求工具
export default request;