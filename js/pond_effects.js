import * as THREE from "three";
import {
  b2t,
  terrainZBlender,
  isSwimmableBlender,
  FILTER_FLOW_PATHS_BLENDER,
  KOI_SPECIES,
} from "./scene_data.js";

/**
 * 1. 创建动态翡翠水体自定义 GLSL Shader（含流动波纹、瀑布同心涟漪、菲涅尔反射与点击/雨点互动涟漪）
 */
export function createDynamicWaterMaterial(clippingPlanes) {
  const rippleArray = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0));

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes,
    uniforms: {
      uTime: { value: 0 },
      uWaterTint: { value: new THREE.Color(0.12, 0.50, 0.45) },
      uDeepTint: { value: new THREE.Color(0.05, 0.24, 0.25) },
      uSkyColor: { value: new THREE.Color(0xa9cde2) },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.78, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(0xfff5e4) },
      uWaterfallPos: { value: new THREE.Vector2(7.16, -5.95) },
      uRipples: { value: rippleArray },
      uNightFactor: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>

      uniform float uTime;
      uniform vec2 uWaterfallPos;
      uniform vec4 uRipples[8];

      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec2 wp = worldPosition.xz;

        float w1 = sin(wp.x * 2.1 + uTime * 1.45) * cos(wp.y * 1.8 - uTime * 1.15) * 0.011;
        float w2 = sin((wp.x * 3.8 - wp.y * 3.1) + uTime * 2.2) * 0.005;

        float dWf = length(wp - uWaterfallPos);
        float wfWave = sin(dWf * 12.0 - uTime * 6.5) * exp(-dWf * 0.55) * 0.016;

        float clickWave = 0.0;
        for (int i = 0; i < 8; i++) {
          float age = uTime - uRipples[i].z;
          if (age > 0.0 && age < 4.2 && uRipples[i].w > 0.0) {
            float d = length(wp - uRipples[i].xy);
            float radius = age * 1.35;
            float ring = exp(-pow((d - radius) * 3.9, 2.0));
            float decay = exp(-age * 0.92) * uRipples[i].w;
            clickWave += sin((d - radius) * 18.0) * ring * decay * 0.025;
          }
        }

        float totalH = w1 + w2 + wfWave + clickWave;
        worldPosition.y += totalH;
        vWorldPos = worldPosition.xyz;
        vWaveH = totalH;

        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_fragment>

      uniform float uTime;
      uniform vec3 uWaterTint;
      uniform vec3 uDeepTint;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec2 uWaterfallPos;
      uniform vec4 uRipples[8];
      uniform float uNightFactor;

      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        #include <clipping_planes_fragment>

        vec2 p = vWorldPos.xz;

        float nx = cos(p.x * 2.8 + uTime * 1.9) * 0.055 + sin(p.x * 5.2 - p.y * 4.1 + uTime * 2.7) * 0.035;
        float nz = sin(p.y * 2.6 - uTime * 1.7) * 0.055 + cos(p.x * 4.4 + p.y * 5.5 - uTime * 2.4) * 0.035;

        vec2 dWfVec = p - uWaterfallPos;
        float dWf = max(0.02, length(dWfVec));
        float wfSlope = cos(dWf * 12.0 - uTime * 6.5) * exp(-dWf * 0.55) * 0.18;
        nx += (dWfVec.x / dWf) * wfSlope;
        nz += (dWfVec.y / dWf) * wfSlope;

        float ringHighlight = 0.0;
        for (int i = 0; i < 8; i++) {
          float age = uTime - uRipples[i].z;
          if (age > 0.0 && age < 4.2 && uRipples[i].w > 0.0) {
            vec2 dv = p - uRipples[i].xy;
            float d = max(0.01, length(dv));
            float radius = age * 1.35;
            float ring = exp(-pow((d - radius) * 4.3, 2.0));
            float decay = exp(-age * 0.92) * uRipples[i].w;
            float slope = cos((d - radius) * 18.0) * ring * decay * 0.25;
            nx += (dv.x / d) * slope;
            nz += (dv.y / d) * slope;
            ringHighlight += ring * decay * 0.48;
          }
        }

        vec3 N = normalize(vec3(-nx, 1.0, -nz));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);

        float fresnel = pow(1.0 - ndotv, 3.6);
        float reflectFac = clamp(0.06 + fresnel * 0.58, 0.06, 0.68);

        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 110.0) * (1.25 - uNightFactor * 0.55);
        float broadSpec = pow(max(dot(N, H), 0.0), 18.0) * 0.16;

        float foamNoise = 0.5 + 0.5 * sin(p.x * 16.0 + uTime * 3.4) * cos(p.y * 16.0 - uTime * 2.9);
        float wfFoam = smoothstep(1.05, 0.18, dWf) * (0.45 + 0.55 * foamNoise);

        float deepMask = smoothstep(-5.8, -1.2, p.y);
        vec3 baseCol = mix(uWaterTint, uDeepTint, deepMask * 0.55);
        vec3 col = mix(baseCol, uSkyColor, reflectFac);
        col += uSunColor * (spec + broadSpec);
        col = mix(col, vec3(0.95, 0.99, 1.0), clamp(wfFoam * 0.72 + ringHighlight, 0.0, 0.88));

        float alpha = clamp(0.32 + reflectFac * 0.34 + wfFoam * 0.45 + ringHighlight * 0.4 + spec * 0.45, 0.28, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 2. 动态三叠瀑布水流 Shader
 */
export function createWaterfallMaterial(clippingPlanes) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes,
    uniforms: {
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(0.76, 0.93, 0.96) },
      uBrightness: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_fragment>
      uniform float uTime;
      uniform vec3 uTint;
      uniform float uBrightness;
      varying vec2 vUv;

      void main() {
        #include <clipping_planes_fragment>
        float flow1 = sin(vUv.x * 38.0 + sin(vUv.y * 8.0 - uTime * 5.2)) * 0.5 + 0.5;
        float flow2 = cos(vUv.x * 64.0 - vUv.y * 16.0 + uTime * 9.5) * 0.5 + 0.5;
        float streak = smoothstep(0.22, 0.82, flow1 * 0.62 + flow2 * 0.38);
        float lipFoam = smoothstep(0.22, 0.0, vUv.y) + smoothstep(0.74, 1.0, vUv.y);
        float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

        vec3 col = mix(uTint, vec3(0.98, 0.995, 1.0), clamp(streak * 0.72 + lipFoam * 0.65, 0.0, 1.0));
        col *= uBrightness;
        float alpha = clamp((0.36 + streak * 0.44 + lipFoam * 0.35) * edgeFade, 0.15, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 3. 为池底地形、鹅卵石、沉木注入水下动态太阳焦散 (Caustics)
 */
export function injectUnderwaterCaustics(material, sharedUniforms) {
  if (!material || material.userData._causticsInjected) return;
  material.userData._causticsInjected = true;

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    if (prevCompile) prevCompile(shader);
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uCausticsBoost = sharedUniforms.uCausticsBoost;
    shader.uniforms.uWaterVisible = sharedUniforms.uWaterVisible;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         varying vec3 vCausticWorldPos;`
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vCausticWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         uniform float uCausticsBoost;
         uniform float uWaterVisible;
         varying vec3 vCausticWorldPos;

         float causticPattern(vec2 uv, float t) {
           vec2 p1 = uv * 2.45 + vec2(t * 0.32, -t * 0.24);
           vec2 p2 = uv * 3.10 + vec2(-t * 0.27, t * 0.36);
           float a = sin(p1.x + sin(p1.y * 1.4 + t * 0.6)) * cos(p1.y + cos(p1.x * 1.3 - t * 0.5));
           float b = sin(p2.x - cos(p2.y * 1.2 - t * 0.7)) * cos(p2.y + sin(p2.x * 1.5 + t * 0.4));
           float ridge = 1.0 - abs(a + b) * 0.68;
           return pow(clamp(ridge, 0.0, 1.0), 4.5);
         }`
      )
      .replace(
        "#include <tonemapping_fragment>",
        `if (uWaterVisible > 0.5 && vCausticWorldPos.y < -0.04 && vCausticWorldPos.x < 9.25) {
           float depthFade = smoothstep(-0.04, -0.22, vCausticWorldPos.y) * smoothstep(-2.15, -0.65, vCausticWorldPos.y);
           float c = causticPattern(vCausticWorldPos.xz, uTime);
           vec3 aquaTint = vec3(0.76, 0.94, 0.91);
           gl_FragColor.rgb *= mix(vec3(1.0), aquaTint, depthFade * 0.28);
           gl_FragColor.rgb += vec3(0.28, 0.42, 0.34) * c * depthFade * uCausticsBoost * 0.62;
         }
         #include <tonemapping_fragment>`
      );
  };
  material.needsUpdate = true;
}

/**
 * 4. 植物微风/水草水流摇曳
 */
export function injectPlantSway(material, sharedUniforms, amplitude = 0.045, freq = 1.6, baseHeight = 0.0) {
  if (!material || material.userData._swayInjected) return;
  material.userData._swayInjected = true;

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    if (prevCompile) prevCompile(shader);
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uSwayAmp = sharedUniforms.uSwayAmp;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         uniform float uSwayAmp;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         {
           vec4 wpSway = modelMatrix * vec4(transformed, 1.0);
           float hWeight = clamp((wpSway.y - (${baseHeight.toFixed(2)})) * 0.85, 0.0, 1.4);
           float phase = uTime * ${freq.toFixed(2)} + wpSway.x * 1.15 + wpSway.z * 0.95;
           transformed.x += sin(phase) * ${amplitude.toFixed(4)} * hWeight * uSwayAmp;
           transformed.z += cos(phase * 0.82) * ${(amplitude * 0.72).toFixed(4)} * hWeight * uSwayAmp;
         }`
      );
  };
  material.needsUpdate = true;
}

/**
 * 5. 22 尾锦鲤实时游动 AI + 顶点级 S 型摆尾 + 投喂聚鱼 + 点击拾取与第三人称水下追拍
 */
export class KoiSchoolController {
  constructor(parentGroup, waterTriggerRippleFn, onEatCallback) {
    this.parentGroup = parentGroup;
    this.triggerRipple = waterTriggerRippleFn;
    this.onEat = onEatCallback;
    this.fishList = [];
    this.pickableMeshes = [];
    this.selectedIdx = -1;
    this.pellets = [];
    this.lurePoint = null; // 水下光点逗鱼实时坐标 { active, pos }
    this.variantTemplates = {}; // 5 大品系原始节点模板，用于实时放生克隆新锦鲤
    this.clippingPlanes = [];

    this.pelletGroup = new THREE.Group();
    this.pelletGroup.name = "Live_FishFood_Pellets";
    this.parentGroup.add(this.pelletGroup);

    this.pelletGeo = new THREE.SphereGeometry(0.032, 8, 6);
    this.pelletMat = new THREE.MeshStandardMaterial({
      color: 0xd9923b,
      roughness: 0.65,
      emissive: 0x3b2206,
      emissiveIntensity: 0.35,
    });

    // 选中锦鲤时的金玉脉冲光环（优雅悬于鱼身下方）
    const ringGeo = new THREE.RingGeometry(0.24, 0.31, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.selectionRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, this.selectionRingMat);
    this.selectionRing.visible = false;
    this.selectionRing.renderOrder = 6;
    this.parentGroup.add(this.selectionRing);
  }

  attachKoiNodes(rootObj, clippingPlanes) {
    this.clippingPlanes = clippingPlanes;
    this.koiGroupRoot = rootObj;
    const nodes = [];
    rootObj.traverse((obj) => {
      if (obj.name && obj.name.startsWith("KoiNode_")) {
        nodes.push(obj);
      }
    });
    nodes.sort((a, b) => a.name.localeCompare(b.name));

    nodes.forEach((node, idx) => {
      const length = (node.userData && node.userData.koi_length) ? node.userData.koi_length : 0.56;
      const variant = (node.userData && typeof node.userData.koi_variant === "number")
        ? node.userData.koi_variant
        : (idx % 5);
      if (!this.variantTemplates[variant]) {
        this.variantTemplates[variant] = node;
      }
      this._registerKoiNode(node, idx, length, variant, clippingPlanes);
    });

    this.fishList.forEach((f) => this._pickNewTarget(f));
    return this.fishList.length;
  }

  _registerKoiNode(node, idx, length, variant, clippingPlanes) {
    const species = KOI_SPECIES[variant] || KOI_SPECIES[0];
    const swimUniforms = {
      uSwimPhase: { value: idx * 1.37 },
      uSwimAmp: { value: 0.12 },
      uFishLen: { value: length },
    };

    node.rotation.setFromQuaternion(node.quaternion, "YZX");
    node.traverse((child) => {
      if (child.isMesh && child.material) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.userData.koiIndex = idx;
        this.pickableMeshes.push(child);

        const mat = child.material.clone();
        mat.clippingPlanes = clippingPlanes;
        mat.customProgramCacheKey = () => "koi-swim-v1";
        if (child.name.includes("_Fins")) {
          mat.transparent = true;
          mat.opacity = 0.84;
          mat.side = THREE.DoubleSide;
        }
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uSwimPhase = swimUniforms.uSwimPhase;
          shader.uniforms.uSwimAmp = swimUniforms.uSwimAmp;
          shader.uniforms.uFishLen = swimUniforms.uFishLen;
          shader.vertexShader = shader.vertexShader
            .replace(
              "#include <common>",
              `#include <common>
               uniform float uSwimPhase;
               uniform float uSwimAmp;
               uniform float uFishLen;`
            )
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
               {
                 float uSpine = clamp((0.48 * uFishLen - transformed.x) / max(0.15, uFishLen), 0.0, 1.35);
                 float waveMask = pow(uSpine, 1.65);
                 transformed.z += sin(uSwimPhase - uSpine * 5.0) * uSwimAmp * uFishLen * waveMask;
               }`
            );
        };
        mat.needsUpdate = true;
        child.material = mat;
      }
    });

    const pos = node.position.clone();
    const bx = pos.x;
    const by = -pos.z;
    const yaw = node.rotation.y;
    const speed = 0.34 + (idx % 5) * 0.055;

    const fishObj = {
      idx,
      code: `#${String(idx + 1).padStart(2, "0")}`,
      variant,
      species,
      node,
      length,
      uniforms: swimUniforms,
      pos,
      yaw,
      pitch: 0,
      roll: 0,
      baseSpeed: speed,
      curSpeed: speed,
      targetBx: bx,
      targetBy: by,
      targetDepth: pos.y,
      wanderTimer: 1.0 + (idx % 7) * 0.8,
      seed: idx * 3.17,
    };
    this.fishList.push(fishObj);
    return fishObj;
  }

  /** 实时放生一尾新锦鲤入池（最高 40 尾） */
  spawnNewKoi(variantIdx = null) {
    if (this.fishList.length >= 40) return null;
    const v = (variantIdx === null || variantIdx === undefined)
      ? Math.floor(Math.random() * 5)
      : (variantIdx % 5);
    const tpl = this.variantTemplates[v] || this.variantTemplates[0];
    if (!tpl) return null;

    const clone = tpl.clone(true);
    const newIdx = this.fishList.length;
    clone.name = `KoiNode_${String(newIdx).padStart(2, "0")}`;
    const bx = 2.6 + (Math.random() - 0.5) * 2.2;
    const by = 2.3 + (Math.random() - 0.5) * 1.4;
    const safeY = -0.32;
    clone.position.set(bx, safeY, -by);
    clone.rotation.set(0, Math.random() * Math.PI * 2, 0);
    const scaleF = 0.86 + Math.random() * 0.24;
    clone.scale.setScalar(scaleF);
    this.parentGroup.add(clone);

    const origLen = (tpl.userData && tpl.userData.koi_length) ? tpl.userData.koi_length : 0.56;
    const fishObj = this._registerKoiNode(clone, newIdx, origLen * scaleF, v, this.clippingPlanes);
    this._pickNewTarget(fishObj);
    if (this.triggerRipple) this.triggerRipple(bx, -by, 1.25);
    return fishObj;
  }

  setLaserLure(lureObj) {
    this.lurePoint = lureObj;
  }

  getPickableMeshes() {
    return this.pickableMeshes;
  }

  getFish(idx) {
    return (idx >= 0 && idx < this.fishList.length) ? this.fishList[idx] : null;
  }

  selectFish(idx) {
    this.selectedIdx = (idx >= 0 && idx < this.fishList.length) ? idx : -1;
    this.selectionRing.visible = this.selectedIdx >= 0;
    return this.getFish(this.selectedIdx);
  }

  /** 计算指定锦鲤的第三人称水下跟随追拍相机位姿 */
  getFollowCameraPose(idx, outPos, outTarget) {
    const f = this.getFish(idx);
    if (!f) return false;
    const fwdX = Math.cos(f.yaw);
    const fwdZ = -Math.sin(f.yaw);
    // 位于锦鲤尾后 1.35m、上方 0.48m，平缓前瞻鱼头前方 0.55m
    const camX = THREE.MathUtils.clamp(f.pos.x - fwdX * 1.38, 0.28, 8.85);
    const camZ = THREE.MathUtils.clamp(f.pos.z - fwdZ * 1.38, -5.65, -0.22);
    const bedAtCam = terrainZBlender(camX, -camZ);
    const camY = THREE.MathUtils.clamp(f.pos.y + 0.46, bedAtCam + 0.25, 0.55);

    outPos.set(camX, camY, camZ);
    outTarget.set(f.pos.x + fwdX * 0.45, f.pos.y + 0.04, f.pos.z + fwdZ * 0.45);
    return true;
  }

  _pickNewTarget(fish) {
    for (let attempt = 0; attempt < 18; attempt++) {
      const bx = 0.75 + Math.random() * 7.65;
      const by = 0.65 + Math.random() * 4.35;
      if (!isSwimmableBlender(bx, by, 0.52)) continue;
      const bed = terrainZBlender(bx, by);
      const minD = Math.max(bed + 0.28, -1.45);
      const maxD = -0.22;
      if (minD >= maxD) continue;
      fish.targetBx = bx;
      fish.targetBy = by;
      fish.targetDepth = minD + Math.random() * (maxD - minD);
      fish.wanderTimer = 3.5 + Math.random() * 5.5;
      return;
    }
    fish.targetBx = 4.2;
    fish.targetBy = 2.0;
    fish.targetDepth = -0.75;
    fish.wanderTimer = 3.0;
  }

  dropFood(tx, tz, count = 6) {
    const bx0 = tx;
    const by0 = -tz;
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = i === 0 ? 0.0 : 0.12 + Math.random() * 0.42;
      const bx = Math.max(0.65, Math.min(8.45, bx0 + Math.cos(ang) * rad));
      const by = Math.max(0.60, Math.min(5.10, by0 + Math.sin(ang) * rad));
      if (!isSwimmableBlender(bx, by, 0.42)) continue;

      const mesh = new THREE.Mesh(this.pelletGeo, this.pelletMat);
      mesh.position.set(bx, 0.008, -by);
      this.pelletGroup.add(mesh);
      this.pellets.push({
        mesh,
        tx: bx,
        tz: -by,
        age: 0,
        maxAge: 18.0,
        bobPhase: Math.random() * Math.PI * 2,
      });
      spawned++;
    }
    if (spawned > 0 && this.triggerRipple) {
      this.triggerRipple(tx, tz, 1.15);
    }
    return spawned;
  }

  update(dt, elapsed) {
    for (let i = this.pellets.length - 1; i >= 0; i--) {
      const p = this.pellets[i];
      p.age += dt;
      p.mesh.position.y = 0.008 + Math.sin(elapsed * 3.8 + p.bobPhase) * 0.008;
      if (p.age >= p.maxAge) {
        this.pelletGroup.remove(p.mesh);
        this.pellets.splice(i, 1);
      }
    }

    for (const fish of this.fishList) {
      let desiredBx = fish.targetBx;
      let desiredBy = fish.targetBy;
      let desiredY = fish.targetDepth;
      let targetSpeed = fish.baseSpeed;
      let feedingPelletIdx = -1;

      let bestDistSq = 5.2 * 5.2;
      for (let i = 0; i < this.pellets.length; i++) {
        const p = this.pellets[i];
        const dx = p.tx - fish.pos.x;
        const dz = p.tz - fish.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          feedingPelletIdx = i;
        }
      }

      // 优先响应水下光点逗鱼笔（按住鼠标滑水时整群锦鲤追光起舞！）
      const chasingLure = Boolean(this.lurePoint && this.lurePoint.active);
      if (chasingLure) {
        const lp = this.lurePoint.pos;
        const dLure = Math.hypot(lp.x - fish.pos.x, lp.z - fish.pos.z);
        if (dLure < 6.5) {
          desiredBx = lp.x + Math.cos(fish.seed + elapsed * 1.4) * 0.28;
          desiredBy = -lp.z + Math.sin(fish.seed + elapsed * 1.4) * 0.28;
          desiredY = lp.y - 0.08 * (fish.idx % 4);
          targetSpeed = fish.baseSpeed * 2.25;
        }
      } else if (feedingPelletIdx >= 0) {
        const p = this.pellets[feedingPelletIdx];
        desiredBx = p.tx;
        desiredBy = -p.tz;
        desiredY = -0.14;
        targetSpeed = fish.baseSpeed * 2.15;

        if (bestDistSq < 0.26 * 0.26 && Math.abs(fish.pos.y - (-0.14)) < 0.28) {
          if (this.triggerRipple) this.triggerRipple(p.tx, p.tz, 0.72);
          this.pelletGroup.remove(p.mesh);
          this.pellets.splice(feedingPelletIdx, 1);
          if (this.onEat) this.onEat();
          this._pickNewTarget(fish);
        }
      } else {
        fish.wanderTimer -= dt;
        const dx = desiredBx - fish.pos.x;
        const dz = -desiredBy - fish.pos.z;
        if (fish.wanderTimer <= 0 || dx * dx + dz * dz < 0.42 * 0.42) {
          this._pickNewTarget(fish);
        }
      }

      const toX = desiredBx - fish.pos.x;
      const toZ = -desiredBy - fish.pos.z;
      const desiredYaw = Math.atan2(-toZ, toX);

      let diff = desiredYaw - fish.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const turnRate = (feedingPelletIdx >= 0 || chasingLure) ? 2.85 : 1.25;
      const maxTurn = turnRate * dt;
      fish.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff));

      fish.curSpeed += (targetSpeed - fish.curSpeed) * Math.min(1.0, dt * 3.2);
      const targetRoll = THREE.MathUtils.clamp(-diff * 0.25, -0.24, 0.24);
      fish.roll += (targetRoll - fish.roll) * Math.min(1.0, dt * 4.0);

      const vx = Math.cos(fish.yaw) * fish.curSpeed;
      const vz = -Math.sin(fish.yaw) * fish.curSpeed;
      const nextX = fish.pos.x + vx * dt;
      const nextZ = fish.pos.z + vz * dt;

      if (isSwimmableBlender(nextX, -nextZ, 0.44)) {
        fish.pos.x = nextX;
        fish.pos.z = nextZ;
      } else {
        fish.yaw += (fish.seed % 2 > 1 ? 1 : -1) * 1.6 * dt;
        this._pickNewTarget(fish);
      }

      const bedZ = terrainZBlender(fish.pos.x, -fish.pos.z);
      const clampedTargetY = Math.max(bedZ + 0.24, Math.min(-0.13, desiredY));
      const vy = (clampedTargetY - fish.pos.y) * (feedingPelletIdx >= 0 ? 2.4 : 1.15);
      fish.pos.y = Math.max(bedZ + 0.22, Math.min(-0.12, fish.pos.y + vy * dt));

      const targetPitch = THREE.MathUtils.clamp(Math.atan2(vy, Math.max(0.25, fish.curSpeed)), -0.35, 0.38);
      fish.pitch += (targetPitch - fish.pitch) * Math.min(1.0, dt * 4.0);

      fish.node.position.copy(fish.pos);
      fish.node.rotation.set(fish.roll, fish.yaw, fish.pitch);
      const swimFreq = 4.2 + fish.curSpeed * 7.8;
      fish.uniforms.uSwimPhase.value += dt * swimFreq;
      fish.uniforms.uSwimAmp.value = 0.095 + Math.min(0.085, Math.abs(diff) * 0.08 + fish.curSpeed * 0.04);
    }

    // 更新选中锦鲤的脉冲高亮环
    if (this.selectedIdx >= 0 && this.fishList[this.selectedIdx]) {
      const sf = this.fishList[this.selectedIdx];
      this.selectionRing.visible = true;
      this.selectionRing.position.set(sf.pos.x, sf.pos.y - 0.12, sf.pos.z);
      const pulse = 0.92 + 0.14 * Math.sin(elapsed * 4.2);
      this.selectionRing.scale.set(pulse, 1, pulse);
      this.selectionRingMat.opacity = 0.55 + 0.30 * Math.sin(elapsed * 4.2);
    }
  }
}

/** 生成柔和圆形发光 Sprite 贴图 */
function createSoftGlowSpriteTexture(innerColor, outerColor) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, innerColor);
  g.addColorStop(0.45, outerColor);
  g.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 6. 池塘动态粒子系统（瀑布水花、曝气泡柱、4 仓过滤水流示踪、夜景萤火虫）
 */
export class PondParticleSystems {
  constructor(parentGroup, clippingPlanes) {
    this.parentGroup = parentGroup;
    this.clippingPlanes = clippingPlanes;
    this.spriteWhite = createSoftGlowSpriteTexture("rgba(255,255,255,0.95)", "rgba(210,245,250,0.45)");
    this.spriteCyan = createSoftGlowSpriteTexture("rgba(180,255,250,1.0)", "rgba(56,216,208,0.45)");
    this.spriteGold = createSoftGlowSpriteTexture("rgba(255,244,175,1.0)", "rgba(255,198,74,0.35)");

    this.pumpFlowScale = 1.0;
    this.aeratorEnabled = true;
    this.waterShown = true;
    this.flowShown = true;
    this._initWaterfallSplash();
    this._initAerationBubbles();
    this._initFilterFlowTracers();
    this._initFireflies();
  }

  _initWaterfallSplash() {
    const count = 210;
    const positions = new Float32Array(count * 3);
    const meta = [];
    const emitters = [
      b2t(7.92, 6.72, 1.24),
      b2t(7.52, 6.32, 0.50),
      b2t(7.16, 5.95, 0.04),
    ];

    const resetParticle = (i, randomLife = false) => {
      const em = emitters[i % 10 < 2 ? 0 : i % 10 < 5 ? 1 : 2];
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.25 + Math.random() * 0.72;
      const p = {
        x: em[0] + (Math.random() - 0.5) * 0.35,
        y: em[1] + Math.random() * 0.08,
        z: em[2] + (Math.random() - 0.5) * 0.35,
        vx: Math.cos(ang) * spd * 0.65 - 0.22,
        vy: 0.45 + Math.random() * 0.95,
        vz: Math.sin(ang) * spd * 0.65 + 0.22,
        life: randomLife ? Math.random() : 0,
        maxLife: 0.55 + Math.random() * 0.75,
      };
      meta[i] = p;
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
    };

    for (let i = 0; i < count; i++) resetParticle(i, true);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.spriteWhite,
      color: 0xeafcff,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      clippingPlanes: this.clippingPlanes,
    });
    this.waterfallPoints = new THREE.Points(geo, mat);
    this.waterfallMeta = meta;
    this.waterfallReset = resetParticle;
    this.parentGroup.add(this.waterfallPoints);
  }

  _initAerationBubbles() {
    const count = 150;
    const positions = new Float32Array(count * 3);
    const discs = [
      { x: 3.85, z: -1.60, bottomY: terrainZBlender(3.85, 1.60) + 0.08 },
      { x: 6.35, z: -1.95, bottomY: terrainZBlender(6.35, 1.95) + 0.08 },
    ];
    const meta = [];
    for (let i = 0; i < count; i++) {
      const d = discs[i % 2];
      const frac = Math.random();
      meta.push({
        disc: d,
        frac,
        speed: 0.28 + Math.random() * 0.24,
        ang: Math.random() * Math.PI * 2,
        wobbleR: 0.04 + Math.random() * 0.14,
      });
      positions[i * 3] = d.x;
      positions[i * 3 + 1] = d.bottomY + frac * (-0.02 - d.bottomY);
      positions[i * 3 + 2] = d.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.spriteWhite,
      color: 0xd8ffff,
      size: 0.11,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      clippingPlanes: this.clippingPlanes,
    });
    this.bubblePoints = new THREE.Points(geo, mat);
    this.bubbleMeta = meta;
    this.parentGroup.add(this.bubblePoints);
  }

  _initFilterFlowTracers() {
    this.flowCurves = FILTER_FLOW_PATHS_BLENDER.map((pts) => {
      const vecs = pts.map(([bx, by, bz]) => new THREE.Vector3(...b2t(bx, by, bz)));
      return new THREE.CatmullRomCurve3(vecs, false, "catmullrom", 0.25);
    });

    const perPath = [95, 42, 24, 20];
    const total = perPath.reduce((a, b) => a + b, 0);
    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const meta = [];

    let idx = 0;
    const cDirty = new THREE.Color(0xf2b462);
    const cMid = new THREE.Color(0x4fd1b5);
    const cClean = new THREE.Color(0x56c9ff);

    perPath.forEach((n, pIdx) => {
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const pt = this.flowCurves[pIdx].getPointAt(t);
        const jitterX = (Math.random() - 0.5) * (pIdx === 0 ? 0.32 : 0.04);
        const jitterZ = (Math.random() - 0.5) * (pIdx === 0 ? 0.12 : 0.04);
        positions[idx * 3] = pt.x + jitterX;
        positions[idx * 3 + 1] = pt.y;
        positions[idx * 3 + 2] = pt.z + jitterZ;

        const col = new THREE.Color();
        if (pIdx === 0) {
          if (t < 0.35) col.copy(cDirty).lerp(cMid, t / 0.35);
          else if (t < 0.78) col.copy(cMid).lerp(cClean, (t - 0.35) / 0.43);
          else col.copy(cClean);
        } else if (pIdx === 3) {
          col.copy(cDirty);
        } else {
          col.copy(cClean);
        }
        colors[idx * 3] = col.r;
        colors[idx * 3 + 1] = col.g;
        colors[idx * 3 + 2] = col.b;

        meta.push({ pathIdx: pIdx, t, speed: pIdx === 0 ? 0.052 : 0.14, jitterX, jitterZ });
        idx++;
      }
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      map: this.spriteCyan,
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      clippingPlanes: this.clippingPlanes,
    });
    this.flowPoints = new THREE.Points(geo, mat);
    this.flowMeta = meta;
    this.parentGroup.add(this.flowPoints);
  }

  _initFireflies() {
    const count = 48;
    const positions = new Float32Array(count * 3);
    const meta = [];
    for (let i = 0; i < count; i++) {
      const bx = 0.6 + Math.random() * 8.6;
      const by = 2.2 + Math.random() * 6.2;
      const bz = 0.35 + Math.random() * 1.75;
      const [tx, ty, tz] = b2t(bx, by, bz);
      meta.push({
        baseX: tx,
        baseY: ty,
        baseZ: tz,
        phase: Math.random() * Math.PI * 2,
        speed: 0.55 + Math.random() * 0.75,
        amp: 0.25 + Math.random() * 0.45,
      });
      positions[i * 3] = tx;
      positions[i * 3 + 1] = ty;
      positions[i * 3 + 2] = tz;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.spriteGold,
      color: 0xffe67a,
      size: 0.22,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflyPoints = new THREE.Points(geo, mat);
    this.fireflyMeta = meta;
    this.fireflyTargetOpacity = 0.0;
    this.parentGroup.add(this.fireflyPoints);
  }

  setFilterFlowVisible(v) {
    this.flowShown = v;
    this.flowPoints.visible = v && this.pumpFlowScale > 0.05;
  }
  setWaterVisible(v) {
    this.waterShown = v;
    this.waterfallPoints.visible = v && this.pumpFlowScale > 0.05;
    this.bubblePoints.visible = v && this.aeratorEnabled;
  }
  setPumpFlow(scale) {
    this.pumpFlowScale = Math.max(0, scale);
    this.waterfallPoints.visible = this.waterShown && this.pumpFlowScale > 0.05;
    this.flowPoints.visible = this.flowShown && this.pumpFlowScale > 0.05;
  }
  setAeratorEnabled(on) {
    this.aeratorEnabled = on;
    this.bubblePoints.visible = this.waterShown && on;
  }
  setFireflyLevel(level) { this.fireflyTargetOpacity = level; }

  update(dt, elapsed) {
    const flowDt = dt * Math.max(0.25, this.pumpFlowScale);
    if (this.waterfallPoints.visible) {
      const arr = this.waterfallPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.waterfallMeta.length; i++) {
        const p = this.waterfallMeta[i];
        p.life += flowDt;
        if (p.life >= p.maxLife || p.y < -0.05) {
          this.waterfallReset(i, false);
        } else {
          p.vy -= 2.35 * flowDt;
          p.x += p.vx * flowDt;
          p.y += p.vy * flowDt;
          p.z += p.vz * flowDt;
          arr[i * 3] = p.x;
          arr[i * 3 + 1] = p.y;
          arr[i * 3 + 2] = p.z;
        }
      }
      this.waterfallPoints.geometry.attributes.position.needsUpdate = true;
    }

    if (this.bubblePoints.visible) {
      const arr = this.bubblePoints.geometry.attributes.position.array;
      for (let i = 0; i < this.bubbleMeta.length; i++) {
        const b = this.bubbleMeta[i];
        b.frac = (b.frac + b.speed * dt) % 1.0;
        const y = b.disc.bottomY + b.frac * (-0.02 - b.disc.bottomY);
        const spread = (0.04 + b.frac * 0.22) * (0.5 + b.wobbleR * 3.0);
        const a = b.ang + elapsed * 1.9 + b.frac * 5.0;
        arr[i * 3] = b.disc.x + Math.cos(a) * spread;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = b.disc.z + Math.sin(a) * spread;
      }
      this.bubblePoints.geometry.attributes.position.needsUpdate = true;
    }

    if (this.flowPoints.visible) {
      const arr = this.flowPoints.geometry.attributes.position.array;
      const tmp = new THREE.Vector3();
      for (let i = 0; i < this.flowMeta.length; i++) {
        const m = this.flowMeta[i];
        m.t = (m.t + m.speed * flowDt) % 1.0;
        this.flowCurves[m.pathIdx].getPointAt(m.t, tmp);
        arr[i * 3] = tmp.x + m.jitterX;
        arr[i * 3 + 1] = tmp.y + Math.sin(elapsed * 4.0 + i) * 0.015;
        arr[i * 3 + 2] = tmp.z + m.jitterZ;
      }
      this.flowPoints.geometry.attributes.position.needsUpdate = true;
    }

    const curOp = this.fireflyPoints.material.opacity;
    const targetOp = this.fireflyTargetOpacity * (0.72 + 0.28 * Math.sin(elapsed * 2.2));
    this.fireflyPoints.material.opacity += (targetOp - curOp) * Math.min(1.0, dt * 3.0);
    this.fireflyPoints.visible = this.fireflyPoints.material.opacity > 0.01;
    if (this.fireflyPoints.visible) {
      const arr = this.fireflyPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.fireflyMeta.length; i++) {
        const f = this.fireflyMeta[i];
        arr[i * 3] = f.baseX + Math.sin(elapsed * f.speed + f.phase) * f.amp;
        arr[i * 3 + 1] = f.baseY + Math.sin(elapsed * f.speed * 1.4 + f.phase * 2.0) * 0.22;
        arr[i * 3 + 2] = f.baseZ + Math.cos(elapsed * f.speed * 0.9 + f.phase) * f.amp;
      }
      this.fireflyPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}

/**
 * 7. 全局实时天气系统（江南细雨 3D 雨丝 + 水面随机雨点涟漪 + 飘渺水雾层）
 */
export class WeatherEffectsSystem {
  constructor(scene, waterTriggerRippleFn) {
    this.scene = scene;
    this.triggerRipple = waterTriggerRippleFn;
    this.rainLevel = 0.0;
    this.mistLevel = 0.0;
    this.rainRippleAccum = 0.0;
    this.isPondActive = true;

    this._initRain();
    this._initMist();
  }

  _initRain() {
    const count = 820;
    const positions = new Float32Array(count * 6); // 2 vertices per rain streak
    this.rainDrops = [];
    for (let i = 0; i < count; i++) {
      const d = {
        x: -2.0 + Math.random() * 16.0,
        y: Math.random() * 11.0,
        z: -11.5 + Math.random() * 13.5,
        speed: 10.5 + Math.random() * 4.5,
        len: 0.38 + Math.random() * 0.24,
      };
      this.rainDrops.push(d);
      positions[i * 6] = d.x;
      positions[i * 6 + 1] = d.y;
      positions[i * 6 + 2] = d.z;
      positions[i * 6 + 3] = d.x + 0.05;
      positions[i * 6 + 4] = d.y + d.len;
      positions[i * 6 + 5] = d.z + 0.02;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xd9eef7,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(geo, this.rainMat);
    this.rainLines.visible = false;
    this.rainLines.renderOrder = 8;
    this.scene.add(this.rainLines);
  }

  _initMist() {
    const mistTex = createSoftGlowSpriteTexture("rgba(235,245,244,0.34)", "rgba(218,236,236,0.14)");
    const count = 64;
    const positions = new Float32Array(count * 3);
    this.mistMeta = [];
    for (let i = 0; i < count; i++) {
      const m = {
        baseX: 0.4 + Math.random() * 10.8,
        baseY: 0.18 + Math.random() * 1.15,
        baseZ: -8.2 + Math.random() * 7.6,
        phase: Math.random() * Math.PI * 2,
        speed: 0.18 + Math.random() * 0.22,
        drift: 0.65 + Math.random() * 0.9,
      };
      this.mistMeta.push(m);
      positions[i * 3] = m.baseX;
      positions[i * 3 + 1] = m.baseY;
      positions[i * 3 + 2] = m.baseZ;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.mistMat = new THREE.PointsMaterial({
      map: mistTex,
      color: 0xe6f2f0,
      size: 2.65,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.mistPoints = new THREE.Points(geo, this.mistMat);
    this.mistPoints.visible = false;
    this.mistPoints.renderOrder = 7;
    this.scene.add(this.mistPoints);
  }

  setWeather(rain, mist, isPondActive = true) {
    this.rainLevel = rain;
    this.mistLevel = mist;
    this.isPondActive = isPondActive;
  }

  update(dt, elapsed) {
    // 1. 江南细雨雨丝与水面随机雨点涟漪
    const targetRainOp = this.rainLevel * 0.48;
    this.rainMat.opacity += (targetRainOp - this.rainMat.opacity) * Math.min(1.0, dt * 3.5);
    this.rainLines.visible = this.rainMat.opacity > 0.01;
    if (this.rainLines.visible) {
      const arr = this.rainLines.geometry.attributes.position.array;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i];
        d.y -= d.speed * dt;
        d.x -= 0.75 * dt;
        if (d.y < -0.15) {
          d.y = 9.5 + Math.random() * 2.5;
          d.x = -1.5 + Math.random() * 15.5;
          d.z = -11.0 + Math.random() * 13.0;
        }
        arr[i * 6] = d.x;
        arr[i * 6 + 1] = d.y;
        arr[i * 6 + 2] = d.z;
        arr[i * 6 + 3] = d.x + 0.055;
        arr[i * 6 + 4] = d.y + d.len;
        arr[i * 6 + 5] = d.z + 0.02;
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;

      // 在生态鱼塘开阔水面上随机产生细密雨点扩散涟漪
      if (this.isPondActive && this.triggerRipple) {
        this.rainRippleAccum += dt * 4.5 * this.rainLevel;
        if (this.rainRippleAccum >= 1.0) {
          this.rainRippleAccum = 0.0;
          const bx = 0.8 + Math.random() * 7.6;
          const by = 0.6 + Math.random() * 4.4;
          if (isSwimmableBlender(bx, by, 0.35)) {
            this.triggerRipple(bx, -by, 0.42);
          }
        }
      }
    }

    // 2. 晨雾飘渺水面轻雾
    const targetMistOp = this.mistLevel * 0.56;
    this.mistMat.opacity += (targetMistOp - this.mistMat.opacity) * Math.min(1.0, dt * 2.5);
    this.mistPoints.visible = this.mistMat.opacity > 0.01;
    if (this.mistPoints.visible) {
      const arr = this.mistPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.mistMeta.length; i++) {
        const m = this.mistMeta[i];
        arr[i * 3] = m.baseX + Math.sin(elapsed * m.speed + m.phase) * m.drift;
        arr[i * 3 + 1] = m.baseY + Math.sin(elapsed * m.speed * 0.7 + m.phase) * 0.14;
        arr[i * 3 + 2] = m.baseZ + Math.cos(elapsed * m.speed * 0.6 + m.phase) * m.drift * 0.7;
      }
      this.mistPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
