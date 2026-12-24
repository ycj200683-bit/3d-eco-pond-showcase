/**
 * 双展馆（12m×9m 江南锦鲤生态大鱼塘 + 95㎡ 现代北欧原木公寓）空间数据中心
 *
 * 坐标系约定：
 * - Blender 原始坐标 (bx, by, bz)：+X 东，+Y 北，+Z 上
 * - glTF / Three.js Y-Up 坐标 (tx, ty, tz)：tx = bx, ty = bz, tz = -by
 */

export const POND_W = 12.0;
export const POND_D = 9.0;
export const Z_WATER = 0.0;
export const Z_BASE_BOT = -2.55;
export const APT_Z_BASE_BOT = -0.22;
export const FILT_X0 = 9.45;
export const DRAIN_X = 7.70;
export const DRAIN_Y = 2.75;

/** Blender (x, y, z) -> Three.js (x, z, -y) */
export function b2t(bx, by, bz) {
  return [bx, bz, -by];
}

/** Three.js (tx, ty, tz) -> Blender (tx, -tz, ty) */
export function t2b(tx, ty, tz) {
  return [tx, -tz, ty];
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0.0, Math.min(1.0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3.0 - 2.0 * t);
}

function gauss2d(x, y, cx, cy, sx, sy) {
  const dx = (x - cx) / sx;
  const dy = (y - cy) / sy;
  return Math.exp(-0.5 * (dx * dx + dy * dy));
}

/** 连续三级生态水深函数 terrain_z(bx, by) */
export function terrainZBlender(x, y) {
  const distDrain = Math.hypot((x - DRAIN_X) / 4.2, (y - DRAIN_Y) / 3.0);
  let z = -1.86 + 0.12 * Math.min(1.0, distDrain * 0.65);

  const ripple =
    0.035 * Math.sin(x * 0.95 + y * 0.55) +
    0.025 * Math.cos(x * 1.4 - y * 1.1);

  const wMid = smoothstep(2.0, 3.3, y) * (1.0 - smoothstep(4.2, 5.8, x));
  const zMid = -0.94 + ripple * 0.7;
  z = z * (1.0 - wMid) + zMid * wMid;

  const wWet =
    smoothstep(4.5, 5.7, y) *
    smoothstep(3.6, 5.0, x) *
    (1.0 - smoothstep(8.3, 9.2, x));
  const zWet = -0.35 + ripple * 0.45;
  z = z * (1.0 - wWet) + zWet * wWet;

  const shoreNwY = 5.45 + 0.45 * Math.sin(x * 0.75);
  const wNw =
    smoothstep(shoreNwY - 0.65, shoreNwY + 0.55, y) *
    (1.0 - smoothstep(3.6, 4.9, x));
  const zNw = 0.30 + 0.14 * gauss2d(x, y, 1.4, 8.2, 2.2, 1.5);
  z = z * (1.0 - wNw) + zNw * wNw;

  const wNorth = smoothstep(7.70, 8.55, y);
  const zNorth = 0.34 + 0.16 * gauss2d(x, y, 8.5, 8.4, 2.5, 1.2);
  z = z * (1.0 - wNorth) + zNorth * wNorth;

  const shoreEX = 8.95 - 0.55 * smoothstep(5.0, 7.8, y);
  const wEast =
    smoothstep(shoreEX - 0.55, shoreEX + 0.50, x) * smoothstep(1.20, 2.25, y);
  const zEast = 0.28 + 0.18 * gauss2d(x, y, 9.6, 7.2, 2.0, 1.8);
  z = z * (1.0 - wEast) + zEast * wEast;

  const wSeBank =
    smoothstep(8.75, 9.55, x) * (1.0 - smoothstep(1.4, 2.5, y));
  z = z * (1.0 - wSeBank) + 0.24 * wSeBank;

  const wFpad =
    smoothstep(9.20, 9.50, x) *
    smoothstep(1.80, 2.15, y) *
    (1.0 - smoothstep(8.35, 8.65, y));
  z = z * (1.0 - wFpad) + 0.24 * wFpad;

  const wSump = gauss2d(x, y, DRAIN_X, DRAIN_Y, 0.75, 0.75);
  z = z * (1.0 - wSump) + -1.88 * wSump;

  return z;
}

export function isSwimmableBlender(bx, by, minDepth = 0.42) {
  if (bx < 0.45 || bx > 8.65 || by < 0.45 || by > 5.35) return false;
  return terrainZBlender(bx, by) <= -minDepth;
}

/** 5 大正宗锦鲤品系图鉴百科（与 GLB koi_variant 0..4 一一对应） */
export const KOI_SPECIES = [
  {
    variant: 0,
    name: "红白锦鲤",
    enName: "Kohaku",
    rank: "御三家之首",
    accent: "#e8543d",
    traits: ["雪白素底", "绯红大斑", "气质典雅"],
    desc: "锦鲤中最具代表性的经典品系，素有“始于红白，终于红白”之美誉。要求白底如凝脂、绯斑边缘锐利分明，在翡翠池水中游动尤为醒目。",
  },
  {
    variant: 1,
    name: "大正三色",
    enName: "Taisho Sanke",
    rank: "经典御三家",
    accent: "#df5846",
    traits: ["白底红斑", "点缀墨斑", "层次明快"],
    desc: "在红白锦鲤纯净白底红斑基础上点缀漆黑墨斑（Sumi），头部通常不生墨色而以肩背墨点提神，整体构图如水墨丹青般灵动雅致。",
  },
  {
    variant: 2,
    name: "山吹黄金",
    enName: "Yamabuki Ogon",
    rank: "光物名品",
    accent: "#efb637",
    traits: ["通体鎏金", "金属鳞光", "性情温顺"],
    desc: "单色光物锦鲤中的翘楚，全身覆盖亮丽山吹金黄与微金属光泽，阳光透过水面照射鳞片时熠熠生辉，常作为领游鱼带动整群锦鲤靠近投喂。",
  },
  {
    variant: 3,
    name: "昭和三色",
    enName: "Showa Sanshoku",
    rank: "霸气御三家",
    accent: "#d66048",
    traits: ["墨黑为底", "红白交织", "气势雄浑"],
    desc: "以深邃黑底托起大片绯红与洁白斑块，胸鳍根部常带标志性“元黑”墨纹，游姿厚重有力，与深水青石底床形成强烈艺术对比。",
  },
  {
    variant: 4,
    name: "丹顶锦鲤",
    enName: "Tancho",
    rank: "鸿运珍品",
    accent: "#f05656",
    traits: ["通体纯白", "头顶圆红", "鸿运当头"],
    desc: "全身雪白无一丝杂斑，仅在头顶正中生有一枚饱满浑圆的绯红冠斑，形似丹顶鹤冠，因自然成型率极低而被视作池中镇池吉祥珍品。",
  },
];

/** 3 套实时天气系统配置 */
export const WEATHER_PRESETS = [
  { id: "clear", label: "晴空清朗", icon: "☀", rain: 0.0, mist: 0.0, fogBoost: 0.0 },
  { id: "rain",  label: "江南细雨", icon: "☂", rain: 1.0, mist: 0.25, fogBoost: 0.006 },
  { id: "mist",  label: "晨雾飘渺", icon: "☁", rain: 0.0, mist: 1.0, fogBoost: 0.011 },
];

/** 4 套昼夜与光影氛围配置（双展馆通用） */
export const MOOD_PRESETS = [
  {
    id: "morning",
    label: "晨光微熹",
    icon: "☀",
    skyTop: 0x6ea8c9,
    skyMid: 0xcfe2e4,
    skyHorizon: 0xf4dec4,
    fogColor: 0xd9e4e2,
    fogDensity: 0.013,
    sunColor: 0xffe4be,
    sunIntensity: 2.35,
    sunPos: b2t(15.0, -6.0, 9.0),
    hemiSky: 0xcbe4f5,
    hemiGround: 0x5c6858,
    hemiIntensity: 1.05,
    fillColor: 0xd8ecff,
    fillIntensity: 0.55,
    exposure: 1.04,
    lanternPower: 0.45,
    uvPower: 0.6,
    waterTint: [0.16, 0.52, 0.48],
    causticsBoost: 0.78,
    stageColor: 0xc7cec9,
    fireflies: 0.0,
  },
  {
    id: "afternoon",
    label: "晴朗午后",
    icon: "☼",
    skyTop: 0x4b8cc2,
    skyMid: 0xa9cde2,
    skyHorizon: 0xe6e4dc,
    fogColor: 0xdad9d1,
    fogDensity: 0.008,
    sunColor: 0xfff5e4,
    sunIntensity: 3.1,
    sunPos: b2t(-6.5, -8.0, 12.5),
    hemiSky: 0xdcebf7,
    hemiGround: 0x6d6658,
    hemiIntensity: 1.0,
    fillColor: 0xebf4ff,
    fillIntensity: 0.7,
    exposure: 1.06,
    lanternPower: 0.25,
    uvPower: 0.75,
    waterTint: [0.12, 0.50, 0.45],
    causticsBoost: 1.0,
    stageColor: 0xc9c6be,
    fireflies: 0.0,
  },
  {
    id: "dusk",
    label: "暖调黄昏",
    icon: "◐",
    skyTop: 0x2c3658,
    skyMid: 0x9b6257,
    skyHorizon: 0xf2a86b,
    fogColor: 0x7a5c55,
    fogDensity: 0.012,
    sunColor: 0xff9f52,
    sunIntensity: 2.5,
    sunPos: b2t(-16.0, -4.5, 4.8),
    hemiSky: 0xe59c76,
    hemiGround: 0x352b2a,
    hemiIntensity: 0.8,
    fillColor: 0x6e85b7,
    fillIntensity: 0.45,
    exposure: 1.02,
    lanternPower: 1.85,
    uvPower: 1.15,
    waterTint: [0.12, 0.36, 0.36],
    causticsBoost: 0.55,
    stageColor: 0x5c504b,
    fireflies: 0.35,
  },
  {
    id: "night",
    label: "静谧夜景",
    icon: "☾",
    skyTop: 0x070d17,
    skyMid: 0x102030,
    skyHorizon: 0x1a303d,
    fogColor: 0x0e1a24,
    fogDensity: 0.014,
    sunColor: 0x8bb6e8,
    sunIntensity: 0.82,
    sunPos: b2t(8.0, 14.0, 13.0),
    hemiSky: 0x2b4b6c,
    hemiGround: 0x11171a,
    hemiIntensity: 0.58,
    fillColor: 0x355876,
    fillIntensity: 0.32,
    exposure: 1.08,
    lanternPower: 3.7,
    uvPower: 2.4,
    waterTint: [0.05, 0.22, 0.26],
    causticsBoost: 0.28,
    stageColor: 0x162026,
    fireflies: 1.0,
  },
];

/* ============================================================================
 * 展馆 1：12m × 9m 江南锦鲤生态大鱼塘
 * ========================================================================== */
export const CAMERA_PRESETS = [
  {
    id: "hero",
    label: "全景鸟瞰",
    icon: "◈",
    pos: b2t(-8.6, -10.8, 9.8),
    target: b2t(7.1, 4.6, 0.05),
    fov: 38,
  },
  {
    id: "underwater",
    label: "半水下前剖",
    icon: "≋",
    pos: b2t(2.0, -11.2, 0.95),
    target: b2t(5.4, 3.2, -0.25),
    fov: 40,
  },
  {
    id: "filter",
    label: "四仓滤池剖面",
    icon: "⚙",
    pos: b2t(20.0, 1.8, 2.1),
    target: b2t(10.5, 5.1, -0.60),
    fov: 38,
  },
  {
    id: "top",
    label: "顶视生态平面",
    icon: "⊞",
    pos: b2t(6.0, 4.46, 20.5),
    target: b2t(6.0, 4.5, 0.0),
    fov: 38,
  },
  {
    id: "pavilion",
    label: "方亭与三叠瀑",
    icon: "⛩",
    pos: b2t(-2.8, -0.6, 4.3),
    target: b2t(5.2, 6.2, 1.05),
    fov: 42,
  },
  {
    id: "koi",
    label: "锦鲤荷花微距",
    icon: "❀",
    pos: b2t(-1.6, -3.5, 1.45),
    target: b2t(3.1, 1.9, -0.55),
    fov: 38,
  },
];

export const HOTSPOTS = [
  {
    id: "pavilion",
    num: 1,
    shortLabel: "临水方亭",
    cat: "新中式园林建筑",
    title: "临水胡桃木方亭 & 观鱼栈桥",
    pos: b2t(2.15, 7.35, 2.35),
    camPos: b2t(-2.4, 1.6, 3.2),
    camTarget: b2t(2.3, 6.8, 1.25),
    metrics: ["2.5m × 2.5m 方亭", "L 型防腐木挑台", "隐藏踏步暖光带"],
    desc: "位于西北侧高台，采用起翘黛瓦四角攒尖顶与深胡桃木格栅，搭配悬挑于水面之上的防腐木观鱼栈桥，可近距离俯瞰锦鲤聚群觅食。",
  },
  {
    id: "waterfall",
    num: 2,
    shortLabel: "三叠瀑布",
    cat: "叠石理水增氧",
    title: "东北青石假山 & 三叠跌水瀑布",
    pos: b2t(7.95, 6.75, 1.65),
    camPos: b2t(3.4, 1.4, 3.6),
    camTarget: b2t(7.8, 6.8, 1.05),
    metrics: ["峰顶 +2.55m", "三级跌水增氧", "迎客松与翠竹掩映"],
    desc: "由4号清水仓水泵加压输送净水至假山顶蓄水池，经三阶青苔石台跌落入池，持续向水体溶氧并推动水面表层水流朝东侧溢流口循环。",
  },
  {
    id: "wetland",
    num: 3,
    shortLabel: "浅水湿地",
    cat: "一级浅水湿地过滤",
    title: "北侧浅水湿地 & 火山石植物净化带",
    pos: b2t(5.95, 6.45, 0.32),
    camPos: b2t(2.2, 2.4, 3.8),
    camTarget: b2t(6.2, 6.4, -0.1),
    metrics: ["水深 -0.35m", "红褐色多孔火山石", "芦苇 / 菖蒲根系脱氮"],
    desc: "三级地形的第一级浅水台地，铺设高孔隙火山岩滤料与穿孔回水布水管，依靠挺水植物根系与好氧微生物吸收氨氮硝酸盐，从源头抑制绿藻。",
  },
  {
    id: "koi_basin",
    num: 4,
    shortLabel: "深水锦鲤",
    cat: "二/三级水深生态",
    title: "1.8m 锦鲤深水主池 & 荷花中水台地",
    pos: b2t(3.6, 1.85, -0.55),
    camPos: b2t(0.6, -6.2, 1.35),
    camTarget: b2t(3.8, 2.0, -0.65),
    metrics: ["深水区 -1.86m", "荷花区 -0.94m", "22 尾五品系锦鲤"],
    desc: "池底缓坡向东侧底排汇聚，深水区稳定水温供红白、大正三色、昭和、山吹黄金、丹顶锦鲤自由巡游；点击任意锦鲤即可查看图鉴并开启水下追拍视角。",
  },
  {
    id: "chamber1",
    num: 5,
    shortLabel: "1号沉淀仓",
    cat: "地下四仓过滤 · 第 1 仓",
    title: "涡流沉淀仓 + 110mm 底排 / 面排",
    pos: b2t(10.85, 2.75, -0.85),
    camPos: b2t(16.2, 0.8, 0.8),
    camTarget: b2t(10.6, 2.9, -0.9),
    metrics: ["Ø110mm 重力底排", "Ø75mm 表面撇油器", "排污立管与阀门"],
    desc: "池底最低点反气举蘑菇头底排依靠重力将鱼粪残饵引入1号沉淀仓，重质污物在涡流减速下沉至仓底定期排空，上层清液翻越挡墙进入2号仓。",
  },
  {
    id: "chamber2",
    num: 6,
    shortLabel: "2号毛刷仓",
    cat: "地下四仓过滤 · 第 2 仓",
    title: "物理拦截仓（24 根悬挂过滤毛刷）",
    pos: b2t(10.95, 4.41, -0.45),
    camPos: b2t(16.2, 3.0, 0.7),
    camTarget: b2t(10.6, 4.4, -0.85),
    metrics: ["3 排 × 8 根毛刷", "304 不锈钢挂杆", "下进上出折流挡板"],
    desc: "蓝黑交错高密尼龙毛刷阵列拦截水中细小悬浮絮体与青苔碎屑，水流经底部过水通道向上均匀穿过下一仓生化填料，避免堵塞。",
  },
  {
    id: "chamber3",
    num: 7,
    shortLabel: "3号细菌屋",
    cat: "地下四仓过滤 · 第 3 仓",
    title: "生化硝化仓（远红外细菌屋 + 生化棉）",
    pos: b2t(10.95, 6.02, -0.95),
    camPos: b2t(16.2, 5.1, 0.7),
    camTarget: b2t(10.6, 6.0, -0.85),
    metrics: ["75 根多孔陶瓷细菌屋", "双层蓝色生化棉", "底部充氧曝气条"],
    desc: "底部充氧条持续供氧，在多孔细菌屋与高通透生化棉表面培养庞大硝化细菌群落，将有毒氨氮（NH₃）逐步转化为低毒硝酸盐（NO₃⁻）。",
  },
  {
    id: "chamber4",
    num: 8,
    shortLabel: "4号水泵UV",
    cat: "地下四仓过滤 · 第 4 仓",
    title: "清水动力仓（变频水泵 + UV 杀菌灯）",
    pos: b2t(11.15, 7.80, -0.20),
    camPos: b2t(16.5, 6.8, 0.8),
    camTarget: b2t(10.8, 7.5, -0.85),
    metrics: ["变频潜水循环泵", "石英套管 UV 紫外灯", "双路瀑布/湿地回流"],
    desc: "经过三级净化的清水由浸没式 UV 杀菌灯灭活悬浮绿藻孢子，再经变频水泵分两路压送至东北假山瀑布源头与浅水湿地，形成 24 小时生态闭环。",
  },
];

export const FILTER_FLOW_PATHS_BLENDER = [
  [
    [7.70, 2.75, -1.80],
    [9.20, 2.78, -1.72],
    [10.55, 2.78, -1.72],
    [10.55, 2.78, -1.15],
    [10.70, 3.15, -0.45],
    [10.70, 3.63, -0.14],
    [10.70, 4.10, -0.40],
    [10.70, 4.65, -1.45],
    [10.70, 5.19, -1.72],
    [10.70, 5.65, -1.55],
    [10.70, 6.10, -0.65],
    [10.70, 6.75, -0.18],
    [10.80, 7.25, -0.85],
    [10.78, 7.40, -1.62],
  ],
  [
    [10.90, 7.40, -1.36],
    [10.90, 7.40, -0.62],
    [9.62, 7.40, -0.62],
    [9.05, 7.55, -0.62],
    [8.62, 7.62, 0.65],
    [8.48, 7.42, 2.04],
    [8.32, 7.12, 2.08],
  ],
  [
    [9.62, 7.40, -0.62],
    [9.62, 6.95, -0.62],
    [8.45, 6.85, -0.45],
    [6.50, 6.75, -0.36],
    [5.40, 6.75, -0.35],
  ],
  [
    [9.12, 2.55, -0.12],
    [9.12, 2.55, -0.45],
    [10.20, 2.55, -0.45],
    [10.20, 2.55, -0.95],
  ],
];

/* ============================================================================
 * 展馆 2：95㎡ 现代北欧原木剖切公寓（10.6m × 9.6m）
 * ========================================================================== */
export const APT_CAMERA_PRESETS = [
  {
    id: "apt_hero",
    label: "全屋鸟瞰",
    icon: "◈",
    pos: b2t(-4.4, -7.8, 15.8),
    target: b2t(6.2, 4.75, 0.55),
    fov: 38,
  },
  {
    id: "apt_top",
    label: "户型平面图",
    icon: "⊞",
    pos: b2t(5.3, 4.76, 18.8),
    target: b2t(5.3, 4.80, 0.0),
    fov: 38,
  },
  {
    id: "apt_rear",
    label: "东北反角全景",
    icon: "❖",
    pos: b2t(16.6, 17.2, 13.6),
    target: b2t(5.2, 4.90, 0.65),
    fov: 38,
  },
  {
    id: "apt_living",
    label: "客餐厅特写",
    icon: "🛋",
    pos: b2t(6.7, 1.3, 6.6),
    target: b2t(2.15, 4.35, 0.72),
    fov: 40,
  },
  {
    id: "apt_master",
    label: "主卧与飘窗",
    icon: "🛏",
    pos: b2t(5.45, 1.25, 7.25),
    target: b2t(8.4, 3.60, 0.65),
    fov: 40,
  },
  {
    id: "apt_north",
    label: "厨卫与书房",
    icon: "📚",
    pos: b2t(5.35, 4.2, 8.6),
    target: b2t(5.35, 8.20, 0.55),
    fov: 42,
  },
];

export const APT_HOTSPOTS = [
  {
    id: "apt_living",
    num: 1,
    shortLabel: "南北客餐厅",
    cat: "LDK 一体化公区",
    title: "现代北欧浅橡木客厅 & 电视背景墙",
    pos: b2t(2.9, 3.3, 1.55),
    camPos: b2t(6.5, 1.4, 6.2),
    camTarget: b2t(2.4, 3.5, 0.8),
    metrics: ["约 28㎡ 客餐厅", "浅橡木鱼骨/工字地板", "格栅隐形灯带"],
    desc: "客餐一体化动线流畅，南接全落地观景阳台引入充沛采光；西侧实木格栅电视墙搭配奶白亚麻转角沙发与落地钓鱼灯，温馨通透。",
  },
  {
    id: "apt_dining",
    num: 2,
    shortLabel: "餐厅咖啡角",
    cat: "社交餐饮区",
    title: "四人实木餐桌 & 独立咖啡餐边柜",
    pos: b2t(2.1, 6.0, 1.45),
    camPos: b2t(5.6, 3.6, 5.4),
    camTarget: b2t(2.0, 6.0, 0.85),
    metrics: ["原木餐桌椅", "奶油色餐边柜", "水吧操作台暖光"],
    desc: "紧邻北侧独立厨房黑框玻璃推拉门，西墙定制奶油色一体餐边柜与嵌入式咖啡角，台面下隐藏 3000K 暖色任务灯带。",
  },
  {
    id: "apt_balcony",
    num: 3,
    shortLabel: "南向观景阳台",
    cat: "休闲家政区",
    title: "5.4m 宽幅南向落地窗阳台",
    pos: b2t(3.0, 0.85, 1.35),
    camPos: b2t(-1.6, -3.5, 4.2),
    camTarget: b2t(3.0, 0.9, 0.8),
    metrics: ["5.4m × 1.26m", "西侧洗烘一体机柜", "东侧藤编休闲茶座"],
    desc: "地台微降 20mm 防溢水设计，西侧嵌入叠放洗烘塔与家政收纳柜，东侧摆放原木藤编休闲椅与绿植盆栽，兼顾实用与日光享受。",
  },
  {
    id: "apt_master",
    num: 4,
    shortLabel: "主卧与飘窗",
    cat: "静谧休憩套房",
    title: "南向主卧 + 2.8m 突出观景大飘窗",
    pos: b2t(8.2, 3.2, 1.65),
    camPos: b2t(5.4, 1.2, 6.8),
    camTarget: b2t(8.3, 3.4, 0.75),
    metrics: ["约 16.5㎡ 主卧", "3m 顶天立地玻璃展示衣柜", "外挑 50cm 观景飘窗"],
    desc: "南北通透独立主卧，配 1.8m 原木软包双人床与双磨砂球形床头暖灯；北侧 3 米定制通顶衣柜含玻璃展示格，南侧外挑飘窗铺设亚麻软垫。",
  },
  {
    id: "apt_kitchen",
    num: 5,
    shortLabel: "L型独立厨房",
    cat: "高效烹饪空间",
    title: "独立 L 型奶油风厨房（双开门冰箱）",
    pos: b2t(1.45, 8.25, 1.55),
    camPos: b2t(4.6, 5.2, 6.2),
    camTarget: b2t(1.45, 8.3, 0.85),
    metrics: ["洗-切-炒黄金三角", "石英石台面", "600×600 防滑哑光砖"],
    desc: "通过窄边黑框长虹玻璃推拉门隔绝油烟而不挡视线，集成奶油色双开门冰箱、双槽水槽、双头燃气灶及吸油烟机吊柜底灯。",
  },
  {
    id: "apt_entry",
    num: 6,
    shortLabel: "水磨石玄关",
    cat: "入户仪式感",
    title: "独立入户落尘玄关 & 悬空鞋柜",
    pos: b2t(3.65, 8.25, 1.55),
    camPos: b2t(3.8, 4.8, 6.2),
    camTarget: b2t(3.65, 8.25, 0.8),
    metrics: ["暖灰水磨石落尘区", "悬空换鞋踢脚灯带", "中空随手置物壁龛"],
    desc: "地面以浅灰水磨石与客厅橡木自然分界形成清晰落尘区；西侧定制悬空通顶玄关柜，底部留空配感应暖光方便常穿鞋收纳。",
  },
  {
    id: "apt_bath",
    num: 7,
    shortLabel: "干湿分离卫浴",
    cat: "洁净卫浴空间",
    title: "三分离极简卫浴（背光镜 + 步入式淋浴）",
    pos: b2t(5.75, 8.25, 1.55),
    camPos: b2t(5.6, 4.8, 6.2),
    camTarget: b2t(5.75, 8.25, 0.85),
    metrics: ["岩板悬空浴室柜", "背光暖色防雾镜", "透明玻璃淋浴房与壁龛"],
    desc: "采用 450×450 仿石纹防滑地砖与玻璃隔断实现彻底干湿分离，内嵌暖光洗漱壁龛与防雾背光镜，夜间柔和不刺眼。",
  },
  {
    id: "apt_study",
    num: 8,
    shortLabel: "多功能书房",
    cat: "办公兼次卧",
    title: "东北静谧书房 & 折叠客卧空间",
    pos: b2t(8.8, 7.6, 1.55),
    camPos: b2t(6.2, 4.2, 6.8),
    camTarget: b2t(8.8, 7.6, 0.8),
    metrics: ["2.2m 原木双人书桌", "整墙开放格书柜", "1.2m 备用单人客床"],
    desc: "北侧靠窗布置宽大原木书桌与高清设计显示器，东墙通高书架摆放书籍摆件，南侧贴墙放置单人床与小床头灯，兼顾居家办公与留宿需求。",
  },
];

/** 公寓室内暖色点光源位置（Blender 坐标） */
export const APT_INTERIOR_LIGHTS_BLENDER = [
  [3.18, 4.34, 1.72, 2.2, 7.5], // 客厅落地钓鱼灯
  [1.45, 6.00, 1.55, 1.6, 6.0], // 餐厅与咖啡角
  [3.65, 8.25, 1.45, 1.3, 5.2], // 玄关暖光
  [1.45, 8.35, 1.65, 1.6, 5.5], // 厨房操作台灯
  [5.40, 8.15, 1.60, 1.7, 5.5], // 卫生间背光镜
  [9.85, 3.15, 1.15, 2.2, 7.2], // 主卧双床头暖灯
  [8.80, 8.40, 1.35, 1.8, 6.2], // 书房书桌台灯
];

/** 电影级自动巡游分镜序列（含机位 + 可选氛围流转） */
export const POND_TOUR_STOPS = [
  { camId: "hero",       mood: "afternoon", duration: 4.8, caption: "全景鸟瞰 · 12m×9m 新中式生态锦鲤池" },
  { camId: "pavilion",   mood: "afternoon", duration: 4.5, caption: "临水胡桃木方亭 · 三叠青石瀑布与迎客松" },
  { camId: "koi",        mood: "afternoon", duration: 4.8, caption: "水下生态微距 · 22 尾锦鲤穿梭荷花与动态焦散" },
  { camId: "filter",     mood: "dusk",      duration: 5.2, caption: "东侧地下 4 仓生物过滤 · 全闭环水循环示踪" },
  { camId: "underwater", mood: "night",     duration: 5.2, caption: "静谧夜景半水下剖面 · 暖灯倒影与萤火虫微光" },
  { camId: "hero",       mood: "morning",   duration: 4.5, caption: "晨光微熹 · 三级水深自然生态闭环" },
];

export const APT_TOUR_STOPS = [
  { camId: "apt_hero",   mood: "afternoon", duration: 4.6, caption: "95㎡ 现代北欧原木公寓 · 2.7m 全屋平剖全景" },
  { camId: "apt_living", mood: "afternoon", duration: 4.6, caption: "南北通透客餐厅 · 原木格栅墙与南向观景阳台" },
  { camId: "apt_master", mood: "dusk",      duration: 4.8, caption: "黄昏暖调主卧 · 3m 玻璃衣柜与外挑观景大飘窗" },
  { camId: "apt_north",  mood: "night",     duration: 5.0, caption: "夜间温馨室内光影 · 独立厨房、三分离卫浴与书房" },
  { camId: "apt_top",    mood: "afternoon", duration: 4.5, caption: "全屋正射平面布局 · 动静分区与科学动线" },
];
