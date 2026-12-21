import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const THEMES = {
  satellite: {
    skyTop: 0x1d4ed8,
    skyHorizon: 0xfde68a,
    fog: 0xd6c7a9,
    fogDensity: 0.00022,
    useSat: true,
    ground: 0xffffff,
    road: 0xfbbf24,
    lowColor: new THREE.Color(0xd9cbb8),   // Riyadh warm limestone
    midColor: new THREE.Color(0xc5d0dc),   // Architectural concrete/glass
    highColor: new THREE.Color(0x93c5fd),  // Reflective sky-glass towers
    heroColor: 0xe2e8f0,
    heroAccent: 0xf59e0b,
    sun: 0xfff3d6,
    sunIntensity: 2.6,
    ambient: 0xcbd5e1,
    ambientIntensity: 1.15,
  },
  solar: {
    skyTop: 0x0f172a,
    skyHorizon: 0x334155,
    fog: 0x1e293b,
    fogDensity: 0.00024,
    useSat: true,
    ground: 0xffffff,
    road: 0x38bdf8,
    lowColor: new THREE.Color(0x3b82f6),
    midColor: new THREE.Color(0xf59e0b),
    highColor: new THREE.Color(0xef4444),
    heroColor: 0xfef08a,
    heroAccent: 0xef4444,
    sun: 0xffffff,
    sunIntensity: 2.2,
    ambient: 0x94a3b8,
    ambientIntensity: 1.0,
  },
  got: {
    skyTop: 0x1c1510,
    skyHorizon: 0x4a3822,
    fog: 0x241b12,
    fogDensity: 0.00034,
    useSat: false,
    ground: 0xc5ae82,
    road: 0x6e5432,
    lowColor: new THREE.Color(0xa68960),
    midColor: new THREE.Color(0xc29855),
    highColor: new THREE.Color(0xe0b55c),
    heroColor: 0xe6be63,
    heroAccent: 0xc99a45,
    sun: 0xffe4b5,
    sunIntensity: 2.1,
    ambient: 0x8c7355,
    ambientIntensity: 0.95,
  },
  obsidian: {
    skyTop: 0x04070e,
    skyHorizon: 0x111c33,
    fog: 0x070c17,
    fogDensity: 0.00034,
    useSat: false,
    ground: 0x0b101b,
    road: 0x3b82f6,
    lowColor: new THREE.Color(0x1e293b),
    midColor: new THREE.Color(0x334155),
    highColor: new THREE.Color(0xfbbf24),
    heroColor: 0xfcd34d,
    heroAccent: 0x38bdf8,
    sun: 0xfff0cc,
    sunIntensity: 1.9,
    ambient: 0x475569,
    ambientIntensity: 0.9,
  },
};

const container = document.getElementById("canvas-root");
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 1, 14000);
camera.position.set(620, 340, 620);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 110;
controls.maxDistance = 2400;

// Procedural golden-hour sky dome
const skyUniforms = {
  uTop: { value: new THREE.Color(THEMES.satellite.skyTop) },
  uHorizon: { value: new THREE.Color(THEMES.satellite.skyHorizon) },
};
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(7500, 32, 20),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; varying vec3 vPos;
      void main() {
        float h = clamp(normalize(vPos).y * 1.4, 0.0, 1.0);
        gl_FragColor = vec4(mix(uHorizon, uTop, pow(h, 0.65)), 1.0);
      }`,
  })
);
scene.add(skyDome);

const hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x334155, 1.1);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff3d6, 2.5);
sunLight.position.set(680, 920, 480);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 100;
sunLight.shadow.camera.far = 3200;
sunLight.shadow.camera.left = -1200;
sunLight.shadow.camera.right = 1200;
sunLight.shadow.camera.top = 1200;
sunLight.shadow.camera.bottom = -1200;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// Ground plane (exact 2000m x 2000m matching our 2km^2 Esri HD satellite crop!)
const texLoader = new THREE.TextureLoader();
const satTextures = {};
const groundGeo = new THREE.PlaneGeometry(2050, 2050);
const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.04 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.4;
ground.receiveShadow = true;
scene.add(ground);

const districtGroup = new THREE.Group();
scene.add(districtGroup);

const shaderUniforms = { uProgress: { value: 0.0 }, uSatMode: { value: 1.0 }, uNight: { value: 0.0 }, uSolarMode: { value: 0.0 }, uMinHeight: { value: 0.0 } };
let mergedBuildingsMesh = null;
let roadLines = null;
const heroGroup = new THREE.Group();
districtGroup.add(heroGroup);

let currentTheme = "satellite";
let currentZone = "olaya";
let animProgress = 0;
let isPlaying = true;
let autoOrbit = true;
const RISE_DURATION_SEC = 15.0;
const districtCache = new Map();
const roadsCache = new Map();

function buildHeroLandmarks(zoneKey) {
  while (heroGroup.children.length) {
    const c = heroGroup.children.pop();
    c.geometry?.dispose();
    c.material?.dispose();
  }
  const t = THEMES[currentTheme];
  const glassMat = new THREE.MeshStandardMaterial({
    color: t.heroColor,
    metalness: currentTheme === "satellite" ? 0.85 : 0.72,
    roughness: currentTheme === "satellite" ? 0.14 : 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: t.heroAccent,
    metalness: 0.88,
    roughness: 0.18,
  });

  if (zoneKey === "kafd") {
    const baseCore = new THREE.Mesh(new THREE.CylinderGeometry(24, 38, 190, 6), glassMat);
    baseCore.position.set(0, 95, 0);
    baseCore.castShadow = true;
    const upperCore = new THREE.Mesh(new THREE.CylinderGeometry(14, 24, 165, 6), glassMat);
    upperCore.position.set(0, 272.5, 0);
    upperCore.castShadow = true;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(14, 42, 6), accentMat);
    crown.position.set(0, 376, 0);
    heroGroup.add(baseCore, upperCore, crown);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(2.8, 340, 7), accentMat);
      fin.position.set(Math.cos(a) * 26, 170, Math.sin(a) * 26);
      fin.rotation.y = -a;
      heroGroup.add(fin);
    }
  } else if (zoneKey === "olaya") {
    const kcShape = new THREE.Shape();
    kcShape.moveTo(-42, 0);
    kcShape.lineTo(42, 0);
    kcShape.quadraticCurveTo(38, 180, 32, 302);
    kcShape.lineTo(18, 302);
    kcShape.quadraticCurveTo(16, 190, 0, 178);
    kcShape.quadraticCurveTo(-16, 190, -18, 302);
    kcShape.lineTo(-32, 302);
    kcShape.quadraticCurveTo(-38, 180, -42, 0);
    const kcGeo = new THREE.ExtrudeGeometry(kcShape, { depth: 34, bevelEnabled: true, bevelThickness: 2, bevelSize: 2, bevelSegments: 2 });
    kcGeo.translate(0, 0, -17);
    const kcMesh = new THREE.Mesh(kcGeo, glassMat);
    kcMesh.castShadow = true;
    const skybridge = new THREE.Mesh(new THREE.BoxGeometry(56, 9, 14), accentMat);
    skybridge.position.set(0, 294, 0);
    heroGroup.add(kcMesh, skybridge);

    const pyr = new THREE.Mesh(new THREE.ConeGeometry(40, 240, 4), glassMat);
    pyr.position.set(220, 120, 240);
    pyr.castShadow = true;
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(13, 20, 20), accentMat);
    sphere.position.set(220, 204, 240);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 2.5, 42, 8), accentMat);
    spire.position.set(220, 256, 240);
    heroGroup.add(pyr, sphere, spire);
  } else if (zoneKey === "diriyah") {
    const mudMat = new THREE.MeshStandardMaterial({ color: 0xc29b6c, roughness: 0.88, metalness: 0.05 });
    for (const [bx, bz, bh] of [[-78, -46, 28], [78, -46, 28], [-78, 54, 26], [78, 54, 26]]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(12, 17, bh, 10), mudMat);
      tower.position.set(bx, bh / 2, bz);
      tower.castShadow = true;
      heroGroup.add(tower);
    }
    const lowerTerrace = new THREE.Mesh(new THREE.BoxGeometry(156, 12, 100), mudMat);
    lowerTerrace.position.set(0, 6, 4);
    const upperPalace = new THREE.Mesh(new THREE.BoxGeometry(96, 20, 62), mudMat);
    upperPalace.position.set(0, 18, 4);
    heroGroup.add(lowerTerrace, upperPalace);
  }
}

function buildMergedBuildings(data) {
  if (mergedBuildingsMesh) {
    mergedBuildingsMesh.geometry.dispose();
    mergedBuildingsMesh.material.dispose();
    districtGroup.remove(mergedBuildingsMesh);
    mergedBuildingsMesh = null;
  }

  const t = THEMES[currentTheme];
  const geos = [];

  for (const b of data.buildings) {
    if (!b.p || b.p.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(b.p[0][0], -b.p[0][1]);
    for (let i = 1; i < b.p.length; i++) shape.lineTo(b.p[i][0], -b.p[i][1]);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);

    const vCount = geo.attributes.position.count;
    const starts = new Float32Array(vCount).fill(b.s);
    const colors = new Float32Array(vCount * 3);
    const col = b.h >= 65 ? t.highColor : b.h >= 24 ? t.midColor : t.lowColor;
    for (let i = 0; i < vCount; i++) {
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute("aStart", new THREE.BufferAttribute(starts, 1));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geos.push(geo);
  }

  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: currentTheme === "satellite" ? 0.48 : 0.35,
    roughness: currentTheme === "satellite" ? 0.34 : 0.52,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uProgress = shaderUniforms.uProgress;
    shader.uniforms.uSatMode = shaderUniforms.uSatMode;
    shader.uniforms.uNight = shaderUniforms.uNight;
    shader.uniforms.uSolarMode = shaderUniforms.uSolarMode;
    shader.uniforms.uMinHeight = shaderUniforms.uMinHeight;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aStart;\nuniform float uProgress;\nvarying float vElev;\nvarying vec3 vWorldPos;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float localT = clamp((uProgress - aStart) / 0.28, 0.0, 1.0);
         float eased = 1.0 - pow(1.0 - localT, 3.0);
         transformed.y *= max(0.002, eased);
         vElev = transformed.y;
         vWorldPos = transformed;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uSatMode;\nuniform float uNight;\nuniform float uSolarMode;\nuniform float uMinHeight;\nvarying float vElev;\nvarying vec3 vWorldPos;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         float floorBand = smoothstep(0.18, 0.28, fract(vElev / 3.8));
         float mullion = smoothstep(0.12, 0.22, fract((vWorldPos.x + vWorldPos.z) / 5.5));
         float windowMask = floorBand * mullion;
         float ao = mix(0.72, 1.08, clamp(vElev / 55.0, 0.0, 1.0));
         diffuseColor.rgb *= mix(0.76, 1.08, windowMask) * ao;
         float litCell = step(0.42, fract(sin(floor(vElev / 3.8) * 12.9898 + floor(vWorldPos.x * 0.2) * 78.233) * 43758.5453));
         vec3 nightGlow = vec3(1.0, 0.82, 0.42) * windowMask * litCell * uNight * 1.15;
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35 + nightGlow, uNight * 0.85);
         if (uSolarMode > 0.5) {
           float kwh = clamp(vElev / 120.0, 0.0, 1.0);
           vec3 cLow = vec3(0.18, 0.32, 0.88);
           vec3 cMid = vec3(0.96, 0.65, 0.08);
           vec3 cHigh = vec3(0.98, 0.22, 0.18);
           diffuseColor.rgb = kwh < 0.5 ? mix(cLow, cMid, kwh * 2.0) : mix(cMid, cHigh, (kwh - 0.5) * 2.0);
         }
         if (uMinHeight > 0.5 && vElev < uMinHeight) {
           diffuseColor.rgb *= 0.22;
         }`
      );
  };

  mergedBuildingsMesh = new THREE.Mesh(merged, mat);
  mergedBuildingsMesh.castShadow = true;
  mergedBuildingsMesh.receiveShadow = true;
  districtGroup.add(mergedBuildingsMesh);
}

function buildRoads(roadData) {
  if (roadLines) {
    roadLines.geometry.dispose();
    roadLines.material.dispose();
    districtGroup.remove(roadLines);
    roadLines = null;
  }
  if (!roadData || !roadData.roads) return;
  const positions = [];
  for (const r of roadData.roads) {
    const pts = r.p;
    for (let i = 0; i < pts.length - 1; i++) {
      positions.push(pts[i][0], 0.5, pts[i][1], pts[i + 1][0], 0.5, pts[i + 1][1]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: THEMES[currentTheme].road,
    transparent: true,
    opacity: currentTheme === "satellite" ? 0.35 : 0.72,
  });
  roadLines = new THREE.LineSegments(geo, mat);
  districtGroup.add(roadLines);
}

function updateGroundTexture(zoneKey) {
  const t = THEMES[currentTheme];
  if (t.useSat) {
    if (!satTextures[zoneKey]) {
      const tex = texLoader.load(`./assets/sat_${zoneKey}.jpg`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      satTextures[zoneKey] = tex;
    }
    groundMat.map = satTextures[zoneKey];
    groundMat.color.setHex(0xffffff);
  } else {
    groundMat.map = null;
    groundMat.color.setHex(t.ground);
  }
  groundMat.needsUpdate = true;
}

function applyTheme(themeKey) {
  currentTheme = themeKey;
  document.documentElement.setAttribute("data-theme", themeKey);
  const t = THEMES[themeKey];
  skyUniforms.uTop.value.setHex(t.skyTop);
  skyUniforms.uHorizon.value.setHex(t.skyHorizon);
  scene.fog = new THREE.FogExp2(t.fog, t.fogDensity);
  sunLight.color.setHex(t.sun);
  sunLight.intensity = t.sunIntensity;
  hemiLight.intensity = t.ambientIntensity;
  shaderUniforms.uSatMode.value = t.useSat ? 1.0 : 0.0;
  shaderUniforms.uSolarMode.value = themeKey === "solar" ? 1.0 : 0.0;
  updateGroundTexture(currentZone);
  if (roadLines) {
    roadLines.material.color.setHex(t.road);
    roadLines.material.opacity = t.useSat ? 0.35 : 0.72;
  }
  if (districtCache.has(currentZone)) {
    buildMergedBuildings(districtCache.get(currentZone));
    buildHeroLandmarks(currentZone);
  }
}

function formatVol(v) {
  if (v >= 1e9) return (v / 1e9).toFixed(2) + "B m³";
  if (v >= 1e6) return (v / 1e6).toFixed(1) + "M m³";
  return Math.round(v).toLocaleString() + " m³";
}

async function loadZone(zoneKey) {
  currentZone = zoneKey;
  document.getElementById("cinema-img").src = `./assets/cinema_${zoneKey}.png`;
  updateGroundTexture(zoneKey);

  let data = districtCache.get(zoneKey);
  if (!data) {
    const res = await fetch(`./assets/riyadh_${zoneKey}.json`);
    data = await res.json();
    districtCache.set(zoneKey, data);
  }
  let roadData = roadsCache.get(zoneKey);
  if (!roadData) {
    try {
      const rRes = await fetch(`./assets/riyadh_${zoneKey}_roads.json`);
      if (rRes.ok) {
        roadData = await rRes.json();
        roadsCache.set(zoneKey, roadData);
      }
    } catch (_) {}
  }

  document.getElementById("hud-zone-name").textContent = data.metadata.name;
  document.getElementById("hud-coords").textContent = `${data.metadata.center[0].toFixed(3)}°N, ${data.metadata.center[1].toFixed(3)}°E · Esri HD`;
  document.getElementById("m-count").textContent = data.stats.packed_count.toLocaleString();
  document.getElementById("m-maxh").textContent = `${data.stats.max_height_m} m`;
  document.getElementById("m-avgh").textContent = `${data.stats.avg_height_m} m`;
  document.getElementById("m-vol").textContent = formatVol(data.stats.total_volume_m3);

  buildMergedBuildings(data);
  buildRoads(roadData);
  buildHeroLandmarks(zoneKey);

  animProgress = 0;
  isPlaying = true;
}

function updateRise(progress) {
  shaderUniforms.uProgress.value = progress;
  heroGroup.scale.y = Math.max(0.002, 1 - Math.pow(1 - Math.min(1, progress * 1.35), 3));
  document.getElementById("timeline-slider").value = Math.round(progress * 1000);
  document.getElementById("timeline-pct").textContent = `${Math.round(progress * 100)}%`;
}

// UI bindings
document.querySelectorAll("#zone-selector button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#zone-selector button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    loadZone(btn.dataset.zone);
  });
});

document.querySelectorAll("#theme-selector button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#theme-selector button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    applyTheme(btn.dataset.themeBtn);
  });
});

document.getElementById("timeline-slider").addEventListener("input", (e) => {
  isPlaying = false;
  animProgress = Number(e.target.value) / 1000;
  updateRise(animProgress);
});

document.getElementById("btn-play").addEventListener("click", () => {
  animProgress = 0;
  isPlaying = true;
});

document.getElementById("btn-orbit").addEventListener("click", (e) => {
  autoOrbit = !autoOrbit;
  e.target.classList.toggle("active", autoOrbit);
});

// Sun-Path Time-of-Day controller (06:00 -> 22:00 AST)
function updateSunPath(hourFloat) {
  const hh = Math.floor(hourFloat);
  const mm = Math.round((hourFloat - hh) * 60);
  const label = hourFloat >= 18.5 ? "Riyadh Night" : hourFloat >= 16.0 ? "Golden Hour" : hourFloat <= 8.0 ? "Dawn" : "Desert Day";
  document.getElementById("sun-time-label").textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${label}`;

  const elev = Math.sin(Math.max(0.02, (hourFloat - 6.0) / 12.5) * Math.PI);
  const az = ((hourFloat - 6.0) / 12.0) * Math.PI;
  sunLight.position.set(Math.cos(az) * 950, Math.max(80, elev * 1050), Math.sin(az) * 650);

  const nightFactor = Math.max(0, Math.min(1, (hourFloat - 17.5) / 2.0));
  shaderUniforms.uNight.value = nightFactor;

  if (currentTheme === "satellite") {
    const dayTop = new THREE.Color(0x1d4ed8);
    const nightTop = new THREE.Color(0x040712);
    const dayHor = new THREE.Color(hourFloat >= 16.0 ? 0xf59e0b : 0xfde68a);
    const nightHor = new THREE.Color(0x0f172a);
    skyUniforms.uTop.value.copy(dayTop).lerp(nightTop, nightFactor);
    skyUniforms.uHorizon.value.copy(dayHor).lerp(nightHor, nightFactor);
    sunLight.intensity = 2.6 * (1 - nightFactor * 0.72);
    hemiLight.intensity = 1.15 * (1 - nightFactor * 0.65);
  }
}

document.getElementById("sun-slider").addEventListener("input", (e) => {
  updateSunPath(Number(e.target.value) / 10);
});

// Landmark Fly-To Presets
const LANDMARKS = {
  kc: { zone: "olaya", cam: [220, 210, 260], target: [0, 140, 0], label: "Kingdom Centre (302m · Inverted Parabolic Arch)" },
  faisaliah: { zone: "olaya", cam: [430, 190, 420], target: [220, 130, 240], label: "Al Faisaliah Tower (267m · Pyramid & Golden Globe)" },
  pif: { zone: "kafd", cam: [260, 260, 280], target: [0, 180, 0], label: "PIF Tower KAFD (385m · Faceted Crystalline Spire)" },
  turaif: { zone: "diriyah", cam: [210, 120, 210], target: [0, 18, 0], label: "At-Turaif Citadel (UNESCO Najdi Mud-Brick Heritage)" },
};

document.querySelectorAll("#landmark-row button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const lm = LANDMARKS[btn.dataset.fly];
    if (!lm) return;
    autoOrbit = false;
    document.getElementById("btn-orbit").classList.remove("active");
    if (currentZone !== lm.zone) {
      document.querySelectorAll("#zone-selector button").forEach((b) => b.classList.toggle("active", b.dataset.zone === lm.zone));
      await loadZone(lm.zone);
    }
    camera.position.set(...lm.cam);
    controls.target.set(...lm.target);
    controls.update();
    document.getElementById("inspector-readout").textContent = lm.label;
  });
});

// Raycast Building Inspector on Click
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
renderer.domElement.addEventListener("click", (ev) => {
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(ground);
  if (!hits.length || !districtCache.has(currentZone)) return;
  const pt = hits[0].point;
  const buildings = districtCache.get(currentZone).buildings;
  let best = null;
  let bestD = 90;
  for (const b of buildings) {
    if (!b.p || !b.p.length) continue;
    const dx = b.p[0][0] - pt.x;
    const dz = b.p[0][1] - pt.z;
    const d = Math.hypot(dx, dz);
    if (d < bestD) { bestD = d; best = b; }
  }
  const el = document.getElementById("inspector-readout");
  if (best) {
    el.textContent = `OSM #${best.id} · ${best.n || best.t} · Height: ${best.h}m · Dist: ${best.d}m`;
  }
});

const modal = document.getElementById("video-modal");
const video = document.getElementById("flyover-video");
const openVideo = () => {
  modal.classList.remove("hidden");
  video.play().catch(() => {});
};
document.getElementById("btn-video").addEventListener("click", openVideo);
document.getElementById("cinema-card").addEventListener("click", openVideo);
document.getElementById("btn-close-modal").addEventListener("click", () => {
  video.pause();
  modal.classList.add("hidden");
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const elapsed = clock.elapsedTime;

  if (isPlaying) {
    animProgress = Math.min(1, animProgress + dt / RISE_DURATION_SEC);
    updateRise(animProgress);
    if (animProgress >= 1) isPlaying = false;
  }

  if (autoOrbit) {
    const angle = elapsed * 0.13;
    const r = 740 - 140 * Math.sin(elapsed * 0.22);
    const y = 340 + 85 * Math.cos(elapsed * 0.18);
    camera.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    camera.lookAt(0, 65, 0);
  } else {
    controls.update();
  }

  if (showMetro) {
    for (const tr of metroTrains) {
      const u = (elapsed * tr.speed + tr.offset) % 1.0;
      const pos = tr.curve.getPointAt(u);
      const next = tr.curve.getPointAt((u + 0.01) % 1.0);
      tr.mesh.position.copy(pos);
      tr.mesh.lookAt(next);
    }
  }

  renderer.render(scene, camera);
}

// Riyadh Metro Animated 3D Mobility Pulse Layer
const metroGroup = new THREE.Group();
const metroTrains = [];
let showMetro = true;
const metroCurves = [
  { color: 0x06b6d4, pts: [[-920, 12, -180], [-250, 14, -40], [0, 16, 0], [320, 14, 90], [920, 12, 240]] },
  { color: 0xfacc15, pts: [[-220, 12, -920], [-60, 14, -220], [10, 18, 20], [120, 14, 340], [280, 12, 920]] },
];
for (const line of metroCurves) {
  const curve = new THREE.CatmullRomCurve3(line.pts.map((p) => new THREE.Vector3(...p)));
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 64, 2.6, 8, false),
    new THREE.MeshBasicMaterial({ color: line.color, transparent: true, opacity: 0.78 })
  );
  metroGroup.add(tube);
  for (let i = 0; i < 3; i++) {
    const train = new THREE.Mesh(
      new THREE.BoxGeometry(10, 5, 22),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    metroGroup.add(train);
    metroTrains.push({ mesh: train, curve, offset: i / 3, speed: 0.045 });
  }
}
scene.add(metroGroup);

document.getElementById("btn-metro").addEventListener("click", (e) => {
  showMetro = !showMetro;
  metroGroup.visible = showMetro;
  e.target.classList.toggle("active", showMetro);
});

// Spatial Height Filter + CSV Export
document.getElementById("filter-h-slider").addEventListener("input", (e) => {
  const minH = Number(e.target.value);
  shaderUniforms.uMinHeight.value = minH;
  document.getElementById("filter-h-label").textContent = minH === 0 ? "All (≥ 0m)" : `Towers ≥ ${minH}m`;
});

document.getElementById("btn-export-csv").addEventListener("click", () => {
  const data = districtCache.get(currentZone);
  if (!data) return;
  const minH = shaderUniforms.uMinHeight.value;
  const rows = ["osm_id,name,type,height_m,dist_m"];
  for (const b of data.buildings) {
    if (b.h >= minH) rows.push(`${b.id},"${(b.n || "").replace(/"/g, "")}",${b.t},${b.h},${b.d}`);
  }
  const blob = new Blob([rows.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `riyadh_${currentZone}_min${minH}m.csv`;
  a.click();
});

// Shareable Camera Permalink
document.getElementById("btn-share").addEventListener("click", () => {
  const sunVal = document.getElementById("sun-slider").value;
  const hash = `#zone=${currentZone}&theme=${currentTheme}&sun=${sunVal}`;
  history.replaceState(null, "", hash);
  navigator.clipboard?.writeText(window.location.href).catch(() => {});
  document.getElementById("inspector-readout").textContent = `Copied shareable link: ${hash}`;
});

// Restore from URL hash permalink if present
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
const initZone = hashParams.get("zone") || "olaya";
const initTheme = hashParams.get("theme") || "satellite";
const initSun = Number(hashParams.get("sun") || 165);
document.getElementById("sun-slider").value = initSun;

applyTheme(initTheme);
loadZone(initZone).then(() => updateSunPath(initSun / 10));
animate();
