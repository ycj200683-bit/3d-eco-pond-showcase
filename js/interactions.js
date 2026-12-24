import * as THREE from "three";
import { isSwimmableBlender } from "./scene_data.js";

/**
 * ============================================================================
 * 深度交互系统合集 (`interactions.js`)
 * 1. MeasureTool3D         — 双展馆通用 3D 空间实景测距尺（任意两点厘米级标尺）
 * 2. WishLanternManager    — 鱼塘水面许愿莲花河灯（3D 造型 + 真实暖光 + 随波漂浮）
 * 3. UnderwaterLaserLure   — 水下光点逗鱼笔（鼠标按住划水，整群锦鲤实时追光）
 * 4. EcoWaterSimulator     — 生态鱼塘实时水质仿真（DO/NH3/藻类清澈度 + 设备直点开关）
 * 5. SmartApartmentManager — 95㎡ 公寓智能家居互动（门扇开合/智能电视/显示器/分区灯/洗衣机）
 * 6. ApartmentStyleStudio  — 95㎡ 公寓实时家装材质换装工坊（地板/墙漆/织物一键定制）
 * ============================================================================
 */

/* --------------------------------------------------------------------------
 * 1. 3D 空间实景测距尺（双展馆通用）
 * -------------------------------------------------------------------------- */
export class MeasureTool3D {
  constructor(scene, overlayEl) {
    this.scene = scene;
    this.overlayEl = overlayEl;
    this.group = new THREE.Group();
    this.group.name = "FX_Measure_Ruler";
    this.scene.add(this.group);

    this.pendingPoint = null;
    this.pendingMarker = null;
    this.segments = []; // { p1, p2, objs, labelEl }

    this.dotGeo = new THREE.SphereGeometry(0.055, 14, 12);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xffd36e });
    this.lineMat = new THREE.LineBasicMaterial({ color: 0x4fd1b5 });
  }

  addPoint(worldPt) {
    const pt = worldPt.clone();
    const marker = new THREE.Mesh(this.dotGeo, this.dotMat);
    marker.position.copy(pt);
    marker.renderOrder = 15;
    this.group.add(marker);

    if (!this.pendingPoint) {
      this.pendingPoint = pt;
      this.pendingMarker = marker;
      return { completed: false };
    }

    const p1 = this.pendingPoint;
    const p2 = pt;
    const dist = p1.distanceTo(p2);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
    const line = new THREE.Line(lineGeo, this.lineMat);
    line.renderOrder = 15;
    this.group.add(line);

    const labelEl = document.createElement("div");
    labelEl.className = "measure-badge";
    labelEl.textContent = `${dist.toFixed(2)} m`;
    this.overlayEl.appendChild(labelEl);

    const seg = {
      p1,
      p2,
      mid: p1.clone().add(p2).multiplyScalar(0.5),
      objs: [this.pendingMarker, marker, line],
      labelEl,
      dist,
    };
    this.segments.push(seg);
    this.pendingPoint = null;
    this.pendingMarker = null;
    return { completed: true, dist };
  }

  clearAll() {
    if (this.pendingMarker) {
      this.group.remove(this.pendingMarker);
      this.pendingMarker = null;
      this.pendingPoint = null;
    }
    this.segments.forEach((s) => {
      s.objs.forEach((o) => this.group.remove(o));
      if (s.labelEl.parentNode) s.labelEl.parentNode.removeChild(s.labelEl);
    });
    this.segments = [];
  }

  updateProjection(camera) {
    if (this.segments.length === 0) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const proj = new THREE.Vector3();
    for (const s of this.segments) {
      proj.copy(s.mid).project(camera);
      const visible = proj.z >= -1 && proj.z <= 1;
      if (visible) {
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h;
        s.labelEl.style.opacity = "1";
        s.labelEl.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -120%)`;
      } else {
        s.labelEl.style.opacity = "0";
      }
    }
  }
}

/* --------------------------------------------------------------------------
 * 2. 鱼塘水面漂浮许愿莲花河灯（最多 12 盏，带真实暖光点光源与波浪摇曳）
 * -------------------------------------------------------------------------- */
export class WishLanternManager {
  constructor(parentGroup, triggerRippleFn) {
    this.parentGroup = parentGroup;
    this.triggerRipple = triggerRippleFn;
    this.group = new THREE.Group();
    this.group.name = "FX_Wish_Lanterns";
    this.parentGroup.add(this.group);
    this.lanterns = [];
    this.maxCount = 12;

    this.baseMat = new THREE.MeshStandardMaterial({ color: 0x2c6b42, roughness: 0.6 });
    this.petalMat = new THREE.MeshStandardMaterial({
      color: 0xffb3be,
      emissive: 0xff6b7a,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xffe89e });
  }

  _buildLanternMesh(withLight) {
    const root = new THREE.Group();
    // 翠绿莲座
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.025, 14), this.baseMat);
    pad.position.y = 0.012;
    root.add(pad);

    // 双层粉金莲花花瓣（8 + 6 瓣）
    const petalGeo = new THREE.ConeGeometry(0.055, 0.13, 4);
    petalGeo.scale(1.0, 1.0, 0.32);
    for (let ring = 0; ring < 2; ring++) {
      const n = ring === 0 ? 8 : 6;
      const rad = ring === 0 ? 0.088 : 0.056;
      const tilt = ring === 0 ? 0.62 : 0.32;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + ring * 0.35;
        const p = new THREE.Mesh(petalGeo, this.petalMat);
        p.position.set(Math.cos(ang) * rad, 0.065, Math.sin(ang) * rad);
        p.rotation.y = -ang + Math.PI / 2;
        p.rotation.x = tilt;
        root.add(p);
      }
    }

    // 温暖烛火灯芯
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), this.flameMat);
    flame.scale.set(0.85, 1.35, 0.85);
    flame.position.y = 0.075;
    root.add(flame);

    // 真实暖光 PointLight（前 6 盏配实体点光源以保证 60+ FPS 流畅性能）
    let light = null;
    if (withLight) {
      light = new THREE.PointLight(0xffb45c, 1.45, 3.6, 1.7);
      light.position.set(0, 0.16, 0);
      root.add(light);
    }
    return { root, flame, light };
  }

  spawn(tx, tz) {
    if (!isSwimmableBlender(tx, -tz, 0.32)) return false;
    if (this.lanterns.length >= this.maxCount) {
      const oldest = this.lanterns.shift();
      this.group.remove(oldest.root);
    }
    const useLight = this.lanterns.filter((l) => l.light !== null).length < 6;
    const { root, flame, light } = this._buildLanternMesh(useLight);
    root.position.set(tx, 0.008, tz);
    this.group.add(root);

    const ang = Math.random() * Math.PI * 2;
    this.lanterns.push({
      root,
      flame,
      light,
      x: tx,
      z: tz,
      vx: Math.cos(ang) * 0.065,
      vz: Math.sin(ang) * 0.065,
      phase: Math.random() * Math.PI * 2,
    });
    if (this.triggerRipple) this.triggerRipple(tx, tz, 0.9);
    return true;
  }

  clearAll() {
    this.lanterns.forEach((l) => this.group.remove(l.root));
    this.lanterns = [];
  }

  update(dt, elapsed, isNight) {
    for (const l of this.lanterns) {
      const nx = l.x + l.vx * dt;
      const nz = l.z + l.vz * dt;
      if (isSwimmableBlender(nx, -nz, 0.36)) {
        l.x = nx;
        l.z = nz;
      } else {
        l.vx = -l.vx * 0.9;
        l.vz = -l.vz * 0.9;
      }
      // 轻柔水面漂流与微晃
      l.root.position.set(l.x, 0.008 + Math.sin(elapsed * 2.4 + l.phase) * 0.012, l.z);
      l.root.rotation.y += dt * 0.22;
      l.root.rotation.z = Math.sin(elapsed * 1.9 + l.phase) * 0.06;
      l.root.rotation.x = Math.cos(elapsed * 1.6 + l.phase) * 0.05;

      const flicker = 0.88 + 0.16 * Math.sin(elapsed * 9.5 + l.phase * 3.0);
      l.flame.scale.set(0.85, 1.25 * flicker, 0.85);
      if (l.light) {
        l.light.intensity = (isNight ? 2.2 : 1.05) * flicker;
      }
    }
  }
}

/* --------------------------------------------------------------------------
 * 3. 水下光点逗鱼笔（按住鼠标滑过水面，吸引整群锦鲤追光起舞）
 * -------------------------------------------------------------------------- */
export class UnderwaterLaserLure {
  constructor(parentGroup, triggerRippleFn) {
    this.parentGroup = parentGroup;
    this.triggerRipple = triggerRippleFn;
    this.active = false;
    this.pos = new THREE.Vector3(3.5, -0.25, -2.5);
    this.rippleCooldown = 0;

    this.group = new THREE.Group();
    this.group.visible = false;

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0x9ffff0 })
    );
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.23, 28),
      new THREE.MeshBasicMaterial({
        color: 0x4fd1b5,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    halo.rotation.x = -Math.PI / 2;
    this.halo = halo;

    this.light = new THREE.PointLight(0x64ffe8, 2.2, 4.0, 1.6);
    this.group.add(core, halo, this.light);
    this.parentGroup.add(this.group);
  }

  setTarget(tx, tz) {
    if (!isSwimmableBlender(tx, -tz, 0.36)) return false;
    this.active = true;
    this.pos.set(tx, -0.22, tz);
    this.group.visible = true;
    this.group.position.copy(this.pos);
    if (this.rippleCooldown <= 0 && this.triggerRipple) {
      this.triggerRipple(tx, tz, 0.52);
      this.rippleCooldown = 0.28;
    }
    return true;
  }

  deactivate() {
    this.active = false;
    this.group.visible = false;
  }

  update(dt, elapsed) {
    if (this.rippleCooldown > 0) this.rippleCooldown -= dt;
    if (!this.active) return;
    const s = 0.9 + 0.2 * Math.sin(elapsed * 8.0);
    this.halo.scale.set(s, s, 1);
    this.halo.rotation.z = elapsed * 2.2;
  }
}

/* --------------------------------------------------------------------------
 * 4. 生态鱼塘实时水质仿真器（关联水泵流量 / UV 杀菌灯 / 双曝气盘 / 排污阀）
 * -------------------------------------------------------------------------- */
export class EcoWaterSimulator {
  constructor() {
    this.pumpOn = true;
    this.pumpFlow = 1.0; // 0.0 ~ 1.5
    this.uvOn = true;
    this.aeratorOn = true;

    // 实时模拟生态水质参数
    this.dissolvedOxygen = 8.4; // mg/L (健康范围 6.5 ~ 9.5)
    this.ammonia = 0.04;        // mg/L (越低越好 < 0.15 优)
    this.clarity = 96.0;        // % 清澈度 (100 翡翠透明，30 绿藻浑浊)
    this.tempC = 22.6;
  }

  addFeedLoad(pelletCount = 6) {
    // 适度投喂带来微量有机物负荷，过度投喂且关泵/关 UV 时水质会明显下降
    this.ammonia = Math.min(1.2, this.ammonia + pelletCount * 0.008);
    if (!this.pumpOn || !this.uvOn) {
      this.clarity = Math.max(28, this.clarity - pelletCount * 0.9);
    }
  }

  flushSludgeValve() {
    this.ammonia = Math.max(0.02, this.ammonia * 0.25);
    this.clarity = Math.min(99, this.clarity + 18);
  }

  triggerAlgaeBloomDemo() {
    // 一键模拟停电停滤后的绿藻浑水状态，便于直观对比开机净化效果
    this.pumpOn = false;
    this.uvOn = false;
    this.aeratorOn = false;
    this.clarity = 34;
    this.dissolvedOxygen = 4.6;
    this.ammonia = 0.48;
  }

  triggerFullPurifyDemo() {
    this.pumpOn = true;
    this.pumpFlow = 1.25;
    this.uvOn = true;
    this.aeratorOn = true;
  }

  update(dt, koiCount = 22) {
    const flow = this.pumpOn ? this.pumpFlow : 0.0;
    const bioLoad = koiCount / 22.0;

    // 1. 溶氧 DO 动态平衡（瀑布落水 + 曝气盘充氧 - 锦鲤耗氧）
    const targetDO = THREE.MathUtils.clamp(
      3.8 + flow * 2.5 + (this.aeratorOn ? 2.4 : 0.0) - (bioLoad - 1.0) * 0.45,
      3.2,
      9.6
    );
    this.dissolvedOxygen += (targetDO - this.dissolvedOxygen) * Math.min(1.0, dt * 0.22);

    // 2. 氨氮 NH3 动态平衡（生化细菌屋 + 湿地脱氮）
    const targetNH3 = this.pumpOn
      ? Math.max(0.02, 0.06 * bioLoad / Math.max(0.4, flow))
      : Math.min(0.95, 0.55 * bioLoad);
    this.ammonia += (targetNH3 - this.ammonia) * Math.min(1.0, dt * 0.14);

    // 3. 水质清澈度（受水泵循环过滤 + UV 抑藻双重控制）
    let targetClarity = 97;
    if (!this.pumpOn) targetClarity -= 38;
    else if (flow < 0.5) targetClarity -= 16;
    if (!this.uvOn) targetClarity -= 32;
    if (this.ammonia > 0.25) targetClarity -= 14;
    targetClarity = THREE.MathUtils.clamp(targetClarity, 26, 99);
    this.clarity += (targetClarity - this.clarity) * Math.min(1.0, dt * 0.28);
  }

  /** 返回当前水质清澈度对应的翡翠 ↔ 藻绿浑浊度系数 (0=翡翠清澈, 1=藻绿浑浊) */
  getTurbidityFactor() {
    return THREE.MathUtils.clamp((96 - this.clarity) / 70, 0.0, 1.0);
  }

  getGrade() {
    if (this.clarity >= 82 && this.dissolvedOxygen >= 6.5) return { text: "极优 · 翡翠净水", cls: "grade-good" };
    if (this.clarity >= 56 && this.dissolvedOxygen >= 5.2) return { text: "中等 · 轻微浮藻", cls: "grade-warn" };
    return { text: "偏浊 · 需开启循环/UV", cls: "grade-bad" };
  }
}

/* --------------------------------------------------------------------------
 * 5. 95㎡ 原木公寓智能家居交互管理器（真实门扇开合/智能电视/电脑屏/单灯/洗衣机）
 * -------------------------------------------------------------------------- */
export class SmartApartmentManager {
  constructor(aptRoot, aptInteriorLights) {
    this.aptRoot = aptRoot;
    this.aptInteriorLights = aptInteriorLights;
    this.doors = [];        // { id, label, type: 'slide'|'swing', group, open, cur, openVal }
    this.roomLights = [];   // { id, label, on, lights, emissives }
    this.pickables = [];    // 所有绑定 userData.smartAction 的可点击网格

    this.tvChannel = 1;     // 0=关机, 1=温暖壁炉, 2=北欧山林, 3=极简数字时钟
    this.monitorMode = 1;   // 0=息屏, 1=3D架构看板, 2=代码终端
    this.washerRunning = false;
    this.washerBasePos = null;
    this.washerGroup = null;
    this.tvCanvas = null;
    this.tvTex = null;
    this.monCanvas = null;
    this.monTex = null;
    this._canvasTick = 0;

    this._setupInteractiveElements();
  }

  _collectByPrefix(prefix) {
    const out = [];
    this.aptRoot.traverse((o) => {
      if (o.isMesh && o.name && o.name.startsWith(prefix)) out.push(o);
    });
    return out;
  }

  _bindClickable(meshes, action) {
    meshes.forEach((m) => {
      m.userData.smartAction = action;
      this.pickables.push(m);
    });
  }

  _setupInteractiveElements() {
    this.aptRoot.updateMatrixWorld(true);
    // 1. 滑动推拉门（阳台中心玻璃门 & 厨房双扇黑框玻璃门）
    this._registerSlidingDoor(
      "door_balcony",
      "阳台玻璃推拉门",
      this._collectByPrefix("Door_Balcony_Sliding_P1_"),
      new THREE.Vector3(1.28, 0, 0)
    );
    this._registerSlidingDoor(
      "door_kitchen",
      "厨房黑框玻璃推拉门",
      this._collectByPrefix("Door_Kitchen_Sliding_P0_"),
      new THREE.Vector3(0.76, 0, 0)
    );

    // 2. 合页平开门（主卧门 / 书房门 / 卫生间门 / 淋浴房玻璃门）
    this._registerSwingDoor("door_master", "主卧实木门", [
      ...this._collectByPrefix("Door_Master_Bedroom_Leaf"),
      ...this._collectByPrefix("Door_Master_Bedroom_Lever"),
      ...this._collectByPrefix("Door_Master_Bedroom_Neck"),
      ...this._collectByPrefix("Door_Master_Bedroom_Rosette"),
    ], 1.25);

    this._registerSwingDoor("door_study", "书房实木门", [
      ...this._collectByPrefix("Door_Study_Guest_Leaf"),
      ...this._collectByPrefix("Door_Study_Guest_Lever"),
      ...this._collectByPrefix("Door_Study_Guest_Neck"),
      ...this._collectByPrefix("Door_Study_Guest_Rosette"),
    ], -1.25);

    this._registerSwingDoor("door_bath", "卫生间磨砂门", [
      ...this._collectByPrefix("Door_Bathroom_Leaf"),
      ...this._collectByPrefix("Door_Bathroom_Glass"),
      ...this._collectByPrefix("Door_Bathroom_Lever"),
      ...this._collectByPrefix("Door_Bathroom_Neck"),
      ...this._collectByPrefix("Door_Bathroom_Rosette"),
    ], 1.2);

    this._registerSwingDoor("door_shower", "淋浴房玻璃门", [
      ...this._collectByPrefix("Bath_ShowerDoor_"),
    ], -1.15);

    // 3. 智能电视动态屏幕（CanvasTexture）
    const tvMesh = this.aptRoot.getObjectByName("TV_Screen");
    if (tvMesh && tvMesh.isMesh) {
      this.tvCanvas = document.createElement("canvas");
      this.tvCanvas.width = 512;
      this.tvCanvas.height = 288;
      this.tvTex = new THREE.CanvasTexture(this.tvCanvas);
      this.tvTex.colorSpace = THREE.SRGBColorSpace;
      this.tvMat = new THREE.MeshStandardMaterial({
        map: this.tvTex,
        emissiveMap: this.tvTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.9,
        roughness: 0.14,
      });
      this.tvMat.clippingPlanes = tvMesh.material ? tvMesh.material.clippingPlanes : [];
      tvMesh.material = this.tvMat;
      this._drawTVCanvas(0);
      this._bindClickable(
        [tvMesh, ...this._collectByPrefix("TV_Frame")],
        { type: "tv", label: "客厅智能电视（切换频道/开关机）" }
      );
    }

    // 4. 书房电脑显示器动态切换
    const monMesh = this.aptRoot.getObjectByName("Monitor_Display");
    if (monMesh && monMesh.isMesh) {
      this.monCanvas = document.createElement("canvas");
      this.monCanvas.width = 512;
      this.monCanvas.height = 288;
      this.monTex = new THREE.CanvasTexture(this.monCanvas);
      this.monTex.colorSpace = THREE.SRGBColorSpace;
      this.monMat = new THREE.MeshStandardMaterial({
        map: this.monTex,
        emissiveMap: this.monTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.85,
        roughness: 0.15,
      });
      this.monMat.clippingPlanes = monMesh.material ? monMesh.material.clippingPlanes : [];
      monMesh.material = this.monMat;
      this._drawMonitorCanvas(0);
      this._bindClickable(
        [monMesh, ...this._collectByPrefix("Monitor_Bezel")],
        { type: "monitor", label: "书房设计显示器（切换画面/息屏）" }
      );
    }

    // 5. 阳台滚筒洗衣机运转交互
    const washerMeshes = this._collectByPrefix("Bal_Washer_");
    if (washerMeshes.length > 0) {
      this.washerMeshes = washerMeshes;
      this.washerDrum = this.aptRoot.getObjectByName("Bal_Washer_DrumGlass");
      this._bindClickable(washerMeshes, { type: "washer", label: "阳台滚筒洗衣机（启停洗涤运转）" });
    }

    // 6. 单间灯具独立点击开关（客厅落地灯 / 主卧双床头灯 / 书房台灯 / 卫浴背光镜）
    const bindLamp = (id, label, prefixes, lightIdx) => {
      const meshes = prefixes.flatMap((p) => this._collectByPrefix(p));
      if (meshes.length === 0) return;
      const light = this.aptInteriorLights[lightIdx] || null;
      const entry = { id, label, on: true, light };
      this.roomLights.push(entry);
      this._bindClickable(meshes, { type: "room_light", id, label: `${label}（点击开关灯）` });
    };
    bindLamp("lamp_living", "客厅落地钓鱼灯", ["ArcLamp_"], 0);
    bindLamp("lamp_master", "主卧双床头暖灯", ["MLamp_North_", "MLamp_South_"], 5);
    bindLamp("lamp_study", "书房台灯与床头灯", ["DeskLamp_", "GLamp_Study_"], 6);
    bindLamp("lamp_bath", "卫浴防雾背光镜", ["Bath_Mirror"], 4);
  }

  _registerSlidingDoor(id, label, meshes, slideOffsetVec) {
    if (!meshes || meshes.length === 0) return;
    const grp = new THREE.Group();
    grp.name = `SmartDoor_${id}`;
    const parent = meshes[0].parent;
    parent.add(grp);
    grp.updateMatrixWorld(true);
    meshes.forEach((m) => grp.attach(m));

    const entry = {
      id,
      label,
      type: "slide",
      group: grp,
      basePos: grp.position.clone(),
      slideOffset: slideOffsetVec,
      open: false,
      cur: 0,
    };
    this.doors.push(entry);
    this._bindClickable(meshes, { type: "door", id, label: `${label}（点击滑开/关闭）` });
  }

  _registerSwingDoor(id, label, meshes, openAngleRad) {
    if (!meshes || meshes.length === 0) return;
    const box = new THREE.Box3();
    meshes.forEach((m) => box.expandByObject(m));
    const size = new THREE.Vector3();
    box.getSize(size);

    // 沿门扇长边一端作为真实合页轴点
    const pivotPos = new THREE.Vector3();
    if (size.x >= size.z) {
      pivotPos.set(box.min.x, box.min.y, (box.min.z + box.max.z) * 0.5);
    } else {
      pivotPos.set((box.min.x + box.max.x) * 0.5, box.min.y, box.min.z);
    }

    const pivot = new THREE.Group();
    pivot.name = `SmartPivot_${id}`;
    pivot.position.copy(pivotPos);
    const parent = meshes[0].parent;
    parent.add(pivot);
    pivot.updateMatrixWorld(true);
    meshes.forEach((m) => pivot.attach(m));

    const entry = {
      id,
      label,
      type: "swing",
      group: pivot,
      openAngle: openAngleRad,
      open: false,
      cur: 0,
    };
    this.doors.push(entry);
    this._bindClickable(meshes, { type: "door", id, label: `${label}（点击推开/关合）` });
  }

  handleAction(action) {
    if (!action) return null;
    if (action.type === "door") {
      const d = this.doors.find((x) => x.id === action.id);
      if (d) {
        d.open = !d.open;
        return `${d.label}：已${d.open ? "打开" : "关闭"}`;
      }
    }
    if (action.type === "tv") {
      this.tvChannel = (this.tvChannel + 1) % 4;
      const names = ["已关闭", "温暖壁炉动画", "江南翠湖风光", "北欧极简时钟"];
      this._drawTVCanvas(this._canvasTick);
      return `客厅智能电视：${names[this.tvChannel]}`;
    }
    if (action.type === "monitor") {
      this.monitorMode = (this.monitorMode + 1) % 3;
      const names = ["已息屏待机", "3D 建筑设计面板", "全栈代码工作台"];
      this._drawMonitorCanvas(this._canvasTick);
      return `书房显示器：${names[this.monitorMode]}`;
    }
    if (action.type === "washer") {
      this.washerRunning = !this.washerRunning;
      return `阳台滚筒洗衣机：${this.washerRunning ? "已启动轻柔洗涤运转" : "已暂停运转"}`;
    }
    if (action.type === "room_light") {
      const rl = this.roomLights.find((x) => x.id === action.id);
      if (rl) {
        rl.on = !rl.on;
        if (rl.light) rl.light.visible = rl.on;
        return `${rl.label}：已${rl.on ? "开启" : "关闭"}`;
      }
    }
    return null;
  }

  toggleAllDoors(openState) {
    this.doors.forEach((d) => { d.open = openState; });
  }

  _drawTVCanvas(t) {
    if (!this.tvCanvas) return;
    const ctx = this.tvCanvas.getContext("2d");
    const w = this.tvCanvas.width;
    const h = this.tvCanvas.height;

    if (this.tvChannel === 0) {
      ctx.fillStyle = "#080b0e";
      ctx.fillRect(0, 0, w, h);
      this.tvMat.emissiveIntensity = 0.05;
    } else if (this.tvChannel === 1) {
      // 温暖动态壁炉火焰
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#1c0e0a");
      g.addColorStop(1, "#4d1a0a");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) {
        const fx = 110 + i * 36 + Math.sin(t * 4.5 + i * 1.7) * 14;
        const fh = 90 + Math.sin(t * 6.2 + i * 2.3) * 32;
        const rad = ctx.createRadialGradient(fx, h - 42, 8, fx, h - 60, fh);
        rad.addColorStop(0, "rgba(255,244,178,0.95)");
        rad.addColorStop(0.45, "rgba(255,134,38,0.78)");
        rad.addColorStop(1, "rgba(180,35,10,0)");
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(fx, h - 45, fh, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(255,232,190,0.85)";
      ctx.font = "600 18px sans-serif";
      ctx.fillText("COZY FIREPLACE · 4K AMBIENCE", 24, 34);
      this.tvMat.emissiveIntensity = 1.05;
    } else if (this.tvChannel === 2) {
      // 江南青绿山水动态波纹
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#244c5a");
      g.addColorStop(0.55, "#599890");
      g.addColorStop(1, "#1e4b45");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffe5a8";
      ctx.beginPath();
      ctx.arc(380, 74, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1d3d3c";
      ctx.beginPath();
      ctx.moveTo(0, 195);
      for (let x = 0; x <= w; x += 16) {
        ctx.lineTo(x, 145 + Math.sin(x * 0.015 + 0.6) * 32 + Math.cos(x * 0.03) * 14);
      }
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fill();
      ctx.strokeStyle = "rgba(220,255,246,0.45)";
      ctx.lineWidth = 2;
      for (let r = 0; r < 5; r++) {
        const y = 212 + r * 14;
        ctx.beginPath();
        ctx.moveTo(40 + Math.sin(t * 2 + r) * 24, y);
        ctx.lineTo(460 + Math.cos(t * 1.8 + r) * 24, y);
        ctx.stroke();
      }
      this.tvMat.emissiveIntensity = 0.95;
    } else {
      // 极简北欧数字时钟
      ctx.fillStyle = "#13191c";
      ctx.fillRect(0, 0, w, h);
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const ss = String(now.getSeconds()).padStart(2, "0");
      ctx.fillStyle = "#dfbe7f";
      ctx.font = "700 76px monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${hh}:${mm}:${ss}`, w / 2, h / 2 + 18);
      ctx.fillStyle = "#7cb8aa";
      ctx.font = "500 18px sans-serif";
      ctx.fillText("NORDIC SMART HOME · 23.5°C · 湿度 48%", w / 2, h / 2 + 64);
      ctx.textAlign = "left";
      this.tvMat.emissiveIntensity = 0.85;
    }
    this.tvTex.needsUpdate = true;
  }

  _drawMonitorCanvas(t) {
    if (!this.monCanvas) return;
    const ctx = this.monCanvas.getContext("2d");
    const w = this.monCanvas.width;
    const h = this.monCanvas.height;

    if (this.monitorMode === 0) {
      ctx.fillStyle = "#090c10";
      ctx.fillRect(0, 0, w, h);
      this.monMat.emissiveIntensity = 0.05;
    } else if (this.monitorMode === 1) {
      ctx.fillStyle = "#f4f2ec";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#262b31";
      ctx.fillRect(0, 0, w, 34);
      ctx.fillStyle = "#dfbe7f";
      ctx.font = "600 14px sans-serif";
      ctx.fillText("STUDIO CAD · 95m² NORDIC PLAN", 18, 22);
      ctx.fillStyle = "#e3ddd2";
      ctx.fillRect(20, 52, 220, 212);
      ctx.fillStyle = "#c8d9cf";
      ctx.fillRect(258, 52, 234, 100);
      ctx.fillStyle = "#e6cdb8";
      ctx.fillRect(258, 166, 234, 98);
      // 跳动指标条
      ctx.fillStyle = "#348472";
      const barW = 120 + Math.sin(t * 2.2) * 35;
      ctx.fillRect(276, 102, barW, 18);
      this.monMat.emissiveIntensity = 0.72;
    } else {
      ctx.fillStyle = "#0e151a";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#4fd1b5";
      ctx.font = "15px monospace";
      const lines = [
        "$ blender --scene apartment_95m2.blend",
        "✓ WebGL PBR shaders compiled (61 mats)",
        "✓ SmartHome doors & lights online",
        `> FPS: 100+ | Solar sync: active [${Math.floor(t) % 60}s]`,
        "> Ready for interactive interior design_",
      ];
      lines.forEach((ln, idx) => ctx.fillText(ln, 22, 54 + idx * 38));
      this.monMat.emissiveIntensity = 0.92;
    }
    this.monTex.needsUpdate = true;
  }

  update(dt, elapsed) {
    // 门扇平滑动画插值
    for (const d of this.doors) {
      const target = d.open ? 1.0 : 0.0;
      d.cur += (target - d.cur) * Math.min(1.0, dt * 5.2);
      if (d.type === "slide") {
        d.group.position.copy(d.basePos).addScaledVector(d.slideOffset, d.cur);
      } else {
        d.group.rotation.y = d.openAngle * d.cur;
      }
    }

    // 洗衣机柔和运转微震 + 滚筒指示微光
    if (this.washerRunning && this.washerDrum) {
      const pulse = 0.4 + 0.4 * Math.sin(elapsed * 14.0);
      if (this.washerDrum.material && this.washerDrum.material.emissive) {
        this.washerDrum.material.emissive.setRGB(0.18 * pulse, 0.55 * pulse, 0.72 * pulse);
      }
    } else if (this.washerDrum && this.washerDrum.material && this.washerDrum.material.emissive) {
      this.washerDrum.material.emissive.setRGB(0, 0, 0);
    }

    // 每 ~0.18s 刷新一次电视/显示器动态画面（省 CPU 又流畅）
    this._canvasTick += dt;
    if (this._canvasTick > 0.18) {
      this._canvasTick = 0;
      if (this.tvChannel > 0) this._drawTVCanvas(elapsed);
      if (this.monitorMode > 0) this._drawMonitorCanvas(elapsed);
    }
  }
}

/* --------------------------------------------------------------------------
 * 6. 95㎡ 公寓实时家装材质换装工坊（地板 / 墙漆 / 软装布艺一键定制）
 * -------------------------------------------------------------------------- */
export const APT_STYLE_PRESETS = {
  floor: [
    { id: "oak",     label: "北欧浅橡木", tint: 0xffffff, roughness: 0.36 },
    { id: "walnut",  label: "复古深胡桃", tint: 0x6f4a32, roughness: 0.32 },
    { id: "teak",    label: "温润暖柚木", tint: 0xd49456, roughness: 0.38 },
    { id: "cement",  label: "侘寂微水泥", tint: 0xb7b5ae, roughness: 0.78, removeMap: true },
  ],
  wall: [
    { id: "cream",   label: "奶油蛋壳白", color: 0xe6dfd0 },
    { id: "sage",    label: "莫兰迪绿",   color: 0xc9d4c5 },
    { id: "latte",   label: "法式暖奶茶", color: 0xdccbb8 },
    { id: "greige",  label: "高级浅灰咖", color: 0xc9c5be },
  ],
  fabric: [
    { id: "oat",     label: "自然燕麦麻", primary: 0xd1c7b8, accent: 0xa65f44 },
    { id: "caramel", label: "落日焦糖橙", primary: 0xc97b4b, accent: 0x7d4329 },
    { id: "slate",   label: "静谧雾霾蓝", primary: 0x6e8599, accent: 0x3f5468 },
    { id: "olive",   label: "森系橄榄绿", primary: 0x74896c, accent: 0x455840 },
  ],
};

export class ApartmentStyleStudio {
  constructor(aptRoot) {
    this.aptRoot = aptRoot;
    this.matMap = new Map();
    this.origFloorMap = null;

    aptRoot.traverse((o) => {
      if (o.isMesh && o.material && o.material.name) {
        this.matMap.set(o.material.name, o.material);
      }
    });
    const fl = this.matMap.get("Floor_Nordic_Oak");
    if (fl && fl.map) this.origFloorMap = fl.map;
  }

  applyFloor(id) {
    const p = APT_STYLE_PRESETS.floor.find((x) => x.id === id);
    const mat = this.matMap.get("Floor_Nordic_Oak");
    if (!p || !mat) return null;
    mat.map = p.removeMap ? null : this.origFloorMap;
    mat.color.setHex(p.tint);
    mat.roughness = p.roughness;
    mat.needsUpdate = true;
    return p.label;
  }

  applyWall(id) {
    const p = APT_STYLE_PRESETS.wall.find((x) => x.id === id);
    const mat = this.matMap.get("Wall_Cream_Eggshell");
    if (!p || !mat) return null;
    mat.color.setHex(p.color);
    mat.needsUpdate = true;
    return p.label;
  }

  applyFabric(id) {
    const p = APT_STYLE_PRESETS.fabric.find((x) => x.id === id);
    if (!p) return null;
    ["Fabric_Linen_Cream", "Fabric_Linen_Oatmeal"].forEach((k) => {
      const m = this.matMap.get(k);
      if (m) { m.color.setHex(p.primary); m.needsUpdate = true; }
    });
    ["Fabric_Linen_Terracotta", "Fabric_Linen_Taupe", "Fabric_Linen_SlateBlue"].forEach((k) => {
      const m = this.matMap.get(k);
      if (m) { m.color.setHex(p.accent); m.needsUpdate = true; }
    });
    return p.label;
  }
}
