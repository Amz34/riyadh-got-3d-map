import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const THEMES = {
  got: {
    bg: 0x1e1812,
    fog: 0x1e1812,
    ground: 0xc2ab80,
    grid: 0x8a7048,
    lowColor: 0xa4855c,
    midColor: 0xb88f4c,
    highColor: 0xd4a448,
    sun: 0xffe4b5,
    ambient: 0x8c7355,
  },
  obsidian: {
    bg: 0x070a10,
    fog: 0x070a10,
    ground: 0x0c111d,
    grid: 0x1e2b45,
    lowColor: 0x1a263d,
    midColor: 0x2b4168,
    highColor: 0xebb840,
    sun: 0xfff0cc,
    ambient: 0x3b4d71,
  },
};

const container = document.getElementById("canvas-root");
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 12000);
camera.position.set(680, 420, 680);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 120;
controls.maxDistance = 2600;

const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffe4b5, 1.8);
sunLight.position.set(500, 900, 400);
sunLight.castShadow = true;
scene.add(sunLight);

const groundGeo = new THREE.PlaneGeometry(3200, 3200);
const groundMat = new THREE.MeshStandardMaterial({ color: 0xc2ab80, roughness: 0.9, metalness: 0.05 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.5;
ground.receiveShadow = true;
scene.add(ground);

let gridHelper = new THREE.GridHelper(2400, 48, 0x8a7048, 0x8a7048);
gridHelper.position.y = 0.1;
gridHelper.material.opacity = 0.25;
gridHelper.material.transparent = true;
scene.add(gridHelper);

const buildingGroup = new THREE.Group();
scene.add(buildingGroup);

let currentTheme = "got";
let currentZone = "kafd";
let buildingMeshes = [];
let animProgress = 0;
let isPlaying = true;
let autoOrbit = true;
const RISE_DURATION_SEC = 15.0;
const districtCache = new Map();

function applyTheme(themeKey) {
  currentTheme = themeKey;
  document.documentElement.setAttribute("data-theme", themeKey);
  const t = THEMES[themeKey];
  scene.background = new THREE.Color(t.bg);
  scene.fog = new THREE.FogExp2(t.fog, 0.00038);
  groundMat.color.setHex(t.ground);
  ambientLight.color.setHex(t.ambient);
  sunLight.color.setHex(t.sun);

  scene.remove(gridHelper);
  gridHelper = new THREE.GridHelper(2400, 48, t.grid, t.grid);
  gridHelper.position.y = 0.1;
  gridHelper.material.opacity = 0.28;
  gridHelper.material.transparent = true;
  scene.add(gridHelper);

  for (const item of buildingMeshes) {
    const h = item.height;
    const c = h >= 80 ? t.highColor : h >= 28 ? t.midColor : t.lowColor;
    item.mesh.material.color.setHex(c);
    item.mesh.material.metalness = h >= 80 ? 0.65 : 0.2;
    item.mesh.material.roughness = h >= 80 ? 0.28 : 0.65;
  }
}

function clearBuildings() {
  for (const item of buildingMeshes) {
    item.mesh.geometry.dispose();
    item.mesh.material.dispose();
    buildingGroup.remove(item.mesh);
  }
  buildingMeshes = [];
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

  document.getElementById("hud-zone-name").textContent = data.metadata.name;
  document.getElementById("hud-coords").textContent = `${data.metadata.center[0].toFixed(3)}°N, ${data.metadata.center[1].toFixed(3)}°E`;
  document.getElementById("m-count").textContent = data.stats.packed_count.toLocaleString();
  document.getElementById("m-maxh").textContent = `${data.stats.max_height_m} m`;
  document.getElementById("m-avgh").textContent = `${data.stats.avg_height_m} m`;
  document.getElementById("m-vol").textContent = formatVol(data.stats.total_volume_m3);

  clearBuildings();
  const t = THEMES[currentTheme];

  for (const b of data.buildings) {
    if (!b.p || b.p.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(b.p[0][0], -b.p[0][1]);
    for (let i = 1; i < b.p.length; i++) {
      shape.lineTo(b.p[i][0], -b.p[i][1]);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);

    const colorHex = b.h >= 80 ? t.highColor : b.h >= 28 ? t.midColor : t.lowColor;
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      metalness: b.h >= 80 ? 0.65 : 0.2,
      roughness: b.h >= 80 ? 0.28 : 0.65,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.y = 0.001;
    buildingGroup.add(mesh);
    buildingMeshes.push({ mesh, start: b.s, height: b.h });
  }

  animProgress = 0;
  isPlaying = true;
}

function updateRise(progress) {
  const slider = document.getElementById("timeline-slider");
  slider.value = Math.round(progress * 1000);
  document.getElementById("timeline-pct").textContent = `${Math.round(progress * 100)}%`;

  for (const item of buildingMeshes) {
    const local = Math.max(0, Math.min(1, (progress - item.start) / 0.28));
    // Smooth cubic ease-out clockwork rise
    const eased = 1 - Math.pow(1 - local, 3);
    item.mesh.scale.y = Math.max(0.001, eased);
  }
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

  if (isPlaying) {
    animProgress = Math.min(1, animProgress + dt / RISE_DURATION_SEC);
    updateRise(animProgress);
    if (animProgress >= 1) isPlaying = false;
  }

  if (autoOrbit) {
    const angle = clock.elapsedTime * 0.12;
    const r = 820;
    camera.position.x = Math.cos(angle) * r;
    camera.position.z = Math.sin(angle) * r;
    camera.lookAt(0, 50, 0);
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
}

applyTheme("got");
loadZone("kafd");
animate();
