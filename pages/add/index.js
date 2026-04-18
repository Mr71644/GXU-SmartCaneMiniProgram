Page({
  data: {
    type: 'variety',
    title: '',
    image: '',
    content: ''
  },
  
  typeChange(e) { this.setData({ type: e.detail.value }); },
  inputTitle(e) { this.setData({ title: e.detail.value }); },
  inputContent(e) { this.setData({ content: e.detail.value }); },

  chooseImage() {
    wx.chooseMedia({
      count: 1, 
      mediaType: ['image'],
      success: (res) => {
        this.setData({ image: res.tempFiles[0].tempFilePath });
      }
    });
  },

  submitData() {
    const { title, image, content } = this.data;
    if (!title || !image || !content) {
      return wx.showToast({ title: '请填写完整信息', icon: 'none' });
    }
    
    wx.showLoading({ title: '发布中...' });
    
    // 模拟网络请求
    setTimeout(() => {
      wx.hideLoading();
      wx.showToast({ title: '发布成功', icon: 'success' });
      
      // 延迟返回首页
      setTimeout(() => {
        wx.navigateBack();
      }, 1500);
    }, 1500);
  }
})