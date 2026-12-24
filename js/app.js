import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  b2t,
  Z_BASE_BOT,
  APT_Z_BASE_BOT,
  CAMERA_PRESETS,
  HOTSPOTS,
  APT_CAMERA_PRESETS,
  APT_HOTSPOTS,
  APT_INTERIOR_LIGHTS_BLENDER,
  MOOD_PRESETS,
  WEATHER_PRESETS,
  POND_TOUR_STOPS,
  APT_TOUR_STOPS,
  isSwimmableBlender,
} from "./scene_data.js";
import {
  createDynamicWaterMaterial,
  createWaterfallMaterial,
  injectUnderwaterCaustics,
  injectPlantSway,
  KoiSchoolController,
  PondParticleSystems,
  WeatherEffectsSystem,
} from "./pond_effects.js";
import {
  MeasureTool3D,
  WishLanternManager,
  UnderwaterLaserLure,
  EcoWaterSimulator,
  SmartApartmentManager,
  ApartmentStyleStudio,
  APT_STYLE_PRESETS,
} from "./interactions.js";
import { NatureAudioEngine } from "./audio_engine.js";

/**
 * 3D 建筑与生态交互双展馆 — 深度可玩交互沙盒主引擎
 */
class DualExhibitionSandboxApp {
  constructor() {
    this.container = document.getElementById("canvas-container");
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    // 展馆与交互模式
    this.activeHall = "pond";    // "pond" | "apartment"
    this.activeTool = "interact"; // "interact" | "laser" | "lantern" | "measure"
    this.isAnimating = true;
    this.isRoamMode = false;
    this.isTouring = false;
    this.tourIndex = 0;
    this.tourTimer = 0;

    // 日照时间轴状态 (06:00 .. 22:00)
    this.solarHour = 14.5;
    this.solarPlaying = false;
    this.activeMoodId = "afternoon";
    this.activeWeatherId = "clear";
    this.activeCamId = "hero";

    // 选中与追拍状态
    this.activeHotspotIdx = -1;
    this.selectedKoiIdx = -1;
    this.followingKoiIdx = -1;
    this.hotspotsEnabled = true;
    this.waterVisible = true;
    this.aptLightsEnabled = true;
    this.allDoorsOpen = false;
    this.feedCount = 0;
    this.rippleIdx = 0;

    // 相机平滑插值
    this.camAnim = null;
    this._tmpFollowPos = new THREE.Vector3();
    this._tmpFollowTarget = new THREE.Vector3();

    // 键鼠漫游 & 逗鱼拖拽状态
    this.keys = {};
    this.roamDragging = false;
    this.laserDragging = false;
    this.roamLastX = 0;
    this.roamLastY = 0;
    this.roamYaw = 0;
    this.roamPitch = 0;

    // 射线与悬停发现
    this.pointerDownPos = null;
    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
    this.hoverCheckAccum = 0;
    this.lastMouseClient = null;

    // 实时 3D 剖切面
    this.clipPlaneX = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 12.2);
    this.clipPlaneZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 9.2);
    this.clippingPlanes = [this.clipPlaneX, this.clipPlaneZ];

    // 共享着色器 Uniform
    this.sharedUniforms = {
      uTime: { value: 0 },
      uCausticsBoost: { value: 1.0 },
      uWaterVisible: { value: 1.0 },
      uSwayAmp: { value: 1.0 },
    };

    // 双展馆根容器与资产引用
    this.pondRoot = new THREE.Group();
    this.aptRoot = new THREE.Group();
    this.aptRoot.visible = false;

    this.pondLoaded = false;
    this.aptLoaded = false;
    this.aptLoading = false;

    this.pondGroups = {};
    this.aptGroups = {};
    this.pondEmissives = { lantern: [], deck: [], uv: [] };
    this.aptEmissives = [];
    this.pondDevicePickables = [];
    this.waterfallMeshes = [];
    this.valveWheelMesh = null;
    this.valveSpinRemaining = 0;
    this.pondLanternState = [true, true, true, true];

    this.waterMat = null;
    this.waterfallMat = null;
    this.chamberWaterMeshes = [];

    // 深度交互子系统
    this.audio = new NatureAudioEngine();
    this.ecoSim = new EcoWaterSimulator();
    this.smartApt = null;
    this.aptStyle = null;
    this.wishLanterns = null;
    this.laserLure = null;

    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.ecoUiAccum = 0;

    this._initRendererAndScene();
    this._initSkyAndStage();
    this._initLights();
    this._initControls();
    this._initWeatherAndTools();
    this._initStaticUI();
    this._rebuildHallUI("pond");
    this._loadPondModel();
    this._bindEvents();
    this._exposeDebugAPI();
    this._animate();
  }

  _initRendererAndScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xdad9d1, 0.008);
    this.scene.add(this.pondRoot);
    this.scene.add(this.aptRoot);

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.08, 220);
    this.camera.position.set(...CAMERA_PRESETS[0].pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;

    this.container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
  }

  _initSkyAndStage() {
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(0x4b8cc2) },
      uMidColor: { value: new THREE.Color(0xa9cde2) },
      uHorizonColor: { value: new THREE.Color(0xe6e4dc) },
    };
    const skyGeo = new THREE.SphereGeometry(140, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, -0.1, 1.0);
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(-0.02, 0.24, h));
          col = mix(col, uTopColor, smoothstep(0.22, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.position.set(6, 0, -4.5);
    this.scene.add(this.skyDome);

    const stageGeo = new THREE.CircleGeometry(125, 64);
    stageGeo.rotateX(-Math.PI / 2);
    this.stageMat = new THREE.MeshStandardMaterial({ color: 0xc9c6be, roughness: 0.94, metalness: 0.0 });
    this.stageFloor = new THREE.Mesh(stageGeo, this.stageMat);
    this.stageFloor.position.set(6, Z_BASE_BOT - 0.092, -4.5);
    this.stageFloor.receiveShadow = true;
    this.scene.add(this.stageFloor);
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xdcebf7, 0x6d6658, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 3.1);
    this.sunLight.position.set(...b2t(-6.5, -8.0, 12.5));
    this.sunLight.target.position.set(...b2t(6.0, 4.5, -0.4));
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1.0;
    this.sunLight.shadow.camera.far = 44.0;
    this.sunLight.shadow.camera.left = -12.5;
    this.sunLight.shadow.camera.right = 12.5;
    this.sunLight.shadow.camera.top = 12.0;
    this.sunLight.shadow.camera.bottom = -12.0;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.eastFill = new THREE.DirectionalLight(0xebf4ff, 0.7);
    this.eastFill.position.set(...b2t(22.0, 4.5, 6.5));
    this.eastFill.target.position.set(...b2t(10.0, 5.0, -0.6));
    this.scene.add(this.eastFill);
    this.scene.add(this.eastFill.target);

    this.frontFill = new THREE.DirectionalLight(0xdef4f2, 0.35);
    this.frontFill.position.set(...b2t(4.5, -12.0, 2.0));
    this.frontFill.target.position.set(...b2t(5.0, 2.0, -0.9));
    this.scene.add(this.frontFill);
    this.scene.add(this.frontFill.target);

    // 鱼塘庭院灯笼与 UV 杀菌灯
    this.pondLanternLights = [];
    const addPondPoint = (bx, by, bz, baseIntensity, dist) => {
      const pl = new THREE.PointLight(0xffb866, baseIntensity, dist, 1.6);
      pl.position.set(...b2t(bx, by, bz));
      pl.userData.baseIntensity = baseIntensity;
      this.pondRoot.add(pl);
      this.pondLanternLights.push(pl);
    };
    addPondPoint(2.15, 7.35, 2.02, 2.6, 8.5); // 0: 方亭吊灯
    addPondPoint(4.68, 6.72, 0.90, 1.4, 5.4); // 1: 栈桥旁石灯笼
    addPondPoint(6.82, 7.62, 0.95, 1.4, 5.4); // 2: 瀑布旁石灯笼
    addPondPoint(2.40, 3.85, 0.08, 1.1, 4.5); // 3: 栈桥下灯带

    this.uvLight = new THREE.PointLight(0x3ea2ff, 1.5, 4.5, 1.5);
    this.uvLight.position.set(...b2t(11.48, 7.86, -1.00));
    this.pondRoot.add(this.uvLight);

    // 公寓 7 路室内暖色点光源
    this.aptInteriorLights = [];
    APT_INTERIOR_LIGHTS_BLENDER.forEach(([bx, by, bz, baseIntensity, dist]) => {
      const pl = new THREE.PointLight(0xffcf8b, baseIntensity, dist, 1.5);
      pl.position.set(...b2t(bx, by, bz));
      pl.userData.baseIntensity = baseIntensity;
      this.aptRoot.add(pl);
      this.aptInteriorLights.push(pl);
    });
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAMERA_PRESETS[0].target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 38.0;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 0.65;
    this.controls.update();

    this.controls.addEventListener("start", () => {
      this.camAnim = null;
      if (this.isTouring) this.stopTour(true);
      if (this.followingKoiIdx >= 0) this.setFishFollow(false);
    });
  }

  _initWeatherAndTools() {
    this.weatherFX = new WeatherEffectsSystem(this.scene, (tx, tz, str) => this._triggerWaterRipple(tx, tz, str));
    this.measureTool = new MeasureTool3D(this.scene, document.getElementById("measure-layer"));
    this.wishLanterns = new WishLanternManager(this.pondRoot, (tx, tz, str) => this._triggerWaterRipple(tx, tz, str));
    this.laserLure = new UnderwaterLaserLure(this.pondRoot, (tx, tz, str) => this._triggerWaterRipple(tx, tz, str));
  }

  /* ==========================================================================
   * GLB 资产加载与可交互物体绑定
   * ======================================================================== */
  _loadPondModel() {
    const loader = new GLTFLoader();
    const statusEl = document.getElementById("loading-status");
    const barEl = document.getElementById("loading-bar");

    loader.load(
      "./assets/eco_pond_web.glb",
      (gltf) => {
        barEl.style.width = "88%";
        statusEl.textContent = "正在启动生态水质仿真、可操控设备与锦鲤游动系统…";

        this.pondModel = gltf.scene;
        this.pondRoot.add(this.pondModel);
        this._upgradePondScene(this.pondModel);

        this.particles = new PondParticleSystems(this.pondRoot, this.clippingPlanes);
        this.koiController = new KoiSchoolController(
          this.pondRoot,
          (tx, tz, str) => this._triggerWaterRipple(tx, tz, str),
          () => this.audio.playKoiSplash()
        );
        const koiCount = this.koiController.attachKoiNodes(this.pondModel, this.clippingPlanes);
        this.koiController.setLaserLure(this.laserLure);
        document.getElementById("pill-koi").textContent = `🐟 锦鲤 ${koiCount} 尾`;

        this.pondLoaded = true;
        this.applySolarHour(14.5, true);
        this.setWeather("clear", true);
        this._syncEcoDevicesVisual();

        barEl.style.width = "100%";
        setTimeout(() => document.getElementById("loading-overlay").classList.add("fade-out"), 200);
      },
      (xhr) => {
        if (xhr.total > 0) barEl.style.width = `${Math.max(8, Math.min(82, Math.round((xhr.loaded / xhr.total) * 82)))}%`;
      },
      (err) => {
        console.error("[DualSandbox] Failed to load eco_pond_web.glb:", err);
        statusEl.textContent = "生态鱼塘模型加载失败，请确认通过本地 HTTP 服务访问";
      }
    );
  }

  _loadApartmentModel(onReady) {
    if (this.aptLoaded) { if (onReady) onReady(); return; }
    if (this.aptLoading) return;
    this.aptLoading = true;

    const overlay = document.getElementById("loading-overlay");
    document.getElementById("loading-title").textContent = "95㎡ 现代北欧原木公寓 · 智能交互展厅";
    document.getElementById("loading-status").textContent = "首次切换正在载入 95㎡ 全屋模型与智能家居交互…";
    document.getElementById("loading-bar").style.width = "12%";
    overlay.classList.remove("fade-out");

    const loader = new GLTFLoader();
    loader.load(
      "./assets/apartment_95m2_web.glb",
      (gltf) => {
        document.getElementById("loading-bar").style.width = "92%";
        this.aptModel = gltf.scene;
        this.aptRoot.add(this.aptModel);
        this._upgradeApartmentScene(this.aptModel);

        // 初始化智能家居（门扇/电视/显示器/洗衣机/单灯）与实时软装材质工坊
        this.smartApt = new SmartApartmentManager(this.aptRoot, this.aptInteriorLights);
        this.aptStyle = new ApartmentStyleStudio(this.aptRoot);
        this._initStyleStudioUI();

        this.aptLoaded = true;
        this.aptLoading = false;
        document.getElementById("loading-bar").style.width = "100%";
        setTimeout(() => overlay.classList.add("fade-out"), 180);
        if (onReady) onReady();
      },
      (xhr) => {
        if (xhr.total > 0) {
          document.getElementById("loading-bar").style.width = `${Math.max(15, Math.min(88, Math.round((xhr.loaded / xhr.total) * 88)))}%`;
        }
      },
      (err) => {
        this.aptLoading = false;
        console.error("[DualSandbox] Failed to load apartment_95m2_web.glb:", err);
      }
    );
  }

  _upgradePondScene(root) {
    root.traverse((obj) => {
      if (obj.name && obj.name.startsWith("Grp_")) this.pondGroups[obj.name] = obj;
    });
    if (this.pondGroups["Grp_09_FilterCover_Toggle"]) {
      this.pondGroups["Grp_09_FilterCover_Toggle"].visible = false;
    }

    this.waterMat = createDynamicWaterMaterial(this.clippingPlanes);
    this.waterfallMat = createWaterfallMaterial(this.clippingPlanes);

    const glassCutMat = new THREE.MeshPhysicalMaterial({
      color: 0x62bfb6, roughness: 0.05, metalness: 0.05, transparent: true, opacity: 0.16,
      depthWrite: false, side: THREE.DoubleSide, clippingPlanes: this.clippingPlanes,
    });
    const filterGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdaf4f7, roughness: 0.04, metalness: 0.08, transparent: true, opacity: 0.15,
      depthWrite: false, side: THREE.DoubleSide, clippingPlanes: this.clippingPlanes,
    });

    const causticTargets = new Set(["Terrain_Eco_3Tier", "Cobble_River_Dark", "Cobble_River_Warm", "Wood_Submerged_Driftwood"]);
    const swayTargets = {
      Plant_Lotus_Leaf: [0.036, 1.35, -0.35],
      Flower_Lotus_Pink: [0.038, 1.45, -0.35],
      Flower_Lotus_CreamWhite: [0.038, 1.45, -0.35],
      Plant_Reed_FreshGreen: [0.055, 1.9, -0.35],
      Plant_Reed_GoldenPlume: [0.062, 1.9, -0.35],
      Plant_Bamboo_Leaf: [0.048, 1.8, 1.2],
      Plant_Underwater_Vallisneria: [0.042, 1.5, -1.75],
    };

    const bindPondDevice = (mesh, action) => {
      mesh.userData.pondAction = action;
      this.pondDevicePickables.push(mesh);
    };

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const mat = obj.material;
      const mname = mat ? mat.name : "";

      if (obj.name === "Water_Surface_Top" || obj.name.startsWith("Filter_ChamberWater_")) {
        obj.material = this.waterMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 3;
        if (obj.name !== "Water_Surface_Top") this.chamberWaterMeshes.push(obj);
        return;
      }
      if (obj.name === "Water_Cutaway_Glass") {
        obj.material = glassCutMat;
        obj.castShadow = false; obj.receiveShadow = false; obj.renderOrder = 4;
        return;
      }
      if (obj.name === "Filter_EastViewGlass") {
        obj.material = filterGlassMat;
        obj.castShadow = false; obj.receiveShadow = false; obj.renderOrder = 4;
        return;
      }
      if (obj.name.startsWith("Waterfall_Tier")) {
        obj.material = this.waterfallMat;
        obj.castShadow = false; obj.receiveShadow = false; obj.renderOrder = 5;
        this.waterfallMeshes.push(obj);
        return;
      }

      // 绑定 3D 鱼塘可直点操控的设备与灯笼
      if (obj.name.startsWith("Filter_Pump_")) {
        bindPondDevice(obj, { type: "pump", label: "4号仓变频循环水泵（点击启停瀑布与过滤）" });
      } else if (obj.name.startsWith("Filter_UV_")) {
        bindPondDevice(obj, { type: "uv", label: "4号仓 UV 杀菌灯（点击开关抑藻紫外光）" });
      } else if (obj.name.startsWith("Aerator_Disc_")) {
        bindPondDevice(obj, { type: "aerator", label: "池底微孔曝气盘（点击开关氧气泡柱）" });
      } else if (obj.name === "Filter_C1_ValveWheel") {
        this.valveWheelMesh = obj;
        bindPondDevice(obj, { type: "valve", label: "1号沉淀仓排污阀（点击一键反冲洗排污）" });
      } else if (obj.name.startsWith("Pavilion_Lantern")) {
        bindPondDevice(obj, { type: "lantern", idx: 0, label: "方亭纸艺吊灯（点击独立开关）" });
      } else if (obj.name.startsWith("StoneLantern_Deck_")) {
        bindPondDevice(obj, { type: "lantern", idx: 1, label: "栈桥石灯笼（点击独立开关）" });
      } else if (obj.name.startsWith("StoneLantern_Falls_")) {
        bindPondDevice(obj, { type: "lantern", idx: 2, label: "瀑布石灯笼（点击独立开关）" });
      }

      obj.castShadow = obj.name !== "Pond_Terrain_3Tier" && obj.name !== "Geology_Cutaway_Walls";
      obj.receiveShadow = true;

      if (mat) {
        mat.clippingPlanes = this.clippingPlanes;
        if (mname.startsWith("Plant_") || mname.startsWith("Flower_") || mname === "Tree_Pine_NeedleGreen") {
          mat.side = THREE.DoubleSide;
        }
        if (mname === "Emit_Warm_Lantern") this.pondEmissives.lantern.push(mat);
        else if (mname === "Emit_Deck_StepLED") this.pondEmissives.deck.push(mat);
        else if (mname === "Emit_UV_Sterilizer") this.pondEmissives.uv.push(mat);

        if (causticTargets.has(mname)) injectUnderwaterCaustics(mat, this.sharedUniforms);
        if (swayTargets[mname]) {
          const [amp, freq, baseH] = swayTargets[mname];
          injectPlantSway(mat, this.sharedUniforms, amp, freq, baseH);
        }
      }
    });
  }

  _upgradeApartmentScene(root) {
    root.traverse((obj) => {
      if (obj.name && obj.name.startsWith("Grp_")) this.aptGroups[obj.name] = obj;
    });
    if (this.aptGroups["Grp_09_Ceiling_Toggle"]) {
      this.aptGroups["Grp_09_Ceiling_Toggle"].visible = false;
    }

    const clearArchGlass = new THREE.MeshPhysicalMaterial({
      color: 0xdff2f5, roughness: 0.04, metalness: 0.06, transparent: true, opacity: 0.20,
      depthWrite: false, side: THREE.DoubleSide, clippingPlanes: this.clippingPlanes,
    });
    const frostedArchGlass = new THREE.MeshPhysicalMaterial({
      color: 0xe6efef, roughness: 0.30, metalness: 0.02, transparent: true, opacity: 0.44,
      depthWrite: false, side: THREE.DoubleSide, clippingPlanes: this.clippingPlanes,
    });

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const mat = obj.material;
      const mname = mat ? mat.name : "";

      if (mname === "Glass_Clear_Arch") {
        obj.material = clearArchGlass; obj.castShadow = false; obj.receiveShadow = false; obj.renderOrder = 4; return;
      }
      if (mname === "Glass_Frosted_Arch") {
        obj.material = frostedArchGlass; obj.castShadow = false; obj.receiveShadow = false; obj.renderOrder = 4; return;
      }

      obj.castShadow = !obj.name.startsWith("Floor_") && !obj.name.startsWith("Plinth_");
      obj.receiveShadow = true;

      if (mat) {
        mat.clippingPlanes = this.clippingPlanes;
        if (mname.startsWith("Plant_") || mname === "Curtain_Cream_Linen") mat.side = THREE.DoubleSide;
        if (mname.startsWith("Emit_")) this.aptEmissives.push(mat);
        if (mname === "Plant_Leaf_DeepGreen" || mname === "Plant_Leaf_FreshGreen") {
          injectPlantSway(mat, this.sharedUniforms, 0.018, 1.4, 0.3);
        }
      }
    });
  }

  /* ==========================================================================
   * 生态设备联动 & 实时水质视觉映射
   * ======================================================================== */
  _handlePondDeviceAction(action) {
    if (!action) return;
    if (action.type === "pump") {
      this.ecoSim.pumpOn = !this.ecoSim.pumpOn;
      if (this.ecoSim.pumpOn && this.ecoSim.pumpFlow < 0.2) this.ecoSim.pumpFlow = 1.0;
      this.audio.playSwitchClick(this.ecoSim.pumpOn);
      this._syncEcoDevicesVisual();
      this.showToast(`4号仓变频水泵：已${this.ecoSim.pumpOn ? "开启（三叠瀑布与过滤恢复运转）" : "关闭（瀑布与循环暂停）"}`);
    } else if (action.type === "uv") {
      this.ecoSim.uvOn = !this.ecoSim.uvOn;
      this.audio.playSwitchClick(this.ecoSim.uvOn);
      this._syncEcoDevicesVisual();
      this.showToast(`4号仓 UV 杀菌灯：已${this.ecoSim.uvOn ? "开启（持续抑藻净化）" : "关闭（藻类将逐渐滋生）"}`);
    } else if (action.type === "aerator") {
      this.ecoSim.aeratorOn = !this.ecoSim.aeratorOn;
      this.audio.playSwitchClick(this.ecoSim.aeratorOn);
      this._syncEcoDevicesVisual();
      this.showToast(`池底双曝气盘：已${this.ecoSim.aeratorOn ? "开启充氧" : "关闭（溶氧将缓慢下降）"}`);
    } else if (action.type === "valve") {
      this.ecoSim.flushSludgeValve();
      this.valveSpinRemaining = Math.PI * 2;
      this.audio.playPlop();
      this.showToast("1号沉淀仓反冲洗排污完成！氨氮与底泥已清除");
    } else if (action.type === "lantern") {
      const i = action.idx;
      this.pondLanternState[i] = !this.pondLanternState[i];
      if (this.pondLanternLights[i]) this.pondLanternLights[i].visible = this.pondLanternState[i];
      this.audio.playSwitchClick(this.pondLanternState[i]);
      const names = ["方亭纸艺吊灯", "栈桥石灯笼", "瀑布石灯笼"];
      this.showToast(`${names[i]}：已${this.pondLanternState[i] ? "点亮" : "熄灭"}`);
    }
  }

  _syncEcoDevicesVisual() {
    const flow = this.ecoSim.pumpOn ? this.ecoSim.pumpFlow : 0.0;
    if (this.particles) {
      this.particles.setPumpFlow(flow);
      this.particles.setAeratorEnabled(this.ecoSim.aeratorOn);
    }
    this.waterfallMeshes.forEach((m) => {
      m.visible = this.waterVisible && flow > 0.05;
    });
    if (this.uvLight) this.uvLight.visible = this.ecoSim.uvOn;
    this.pondEmissives.uv.forEach((mt) => {
      mt.emissiveIntensity = this.ecoSim.uvOn ? 3.2 : 0.08;
    });
    this.audio.updateContext({ pumpFlow: flow });

    // 同步生态抽屉按钮与滑块显示
    const btnPump = document.getElementById("dev-pump");
    const btnUv = document.getElementById("dev-uv");
    const btnAer = document.getElementById("dev-aerator");
    if (btnPump) {
      btnPump.classList.toggle("active", this.ecoSim.pumpOn);
      btnPump.textContent = `⚙ 循环水泵：${this.ecoSim.pumpOn ? "开" : "关"}`;
    }
    if (btnUv) {
      btnUv.classList.toggle("active", this.ecoSim.uvOn);
      btnUv.textContent = `💠 UV 杀菌：${this.ecoSim.uvOn ? "开" : "关"}`;
    }
    if (btnAer) {
      btnAer.classList.toggle("active", this.ecoSim.aeratorOn);
      btnAer.textContent = `🫧 池底曝气：${this.ecoSim.aeratorOn ? "开" : "关"}`;
    }
    const rng = document.getElementById("rng-pump-flow");
    const val = document.getElementById("val-pump-flow");
    if (rng && val) {
      const pct = Math.round(flow * 100);
      rng.value = String(pct);
      val.textContent = `${pct}%`;
    }
  }

  _updateEcoDashboardUI() {
    const sim = this.ecoSim;
    const g = sim.getGrade();
    const gEl = document.getElementById("eco-grade");
    if (gEl) {
      gEl.textContent = g.text;
      gEl.className = `eco-grade ${g.cls}`;
    }
    document.getElementById("val-eco-do").textContent = `${sim.dissolvedOxygen.toFixed(1)} mg/L`;
    document.getElementById("bar-eco-do").style.width = `${Math.round((sim.dissolvedOxygen / 10.0) * 100)}%`;

    document.getElementById("val-eco-clarity").textContent = `${Math.round(sim.clarity)}%`;
    document.getElementById("bar-eco-clarity").style.width = `${Math.round(sim.clarity)}%`;

    document.getElementById("val-eco-nh3").textContent = `${sim.ammonia.toFixed(2)} mg/L`;
    document.getElementById("bar-eco-nh3").style.width = `${Math.min(100, Math.round(sim.ammonia * 140))}%`;

    // 将水质清澈度实时映射到翡翠水面着色器与水下焦散强度（藻绿浑浊 ↔ 翡翠清澈）
    if (this.waterMat) {
      const turb = sim.getTurbidityFactor();
      const baseTint = this._baseWaterTint || [0.12, 0.50, 0.45];
      const algaeTint = [0.22, 0.42, 0.14];
      this.waterMat.uniforms.uWaterTint.value.setRGB(
        THREE.MathUtils.lerp(baseTint[0], algaeTint[0], turb * 0.85),
        THREE.MathUtils.lerp(baseTint[1], algaeTint[1], turb * 0.85),
        THREE.MathUtils.lerp(baseTint[2], algaeTint[2], turb * 0.85)
      );
      const baseCaustic = this._baseCausticBoost ?? 1.0;
      this.sharedUniforms.uCausticsBoost.value = baseCaustic * (1.0 - turb * 0.78);
    }
  }

  /* ==========================================================================
   * 连续日照时间轴（06:00 → 22:00 太阳弧线、阴影扫动、天空色温平滑插值）
   * ======================================================================== */
  applySolarHour(hour, silent = false) {
    const h = THREE.MathUtils.clamp(hour, 6.0, 22.0);
    this.solarHour = h;

    // 格式化时钟 14:30
    const hh = Math.floor(h);
    const mm = Math.floor((h - hh) * 60);
    const timeStr = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    const clockEl = document.getElementById("val-solar-time");
    if (clockEl) clockEl.textContent = timeStr;
    const rng = document.getElementById("rng-solar-time");
    if (rng) rng.value = h.toFixed(1);

    // 根据小时插值 4 个关键氛围锚点：07.5(morning) / 14.5(afternoon) / 18.2(dusk) / 21.0(night)
    const anchors = [
      { h: 6.0,  m: MOOD_PRESETS[0] },
      { h: 8.5,  m: MOOD_PRESETS[0] },
      { h: 14.0, m: MOOD_PRESETS[1] },
      { h: 18.2, m: MOOD_PRESETS[2] },
      { h: 20.5, m: MOOD_PRESETS[3] },
      { h: 22.0, m: MOOD_PRESETS[3] },
    ];
    let a0 = anchors[0], a1 = anchors[anchors.length - 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      if (h >= anchors[i].h && h <= anchors[i + 1].h) {
        a0 = anchors[i];
        a1 = anchors[i + 1];
        break;
      }
    }
    const f = a1.h === a0.h ? 0 : (h - a0.h) / (a1.h - a0.h);

    const lerpColor = (hex0, hex1, t) => new THREE.Color(hex0).lerp(new THREE.Color(hex1), t);
    const lerpNum = (v0, v1, t) => v0 + (v1 - v0) * t;

    const skyTop = lerpColor(a0.m.skyTop, a1.m.skyTop, f);
    const skyMid = lerpColor(a0.m.skyMid, a1.m.skyMid, f);
    const skyHor = lerpColor(a0.m.skyHorizon, a1.m.skyHorizon, f);
    const fogCol = lerpColor(a0.m.fogColor, a1.m.fogColor, f);
    const sunCol = lerpColor(a0.m.sunColor, a1.m.sunColor, f);
    const stageCol = lerpColor(a0.m.stageColor, a1.m.stageColor, f);

    this.skyUniforms.uTopColor.value.copy(skyTop);
    this.skyUniforms.uMidColor.value.copy(skyMid);
    this.skyUniforms.uHorizonColor.value.copy(skyHor);
    this.scene.fog.color.copy(fogCol);
    this.stageMat.color.copy(stageCol);

    // 真实天穹太阳弧线运动（06:00 东升 -> 13:00 南偏高空 -> 19:00 西落 -> 夜间高悬月光）
    const wObj = WEATHER_PRESETS.find((x) => x.id === this.activeWeatherId) || WEATHER_PRESETS[0];
    let sx, sy, sz;
    if (h <= 19.3) {
      const dayFrac = (h - 6.0) / 13.3; // 0..1
      const azim = Math.PI * (0.08 + dayFrac * 0.84); // 东(+X) -> 南(-Y) -> 西(-X)
      const elev = Math.sin(dayFrac * Math.PI) * 1.15 + 0.14;
      const dist = 19.0;
      sx = 6.0 + Math.cos(azim) * dist;
      sy = 4.5 - Math.sin(azim) * dist * 0.72;
      sz = Math.sin(elev) * dist;
    } else {
      sx = 12.0; sy = 14.0; sz = 14.0; // 清冷高空月光位
    }
    this.sunLight.position.set(...b2t(sx, sy, sz));
    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = lerpNum(a0.m.sunIntensity, a1.m.sunIntensity, f) * (wObj.id === "rain" ? 0.72 : 1.0);

    this.hemiLight.color.copy(lerpColor(a0.m.hemiSky, a1.m.hemiSky, f));
    this.hemiLight.groundColor.copy(lerpColor(a0.m.hemiGround, a1.m.hemiGround, f));
    this.hemiLight.intensity = lerpNum(a0.m.hemiIntensity, a1.m.hemiIntensity, f);

    this.eastFill.color.copy(lerpColor(a0.m.fillColor, a1.m.fillColor, f));
    this.eastFill.intensity = lerpNum(a0.m.fillIntensity, a1.m.fillIntensity, f);

    this.scene.fog.density = lerpNum(a0.m.fogDensity, a1.m.fogDensity, f) + wObj.fogBoost;
    this.renderer.toneMappingExposure = lerpNum(a0.m.exposure, a1.m.exposure, f);
    const nightFac = THREE.MathUtils.clamp((h - 17.5) / 3.0, 0.0, 1.0);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.42, 0.16, nightFac);

    const lanternPower = lerpNum(a0.m.lanternPower, a1.m.lanternPower, f);
    const uvPower = lerpNum(a0.m.uvPower, a1.m.uvPower, f);

    this.pondLanternLights.forEach((pl, idx) => {
      pl.intensity = pl.userData.baseIntensity * lanternPower;
      pl.visible = this.pondLanternState[idx];
    });
    this.uvLight.intensity = 1.6 * uvPower;
    this.uvLight.visible = this.ecoSim.uvOn;
    this.pondEmissives.lantern.forEach((mt) => { mt.emissiveIntensity = 1.2 + lanternPower * 1.4; });
    this.pondEmissives.deck.forEach((mt) => { mt.emissiveIntensity = 0.8 + lanternPower * 1.1; });
    this.pondEmissives.uv.forEach((mt) => { mt.emissiveIntensity = this.ecoSim.uvOn ? (1.6 + uvPower * 1.5) : 0.08; });

    const aptMult = this.aptLightsEnabled ? (0.45 + lanternPower * 0.85) : 0.0;
    this.aptInteriorLights.forEach((pl) => { pl.intensity = pl.userData.baseIntensity * aptMult; });
    this.aptEmissives.forEach((mt) => { mt.emissiveIntensity = this.aptLightsEnabled ? (1.0 + lanternPower * 0.9) : 0.15; });

    this._baseWaterTint = [
      lerpNum(a0.m.waterTint[0], a1.m.waterTint[0], f),
      lerpNum(a0.m.waterTint[1], a1.m.waterTint[1], f),
      lerpNum(a0.m.waterTint[2], a1.m.waterTint[2], f),
    ];
    this._baseCausticBoost = lerpNum(a0.m.causticsBoost, a1.m.causticsBoost, f) * (wObj.id === "rain" ? 0.55 : 1.0);

    if (this.waterMat) {
      this.waterMat.uniforms.uSkyColor.value.copy(skyMid);
      this.waterMat.uniforms.uSunColor.value.copy(sunCol);
      this.waterMat.uniforms.uSunDir.value
        .copy(this.sunLight.position)
        .sub(new THREE.Vector3(6, 0, -4.5))
        .normalize();
      this.waterMat.uniforms.uNightFactor.value = nightFac;
    }
    if (this.waterfallMat) {
      this.waterfallMat.uniforms.uBrightness.value = THREE.MathUtils.lerp(1.0, 0.46, nightFac);
    }
    if (this.particles) {
      this.particles.setFireflyLevel(lerpNum(a0.m.fireflies, a1.m.fireflies, f));
    }

    // 同步 4 档快速氛围高亮状态
    const inferredMood = h < 10.5 ? "morning" : h < 16.8 ? "afternoon" : h < 19.6 ? "dusk" : "night";
    this.activeMoodId = inferredMood;
    document.querySelectorAll("#mood-grid .cbtn").forEach((b) => {
      b.classList.toggle("active", b.dataset.id === inferredMood);
    });
    this.audio.updateContext({ mood: inferredMood });
    this._updateEcoDashboardUI();

    if (!silent) {
      // 无刷屏 Toast
    }
  }

  setMood(id, instant = false) {
    const hourMap = { morning: 7.8, afternoon: 14.5, dusk: 18.2, night: 21.2 };
    const targetH = hourMap[id] ?? 14.5;
    this.solarPlaying = false;
    this._updateSolarPlayBtn();
    this.applySolarHour(targetH, true);
    if (!instant) {
      const m = MOOD_PRESETS.find((x) => x.id === id);
      if (m) this.showToast(`已切换氛围：${m.label} (${document.getElementById("val-solar-time").textContent})`);
    }
  }

  setWeather(id, instant = false) {
    const wObj = WEATHER_PRESETS.find((x) => x.id === id);
    if (!wObj) return;
    this.activeWeatherId = id;
    document.querySelectorAll("#weather-grid .cbtn").forEach((b) => {
      b.classList.toggle("active", b.dataset.id === id);
    });
    if (this.weatherFX) this.weatherFX.setWeather(wObj.rain, wObj.mist, this.activeHall === "pond");
    this.applySolarHour(this.solarHour, true);
    this.audio.updateContext({ weather: id });
    if (!instant) this.showToast(`实时天气已切换：${wObj.label}`);
  }

  /* ==========================================================================
   * 交互工具模式切换（投喂互动 / 光点逗鱼 / 放河灯 / 3D测距）
   * ======================================================================== */
  setActiveTool(tool) {
    this.activeTool = tool;
    this.laserLure.deactivate();
    this.laserDragging = false;
    if (tool !== "interact" && this.isRoamMode) this.setRoamMode(false);

    // 逗鱼模式下按住左键拖拽水下光点，需要临时禁掉 OrbitControls 左键旋转（右键仍可平移/滚轮缩放）
    this.controls.enableRotate = (tool !== "laser");

    document.querySelectorAll(".dock-btn[data-tool]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === tool);
    });
    this.container.classList.toggle("tool-crosshair", tool === "measure" || tool === "laser" || tool === "lantern");

    const modeLabels = {
      interact: this.activeHall === "pond" ? "互动模式" : "智能家居互动",
      laser: "水下光点逗鱼",
      lantern: "放许愿河灯",
      measure: "3D 空间测距",
    };
    document.getElementById("pill-mode").textContent = modeLabels[tool] || "互动模式";

    const tips = {
      interact: this.activeHall === "pond"
        ? "互动模式：点水面投喂、点锦鲤看图鉴追拍、直点水泵/UV/曝气盘/灯笼开关"
        : "家居直点模式：直接点击 3D 里的房门、电视、显示器、洗衣机、灯具操控",
      laser: "光点逗鱼模式：按住鼠标左键在水面划动，整群锦鲤会实时追随光点游动！",
      lantern: "放许愿河灯模式：点击水面任意处放下一盏漂浮暖光莲花灯（夜景效果最佳）",
      measure: "3D 测距模式：依次左键点击 3D 模型任意两点，生成精确厘米级标尺",
    };
    this.showToast(tips[tool]);
  }

  _updateClearExtrasBtn() {
    const hasExtras = this.measureTool.segments.length > 0 || (this.wishLanterns && this.wishLanterns.lanterns.length > 0);
    document.getElementById("btn-clear-extras").classList.toggle("hidden-block", !hasExtras);
    const badge = document.getElementById("badge-lanterns");
    const lCnt = this.wishLanterns ? this.wishLanterns.lanterns.length : 0;
    badge.textContent = String(lCnt);
    badge.classList.toggle("hidden-block", lCnt === 0);
  }

  _closeAllBottomCards() {
    this.selectHotspot(-1);
    this.closeKoiCard();
    document.getElementById("eco-drawer").classList.add("hidden");
    document.getElementById("style-drawer").classList.add("hidden");
    document.getElementById("btn-open-eco").classList.remove("panel-open");
    document.getElementById("btn-open-style").classList.remove("panel-open");
  }

  toggleEcoDrawer() {
    const el = document.getElementById("eco-drawer");
    const willOpen = el.classList.contains("hidden");
    this._closeAllBottomCards();
    if (willOpen) {
      el.classList.remove("hidden");
      document.getElementById("btn-open-eco").classList.add("panel-open");
      this._updateEcoDashboardUI();
    }
  }

  toggleStyleDrawer() {
    const el = document.getElementById("style-drawer");
    const willOpen = el.classList.contains("hidden");
    this._closeAllBottomCards();
    if (willOpen) {
      el.classList.remove("hidden");
      document.getElementById("btn-open-style").classList.add("panel-open");
    }
  }

  /* ==========================================================================
   * 双展馆无缝切换
   * ======================================================================== */
  switchHall(hall) {
    if (hall !== "pond" && hall !== "apartment") return;
    if (hall === this.activeHall && (hall === "pond" ? this.pondLoaded : this.aptLoaded)) return;

    this.stopTour(true);
    this._closeAllBottomCards();
    this.measureTool.clearAll();
    this._updateClearExtrasBtn();

    const finishSwitch = () => {
      this.activeHall = hall;
      const isPond = hall === "pond";
      this.pondRoot.visible = isPond;
      this.aptRoot.visible = !isPond;
      this.stageFloor.position.set(isPond ? 6.0 : 5.3, isPond ? Z_BASE_BOT - 0.092 : APT_Z_BASE_BOT - 0.008, isPond ? -4.5 : -4.8);

      document.getElementById("tab-pond").classList.toggle("active", isPond);
      document.getElementById("tab-apartment").classList.toggle("active", !isPond);
      document.getElementById("hall-title").textContent = isPond ? "江南锦鲤生态大鱼塘" : "95㎡ 现代北欧原木公寓";
      document.getElementById("hall-subtitle").textContent = isPond
        ? "12m × 9m 新中式剖切 · 实时生态仿真沙盒"
        : "10.6m × 9.6m 两室两厅平剖 · 智能家居与换装工坊";

      document.getElementById("btn-feed-burst").classList.toggle("hidden-block", !isPond);
      document.getElementById("pill-koi").classList.toggle("hidden-block", !isPond);
      document.getElementById("pill-feed").classList.toggle("hidden-block", !isPond);
      document.getElementById("toggles-pond").classList.toggle("hidden-block", !isPond);
      document.getElementById("toggles-apartment").classList.toggle("hidden-block", isPond);
      document.getElementById("dock-pond").classList.toggle("hidden-block", !isPond);
      document.getElementById("dock-apartment").classList.toggle("hidden-block", isPond);

      // 复位剖切滑块量程
      const rngX = document.getElementById("rng-clip-x");
      const rngY = document.getElementById("rng-clip-y");
      const maxX = isPond ? 12.2 : 10.8;
      const maxY = isPond ? 9.2 : 9.8;
      rngX.max = String(maxX); rngY.max = String(maxY);
      rngX.value = String(maxX); rngY.value = String(maxY);
      this.clipPlaneX.constant = maxX; this.clipPlaneZ.constant = maxY;
      document.getElementById("val-clip-x").textContent = isPond ? "12.0 m" : "10.6 m";
      document.getElementById("val-clip-y").textContent = isPond ? "9.0 m" : "9.6 m";

      this._rebuildHallUI(hall);
      this.setActiveTool("interact");
      this.applySolarHour(this.solarHour, true);
      this.setWeather(this.activeWeatherId, true);
      this.audio.updateContext({ exhibition: hall });
      this.audio.playChime(isPond ? 0 : 2);

      const presets = isPond ? CAMERA_PRESETS : APT_CAMERA_PRESETS;
      this.selectCameraPreset(presets[0].id);
      this.showToast(isPond ? "已切换至：12m×9m 生态大鱼塘沙盒" : "已切换至：95㎡ 智能家居与软装公寓");
    };

    if (hall === "apartment" && !this.aptLoaded) this._loadApartmentModel(finishSwitch);
    else finishSwitch();
  }

  _rebuildHallUI(hall) {
    const isPond = hall === "pond";
    const camPresets = isPond ? CAMERA_PRESETS : APT_CAMERA_PRESETS;
    const hotspots = isPond ? HOTSPOTS : APT_HOTSPOTS;
    this.activeCamId = camPresets[0].id;

    const camGrid = document.getElementById("camera-grid");
    camGrid.innerHTML = "";
    camPresets.forEach((c) => {
      const btn = document.createElement("button");
      btn.className = `cbtn${c.id === this.activeCamId ? " active" : ""}`;
      btn.dataset.id = c.id;
      btn.innerHTML = `<span class="cicon">${c.icon}</span><span>${c.label}</span>`;
      btn.addEventListener("click", () => {
        if (this.isTouring) this.stopTour(true);
        if (this.followingKoiIdx >= 0) this.setFishFollow(false);
        this.selectCameraPreset(c.id);
      });
      camGrid.appendChild(btn);
    });

    const hsLayer = document.getElementById("hotspots-layer");
    hsLayer.innerHTML = "";
    this.hotspotEls = hotspots.map((h, idx) => {
      const btn = document.createElement("button");
      btn.className = "hotspot-pin";
      btn.innerHTML = `<span class="hotspot-num">${h.num}</span><span>${h.shortLabel || h.title}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectHotspot(idx);
      });
      hsLayer.appendChild(btn);
      return { el: btn, pos: new THREE.Vector3(...h.pos) };
    });
  }

  _initStyleStudioUI() {
    const buildRow = (gridId, list, applyFn) => {
      const wrap = document.getElementById(gridId);
      wrap.innerHTML = "";
      list.forEach((item, idx) => {
        const btn = document.createElement("button");
        btn.className = `cbtn${idx === 0 ? " active" : ""}`;
        btn.textContent = item.label;
        btn.addEventListener("click", () => {
          wrap.querySelectorAll(".cbtn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          const lbl = applyFn(item.id);
          this.audio.playSwitchClick(true);
          if (lbl) this.showToast(`全屋材质已更换为：${lbl}`);
        });
        wrap.appendChild(btn);
      });
    };
    buildRow("style-floor-grid", APT_STYLE_PRESETS.floor, (id) => this.aptStyle.applyFloor(id));
    buildRow("style-wall-grid", APT_STYLE_PRESETS.wall, (id) => this.aptStyle.applyWall(id));
    buildRow("style-fabric-grid", APT_STYLE_PRESETS.fabric, (id) => this.aptStyle.applyFabric(id));
  }

  /* ==========================================================================
   * 锦鲤图鉴、追拍、巡游、快照、漫游与热点
   * ======================================================================== */
  openKoiCard(idx) {
    if (!this.koiController || this.activeHall !== "pond") return;
    const total = this.koiController.fishList.length;
    if (total === 0) return;
    const safeIdx = ((idx % total) + total) % total;

    this._closeAllBottomCards();
    this.selectedKoiIdx = safeIdx;
    const f = this.koiController.selectFish(safeIdx);
    if (!f) return;

    this.audio.playChime(f.variant);
    const sp = f.species;
    document.getElementById("kcard-rank").textContent = sp.rank;
    document.getElementById("kcard-dot").style.background = sp.accent;
    document.getElementById("kcard-title").textContent = `${f.code} ${sp.name}`;
    document.getElementById("kcard-en").textContent = sp.enName;
    document.getElementById("kcard-desc").textContent = sp.desc;
    document.getElementById("kcard-index").textContent = `${safeIdx + 1} / ${total}`;
    this._refreshKoiLiveMetrics();
    document.getElementById("koi-card").classList.remove("hidden");

    if (this.followingKoiIdx >= 0) {
      this.followingKoiIdx = safeIdx;
      this._updateFollowButtonUI(true);
    } else {
      this._updateFollowButtonUI(false);
      const camPos = [
        THREE.MathUtils.clamp(f.pos.x - 1.8, -1.5, 8.8),
        Math.max(0.85, f.pos.y + 1.55),
        THREE.MathUtils.clamp(f.pos.z + 2.2, -3.5, 4.2),
      ];
      this.flyTo(camPos, [f.pos.x, f.pos.y, f.pos.z], 38, 0.75);
    }
  }

  _refreshKoiLiveMetrics() {
    if (this.selectedKoiIdx < 0 || !this.koiController) return;
    const f = this.koiController.getFish(this.selectedKoiIdx);
    if (!f) return;
    document.getElementById("kcard-metrics").innerHTML = [
      `体长 ${Math.round(f.length * 100)} cm`,
      `水深 ${f.pos.y.toFixed(2)} m`,
      `泳速 ${f.curSpeed.toFixed(2)} m/s`,
      ...f.species.traits.slice(0, 1),
    ].map((t) => `<span class="metric-chip">${t}</span>`).join("");
  }

  setFishFollow(enable) {
    if (enable && this.selectedKoiIdx >= 0 && this.activeHall === "pond") {
      if (this.isTouring) this.stopTour(true);
      if (this.isRoamMode) this.setRoamMode(false);
      this.followingKoiIdx = this.selectedKoiIdx;
      this.camAnim = null;
      this.controls.autoRotate = false;
      document.getElementById("btn-auto-orbit").classList.remove("active");
      this._updateFollowButtonUI(true);
      document.getElementById("pill-mode").textContent = "水下锦鲤追拍";
      const f = this.koiController.getFish(this.followingKoiIdx);
      this.showToast(`已开启水下追拍：跟随 ${f.code} ${f.species.name} 畅游`);
    } else {
      this.followingKoiIdx = -1;
      this._updateFollowButtonUI(false);
      if (!this.isRoamMode) document.getElementById("pill-mode").textContent = this.isTouring ? "电影巡游中" : "互动模式";
    }
  }

  _updateFollowButtonUI(following) {
    const btn = document.getElementById("btn-fish-follow");
    btn.classList.toggle("following", following);
    btn.textContent = following ? "⏹ 退出水下跟随追拍视角" : "🎥 开启水下跟随追拍视角";
  }

  closeKoiCard() {
    this.setFishFollow(false);
    this.selectedKoiIdx = -1;
    if (this.koiController) this.koiController.selectFish(-1);
    document.getElementById("koi-card").classList.add("hidden");
  }

  startTour() {
    if (this.isRoamMode) this.setRoamMode(false);
    this._closeAllBottomCards();
    this.controls.autoRotate = false;
    document.getElementById("btn-auto-orbit").classList.remove("active");

    this.isTouring = true;
    this.tourIndex = 0;
    this.tourTimer = 0;
    document.getElementById("btn-tour").classList.add("active");
    document.getElementById("pill-mode").textContent = "电影巡游中";
    document.getElementById("tour-banner").classList.remove("hidden");
    this._applyTourStop(0);
  }

  stopTour(silent = false) {
    if (!this.isTouring) return;
    this.isTouring = false;
    document.getElementById("btn-tour").classList.remove("active");
    document.getElementById("tour-banner").classList.add("hidden");
    if (!this.isRoamMode && this.followingKoiIdx < 0) document.getElementById("pill-mode").textContent = "互动模式";
    if (!silent) this.showToast("已退出电影自动巡游");
  }

  _applyTourStop(index) {
    const stops = this.activeHall === "pond" ? POND_TOUR_STOPS : APT_TOUR_STOPS;
    const stop = stops[index % stops.length];
    this.tourTimer = 0;
    document.getElementById("tour-caption").textContent = stop.caption;
    document.getElementById("tour-step").textContent = `${(index % stops.length) + 1} / ${stops.length}`;
    if (stop.mood) this.setMood(stop.mood, true);
    this.selectCameraPreset(stop.camId, 1.8);
  }

  takeCleanSnapshot() {
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL("image/png");
    const flash = document.getElementById("shutter-flash");
    flash.classList.add("flash");
    setTimeout(() => flash.classList.remove("flash"), 90);
    this.audio.playChime(4);

    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fname = `${this.activeHall === "pond" ? "eco_pond" : "apartment_95m2"}_${this.activeMoodId}_${ts}.png`;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    this.showToast(`已导出纯净 3D 高清快照：${fname}`);
  }

  _triggerWaterRipple(tx, tz, strength = 1.0) {
    if (!this.waterMat) return;
    const arr = this.waterMat.uniforms.uRipples.value;
    arr[this.rippleIdx].set(tx, tz, this.elapsed, strength);
    this.rippleIdx = (this.rippleIdx + 1) % arr.length;
  }

  flyTo(posArr, targetArr, fov = 38, duration = 0.95) {
    if (this.isRoamMode) this.setRoamMode(false);
    this.camAnim = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(...posArr),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(...targetArr),
      startFov: this.camera.fov,
      endFov: fov,
      t: 0,
      duration,
    };
  }

  selectCameraPreset(id, duration = 0.95) {
    const list = this.activeHall === "pond" ? CAMERA_PRESETS : APT_CAMERA_PRESETS;
    const preset = list.find((c) => c.id === id);
    if (!preset) return;
    this.activeCamId = id;
    this.flyTo(preset.pos, preset.target, preset.fov, duration);
    document.querySelectorAll("#camera-grid .cbtn").forEach((b) => {
      b.classList.toggle("active", b.dataset.id === id);
    });
  }

  setRoamMode(enabled) {
    if (enabled) {
      this.stopTour(true);
      this.setFishFollow(false);
    }
    this.isRoamMode = enabled;
    this.camAnim = null;
    this.controls.enabled = !enabled;
    if (enabled) {
      this.controls.autoRotate = false;
      document.getElementById("btn-auto-orbit").classList.remove("active");
      const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, "YXZ");
      this.roamYaw = euler.y;
      this.roamPitch = THREE.MathUtils.clamp(euler.x, -1.35, 1.35);
    } else {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.controls.target.copy(this.camera.position).addScaledVector(fwd, 6.0);
      this.controls.update();
    }
    document.getElementById("btn-roam-mode").classList.toggle("active", enabled);
    document.getElementById("pill-mode").textContent = enabled ? "WASD 键鼠漫游" : "互动模式";
    this.container.classList.toggle("roam-cursor", enabled);
    this.showToast(enabled ? "已进入键鼠漫游（WASD 移动 · Q/E 升降 · Shift 加速 · 左键拖拽环视 · Esc 退出）" : "已返回轨道互动模式");
  }

  selectHotspot(index) {
    const hotspots = this.activeHall === "pond" ? HOTSPOTS : APT_HOTSPOTS;
    if (index < 0 || index >= hotspots.length) {
      this.activeHotspotIdx = -1;
      document.getElementById("hotspot-card").classList.add("hidden");
      document.querySelectorAll(".hotspot-pin").forEach((el) => el.classList.remove("active"));
      return;
    }

    if (this.isTouring) this.stopTour(true);
    this.closeKoiCard();
    document.getElementById("eco-drawer").classList.add("hidden");
    document.getElementById("style-drawer").classList.add("hidden");
    document.getElementById("btn-open-eco").classList.remove("panel-open");
    document.getElementById("btn-open-style").classList.remove("panel-open");

    this.activeHotspotIdx = index;
    const h = hotspots[index];
    this.flyTo(h.camPos, h.camTarget, 38, 0.9);
    this.audio.playChime(index);

    if (this.activeHall === "pond" && h.id.startsWith("chamber") && this.pondGroups["Grp_09_FilterCover_Toggle"]?.visible) {
      this.pondGroups["Grp_09_FilterCover_Toggle"].visible = false;
      document.getElementById("chk-filter-cover").checked = false;
    }

    document.getElementById("hcard-cat").textContent = h.cat;
    document.getElementById("hcard-title").textContent = h.title;
    document.getElementById("hcard-desc").textContent = h.desc;
    document.getElementById("hcard-index").textContent = `${index + 1} / ${hotspots.length}`;
    document.getElementById("hcard-metrics").innerHTML = h.metrics.map((t) => `<span class="metric-chip">${t}</span>`).join("");
    document.getElementById("hotspot-card").classList.remove("hidden");

    document.querySelectorAll(".hotspot-pin").forEach((el, idx) => {
      el.classList.toggle("active", idx === index);
    });
  }

  feedAt(tx, tz, count = 7) {
    if (!this.koiController || this.activeHall !== "pond") return 0;
    const spawned = this.koiController.dropFood(tx, tz, count);
    if (spawned > 0) {
      this.feedCount++;
      this.ecoSim.addFeedLoad(spawned);
      document.getElementById("pill-feed").textContent = `投喂 ${this.feedCount} 次`;
      this.audio.playPlop();
      this.showToast(`已撒下 ${spawned} 粒鱼食，附近锦鲤正在加速聚拢！`);
    }
    return spawned;
  }

  _updateSolarPlayBtn() {
    document.getElementById("btn-solar-play").textContent = this.solarPlaying ? "⏸ 暂停" : "▶ 流转";
  }

  showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add("hidden"), 2500);
  }

  /* ==========================================================================
   * 全部 UI 事件绑定
   * ======================================================================== */
  _initStaticUI() {
    // 1. 双展馆切换
    document.getElementById("tab-pond").addEventListener("click", () => this.switchHall("pond"));
    document.getElementById("tab-apartment").addEventListener("click", () => this.switchHall("apartment"));

    // 2. 连续日照时间轴
    document.getElementById("rng-solar-time").addEventListener("input", (e) => {
      this.solarPlaying = false;
      this._updateSolarPlayBtn();
      this.applySolarHour(parseFloat(e.target.value), true);
    });
    document.getElementById("btn-solar-play").addEventListener("click", () => {
      this.solarPlaying = !this.solarPlaying;
      this._updateSolarPlayBtn();
      this.showToast(this.solarPlaying ? "已开启全天 06:00–22:00 实时日照流转" : "已暂停日照流转");
    });

    // 3. 4 档氛围 + 3 档天气
    const moodGrid = document.getElementById("mood-grid");
    MOOD_PRESETS.forEach((m) => {
      const btn = document.createElement("button");
      btn.className = `cbtn${m.id === this.activeMoodId ? " active" : ""}`;
      btn.dataset.id = m.id;
      btn.innerHTML = `<span class="cicon">${m.icon}</span><span>${m.label}</span>`;
      btn.addEventListener("click", () => this.setMood(m.id));
      moodGrid.appendChild(btn);
    });

    const weatherGrid = document.getElementById("weather-grid");
    WEATHER_PRESETS.forEach((w) => {
      const btn = document.createElement("button");
      btn.className = `cbtn${w.id === this.activeWeatherId ? " active" : ""}`;
      btn.dataset.id = w.id;
      const shortW = w.id === "rain" ? "细雨" : w.label.slice(0, 2);
      btn.innerHTML = `<span class="cicon">${w.icon}</span><span>${shortW}</span>`;
      btn.title = w.label;
      btn.addEventListener("click", () => this.setWeather(w.id));
      weatherGrid.appendChild(btn);
    });

    // 4. 顶部快捷栏
    document.getElementById("btn-feed-burst").addEventListener("click", () => {
      const [tx, , tz] = b2t(2.9 + (Math.random() - 0.5) * 0.9, 2.75 + (Math.random() - 0.5) * 0.6, 0);
      this.feedAt(tx, tz, 9);
    });
    document.getElementById("pill-koi").addEventListener("click", () => {
      this.openKoiCard(this.selectedKoiIdx >= 0 ? this.selectedKoiIdx : 0);
    });
    document.getElementById("btn-tour").addEventListener("click", () => (this.isTouring ? this.stopTour() : this.startTour()));
    document.getElementById("btn-tour-stop").addEventListener("click", () => this.stopTour());
    document.getElementById("btn-audio").addEventListener("click", (e) => {
      const ok = this.audio.setEnabled(!this.audio.enabled);
      e.currentTarget.classList.toggle("active", ok);
      e.currentTarget.innerHTML = `<span class="qicon">${ok ? "🔊" : "🔇"}</span> 声景`;
      this.showToast(ok ? "自然声景已开启（瀑布流水 · 细雨虫鸣 · 互动音效）" : "自然声景已静音");
    });
    document.getElementById("btn-snapshot").addEventListener("click", () => this.takeCleanSnapshot());
    document.getElementById("btn-roam-mode").addEventListener("click", () => this.setRoamMode(!this.isRoamMode));
    document.getElementById("btn-auto-orbit").addEventListener("click", (e) => {
      if (this.isRoamMode) this.setRoamMode(false);
      if (this.isTouring) this.stopTour(true);
      if (this.followingKoiIdx >= 0) this.setFishFollow(false);
      this.controls.autoRotate = !this.controls.autoRotate;
      e.currentTarget.classList.toggle("active", this.controls.autoRotate);
    });
    document.getElementById("btn-toggle-panel").addEventListener("click", () => {
      document.getElementById("control-panel").classList.toggle("collapsed");
    });

    // 5. 底部交互工具 Dock
    document.querySelectorAll(".dock-btn[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => this.setActiveTool(btn.dataset.tool));
    });

    document.getElementById("btn-spawn-koi").addEventListener("click", () => {
      if (!this.koiController) return;
      const spawned = this.koiController.spawnNewKoi();
      if (spawned) {
        this.audio.playPlop();
        document.getElementById("pill-koi").textContent = `🐟 锦鲤 ${this.koiController.fishList.length} 尾`;
        this.showToast(`已放生新成员：${spawned.code} ${spawned.species.name}（池内共 ${this.koiController.fishList.length} 尾）`);
      } else {
        this.showToast("已达池塘最佳承载上限（40 尾锦鲤）");
      }
    });

    document.getElementById("btn-open-eco").addEventListener("click", () => this.toggleEcoDrawer());
    document.getElementById("eco-close").addEventListener("click", () => this._closeAllBottomCards());

    document.getElementById("btn-open-style").addEventListener("click", () => this.toggleStyleDrawer());
    document.getElementById("style-close").addEventListener("click", () => this._closeAllBottomCards());

    document.getElementById("btn-toggle-doors").addEventListener("click", () => {
      if (!this.smartApt) return;
      this.allDoorsOpen = !this.allDoorsOpen;
      this.smartApt.toggleAllDoors(this.allDoorsOpen);
      this.audio.playSwitchClick(this.allDoorsOpen);
      this.showToast(this.allDoorsOpen ? "已一键推开全屋 6 扇房门与玻璃推拉门" : "已一键关合全屋所有门扇");
    });

    document.getElementById("btn-cycle-tv").addEventListener("click", () => {
      if (!this.smartApt) return;
      const msg = this.smartApt.handleAction({ type: "tv" });
      this.audio.playSwitchClick(true);
      if (msg) this.showToast(msg);
    });

    document.getElementById("btn-clear-extras").addEventListener("click", () => {
      this.measureTool.clearAll();
      if (this.wishLanterns) this.wishLanterns.clearAll();
      this._updateClearExtrasBtn();
      this.showToast("已清空所有 3D 测距标尺与水面许愿河灯");
    });

    // 6. 生态仿真面板内设备直控
    document.getElementById("dev-pump").addEventListener("click", () => this._handlePondDeviceAction({ type: "pump" }));
    document.getElementById("dev-uv").addEventListener("click", () => this._handlePondDeviceAction({ type: "uv" }));
    document.getElementById("dev-aerator").addEventListener("click", () => this._handlePondDeviceAction({ type: "aerator" }));
    document.getElementById("dev-valve").addEventListener("click", () => this._handlePondDeviceAction({ type: "valve" }));

    document.getElementById("rng-pump-flow").addEventListener("input", (e) => {
      const pct = parseFloat(e.target.value);
      this.ecoSim.pumpFlow = pct / 100;
      this.ecoSim.pumpOn = pct > 0;
      this._syncEcoDevicesVisual();
    });

    document.getElementById("btn-sim-algae").addEventListener("click", () => {
      this.ecoSim.triggerAlgaeBloomDemo();
      this._syncEcoDevicesVisual();
      this._updateEcoDashboardUI();
      this.showToast("已模拟停电停滤：池水绿藻浑浊，快开启水泵/UV 体验生态净化！");
    });

    document.getElementById("btn-sim-purify").addEventListener("click", () => {
      this.ecoSim.triggerFullPurifyDemo();
      this._syncEcoDevicesVisual();
      this._updateEcoDashboardUI();
      this.audio.playChime(3);
      this.showToast("4 仓过滤 + 曝气 + UV 已全功率开启，池水正在加速恢复翡翠清澈！");
    });

    // 7. 右侧图层开关与 3D 剖切滑块
    document.getElementById("chk-water").addEventListener("change", (e) => {
      const v = e.target.checked;
      this.waterVisible = v;
      this.sharedUniforms.uWaterVisible.value = v ? 1.0 : 0.0;
      if (this.pondGroups["Grp_02_Water_Volume"]) this.pondGroups["Grp_02_Water_Volume"].visible = v;
      this.chamberWaterMeshes.forEach((m) => { m.visible = v; });
      if (this.particles) this.particles.setWaterVisible(v);
      this._syncEcoDevicesVisual();
    });

    document.getElementById("chk-filter-cover").addEventListener("change", (e) => {
      if (this.pondGroups["Grp_09_FilterCover_Toggle"]) {
        this.pondGroups["Grp_09_FilterCover_Toggle"].visible = e.target.checked;
      }
    });

    document.getElementById("chk-filter-flow").addEventListener("change", (e) => {
      if (this.particles) this.particles.setFilterFlowVisible(e.target.checked);
    });

    document.getElementById("chk-ceiling").addEventListener("change", (e) => {
      if (this.aptGroups["Grp_09_Ceiling_Toggle"]) {
        this.aptGroups["Grp_09_Ceiling_Toggle"].visible = e.target.checked;
      }
      this.showToast(e.target.checked ? "已盖上全屋石膏板吊顶与筒灯" : "已隐藏吊顶，呈现 2.7m 平剖视角");
    });

    document.getElementById("chk-apt-lights").addEventListener("change", (e) => {
      this.aptLightsEnabled = e.target.checked;
      this.applySolarHour(this.solarHour, true);
    });

    document.getElementById("chk-hotspots").addEventListener("change", (e) => {
      this.hotspotsEnabled = e.target.checked;
      document.getElementById("hotspots-layer").style.display = this.hotspotsEnabled ? "block" : "none";
    });

    document.getElementById("chk-animate").addEventListener("change", (e) => {
      this.isAnimating = e.target.checked;
      this.sharedUniforms.uSwayAmp.value = this.isAnimating ? 1.0 : 0.0;
    });

    const rngX = document.getElementById("rng-clip-x");
    const rngY = document.getElementById("rng-clip-y");
    const valX = document.getElementById("val-clip-x");
    const valY = document.getElementById("val-clip-y");
    const updateClip = () => {
      const cx = parseFloat(rngX.value);
      const cy = parseFloat(rngY.value);
      const maxX = parseFloat(rngX.max);
      const maxY = parseFloat(rngY.max);
      this.clipPlaneX.constant = cx;
      this.clipPlaneZ.constant = cy;
      valX.textContent = cx >= maxX - 0.05 ? `${(maxX - 0.2).toFixed(1)} m` : `${cx.toFixed(1)} m`;
      valY.textContent = cy >= maxY - 0.05 ? `${(maxY - 0.2).toFixed(1)} m` : `${cy.toFixed(1)} m`;
    };
    rngX.addEventListener("input", updateClip);
    rngY.addEventListener("input", updateClip);
    document.getElementById("btn-reset-clip").addEventListener("click", () => {
      rngX.value = rngX.max; rngY.value = rngY.max; updateClip();
    });

    // 8. 卡片关闭与翻页
    document.getElementById("hcard-close").addEventListener("click", () => this.selectHotspot(-1));
    document.getElementById("hcard-prev").addEventListener("click", () => {
      const len = (this.activeHall === "pond" ? HOTSPOTS : APT_HOTSPOTS).length;
      this.selectHotspot((this.activeHotspotIdx - 1 + len) % len);
    });
    document.getElementById("hcard-next").addEventListener("click", () => {
      const len = (this.activeHall === "pond" ? HOTSPOTS : APT_HOTSPOTS).length;
      this.selectHotspot((this.activeHotspotIdx + 1) % len);
    });

    document.getElementById("kcard-close").addEventListener("click", () => this.closeKoiCard());
    document.getElementById("kcard-prev").addEventListener("click", () => this.openKoiCard(this.selectedKoiIdx - 1));
    document.getElementById("kcard-next").addEventListener("click", () => this.openKoiCard(this.selectedKoiIdx + 1));
    document.getElementById("btn-fish-follow").addEventListener("click", () => this.setFishFollow(this.followingKoiIdx < 0));
  }

  /* ==========================================================================
   * 3D 画布鼠标路由（悬停发现 + 光点逗鱼拖拽 + 许愿河灯 + 3D 测距 + 万物直点）
   * ======================================================================== */
  _bindEvents() {
    window.addEventListener("resize", () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    const dom = this.renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
      if (this.isRoamMode && e.button === 0) {
        this.roamDragging = true;
        this.roamLastX = e.clientX;
        this.roamLastY = e.clientY;
      } else if (this.activeTool === "laser" && this.activeHall === "pond" && e.button === 0) {
        this.laserDragging = true;
        this._updateLaserFromClient(e.clientX, e.clientY);
      }
    });

    window.addEventListener("pointermove", (e) => {
      this.lastMouseClient = { x: e.clientX, y: e.clientY, target: e.target };
      if (this.isRoamMode && this.roamDragging) {
        const dx = e.clientX - this.roamLastX;
        const dy = e.clientY - this.roamLastY;
        this.roamLastX = e.clientX;
        this.roamLastY = e.clientY;
        this.roamYaw -= dx * 0.0042;
        this.roamPitch = THREE.MathUtils.clamp(this.roamPitch - dy * 0.0042, -1.35, 1.35);
      } else if (this.laserDragging && this.activeTool === "laser") {
        this._updateLaserFromClient(e.clientX, e.clientY);
      }
    });

    window.addEventListener("pointerup", (e) => {
      this.roamDragging = false;
      if (this.laserDragging) {
        this.laserDragging = false;
        this.laserLure.deactivate();
      }
      if (!this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      const wasLeft = this.pointerDownPos.button === 0;
      this.pointerDownPos = null;

      if (wasLeft && !this.isRoamMode && dist < 6 && e.target === dom) {
        this._handleCanvasClick(e.clientX, e.clientY);
      }
    });

    window.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      this.keys[k] = true;
      if (k === "escape") {
        if (this.isRoamMode) this.setRoamMode(false);
        else if (this.followingKoiIdx >= 0) this.setFishFollow(false);
        else if (this.isTouring) this.stopTour();
        else if (this.activeTool !== "interact") this.setActiveTool("interact");
      }
    });

    window.addEventListener("keyup", (e) => { this.keys[e.key.toLowerCase()] = false; });
  }

  _setRayFromClient(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
  }

  _updateLaserFromClient(clientX, clientY) {
    this._setRayFromClient(clientX, clientY);
    const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(waterPlane, hit)) {
      this.laserLure.setTarget(hit.x, hit.z);
    }
  }

  _handleCanvasClick(clientX, clientY) {
    this._setRayFromClient(clientX, clientY);

    // 模式 A：3D 实景测距尺（双展馆通用）
    if (this.activeTool === "measure") {
      const targetRoot = this.activeHall === "pond" ? this.pondRoot : this.aptRoot;
      const hits = this.raycaster.intersectObject(targetRoot, true).filter((h) => h.object.isMesh && h.object.visible);
      if (hits.length > 0) {
        const res = this.measureTool.addPoint(hits[0].point);
        this.audio.playSwitchClick(true);
        if (res.completed) {
          this._updateClearExtrasBtn();
          this.showToast(`3D 空间实测距离：${res.dist.toFixed(2)} m（可继续点击测量或点清空）`);
        } else {
          this.showToast("已标定测距起点，请再点击第二个 3D 目标点");
        }
      }
      return;
    }

    // 模式 B：放许愿莲花河灯（仅鱼塘）
    if (this.activeTool === "lantern" && this.activeHall === "pond") {
      const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(waterPlane, hit)) {
        if (this.wishLanterns.spawn(hit.x, hit.z)) {
          this.audio.playChime(this.wishLanterns.lanterns.length);
          this._updateClearExtrasBtn();
          this.showToast(`已放下一盏漂浮莲花河灯（当前水面共 ${this.wishLanterns.lanterns.length} 盏）`);
        } else {
          this.showToast("请点击开阔的池塘水面放河灯");
        }
      }
      return;
    }

    // 模式 C：默认万物直点互动
    if (this.activeTool !== "interact") return;

    if (this.activeHall === "pond") {
      // 1) 优先拾取游动锦鲤
      if (this.koiController) {
        const koiHits = this.raycaster.intersectObjects(this.koiController.getPickableMeshes(), false);
        if (koiHits.length > 0 && typeof koiHits[0].object.userData.koiIndex === "number") {
          this.openKoiCard(koiHits[0].object.userData.koiIndex);
          return;
        }
      }
      // 2) 拾取 3D 鱼塘设备（水泵 / UV 灯 / 曝气盘 / 排污阀 / 灯笼）
      const devHits = this.raycaster.intersectObjects(this.pondDevicePickables, false).filter((h) => h.object.visible);
      if (devHits.length > 0 && devHits[0].object.userData.pondAction) {
        this._handlePondDeviceAction(devHits[0].object.userData.pondAction);
        return;
      }
      // 3) 点击开阔水面抛鱼食
      const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(waterPlane, hit)) {
        if (isSwimmableBlender(hit.x, -hit.z, 0.35)) {
          this.feedAt(hit.x, hit.z, 7);
        }
      }
    } else if (this.activeHall === "apartment" && this.smartApt) {
      // 95㎡ 公寓智能家居直点互动（门扇 / 电视 / 显示器 / 洗衣机 / 分区灯具）
      const aptHits = this.raycaster.intersectObjects(this.smartApt.pickables, false).filter((h) => h.object.visible);
      if (aptHits.length > 0 && aptHits[0].object.userData.smartAction) {
        const msg = this.smartApt.handleAction(aptHits[0].object.userData.smartAction);
        this.audio.playSwitchClick(true);
        if (msg) this.showToast(msg);
      }
    }
  }

  /** 定时检测鼠标悬停的可交互 3D 物体，给出优雅提示胶囊 */
  _updateHoverDiscovery() {
    const tip = document.getElementById("hover-tooltip");
    if (!this.lastMouseClient || this.lastMouseClient.target !== this.renderer.domElement || this.isRoamMode || this.activeTool !== "interact") {
      tip.classList.add("hidden");
      this.container.classList.remove("hover-clickable");
      return;
    }

    this._setRayFromClient(this.lastMouseClient.x, this.lastMouseClient.y);
    let label = null;

    if (this.activeHall === "pond") {
      if (this.koiController) {
        const kh = this.raycaster.intersectObjects(this.koiController.getPickableMeshes(), false);
        if (kh.length > 0) {
          const f = this.koiController.getFish(kh[0].object.userData.koiIndex);
          if (f) label = `🖱 点击查看图鉴/追拍：${f.code} ${f.species.name}`;
        }
      }
      if (!label) {
        const dh = this.raycaster.intersectObjects(this.pondDevicePickables, false).filter((h) => h.object.visible);
        if (dh.length > 0 && dh[0].object.userData.pondAction) {
          label = `🖱 点击操控：${dh[0].object.userData.pondAction.label}`;
        }
      }
    } else if (this.activeHall === "apartment" && this.smartApt) {
      const ah = this.raycaster.intersectObjects(this.smartApt.pickables, false).filter((h) => h.object.visible);
      if (ah.length > 0 && ah[0].object.userData.smartAction) {
        label = `🖱 点击互动：${ah[0].object.userData.smartAction.label}`;
      }
    }

    if (label) {
      tip.textContent = label;
      tip.style.transform = `translate(${this.lastMouseClient.x + 14}px, ${this.lastMouseClient.y - 16}px)`;
      tip.classList.remove("hidden");
      this.container.classList.add("hover-clickable");
    } else {
      tip.classList.add("hidden");
      this.container.classList.remove("hover-clickable");
    }
  }

  _updateRoamMovement(dt) {
    if (!this.isRoamMode) return;
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.roamPitch, this.roamYaw, 0, "YXZ"));
    const speed = (this.keys["shift"] ? 8.5 : 4.2) * dt;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    if (this.keys["w"] || this.keys["arrowup"]) this.camera.position.addScaledVector(forward, speed);
    if (this.keys["s"] || this.keys["arrowdown"]) this.camera.position.addScaledVector(forward, -speed);
    if (this.keys["d"] || this.keys["arrowright"]) this.camera.position.addScaledVector(right, speed);
    if (this.keys["a"] || this.keys["arrowleft"]) this.camera.position.addScaledVector(right, -speed);
    if (this.keys["e"] || this.keys[" "]) this.camera.position.y += speed;
    if (this.keys["q"]) this.camera.position.y -= speed;
    this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -16, 28);
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, -2.1, 22);
    this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, -24, 18);
  }

  _updateHotspotsProjection() {
    if (!this.hotspotsEnabled || !this.hotspotEls) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const proj = new THREE.Vector3();
    for (const item of this.hotspotEls) {
      proj.copy(item.pos).project(this.camera);
      const inFront = proj.z >= -1 && proj.z <= 1;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      const onScreen = inFront && sx > 32 && sx < w - 32 && sy > 32 && sy < h - 60;
      if (onScreen) {
        item.el.style.opacity = "1";
        item.el.style.pointerEvents = "auto";
        item.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      } else {
        item.el.style.opacity = "0";
        item.el.style.pointerEvents = "none";
      }
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const rawDt = Math.min(this.clock.getDelta(), 0.05);

    if (this.isAnimating) {
      this.elapsed += rawDt;
      this.sharedUniforms.uTime.value = this.elapsed;
      if (this.waterMat) this.waterMat.uniforms.uTime.value = this.elapsed;
      if (this.waterfallMat) this.waterfallMat.uniforms.uTime.value = this.elapsed;

      if (this.solarPlaying) {
        let nextH = this.solarHour + rawDt * 1.15;
        if (nextH > 22.0) nextH = 6.0;
        this.applySolarHour(nextH, true);
      }

      if (this.activeHall === "pond") {
        if (this.koiController) this.koiController.update(rawDt, this.elapsed);
        if (this.particles) this.particles.update(rawDt, this.elapsed);
        if (this.wishLanterns) this.wishLanterns.update(rawDt, this.elapsed, this.solarHour >= 18.0);
        if (this.laserLure) this.laserLure.update(rawDt, this.elapsed);

        this.ecoSim.update(rawDt, this.koiController ? this.koiController.fishList.length : 22);
        this.ecoUiAccum += rawDt;
        if (this.ecoUiAccum >= 0.35) {
          this.ecoUiAccum = 0;
          this._updateEcoDashboardUI();
        }
        if (this.valveSpinRemaining > 0 && this.valveWheelMesh) {
          const step = Math.min(this.valveSpinRemaining, rawDt * 7.5);
          this.valveWheelMesh.rotation.y += step;
          this.valveSpinRemaining -= step;
        }
      } else if (this.smartApt) {
        this.smartApt.update(rawDt, this.elapsed);
      }

      if (this.weatherFX) this.weatherFX.update(rawDt, this.elapsed);
    }

    if (this.isTouring) {
      const stops = this.activeHall === "pond" ? POND_TOUR_STOPS : APT_TOUR_STOPS;
      const curStop = stops[this.tourIndex % stops.length];
      this.tourTimer += rawDt;
      if (this.tourTimer >= curStop.duration) {
        this.tourIndex = (this.tourIndex + 1) % stops.length;
        this._applyTourStop(this.tourIndex);
      }
    }

    if (this.followingKoiIdx >= 0 && this.activeHall === "pond" && this.koiController) {
      if (this.koiController.getFollowCameraPose(this.followingKoiIdx, this._tmpFollowPos, this._tmpFollowTarget)) {
        const lerpAlpha = Math.min(1.0, rawDt * 3.4);
        this.camera.position.lerp(this._tmpFollowPos, lerpAlpha);
        this.controls.target.lerp(this._tmpFollowTarget, lerpAlpha * 1.35);
        this.camera.lookAt(this.controls.target);
      }
    } else if (this.camAnim) {
      this.camAnim.t += rawDt / this.camAnim.duration;
      const u = Math.min(1.0, this.camAnim.t);
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.camera.position.lerpVectors(this.camAnim.startPos, this.camAnim.endPos, ease);
      this.controls.target.lerpVectors(this.camAnim.startTarget, this.camAnim.endTarget, ease);
      this.camera.fov = THREE.MathUtils.lerp(this.camAnim.startFov, this.camAnim.endFov, ease);
      this.camera.updateProjectionMatrix();
      if (u >= 1.0) this.camAnim = null;
    }

    if (this.isRoamMode) this._updateRoamMovement(rawDt);
    else if (this.followingKoiIdx < 0) this.controls.update();

    // 悬停物体发现（每 80ms 采样一次，保持 100+ FPS 零负担）
    this.hoverCheckAccum += rawDt;
    if (this.hoverCheckAccum >= 0.08) {
      this.hoverCheckAccum = 0;
      this._updateHoverDiscovery();
    }

    this._updateHotspotsProjection();
    this.measureTool.updateProjection(this.camera);
    this.renderer.render(this.scene, this.camera);

    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.55) {
      document.getElementById("pill-fps").textContent = `${Math.round(this.fpsFrames / this.fpsAccum)} FPS`;
      if (this.selectedKoiIdx >= 0) this._refreshKoiLiveMetrics();
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }
  }

  _exposeDebugAPI() {
    window.__ecoPond = {
      isLoaded: () => this.pondLoaded,
      isAptLoaded: () => this.aptLoaded,
      switchHall: (h) => this.switchHall(h),
      setTool: (t) => this.setActiveTool(t),
      applySolarHour: (h) => this.applySolarHour(h),
      getStats: () => ({
        activeHall: this.activeHall,
        activeTool: this.activeTool,
        koiCount: this.koiController ? this.koiController.fishList.length : 0,
        lanternCount: this.wishLanterns ? this.wishLanterns.lanterns.length : 0,
        measureCount: this.measureTool.segments.length,
        ecoClarity: Math.round(this.ecoSim.clarity),
        solarHour: this.solarHour,
      }),
    };
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new DualExhibitionSandboxApp();
});
