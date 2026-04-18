import * as echarts from '../../components/ec-canvas/echarts';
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

    // 两个 ECharts 实例的载体
    ecLine: { lazyLoad: true }, 
    ecBar: { lazyLoad: true }, 
    
    chartTimes: [], 
    chartTemps: [], 
    chartHums: [],
    
    // 新增：24小时核心极值数据
    stats: {
      maxTemp: '--', minTemp: '--', avgTemp: '--',
      maxHum: '--', minHum: '--', avgHum: '--'
    }
  },

  rawHistoryData: [],

  onLoad() {
    this.loginAndFetchData();
  },

  onReady() {
    // 延迟双初始化
    setTimeout(() => {
      this.initLineChart();
      this.initBarChart();
    }, 300);
  },

  onShow() { this.startPolling(); },
  onHide() { this.stopPolling(); },
  onUnload() { this.stopPolling(); },

  // 自定义导航栏的返回事件
  onBack() {
    wx.navigateBack();
  },

  onDeviceChange(e) {
    const index = e.detail.value;
    const selectedDevice = this.data.sensorList[index];
    this.setData({ selectedDeviceIndex: index, currentDeviceData: selectedDevice });
    
    this.updateAvailableSensors(selectedDevice);
    this.setData({ chartTimes: [], chartTemps: [], chartHums: [] });
    
    if (this.chartLine) this.chartLine.showLoading({ text: '数据拉取中...', color: '#2ba471' });
    if (this.data.apiToken && selectedDevice) this.fetch24HourHistoryData(this.data.apiToken, selectedDevice.id);
  },

  onTempSensorChange(e) {
    this.setData({ selectedTempIndex: e.detail.value });
    this.renderCharts();
  },

  onHumSensorChange(e) {
    this.setData({ selectedHumIndex: e.detail.value });
    this.renderCharts();
  },

  updateAvailableSensors(device) {
    const tempArr = []; const humArr = [];
    device.sensors.forEach(s => {
      if (s.name.includes('温度') && !s.name.includes('露点')) tempArr.push(s.name);
      if (s.name.includes('湿度') || s.name.includes('水') || s.name.includes('墒')) humArr.push(s.name);
    });
    const uniqueTemps = [...new Set(tempArr)]; const uniqueHums = [...new Set(humArr)];
    let tIdx = uniqueTemps.indexOf('空气温度'); let hIdx = uniqueHums.indexOf('空气湿度');
    this.setData({
      availableTempSensors: uniqueTemps, availableHumSensors: uniqueHums,
      selectedTempIndex: tIdx !== -1 ? tIdx : 0, selectedHumIndex: hIdx !== -1 ? hIdx : 0
    });
  },

  startPolling() {
    this.stopPolling();
    const timer = setInterval(() => { if (this.data.apiToken) this.fetchRealTimeData(this.data.apiToken); }, 5000); 
    this.setData({ pollingTimer: timer });
  },

  stopPolling() {
    if (this.data.pollingTimer) { clearInterval(this.data.pollingTimer); this.setData({ pollingTimer: null }); }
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
          const newSensorList = []; const options = [];
          res.data.data.forEach((device) => {
            const sensors = [];
            if (device.dataItem) {
              device.dataItem.forEach(node => {
                node.registerItem.forEach(reg => {
                  const val = parseFloat(reg.value);
                  if (!isNaN(val) && val > 0) sensors.push({ name: reg.registerName, value: val.toFixed(1), unit: reg.unit || '' });
                });
              });
            }
            const deviceName = `大棚枢纽 ${device.deviceAddr}`;
            options.push(deviceName);
            newSensorList.push({
              id: device.deviceAddr, name: deviceName,
              status: device.deviceStatus === 'normal' ? '正常' : '离线', sensors: sensors
            });
          });

          this.setData({
            sensorList: newSensorList, deviceOptions: options,
            currentDeviceData: newSensorList[this.data.selectedDeviceIndex] 
          });

          const activeDevice = newSensorList[this.data.selectedDeviceIndex];
          if (isFirstLoad) {
            this.updateAvailableSensors(activeDevice);
            this.fetch24HourHistoryData(token, activeDevice.id);
          } else if (activeDevice && this.chartLine) {
            const targetTempName = this.data.availableTempSensors[this.data.selectedTempIndex];
            const targetHumName = this.data.availableHumSensors[this.data.selectedHumIndex];
            let rTemp = null, rHum = null;
            activeDevice.sensors.forEach(s => {
              if (s.name === targetTempName) rTemp = s.value;
              if (s.name === targetHumName) rHum = s.value;
            });
            if (rTemp !== null || rHum !== null) this.pushRealTimeChartData(rTemp, rHum);
          }
        }
      }
    });
  },

  // ==================== 初始化图表 1 (折线图) ====================
  initLineChart() {
    const ecComponent = this.selectComponent('#mychart-dom-line');
    if (!ecComponent) { setTimeout(() => { this.initLineChart(); }, 100); return; }
    ecComponent.init((canvas, width, height, dpr) => {
      this.chartLine = echarts.init(canvas, null, { width: width, height: height, devicePixelRatio: dpr });
      this.updateLineOption(); 
      return this.chartLine;
    });
  },

  // ==================== 初始化图表 2 (柱状极值图) ====================
  initBarChart() {
    const ecComponent = this.selectComponent('#mychart-dom-bar');
    if (!ecComponent) { setTimeout(() => { this.initBarChart(); }, 100); return; }
    ecComponent.init((canvas, width, height, dpr) => {
      this.chartBar = echarts.init(canvas, null, { width: width, height: height, devicePixelRatio: dpr });
      this.updateBarOption(); 
      return this.chartBar;
    });
  },

  // 更新折线图：完美修复图例与横轴重叠问题
  updateLineOption() {
    if (!this.chartLine) return;
    this.chartLine.hideLoading();
    const tName = this.data.availableTempSensors[this.data.selectedTempIndex] || '温度';
    const hName = this.data.availableHumSensors[this.data.selectedHumIndex] || '湿度';

    const option = {
      // 图例防遮挡核心修改：置顶，并给 grid 顶部留白
      legend: { data: [tName, hName], top: '0%', textStyle: { color: '#666' } },
      grid: { left: '3%', right: '4%', bottom: '5%', top: '22%', containLabel: true },
      tooltip: { trigger: 'axis' },
      xAxis: { 
        type: 'category', boundaryGap: false, data: this.data.chartTimes, 
        axisLabel: { fontSize: 10, color: '#999' } 
      },
      yAxis: { type: 'value', splitLine: { lineStyle: { type: 'dashed', color: '#eee' } } },
      series: [
        { name: tName, type: 'line', smooth: true, connectNulls: true, data: this.data.chartTemps, itemStyle: { color: '#ff9800' }, areaStyle: { color: 'rgba(255, 152, 0, 0.1)' } },
        { name: hName, type: 'line', smooth: true, connectNulls: true, data: this.data.chartHums, itemStyle: { color: '#2ba471' }, areaStyle: { color: 'rgba(43, 164, 113, 0.1)' } }
      ],
      animationDurationUpdate: 500 
    };
    this.chartLine.setOption(option);
  },

  // 更新极值评估柱状图
  updateBarOption() {
    if (!this.chartBar) return;
    const tName = this.data.availableTempSensors[this.data.selectedTempIndex] || '温度';
    const hName = this.data.availableHumSensors[this.data.selectedHumIndex] || '湿度';
    const s = this.data.stats;

    const option = {
      legend: { data: [tName, hName], top: '0%', textStyle: { color: '#666' } },
      grid: { left: '3%', right: '4%', bottom: '5%', top: '22%', containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: ['最高极值', '最低极值', '综合均值'], axisLabel: { color: '#666' } },
      yAxis: { type: 'value', splitLine: { lineStyle: { type: 'dashed', color: '#eee' } } },
      series: [
        { name: tName, type: 'bar', barWidth: '20%', itemStyle: { color: '#ff9800', borderRadius: [6, 6, 0, 0] }, data: [s.maxTemp, s.minTemp, s.avgTemp] },
        { name: hName, type: 'bar', barWidth: '20%', itemStyle: { color: '#2ba471', borderRadius: [6, 6, 0, 0] }, data: [s.maxHum, s.minHum, s.avgHum] }
      ]
    };
    this.chartBar.setOption(option);
  },

  pushRealTimeChartData(temp, hum) {
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    let { chartTimes, chartTemps, chartHums } = this.data;
    
    chartTimes.push(timeStr); chartTemps.push(temp); chartHums.push(hum);
    if (chartTimes.length > 30) { chartTimes.shift(); chartTemps.shift(); chartHums.shift(); }
    
    this.setData({ chartTimes, chartTemps, chartHums });
    this.updateLineOption();
  },

  fetch24HourHistoryData(token, deviceAddr) {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000); 

    wx.request({
      url: `${API_BASE}/api/data/historyList`,
      header: { authorization: token },
      data: { deviceAddr: Number(deviceAddr), nodeId: -1, startTime: getFormatDateTime(start), endTime: getFormatDateTime(end) },
      success: (res) => {
        if (res.data.code === 1000 && res.data.data) {
          this.rawHistoryData = res.data.data.sort((a, b) => a.recordTime - b.recordTime);
          this.renderCharts();
        }
      }
    });
  },

  renderCharts() {
    const targetTempName = this.data.availableTempSensors[this.data.selectedTempIndex];
    const targetHumName = this.data.availableHumSensors[this.data.selectedHumIndex];

    const times = []; const temps = []; const hums = [];
    let validTemps = []; let validHums = [];
    
    this.rawHistoryData.forEach(record => {
      let temp = null; let hum = null;
      if (record.data) {
        record.data.forEach(item => {
          if (item.registerName === targetTempName) temp = item.value;
          if (item.registerName === targetHumName) hum = item.value;
        });
      }
      if (temp !== null || hum !== null) {
        const d = new Date(record.recordTime);
        times.push(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
        temps.push(temp !== null ? parseFloat(temp).toFixed(2) : null);
        hums.push(hum !== null ? parseFloat(hum).toFixed(2) : null);
        
        if(temp !== null) validTemps.push(parseFloat(temp));
        if(hum !== null) validHums.push(parseFloat(hum));
      }
    });

    // 计算 24 小时极值
    let maxT = validTemps.length ? Math.max(...validTemps).toFixed(1) : '--';
    let minT = validTemps.length ? Math.min(...validTemps).toFixed(1) : '--';
    let avgT = validTemps.length ? (validTemps.reduce((a,b)=>a+b,0)/validTemps.length).toFixed(1) : '--';
    
    let maxH = validHums.length ? Math.max(...validHums).toFixed(1) : '--';
    let minH = validHums.length ? Math.min(...validHums).toFixed(1) : '--';
    let avgH = validHums.length ? (validHums.reduce((a,b)=>a+b,0)/validHums.length).toFixed(1) : '--';

    this.setData({ 
      chartTimes: times, chartTemps: temps, chartHums: hums,
      stats: { maxTemp: maxT, minTemp: minT, avgTemp: avgT, maxHum: maxH, minHum: minH, avgHum: avgH }
    });
    
    this.updateLineOption();
    this.updateBarOption();
  }
});