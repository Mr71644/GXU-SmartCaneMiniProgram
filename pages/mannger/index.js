const API_BASE = 'https://subtropagri.gxu.edu.cn/dev-api/iot';
const LOGIN_NAME = 'h251204qxjc';
const PASSWORD = 'h251204qxjc';
const DEVICE_ADDRS = '40396623,40411299';

const getFormatDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};
const getFormatDateTime = (date) => {
  return `${getFormatDate(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:00`;
};

Page({
  data: {
    apiToken: '',
    pollingTimer: null,
    
    sensorList: [], 
    deviceOptions: [], 
    selectedDeviceIndex: 0, 
    currentDeviceData: null, 

    availableTempSensors: [],
    availableHumSensors: [],
    selectedTempIndex: 0,
    selectedHumIndex: 0,

    currentTab: '0',

    monitorList: [
      { id: 201, name: '1号试验田全景摄像头', location: '1号试验田-东侧起步点', status: '在线', cover: 'https://subtropagri.gxu.edu.cn/images/jiankong1.png' },
      { id: 202, name: '东区气象监测站', location: '东区高产田-中心', status: '在线', cover: 'https://subtropagri.gxu.edu.cn/images/jiankong2.png' }
    ],
    statistics: { avgTemp: '--', avgHumidity: '--', alertCount: 0, trendData: [] },
    totalNodes: 0
  },

  raw7DayData: [],

  onLoad() {
    if (!this.checkAdminAccess()) return;
    this.loginAndFetchData();
  },

  onShow() {
    if (!this.checkAdminAccess()) return;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ value: 'mannger' });
      this.getTabBar().refreshAdminStatus();
    }
    this.startPolling();
  },

  // 权限守卫：非超级管理员拦截跳转首页
  checkAdminAccess() {
    const token = wx.getStorageSync('access_token');
    const app = getApp();
    if (!token || !app.globalData.isAdmin) {
      wx.showToast({ title: '无权限访问', icon: 'none' });
      wx.switchTab({ url: '/pages/home/index' });
      return false;
    }
    return true;
  },

  onHide() { this.stopPolling(); },
  onUnload() { this.stopPolling(); },

  onTabChange(e) {
    this.setData({ currentTab: e.detail.value });
  },

  // === 跳转到分包内的详细报表页 ===
  goToChartDetail() {
    wx.navigateTo({
      url: '/packageAdmin/pages/chartDetail/index'
    });
  },

  onDeviceChange(e) {
    const index = e.detail.value;
    const selectedDevice = this.data.sensorList[index];
    this.setData({
      selectedDeviceIndex: index,
      currentDeviceData: selectedDevice
    });
    
    this.updateAvailableSensors(selectedDevice);

    if (this.data.apiToken && selectedDevice) {
      this.fetch7DayHistoryData(this.data.apiToken, selectedDevice.id);
    }
  },

  onTempSensorChange(e) {
    this.setData({ selectedTempIndex: e.detail.value });
    this.render7DayChart();
  },

  onHumSensorChange(e) {
    this.setData({ selectedHumIndex: e.detail.value });
    this.render7DayChart();
  },

  updateAvailableSensors(device) {
    const tempArr = [];
    const humArr = [];
    
    device.sensors.forEach(s => {
      if (s.name.includes('温度') && !s.name.includes('露点')) tempArr.push(s.name);
      if (s.name.includes('湿度') || s.name.includes('水') || s.name.includes('墒')) humArr.push(s.name);
    });

    const uniqueTemps = [...new Set(tempArr)];
    const uniqueHums = [...new Set(humArr)];

    let tIdx = uniqueTemps.indexOf('空气温度');
    let hIdx = uniqueHums.indexOf('空气湿度');

    this.setData({
      availableTempSensors: uniqueTemps,
      availableHumSensors: uniqueHums,
      selectedTempIndex: tIdx !== -1 ? tIdx : 0,
      selectedHumIndex: hIdx !== -1 ? hIdx : 0
    });
  },

  startPolling() {
    this.stopPolling();
    const timer = setInterval(() => {
      if (this.data.apiToken) this.fetchRealTimeData(this.data.apiToken);
    }, 5000); 
    this.setData({ pollingTimer: timer });
  },

  stopPolling() {
    if (this.data.pollingTimer) {
      clearInterval(this.data.pollingTimer);
      this.setData({ pollingTimer: null });
    }
  },

  loginAndFetchData() {
    wx.request({
      url: `${API_BASE}/api/getToken`,
      data: { loginName: LOGIN_NAME, password: PASSWORD },
      success: (res) => {
        if (res.data.code === 1000) {
          const token = res.data.data.token;
          this.setData({ apiToken: token });
          this.fetchRealTimeData(token, true); 
          this.startPolling();
        }
      }
    });
  },

  fetchRealTimeData(token, isFirstLoad = false) {
    wx.request({
      url: `${API_BASE}/api/data/getRealTimeDataByDeviceAddr`,
      header: { authorization: token },
      data: { deviceAddrs: DEVICE_ADDRS },
      success: (res) => {
        if (res.data.code === 1000 && res.data.data) {
          const newSensorList = []; const options = []; let totalSensorCount = 0;
          res.data.data.forEach((device) => {
            const sensors = [];
            if (device.dataItem) {
              device.dataItem.forEach(node => {
                node.registerItem.forEach(reg => {
                  const val = parseFloat(reg.value);
                  if (!isNaN(val) && val > 0) {
                    sensors.push({ name: reg.registerName, value: val.toFixed(1), unit: reg.unit || '' });
                    totalSensorCount++;
                  }
                });
              });
            }
            const deviceName = `大棚枢纽 ${device.deviceAddr}`;
            options.push(deviceName);
            newSensorList.push({
              id: device.deviceAddr, name: deviceName,
              status: device.deviceStatus === 'normal' ? '正常' : '离线',
              sensors: sensors
            });
          });

          this.setData({
            sensorList: newSensorList, deviceOptions: options,
            totalNodes: totalSensorCount,
            currentDeviceData: newSensorList[this.data.selectedDeviceIndex] 
          });

          if (isFirstLoad) {
            const activeDevice = newSensorList[this.data.selectedDeviceIndex];
            this.updateAvailableSensors(activeDevice);
            this.fetch7DayHistoryData(token, activeDevice.id);
          }
        }
      }
    });
  },

  fetch7DayHistoryData(token, deviceAddr) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 6); 

    wx.request({
      url: `${API_BASE}/api/data/historyList`,
      header: { authorization: token },
      data: { deviceAddr: Number(deviceAddr), nodeId: -1, startTime: getFormatDateTime(start), endTime: getFormatDateTime(end) },
      success: (res) => {
        if (res.data.code === 1000 && res.data.data && res.data.data.length > 0) {
          this.raw7DayData = res.data.data;
          this.render7DayChart();
        } else {
          this.generateFallback7DayData();
        }
      },
      fail: () => { this.generateFallback7DayData(); }
    });
  },

  render7DayChart() {
    const targetTempName = this.data.availableTempSensors[this.data.selectedTempIndex];
    const targetHumName = this.data.availableHumSensors[this.data.selectedHumIndex];

    const dayGroups = {}; 
    let tempSum = 0, humSum = 0, countTemp = 0, countHum = 0;

    this.raw7DayData.forEach(record => {
      const dateStr = getFormatDate(new Date(record.recordTime));
      let temp = null, hum = null;
      if (record.data) {
        record.data.forEach(item => {
          if (item.registerName === targetTempName) temp = parseFloat(item.value);
          if (item.registerName === targetHumName) hum = parseFloat(item.value);
        });
      }
      if (temp !== null) { tempSum += temp; countTemp++; }
      if (hum !== null) { humSum += hum; countHum++; }
      
      if (temp !== null) {
        if (!dayGroups[dateStr]) dayGroups[dateStr] = [];
        dayGroups[dateStr].push(temp);
      }
    });

    const trendData = [];
    const daysArr = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    
    Object.keys(dayGroups).sort().slice(-7).forEach(dateStr => {
      const temps = dayGroups[dateStr];
      const avgDTemp = temps.reduce((a, b) => a + b, 0) / temps.length;
      trendData.push({ day: daysArr[new Date(dateStr).getDay()], temp: parseFloat(avgDTemp.toFixed(1)) });
    });

    if (trendData.length === 0) return this.generateFallback7DayData();

    this.setData({
      'statistics.avgTemp': countTemp > 0 ? (tempSum / countTemp).toFixed(1) : '--',
      'statistics.avgHumidity': countHum > 0 ? (humSum / countHum).toFixed(1) : '--',
      'statistics.trendData': trendData
    });
  },

  generateFallback7DayData() {
    const daysArr = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const trendData = [];
    const today = new Date();
    for(let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      trendData.push({ day: daysArr[d.getDay()], temp: parseFloat((26 + Math.random() * 6).toFixed(1)) });
    }
    this.setData({ 'statistics.avgTemp': '--', 'statistics.avgHumidity': '--', 'statistics.trendData': trendData });
  }
});