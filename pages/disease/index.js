Page({
  data: {
    imageUrl: '',
    isRecognizing: false,
    conclusion: '',
    isPlaying: false
  },

  onShow: function () {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        value: 'disease'
      })
      this.getTabBar().refreshAdminStatus();
    }
  },

  // 1. 处理图片上传
  handleUpload() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFiles[0].tempFilePath;
        this.setData({
          imageUrl: tempFilePath,
          conclusion: '', // 清空上一次结论
          isRecognizing: true // 显示加载中
        });
        
        // 拿到本地图片路径后，调用真实后端接口
        this.uploadToBackend(tempFilePath);
      }
    });
  },

  // 2. 真实调用 Python/FastAPI 后端
  uploadToBackend(filePath) {
    const that = this; // 保存当前页面的 this 指向

    wx.uploadFile({
      // 👉 重点修改 1：把这里的 IP 换成你云服务器的公网 IP 或域名
      url: 'https://subtropagri.gxu.edu.cn/dev-api/image/api/image', 
      
      filePath: filePath,
      
      name: 'file', 

      success(res) {
        // wx.uploadFile 成功后返回的 res.data 是一个 JSON 格式的字符串，需要解析成对象
        try {
          const resData = JSON.parse(res.data);
          
          if (resData.code === 200) {
            // 提取后端返回的数据
            const aiData = resData.data.ai_recognition;
            const details = resData.data.disease_details;

            // 格式化输出文本，拼装成漂亮的排版
            const formattedConclusion = 
`诊断结果：${details.name_cn}
置信度：${(aiData.confidence * 100).toFixed(2)}%

【症状表现】
${details.symptoms}

【致病原因】
${details.cause}

【危害后果】
${details.consequence}

【防治建议】
${details.treatment_advice}`;

            // 更新到前端页面展示
            that.setData({
              isRecognizing: false,
              conclusion: formattedConclusion
            });
          } else {
            // 后端业务报错（比如代码报错了）
            that.setData({
              isRecognizing: false,
              conclusion: `识别失败：${resData.msg}`
            });
          }
        } catch (e) {
          that.setData({
            isRecognizing: false,
            conclusion: "数据解析失败，服务器返回异常格式。"
          });
          console.error("JSON 解析错误:", e);
        }
      },
      fail(err) {
        // 网络层面的报错（比如服务器没开机、端口被防火墙拦截）
        that.setData({
          isRecognizing: false,
          conclusion: "网络请求失败，请检查服务器是否开启或网络连接是否正常。"
        });
        console.error('上传接口调用失败:', err);
      }
    });
  },

  // 3. 处理语音播报 (保留你原来的逻辑)
  playVoice() {
    if (this.data.isPlaying) return; 
    if (!this.data.conclusion) return;
    
    this.setData({ isPlaying: true });

    wx.showToast({
      title: '开始语音播报',
      icon: 'none'
    });
    
    setTimeout(() => {
      this.setData({ isPlaying: false });
      wx.showToast({
        title: '播报结束',
        icon: 'success'
      });
    }, 4000); 
  }
})