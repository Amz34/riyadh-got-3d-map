import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const THEMES = {
  got: {
    bg: 0x1b150f,
    fog: 0x1b150f,
    ground: 0xc5ae82,
    road: 0x6e5432,
    brass: 0xc99a45,
    lowColor: new THREE.Color(0x9e8159),
    midColor: new THREE.Color(0xb88f4c),
    highColor: new THREE.Color(0xdcb052),
    heroColor: 0xe6be63,
    sun: 0xffe4b5,
    ambient: 0x8c7355,
  },
  obsidian: {
    bg: 0x060910,
    fog: 0x060910,
    ground: 0x0b101b,
    road: 0x2a3f66,
    brass: 0xebb840,
    lowColor: new THREE.Color(0x1a263d),
    midColor: new THREE.Color(0x2b4470),
    highColor: new THREE.Color(0xebb840),
    heroColor: 0xffcf56,
    sun: 0xfff0cc,
    ambient: 0x3b4d71,
  },
};

const container = document.getElementById("canvas-root");
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 14000);
camera.position.set(760, 440, 760);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 110;
controls.maxDistance = 2800;

const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffe4b5, 2.0);
sunLight.position.set(550, 950, 420);
scene.add(sunLight);

const rimLight = new THREE.DirectionalLight(0x7aa2f7, 0.55);
rimLight.position.set(-600, 400, -500);
scene.add(rimLight);

// Ground parchment base
const groundGeo = new THREE.CylinderGeometry(1480, 1520, 14, 72);
const groundMat = new THREE.MeshStandardMaterial({ color: 0xc5ae82, roughness: 0.9, metalness: 0.06 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.position.y = -7.5;
scene.add(ground);

// Astrolabe brass compass rings & clockwork gears
const astrolabeGroup = new THREE.Group();
const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99a45, metalness: 0.82, roughness: 0.25 });
const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1490, 8, 12, 96), brassMat);
outerRing.rotation.x = Math.PI / 2;
outerRing.position.y = 2;
astrolabeGroup.add(outerRing);

const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1180, 4, 10, 96), brassMat);
innerRing.rotation.x = Math.PI / 2;
innerRing.position.y = 1.5;
astrolabeGroup.add(innerRing);

const gearMeshes = [];
function makeGear(radius, teeth, x, z) {
  const shape = new THREE.Shape();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? radius : radius * 0.88;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, brassMat);
  mesh.position.set(x, 0.4, z);
  astrolabeGroup.add(mesh);
  gearMeshes.push(mesh);
}
makeGear(110, 18, 0, 0);
makeGear(72, 12, 165, -90);
makeGear(64, 12, -160, 110);
scene.add(astrolabeGroup);

const districtGroup = new THREE.Group();
scene.add(districtGroup);

const shaderUniforms = { uProgress: { value: 0.0 } };
let mergedBuildingsMesh = null;
let roadLines = null;
let heroGroup = new THREE.Group();
districtGroup.add(heroGroup);

let currentTheme = "got";
let currentZone = "kafd";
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
  const heroMat = new THREE.MeshStandardMaterial({
    color: t.heroColor,
    metalness: 0.78,
    roughness: 0.22,
    emissive: currentTheme === "obsidian" ? 0x3b2a08 : 0x1a1204,
  });

  if (zoneKey === "kafd") {
    // PIF Tower faceted crystalline spire
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(16, 36, 385, 6), heroMat);
    spire.position.set(0, 192.5, 0);
    heroGroup.add(spire);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(16, 48, 6), heroMat);
    crown.position.set(0, 409, 0);
    heroGroup.add(crown);
  } else if (zoneKey === "olaya") {
    // Kingdom Centre iconic parabolic skybridge tower
    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(22, 302, 42), heroMat);
    leftLeg.position.set(-28, 151, 0);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(22, 302, 42), heroMat);
    rightLeg.position.set(28, 151, 0);
    const base = new THREE.Mesh(new THREE.BoxGeometry(78, 175, 42), heroMat);
    base.position.set(0, 87.5, 0);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(74, 14, 24), heroMat);
    bridge.position.set(0, 294, 0);
    heroGroup.add(leftLeg, rightLeg, base, bridge);

    // Al Faisaliah pyramid + golden sphere
    const pyr = new THREE.Mesh(new THREE.ConeGeometry(42, 267, 4), heroMat);
    pyr.position.set(220, 133.5, 240);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 16), brassMat);
    sphere.position.set(220, 212, 240);
    heroGroup.add(pyr, sphere);
  } else if (zoneKey === "diriyah") {
    // At-Turaif Najdi mud-brick citadel bastions
    for (const [bx, bz, bh] of [[-70, -40, 26], [70, -40, 26], [-70, 50, 24], [70, 50, 24]]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, bh, 8), heroMat);
      tower.position.set(bx, bh / 2, bz);
      heroGroup.add(tower);
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(140, 16, 90), heroMat);
    wall.position.set(0, 8, 5);
    heroGroup.add(wall);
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
    const col = b.h >= 80 ? t.highColor : b.h >= 28 ? t.midColor : t.lowColor;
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
    metalness: 0.35,
    roughness: 0.52,
  });

  // Custom GLSL vertex shader: 1 draw call for all 2,663+ buildings!
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uProgress = shaderUniforms.uProgress;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aStart;\nuniform float uProgress;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float localT = clamp((uProgress - aStart) / 0.28, 0.0, 1.0);
         float eased = 1.0 - pow(1.0 - localT, 3.0);
         transformed.y *= max(0.002, eased);`
      );
  };

  mergedBuildingsMesh = new THREE.Mesh(merged, mat);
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
      positions.push(pts[i][0], 0.6, pts[i][1], pts[i + 1][0], 0.6, pts[i + 1][1]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color: THEMES[currentTheme].road, transparent: true, opacity: 0.72 });
  roadLines = new THREE.LineSegments(geo, mat);
  districtGroup.add(roadLines);
}

function applyTheme(themeKey) {
  currentTheme = themeKey;
  document.documentElement.setAttribute("data-theme", themeKey);
  const t = THEMES[themeKey];
  scene.background = new THREE.Color(t.bg);
  scene.fog = new THREE.FogExp2(t.fog, 0.00034);
  groundMat.color.setHex(t.ground);
  brassMat.color.setHex(t.brass);
  ambientLight.color.setHex(t.ambient);
  sunLight.color.setHex(t.sun);
  if (roadLines) roadLines.material.color.setHex(t.road);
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
  document.getElementById("hud-coords").textContent = `${data.metadata.center[0].toFixed(3)}°N, ${data.metadata.center[1].toFixed(3)}°E · 1 Draw Call`;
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

const modal = document.getElementById("video-modal");
const video = document.getElementById("flyover-video");
document.getElementById("btn-video").addEventListener("click", () => {
  modal.classList.remove("hidden");
  video.muted = false;
  video.play().catch(() => {});
});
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

  // Rotate clockwork gears
  gearMeshes.forEach((g, idx) => {
    g.rotation.y += dt * (idx % 2 === 0 ? 0.35 : -0.5);
  });

  if (autoOrbit) {
    // 3-act GoT spline sweep
    const angle = elapsed * 0.14;
    const r = 820 - 160 * Math.sin(elapsed * 0.22);
    const y = 390 + 95 * Math.cos(elapsed * 0.18);
    camera.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    camera.lookAt(0, 65, 0);
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
}

applyTheme("got");
loadZone("kafd");
animate();
