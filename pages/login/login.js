import request from '../../api/request'; 

Page({
  data: {
    isRegister: false,
    captchaEnabled: true,
    captchaImg: '',
    username: '',
    password: '',
    confirmPassword: '',
    code: '',
    uuid: '',
    // 控制密码显示/隐藏的状态变量
    showPassword: false,
    showConfirmPassword: false
  },

  onLoad() {
    this.getCode(); 
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: '/pages/my/index' });
      }
    });
  },

  // 切换密码显示隐藏
  togglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  toggleConfirmPassword() {
    this.setData({ showConfirmPassword: !this.data.showConfirmPassword });
  },

  // 切换登录/注册模式
  toggleMode() {
    this.setData({ 
      isRegister: !this.data.isRegister,
      username: '',
      password: '',
      confirmPassword: '',
      code: '',
      showPassword: false,
      showConfirmPassword: false
    });
    this.getCode();
  },

  // 拉取后端验证码
  async getCode() {
    try {
      const res = await request('/captchaImage', 'GET', {}, { headers: { isToken: false } });
      this.setData({
        captchaEnabled: res.captchaEnabled === undefined ? true : res.captchaEnabled,
        captchaImg: 'data:image/gif;base64,' + res.img,
        uuid: res.uuid 
      });
    } catch (error) {
      console.error('获取验证码失败', error);
    }
  },

  // 提交表单
  async handleSubmit() {
    const { username, password, confirmPassword, code, uuid } = this.data;

    if (!username) return wx.showToast({ title: '请输入账号', icon: 'none' });
    if (!password) return wx.showToast({ title: '请输入密码', icon: 'none' });
    
    if (this.data.isRegister) {
      // 注册逻辑
      if (password !== confirmPassword) return wx.showToast({ title: '两次密码不一致', icon: 'none' });
      if (this.data.captchaEnabled && !code) return wx.showToast({ title: '请输入验证码', icon: 'none' });
      
      wx.showLoading({ title: '注册中...' });
      try {
        await request('/register', 'POST', { username, password, confirmPassword, code, uuid }, { headers: { isToken: false } });
        wx.hideLoading();
        wx.showToast({ title: '注册成功，请登录', icon: 'success' });
        this.toggleMode(); 
      } catch (error) {
        wx.hideLoading();
        this.getCode(); 
      }
    } else {
      // 登录逻辑
      if (this.data.captchaEnabled && !code) return wx.showToast({ title: '请输入验证码', icon: 'none' });

      wx.showLoading({ title: '登录中...' });
      try {
        const res = await request('/login', 'POST', { username, password, code, uuid }, { headers: { isToken: false } });
        wx.hideLoading();
        
        // 存储 Token
        wx.setStorageSync('access_token', res.token);

        // 登录成功后立即获取角色信息并缓存
        try {
          const infoRes = await request('/getInfo', 'GET');
          if (infoRes.user && infoRes.user.roles && infoRes.user.roles.length > 0) {
            const roleKey = infoRes.user.roles[0].roleKey || '';
            getApp().setAdminStatus(roleKey);
          }
        } catch (e) {
          console.warn('登录后获取角色信息失败', e);
        }

        wx.showToast({ title: '登录成功', icon: 'success' });
        
        setTimeout(() => {
          wx.switchTab({ url: '/pages/my/index' }); 
        }, 1000);
      } catch (error) {
        wx.hideLoading();
        this.getCode(); 
      }
    }
  }
});