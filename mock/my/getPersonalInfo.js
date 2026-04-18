// 因为不用本地图片了，这行引用其实都可以删掉了
// import { getLocalUrl } from '~/utils/util.js'; 

export default {
  path: '/api/genPersonalInfo',
  data: {
    code: 200,
    message: 'success',
    data: {
      // 👇 修改 1：把头像也换成你们服务器的链接
      image: 'https://subtropagri.gxu.edu.cn/images/avatar1.png', 
      name: '小小轩',
      star: '天秤座', // 顺手帮你改了个错别字，是天秤(chéng)座不是天枰座哦~
      gender: 0,
      birth: '1994-09-27',
      address: ['440000', '440300'],
      brief: '在你身边，为你设计',
      photos: [
        {
          // 👇 修改 2：直接写死 https 链接，坚决去掉 getLocalUrl 嵌套
          url: 'https://subtropagri.gxu.edu.cn/images/img_td.png',
          name: 'uploaded1.png',
          type: 'image',
        },
        {
          // 👇 同上
          url: 'https://subtropagri.gxu.edu.cn/images/img_td.png',
          name: 'uploaded2.png',
          type: 'image',
        },
      ],
    },
  },
};