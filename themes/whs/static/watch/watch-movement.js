import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ============================================================================
// 1. HOROLOGICAL METADATA & INSPECTOR CATALOG
// ============================================================================
const PART_INFO = {
  barrel: {
    title: 'Mainspring Barrel',
    badge: 'Power Source',
    desc: 'Houses the coiled blued-steel mainspring. Its 72-tooth outer rim drives the center pinion at a 6:1 ratio (1 revolution every 6 hours).',
    teeth: '72T · 6.0:1',
    baseRpm: 1 / 360,
  },
  center: {
    title: 'Center Wheel & Pinion',
    badge: 'Going Train',
    desc: 'Driven by the barrel, the center wheel rotates once per hour and carries the minute hand on its extended arbor.',
    teeth: '64T / 12L · 8.0:1',
    baseRpm: 1 / 60,
  },
  third: {
    title: 'Third Wheel & Pinion',
    badge: 'Going Train',
    desc: 'Intermediate multiplier wheel bridging the center wheel and fourth wheel while stepping up rotational velocity.',
    teeth: '60T / 8L · 7.5:1',
    baseRpm: 8 / 60,
  },
  fourth: {
    title: 'Fourth Wheel (Seconds)',
    badge: 'Going Train',
    desc: 'Completes exactly 1 revolution per minute (60:1 from the center wheel) and drives the sweep seconds hand.',
    teeth: '60T / 8L · 10.0:1',
    baseRpm: 1.0,
  },
  escape: {
    title: 'Club-Tooth Escape Wheel',
    badge: 'Escapement',
    desc: '15 asymmetric club-shaped teeth advance intermittently—locking against the pallet stones and delivering impulses to the balance.',
    teeth: '15T / 6L · 10:1',
    baseRpm: 10.0,
  },
  pallet: {
    title: 'Swiss Lever Pallet Fork',
    badge: 'Escapement',
    desc: 'Pivoting anchor with synthetic ruby entry and exit stones. Locks the escape wheel and transfers impulse to the balance roller pin.',
    teeth: '±11° Swing',
    baseRpm: 0,
  },
  balance: {
    title: 'Free-Sprung Balance Wheel',
    badge: 'Regulating Organ',
    desc: 'Oscillates up to ±295° around dead center, regulated by the breathing spiral hairspring to keep isochronous time.',
    teeth: '8 Poising Screws',
    baseRpm: 0,
  },
  hairspring: {
    title: 'Archimedean Hairspring',
    badge: 'Regulating Organ',
    desc: 'Fine hairspring that breathes concentrically as the balance swings, providing the restoring torque for each vibration.',
    teeth: 'Spiral Spring',
    baseRpm: 0,
  },
  bridges: {
    title: 'Rhodium Bridges & Jewels',
    badge: 'Architecture',
    desc: 'Côtes de Genève finished bridges with chamfered bevels, blued steel screws, and synthetic ruby pivot bearings to minimize friction.',
    teeth: '17 Jewels',
    baseRpm: 0,
  },
  crown: {
    title: 'Winding Crown & Ratchet',
    badge: 'Keyless Works',
    desc: 'Transfers manual winding torque through the crown wheel and ratchet wheel to tighten the mainspring; a click prevents unwinding.',
    teeth: 'Ratchet + Click',
    baseRpm: 0,
  },
  mainplate: {
    title: 'Perlage Mainplate',
    badge: 'Foundation',
    desc: 'Circular-grained (perlage) brass-rhodium chassis supporting every arbor, bridge, and shock-protected jewel setting.',
    teeth: 'Calibre Base',
    baseRpm: 0,
  },
  hands: {
    title: 'Sapphire Ring & Hands',
    badge: 'Indication',
    desc: 'Blued-steel minute and sweep-seconds hands mounted directly onto the center and fourth wheel arbors.',
    teeth: '1 rev/hr · 1 rev/min',
    baseRpm: 1.0,
  },
};

// ============================================================================
// 2. PROCEDURAL HOROLOGICAL TEXTURES (Perlage, Côtes de Genève, Sunburst)
// ============================================================================
function createPerlageTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b8bec8';
  ctx.fillRect(0, 0, size, size);

  const step = 28;
  for (let y = 0; y <= size + step; y += step * 0.72) {
    const offset = Math.round(y / (step * 0.72)) % 2 === 0 ? 0 : step * 0.5;
    for (let x = -step; x <= size + step; x += step) {
      const cx = x + offset;
      const grad = ctx.createRadialGradient(cx, y, 1, cx, y, step * 0.65);
      grad.addColorStop(0, 'rgba(255,255,255,0.42)');
      grad.addColorStop(0.55, 'rgba(195,202,214,0.22)');
      grad.addColorStop(0.85, 'rgba(120,128,140,0.32)');
      grad.addColorStop(1, 'rgba(220,225,232,0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, y, step * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createGenevaStripesTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const stripeW = 32;
  for (let x = 0; x < size; x += stripeW) {
    const grad = ctx.createLinearGradient(x, 0, x + stripeW, 0);
    grad.addColorStop(0, '#9aa3b2');
    grad.addColorStop(0.25, '#dde3ec');
    grad.addColorStop(0.5, '#f1f5f9');
    grad.addColorStop(0.75, '#cbd5e1');
    grad.addColorStop(1, '#8c96a6');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, stripeW, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

// ============================================================================
// 3. PROCEDURAL GEOMETRY BUILDERS
// ============================================================================
function createSpokedGearGeometry({
  teeth,
  module,
  thickness = 0.14,
  spokes = 5,
  hubRadius = 0.36,
  rimWidth = 0.28,
  bevel = 0.015,
}) {
  const pitchR = (teeth * module) / 2;
  const outerR = pitchR + module * 0.95;
  const rootR = Math.max(0.15, pitchR - module * 1.1);
  const step = (Math.PI * 2) / teeth;

  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const theta = i * step;
    const a0 = theta - step * 0.44;
    const a1 = theta - step * 0.24;
    const a2 = theta - step * 0.12;
    const a3 = theta + step * 0.12;
    const a4 = theta + step * 0.24;
    const a5 = theta + step * 0.44;

    if (i === 0) {
      shape.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    } else {
      shape.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    }
    shape.lineTo(Math.cos(a1) * pitchR, Math.sin(a1) * pitchR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * pitchR, Math.sin(a4) * pitchR);
    shape.lineTo(Math.cos(a5) * rootR, Math.sin(a5) * rootR);
  }
  shape.closePath();

  // Central bore hole
  const boreHole = new THREE.Path();
  boreHole.absarc(0, 0, Math.min(0.12, hubRadius * 0.38), 0, Math.PI * 2, true);
  shape.holes.push(boreHole);

  // Skeletonized spoke cutouts
  const innerRimR = rootR - rimWidth;
  if (spokes > 0 && innerRimR > hubRadius + 0.15) {
    const spokeStep = (Math.PI * 2) / spokes;
    const spokeHalfAng = Math.max(0.09, 0.14 * (3 / Math.max(3, spokes)) + 0.04);
    for (let s = 0; s < spokes; s++) {
      const startA = s * spokeStep + spokeHalfAng;
      const endA = (s + 1) * spokeStep - spokeHalfAng;
      if (endA <= startA + 0.08) continue;

      const cutout = new THREE.Path();
      cutout.moveTo(Math.cos(startA) * hubRadius, Math.sin(startA) * hubRadius);
      cutout.absarc(0, 0, hubRadius, startA, endA, false);
      cutout.lineTo(Math.cos(endA) * innerRimR, Math.sin(endA) * innerRimR);
      cutout.absarc(0, 0, innerRimR, endA, startA, true);
      cutout.closePath();
      shape.holes.push(cutout);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  return geo;
}

function createPinionGeometry({ leaves, module, height = 0.42 }) {
  return createSpokedGearGeometry({
    teeth: leaves,
    module,
    thickness: height,
    spokes: 0,
    hubRadius: 0.06,
    rimWidth: 0.05,
    bevel: 0.008,
  });
}

function createEscapeWheelGeometry(teeth = 15, outerR = 1.05, thickness = 0.11) {
  const rootR = outerR * 0.68;
  const innerRimR = outerR * 0.56;
  const hubR = 0.2;
  const step = (Math.PI * 2) / teeth;

  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const t = i * step;
    // Asymmetric club-tooth profile (leading locking face + club impulse foot)
    const aRoot = t;
    const aBack = t + step * 0.18;
    const aTipHeel = t + step * 0.36;
    const aTipToe = t + step * 0.52;
    const aUnder = t + step * 0.38;
    const aNextRoot = t + step * 0.72;

    if (i === 0) {
      shape.moveTo(Math.cos(aRoot) * rootR, Math.sin(aRoot) * rootR);
    } else {
      shape.lineTo(Math.cos(aRoot) * rootR, Math.sin(aRoot) * rootR);
    }
    shape.lineTo(Math.cos(aBack) * (rootR + 0.06), Math.sin(aBack) * (rootR + 0.06));
    shape.lineTo(Math.cos(aTipHeel) * outerR, Math.sin(aTipHeel) * outerR);
    shape.lineTo(Math.cos(aTipToe) * (outerR * 0.985), Math.sin(aTipToe) * (outerR * 0.985));
    shape.lineTo(Math.cos(aUnder) * (rootR + 0.11), Math.sin(aUnder) * (rootR + 0.11));
    shape.lineTo(Math.cos(aNextRoot) * rootR, Math.sin(aNextRoot) * rootR);
  }
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.07, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const spokes = 3;
  const spokeStep = (Math.PI * 2) / spokes;
  for (let s = 0; s < spokes; s++) {
    const a0 = s * spokeStep + 0.22;
    const a1 = (s + 1) * spokeStep - 0.22;
    const hole = new THREE.Path();
    hole.moveTo(Math.cos(a0) * hubR, Math.sin(a0) * hubR);
    hole.absarc(0, 0, hubR, a0, a1, false);
    hole.lineTo(Math.cos(a1) * innerRimR, Math.sin(a1) * innerRimR);
    hole.absarc(0, 0, innerRimR, a1, a0, true);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  return geo;
}

// ============================================================================
// 4. MAIN WATCH MOVEMENT SCENE & SIMULATION
// ============================================================================
class WatchMovementApp {
  constructor(container) {
    this.container = container;
    this.isPlaying = true;
    this.timeScale = 1.0;
    this.beatRateVph = 18000; // 18,000 vph = 5 beats/sec (2.5 Hz)
    this.powerReserve = 0.88; // 0..1
    this.explodeFactor = 0.0; // 0..1
    this.showBridges = true;
    this.showHands = false;
    this.soundEnabled = false;
    this.simTime = 0;
    this.lastBeatIndex = -1;
    this.crownSpinVel = 0;
    this.selectedKey = 'escape';

    this.explodeTargets = [];
    this.inspectables = [];
    this.audioCtx = null;

    this.initScene();
    this.initMaterials();
    this.buildMovement();
    this.initEvents();
    this.updateInspector('escape');
    this.animate();
  }

  initScene() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
    this.camera.position.set(0.5, 11.5, 11.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Studio horology lighting
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.4);
    keyLight.position.set(8, 14, 7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 35;
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.1);
    rimLight.position.set(-10, 6, -8);
    this.scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xfbbf24, 0.85, 25);
    warmFill.position.set(-4, 5, 6);
    this.scene.add(warmFill);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 28;
    this.controls.maxPolarAngle = Math.PI * 0.82;
    this.controls.target.set(0.2, 0.4, 0.2);

    this.camTween = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  }

  initMaterials() {
    const perlageTex = createPerlageTexture();
    const genevaTex = createGenevaStripesTexture();

    this.mats = {
      mainplate: new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: perlageTex,
        bumpMap: perlageTex,
        bumpScale: 0.015,
        metalness: 0.86,
        roughness: 0.34,
      }),
      bridge: new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        map: genevaTex,
        bumpMap: genevaTex,
        bumpScale: 0.012,
        metalness: 0.9,
        roughness: 0.24,
      }),
      brassGold: new THREE.MeshStandardMaterial({
        color: 0xe5b84b,
        metalness: 0.92,
        roughness: 0.2,
      }),
      roseGold: new THREE.MeshStandardMaterial({
        color: 0xe09f67,
        metalness: 0.92,
        roughness: 0.22,
      }),
      steel: new THREE.MeshStandardMaterial({
        color: 0xd8dee9,
        metalness: 0.95,
        roughness: 0.14,
      }),
      bluedSteel: new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        metalness: 0.92,
        roughness: 0.18,
      }),
      ruby: new THREE.MeshPhysicalMaterial({
        color: 0xe11d48,
        emissive: 0x4c0519,
        emissiveIntensity: 0.35,
        metalness: 0.05,
        roughness: 0.08,
        transmission: 0.55,
        thickness: 0.2,
        ior: 1.77,
      }),
      sapphire: new THREE.MeshPhysicalMaterial({
        color: 0xf8fafc,
        metalness: 0.0,
        roughness: 0.05,
        transmission: 0.88,
        transparent: true,
        opacity: 0.32,
        ior: 1.76,
      }),
      darkCase: new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.88,
        roughness: 0.35,
      }),
    };
  }

  registerPart(obj, partKey, baseY, explodeDeltaY) {
    obj.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.userData.partKey = partKey;
        this.inspectables.push(child);
      }
    });
    this.explodeTargets.push({ obj, baseY, explodeDeltaY });
  }

  createRubyJewel(radius = 0.16, height = 0.08) {
    const group = new THREE.Group();
    const chaton = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.15, radius * 0.22, 10, 24),
      this.mats.brassGold
    );
    chaton.rotation.x = Math.PI / 2;
    const stone = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 20),
      this.mats.ruby
    );
    group.add(chaton, stone);
    return group;
  }

  createBluedScrew(radius = 0.14) {
    const group = new THREE.Group();
    const head = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 0.07, 18),
      this.mats.bluedSteel
    );
    const slot = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 1.85, 0.03, radius * 0.24),
      this.mats.darkCase
    );
    slot.position.y = 0.03;
    group.add(head, slot);
    return group;
  }

  buildMovement() {
    this.root = new THREE.Group();
    this.scene.add(this.root);

    // ------------------------------------------------------------------------
    // Exact Gear Train Positions (XZ plane)
    // ------------------------------------------------------------------------
    const centerPos = new THREE.Vector2(0, 0);

    // Barrel (72T, m=0.085) <-> Center Pinion (12L, m=0.085) => d = 3.57
    const dBarrel = (72 + 12) * 0.085 * 0.5; // 3.57
    const barrelAngle = 2.45; // upper-left/back-left
    const barrelPos = new THREE.Vector2(
      Math.cos(barrelAngle) * dBarrel,
      Math.sin(barrelAngle) * dBarrel
    );

    // Center Wheel (64T, m=0.070) <-> Third Pinion (8L, m=0.070) => d = 2.52
    const dThird = (64 + 8) * 0.07 * 0.5; // 2.52
    const thirdAngle = -0.62;
    const thirdPos = new THREE.Vector2(
      centerPos.x + Math.cos(thirdAngle) * dThird,
      centerPos.y + Math.sin(thirdAngle) * dThird
    );

    // Third Wheel (60T, m=0.064) <-> Fourth Pinion (8L, m=0.064) => d = 2.176
    const dFourth = (60 + 8) * 0.064 * 0.5; // 2.176
    const fourthAngle = 1.68;
    const fourthPos = new THREE.Vector2(
      thirdPos.x + Math.cos(fourthAngle) * dFourth,
      thirdPos.y + Math.sin(fourthAngle) * dFourth
    );

    // Fourth Wheel (60T, m=0.058) <-> Escape Pinion (6L, m=0.058) => d = 1.914
    const dEscape = (60 + 6) * 0.058 * 0.5; // 1.914
    const escapeAngle = 0.18;
    const escapePos = new THREE.Vector2(
      fourthPos.x + Math.cos(escapeAngle) * dEscape,
      fourthPos.y + Math.sin(escapeAngle) * dEscape
    );

    // Pallet Fork & Balance Wheel axis (continuing toward lower-left/front)
    const escAxisAngle = -1.15;
    const dPallet = 1.44;
    const palletPos = new THREE.Vector2(
      escapePos.x + Math.cos(escAxisAngle) * dPallet,
      escapePos.y + Math.sin(escAxisAngle) * dPallet
    );

    const dBalance = 1.62;
    const balancePos = new THREE.Vector2(
      palletPos.x + Math.cos(escAxisAngle) * dBalance,
      palletPos.y + Math.sin(escAxisAngle) * dBalance
    );

    this.positions = {
      barrelPos,
      centerPos,
      thirdPos,
      fourthPos,
      escapePos,
      palletPos,
      balancePos,
      escAxisAngle,
    };

    // ------------------------------------------------------------------------
    // LAYER 0: Mainplate & Movement Ring
    // ------------------------------------------------------------------------
    const mainplateGroup = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(6.4, 6.4, 0.28, 64),
      this.mats.mainplate
    );
    const outerBezel = new THREE.Mesh(
      new THREE.TorusGeometry(6.52, 0.22, 16, 64),
      this.mats.steel
    );
    outerBezel.rotation.x = Math.PI / 2;
    outerBezel.position.y = 0.12;
    mainplateGroup.add(plate, outerBezel);
    this.root.add(mainplateGroup);
    this.registerPart(mainplateGroup, 'mainplate', 0.0, -2.2);

    // ------------------------------------------------------------------------
    // LAYER 1: Going Train & Mainspring Barrel
    // ------------------------------------------------------------------------
    // 1A. Mainspring Barrel
    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.set(barrelPos.x, 0.45, barrelPos.y);
    const barrelGear = new THREE.Mesh(
      createSpokedGearGeometry({
        teeth: 72,
        module: 0.085,
        thickness: 0.16,
        spokes: 6,
        hubRadius: 0.42,
        rimWidth: 0.32,
      }),
      this.mats.brassGold
    );
    const barrelWall = new THREE.Mesh(
      new THREE.CylinderGeometry(2.65, 2.65, 0.42, 48, 1, true),
      this.mats.steel
    );
    barrelWall.position.y = 0.15;
    const barrelArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.72, 24),
      this.mats.steel
    );
    barrelArbor.position.y = 0.25;
    this.mainspringMesh = this.buildMainspringMesh();
    this.mainspringMesh.position.y = 0.16;
    this.barrelGroup.add(barrelGear, barrelWall, barrelArbor, this.mainspringMesh);
    this.root.add(this.barrelGroup);
    this.registerPart(this.barrelGroup, 'barrel', 0.45, -0.7);

    // 1B. Center Wheel
    this.centerGroup = new THREE.Group();
    this.centerGroup.position.set(centerPos.x, 0.56, centerPos.y);
    const centerWheel = new THREE.Mesh(
      createSpokedGearGeometry({
        teeth: 64,
        module: 0.07,
        thickness: 0.12,
        spokes: 5,
        hubRadius: 0.34,
        rimWidth: 0.26,
      }),
      this.mats.brassGold
    );
    const centerPinion = new THREE.Mesh(
      createPinionGeometry({ leaves: 12, module: 0.085, height: 0.28 }),
      this.mats.steel
    );
    centerPinion.position.y = -0.14;
    const centerArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 1.55, 18),
      this.mats.steel
    );
    centerArbor.position.y = 0.58;
    this.centerGroup.add(centerWheel, centerPinion, centerArbor);
    this.root.add(this.centerGroup);
    this.registerPart(this.centerGroup, 'center', 0.56, -0.15);

    // 1C. Third Wheel
    this.thirdGroup = new THREE.Group();
    this.thirdGroup.position.set(thirdPos.x, 0.72, thirdPos.y);
    const thirdWheel = new THREE.Mesh(
      createSpokedGearGeometry({
        teeth: 60,
        module: 0.064,
        thickness: 0.11,
        spokes: 5,
        hubRadius: 0.3,
        rimWidth: 0.22,
      }),
      this.mats.brassGold
    );
    const thirdPinion = new THREE.Mesh(
      createPinionGeometry({ leaves: 8, module: 0.07, height: 0.26 }),
      this.mats.steel
    );
    thirdPinion.position.y = -0.16;
    const thirdArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.72, 16),
      this.mats.steel
    );
    this.thirdGroup.add(thirdWheel, thirdPinion, thirdArbor);
    this.root.add(this.thirdGroup);
    this.registerPart(this.thirdGroup, 'third', 0.72, 0.35);

    // 1D. Fourth Wheel
    this.fourthGroup = new THREE.Group();
    this.fourthGroup.position.set(fourthPos.x, 0.56, fourthPos.y);
    const fourthWheel = new THREE.Mesh(
      createSpokedGearGeometry({
        teeth: 60,
        module: 0.058,
        thickness: 0.11,
        spokes: 5,
        hubRadius: 0.28,
        rimWidth: 0.21,
      }),
      this.mats.brassGold
    );
    const fourthPinion = new THREE.Mesh(
      createPinionGeometry({ leaves: 8, module: 0.064, height: 0.28 }),
      this.mats.steel
    );
    fourthPinion.position.y = 0.16;
    const fourthArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.075, 1.55, 16),
      this.mats.steel
    );
    fourthArbor.position.y = 0.58;
    this.fourthGroup.add(fourthWheel, fourthPinion, fourthArbor);
    this.root.add(this.fourthGroup);
    this.registerPart(this.fourthGroup, 'fourth', 0.56, 0.8);

    // 1E. Escape Wheel (Club-tooth)
    this.escapeGroup = new THREE.Group();
    this.escapeGroup.position.set(escapePos.x, 0.72, escapePos.y);
    const escapeWheel = new THREE.Mesh(
      createEscapeWheelGeometry(15, 1.05, 0.11),
      this.mats.steel
    );
    const escapePinion = new THREE.Mesh(
      createPinionGeometry({ leaves: 6, module: 0.058, height: 0.26 }),
      this.mats.steel
    );
    escapePinion.position.y = -0.16;
    const escapeArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.68, 16),
      this.mats.steel
    );
    this.escapeGroup.add(escapeWheel, escapePinion, escapeArbor);
    this.root.add(this.escapeGroup);
    this.registerPart(this.escapeGroup, 'escape', 0.72, 1.25);

    // ------------------------------------------------------------------------
    // 1F. Swiss Lever Pallet Fork
    // ------------------------------------------------------------------------
    this.palletGroup = new THREE.Group();
    this.palletGroup.position.set(palletPos.x, 0.72, palletPos.y);
    this.palletPivot = new THREE.Group();
    // Base orientation pointing from palletPos toward escapePos / balancePos
    this.palletPivot.rotation.y = -escAxisAngle;

    const forkBody = new THREE.Group();
    // Anchor arms (facing -X in local frame toward escape wheel, +X toward balance)
    const leverStem = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.06, 0.08),
      this.mats.steel
    );
    leverStem.position.x = 0.35;

    // Fork horns at +X end (engaging balance impulse pin)
    const hornL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.055), this.mats.steel);
    hornL.position.set(0.98, 0, 0.08);
    hornL.rotation.y = -0.25;
    const hornR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.055), this.mats.steel);
    hornR.position.set(0.98, 0, -0.08);
    hornR.rotation.y = 0.25;

    // Anchor yoke at -X end (spanning escape wheel)
    const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.92), this.mats.steel);
    yoke.position.x = -0.25;

    // Entry & Exit Ruby Pallet Stones
    const entryRuby = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.075), this.mats.ruby);
    entryRuby.position.set(-0.36, 0, 0.42);
    entryRuby.rotation.y = 0.38;

    const exitRuby = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.075), this.mats.ruby);
    exitRuby.position.set(-0.36, 0, -0.42);
    exitRuby.rotation.y = -0.38;

    const palletArbor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.48, 14),
      this.mats.steel
    );

    forkBody.add(leverStem, hornL, hornR, yoke, entryRuby, exitRuby, palletArbor);
    this.palletPivot.add(forkBody);
    this.palletGroup.add(this.palletPivot);

    // Banking pins on mainplate
    const pin1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 12), this.mats.brassGold);
    pin1.position.set(
      Math.cos(escAxisAngle) * 0.55 - Math.sin(escAxisAngle) * 0.22,
      -0.06,
      Math.sin(escAxisAngle) * 0.55 + Math.cos(escAxisAngle) * 0.22
    );
    const pin2 = pin1.clone();
    pin2.position.set(
      Math.cos(escAxisAngle) * 0.55 + Math.sin(escAxisAngle) * 0.22,
      -0.06,
      Math.sin(escAxisAngle) * 0.55 - Math.cos(escAxisAngle) * 0.22
    );
    this.palletGroup.add(pin1, pin2);

    this.root.add(this.palletGroup);
    this.registerPart(this.palletGroup, 'pallet', 0.72, 1.6);

    // ------------------------------------------------------------------------
    // LAYER 3: Balance Wheel & Breathing Hairspring
    // ------------------------------------------------------------------------
    this.balanceAssembly = new THREE.Group();
    this.balanceAssembly.position.set(balancePos.x, 1.05, balancePos.y);

    this.balanceWheelGroup = new THREE.Group();
    const balRadius = 1.65;
    const balRim = new THREE.Mesh(
      new THREE.TorusGeometry(balRadius, 0.11, 16, 64),
      this.mats.roseGold
    );
    balRim.rotation.x = Math.PI / 2;

    // 3 spokes
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(balRadius * 1.92, 0.06, 0.09),
        this.mats.roseGold
      );
      spoke.rotation.y = (i * Math.PI) / 3;
      this.balanceWheelGroup.add(spoke);
    }

    // 8 Timing / Poising screws around rim
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const screw = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10),
        this.mats.brassGold
      );
      screw.rotation.z = Math.PI / 2;
      screw.rotation.y = -a;
      screw.position.set(Math.cos(a) * (balRadius + 0.13), 0, Math.sin(a) * (balRadius + 0.13));
      this.balanceWheelGroup.add(screw);
    }

    // Balance staff + lower roller table with ruby impulse pin
    const balStaff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 1.15, 16),
      this.mats.steel
    );
    balStaff.position.y = -0.1;
    const rollerTable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.08, 28),
      this.mats.steel
    );
    rollerTable.position.y = -0.33;
    const impulsePin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.18, 12),
      this.mats.ruby
    );
    // Impulse pin aligned along local +X towards pallet fork
    impulsePin.position.set(0.38, -0.36, 0);

    this.balanceWheelGroup.add(balRim, balStaff, rollerTable, impulsePin);
    this.balanceAssembly.add(this.balanceWheelGroup);

    // Breathing Hairspring
    this.hairspringGeo = new THREE.BufferGeometry();
    this.hairspringMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.9,
      roughness: 0.18,
    });
    this.hairspringPoints = 220;
    this.hairspringLine = new THREE.Line(
      this.hairspringGeo,
      new THREE.LineBasicMaterial({ color: 0x60a5fa, linewidth: 2 })
    );
    // Use a dynamic ribbon/tube mesh for visible thickness
    this.hairspringMesh = this.createHairspringTube(0);
    this.hairspringMesh.position.y = 0.24;
    this.balanceAssembly.add(this.hairspringMesh);

    this.root.add(this.balanceAssembly);
    this.registerPart(this.balanceWheelGroup, 'balance', 1.05, 2.35);
    this.registerPart(this.hairspringMesh, 'hairspring', 1.05, 2.35);

    // ------------------------------------------------------------------------
    // Crown, Stem, Crown Wheel, Ratchet Wheel & Click
    // ------------------------------------------------------------------------
    this.crownGroup = new THREE.Group();
    const stemAngle = 0.4;
    const stemDir = new THREE.Vector2(Math.cos(stemAngle), Math.sin(stemAngle));
    const crownDist = 7.15;
    this.crownGroup.position.set(stemDir.x * crownDist, 0.45, stemDir.y * crownDist);
    this.crownGroup.rotation.y = -stemAngle;

    this.windingCrown = new THREE.Group();
    const crownBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.55, 24),
      this.mats.steel
    );
    crownBody.rotation.z = Math.PI / 2;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      const flute = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.06, 0.08),
        this.mats.steel
      );
      flute.position.set(0, Math.cos(a) * 0.65, Math.sin(a) * 0.65);
      flute.rotation.x = a;
      this.windingCrown.add(flute);
    }
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 2.6, 14),
      this.mats.steel
    );
    stem.rotation.z = Math.PI / 2;
    stem.position.x = -1.3;
    this.windingCrown.add(crownBody, stem);
    this.crownGroup.add(this.windingCrown);
    this.root.add(this.crownGroup);
    this.registerPart(this.crownGroup, 'crown', 0.45, -0.5);

    // Ratchet Wheel on top of Barrel Bridge
    this.ratchetGroup = new THREE.Group();
    this.ratchetGroup.position.set(barrelPos.x, 1.18, barrelPos.y);
    this.ratchetWheel = new THREE.Mesh(
      createSpokedGearGeometry({
        teeth: 42,
        module: 0.085,
        thickness: 0.12,
        spokes: 0,
        hubRadius: 0.25,
        rimWidth: 0.2,
      }),
      this.mats.steel
    );
    const ratchetScrew = this.createBluedScrew(0.2);
    ratchetScrew.position.y = 0.08;
    this.ratchetGroup.add(this.ratchetWheel, ratchetScrew);
    this.root.add(this.ratchetGroup);
    this.registerPart(this.ratchetGroup, 'crown', 1.18, 1.65);

    // ------------------------------------------------------------------------
    // LAYER 2: Bridges & Ruby Jewels
    // ------------------------------------------------------------------------
    this.bridgesGroup = new THREE.Group();

    // Train Bridge spanning Center, Third, Fourth, Escape
    const trainBridgeShape = new THREE.Shape();
    trainBridgeShape.moveTo(centerPos.x - 0.8, centerPos.y - 0.8);
    trainBridgeShape.lineTo(thirdPos.x + 0.9, thirdPos.y - 0.9);
    trainBridgeShape.lineTo(escapePos.x + 0.7, escapePos.y + 0.65);
    trainBridgeShape.lineTo(fourthPos.x - 0.75, fourthPos.y + 0.8);
    trainBridgeShape.closePath();

    const trainBridgeGeo = new THREE.ExtrudeGeometry(trainBridgeShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    trainBridgeGeo.rotateX(Math.PI / 2);
    const trainBridge = new THREE.Mesh(trainBridgeGeo, this.mats.bridge);
    trainBridge.position.y = 1.08;
    this.bridgesGroup.add(trainBridge);

    // Barrel Bridge
    const barrelBridge = new THREE.Mesh(
      new THREE.CylinderGeometry(2.85, 2.85, 0.16, 48, 1, false, -0.4, Math.PI * 1.15),
      this.mats.bridge
    );
    barrelBridge.position.set(barrelPos.x, 1.0, barrelPos.y);
    this.bridgesGroup.add(barrelBridge);

    // Ruby Pivot Jewels at every train arbor
    [centerPos, thirdPos, fourthPos, escapePos, palletPos].forEach((pos) => {
      const jewel = this.createRubyJewel(0.16, 0.09);
      jewel.position.set(pos.x, 1.09, pos.y);
      this.bridgesGroup.add(jewel);
    });

    // Blued Steel Screws on Bridges
    const screwOffsets = [
      [centerPos.x - 0.45, centerPos.y - 0.45],
      [thirdPos.x + 0.55, thirdPos.y - 0.45],
      [fourthPos.x - 0.45, fourthPos.y + 0.5],
      [barrelPos.x - 1.8, barrelPos.y - 1.2],
    ];
    screwOffsets.forEach(([sx, sz]) => {
      const sc = this.createBluedScrew(0.14);
      sc.position.set(sx, 1.1, sz);
      this.bridgesGroup.add(sc);
    });

    this.root.add(this.bridgesGroup);
    this.registerPart(this.bridgesGroup, 'bridges', 0.0, 1.45);

    // ------------------------------------------------------------------------
    // LAYER 4: Balance Cock (Bridge) with Incabloc Jewel
    // ------------------------------------------------------------------------
    this.balanceCockGroup = new THREE.Group();
    const cockArm = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.14, 0.72),
      this.mats.bridge
    );
    cockArm.position.set(balancePos.x - 1.1, 1.56, balancePos.y - 0.6);
    cockArm.rotation.y = -0.45;
    const cockCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.14, 28),
      this.mats.bridge
    );
    cockCap.position.set(balancePos.x, 1.56, balancePos.y);
    const incabloc = this.createRubyJewel(0.2, 0.1);
    incabloc.position.set(balancePos.x, 1.64, balancePos.y);
    const cockScrew = this.createBluedScrew(0.15);
    cockScrew.position.set(balancePos.x - 2.0, 1.65, balancePos.y - 1.1);

    this.balanceCockGroup.add(cockArm, cockCap, incabloc, cockScrew);
    this.root.add(this.balanceCockGroup);
    this.registerPart(this.balanceCockGroup, 'bridges', 0.0, 3.1);

    // ------------------------------------------------------------------------
    // LAYER 5: Translucent Sapphire Dial & Hands
    // ------------------------------------------------------------------------
    this.handsGroup = new THREE.Group();
    this.handsGroup.visible = this.showHands;

    const dialRing = new THREE.Mesh(
      new THREE.CylinderGeometry(6.25, 6.25, 0.06, 64),
      this.mats.sapphire
    );
    dialRing.position.y = 1.85;

    // 12 Baton Hour Markers
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const marker = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.08, 0.55),
        this.mats.steel
      );
      marker.position.set(Math.sin(a) * 5.65, 1.9, Math.cos(a) * 5.65);
      marker.rotation.y = a;
      this.handsGroup.add(marker);
    }

    // Minute Hand (mounted on Center Wheel)
    this.minuteHandPivot = new THREE.Group();
    this.minuteHandPivot.position.set(centerPos.x, 1.96, centerPos.y);
    const minHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.04, 4.9),
      this.mats.bluedSteel
    );
    minHand.position.z = -2.1;
    this.minuteHandPivot.add(minHand);

    // Sweep Seconds Hand (mounted on Fourth Wheel)
    this.secondHandPivot = new THREE.Group();
    this.secondHandPivot.position.set(fourthPos.x, 2.02, fourthPos.y);
    const secHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.03, 1.95),
      this.mats.roseGold
    );
    secHand.position.z = -0.75;
    this.secondHandPivot.add(secHand);

    this.handsGroup.add(dialRing, this.minuteHandPivot, this.secondHandPivot);
    this.root.add(this.handsGroup);
    this.registerPart(this.handsGroup, 'hands', 0.0, 4.1);
  }

  buildMainspringMesh() {
    const pts = [];
    const turns = 6.5;
    const steps = 220;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = t * turns * Math.PI * 2;
      const r = 0.42 + t * 1.98;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(
      new THREE.TubeGeometry(curve, 180, 0.038, 6, false),
      this.mats.bluedSteel
    );
  }

  createHairspringTube(balAngle) {
    const pts = [];
    const turns = 5.5;
    const steps = 160;
    const breath = 1 + (balAngle / (Math.PI * 2)) * 0.14;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = t * turns * Math.PI * 2 + balAngle * (1 - t);
      const r = (0.16 + t * 0.92) * (1 + (breath - 1) * (1 - t * 0.6));
      pts.push(new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(
      new THREE.TubeGeometry(curve, 120, 0.022, 6, false),
      this.mats.bluedSteel
    );
  }

  updateHairspringGeometry(balAngle) {
    // Update tube geometry smoothly for breathing spiral effect
    const nextGeo = this.createHairspringTube(balAngle).geometry;
    this.hairspringMesh.geometry.dispose();
    this.hairspringMesh.geometry = nextGeo;
  }

  // ==========================================================================
  // 5. SWISS LEVER KINEMATICS & GEAR TRAIN SOLVER
  // ==========================================================================
  updateKinematics(dt) {
    const beatsPerSec = this.beatRateVph / 3600; // 18000 -> 5 Hz
    const running = this.isPlaying && this.powerReserve > 0.005;

    if (running) {
      this.simTime += dt * this.timeScale;
      // Drain power reserve gently (~40 hours real-time, scaled for demo visibility)
      this.powerReserve = Math.max(0, this.powerReserve - dt * this.timeScale * 0.0008);
    }

    // Balance amplitude scales with power reserve (180 deg low -> 295 deg full)
    const amplitudeDeg = this.powerReserve > 0.005 ? 185 + 110 * this.powerReserve : 0;
    const amplitudeRad = THREE.MathUtils.degToRad(amplitudeDeg);

    // Beat progress: each integer step = 1 beat (half oscillation)
    const beatProgress = this.simTime * beatsPerSec;
    const beatIdx = Math.floor(beatProgress);
    const frac = beatProgress - beatIdx; // 0..1 within current beat

    // Trigger mechanical tick-tock audio on beat transition
    if (running && beatIdx !== this.lastBeatIndex) {
      this.lastBeatIndex = beatIdx;
      if (this.soundEnabled && this.timeScale <= 2.5) {
        this.playTickSound(beatIdx % 2 === 0);
      }
    }

    // Balance wheel sinusoidal oscillation:
    // At frac = 0.5 (mid-beat), balance passes zero-crossing (dead center)
    // Wait: let's align frac = 0.0 as dead-center!
    // sin(beatProgress * PI) is 0 at beatIdx (dead center), +1 at +0.5, 0 at +1.0, -1 at +1.5
    const balAngle = amplitudeRad * Math.sin(beatProgress * Math.PI);
    this.balanceWheelGroup.rotation.y = balAngle;

    // Update breathing hairspring
    this.updateHairspringGeometry(balAngle);

    // Pallet fork & Escape wheel impulse window around dead-center (|balAngle| < liftAngle)
    // Smoothly map pallet fork between -11 deg and +11 deg
    const forkMax = THREE.MathUtils.degToRad(11);
    let forkAngle = 0;
    let phaseLabel = 'Locking';

    // Impulse happens in the first ~14% of each beat (right after dead center)
    const impulseWindow = 0.16;
    let escStepFrac = 0;
    if (frac < impulseWindow) {
      const t = frac / impulseWindow;
      // Smoothstep for snappy impulse + drop
      escStepFrac = t * t * (3 - 2 * t);
      const dir = beatIdx % 2 === 0 ? 1 : -1;
      forkAngle = THREE.MathUtils.lerp(-dir * forkMax, dir * forkMax, escStepFrac);
      phaseLabel = t < 0.35 ? 'Unlocking' : t < 0.8 ? 'Impulse' : 'Drop';
    } else {
      const dir = beatIdx % 2 === 0 ? 1 : -1;
      forkAngle = dir * forkMax;
      escStepFrac = 1;
      phaseLabel = 'Locking';
    }

    this.palletPivot.rotation.y = -this.positions.escAxisAngle + forkAngle;

    // Escape wheel advances by 1/30th of a revolution per beat (15 teeth => 2 beats per tooth)
    const escStepAngle = (Math.PI * 2) / 30;
    const escAngle = -(beatIdx + escStepFrac) * escStepAngle;
    this.escapeGroup.rotation.y = escAngle;

    // Going Train exact ratios (alternating direction -1 at each mesh)
    // Fourth Wheel (60T) <-> Escape Pinion (6L) => 10:1
    const fourthAngle = -escAngle / 10;
    this.fourthGroup.rotation.y = fourthAngle;

    // Third Wheel (60T) <-> Fourth Pinion (8L) => 7.5:1
    const thirdAngle = -fourthAngle / 7.5;
    this.thirdGroup.rotation.y = thirdAngle;

    // Center Wheel (64T) <-> Third Pinion (8L) => 8:1
    const centerAngle = -thirdAngle / 8.0;
    this.centerGroup.rotation.y = centerAngle;

    // Mainspring Barrel (72T) <-> Center Pinion (12L) => 6:1
    const barrelAngle = -centerAngle / 6.0;
    this.barrelGroup.rotation.y = barrelAngle;

    // Hands driven by Center & Fourth arbors
    this.minuteHandPivot.rotation.y = centerAngle;
    this.secondHandPivot.rotation.y = fourthAngle;

    // Crown & Ratchet winding animation
    if (this.crownSpinVel > 0.001) {
      this.windingCrown.rotation.x += this.crownSpinVel * dt;
      this.ratchetWheel.rotation.y -= this.crownSpinVel * dt * 0.4;
      this.crownSpinVel *= Math.pow(0.08, dt);
    }

    // Exploded view interpolation
    for (const item of this.explodeTargets) {
      item.obj.position.y = item.baseY + item.explodeDeltaY * this.explodeFactor;
    }

    // Update HUD telemetry
    this.updateHUD(amplitudeDeg, phaseLabel, running);
  }

  updateHUD(amplitudeDeg, phaseLabel, running) {
    const dot = document.getElementById('hud-status-dot');
    const txt = document.getElementById('hud-status-text');
    if (this.powerReserve <= 0.005) {
      dot.className = 'watch-pill-dot is-stopped';
      txt.textContent = 'Unwound';
    } else if (!this.isPlaying) {
      dot.className = 'watch-pill-dot is-paused';
      txt.textContent = 'Paused';
    } else {
      dot.className = 'watch-pill-dot';
      txt.textContent = 'Running';
    }

    document.getElementById('hud-vph').textContent = `${this.beatRateVph.toLocaleString()} vph`;
    document.getElementById('hud-amp').textContent = `${Math.round(amplitudeDeg)}°`;
    document.getElementById('hud-power').textContent = `${Math.round(this.powerReserve * 100)}%`;
    document.getElementById('hud-phase').textContent = running ? phaseLabel : 'Stopped';
  }

  playTickSound(isTick) {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (this.audioCtx.state === 'suspended') return;
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isTick ? 2400 : 1950, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.022);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.028);
    } catch {
      // Ignore audio context errors
    }
  }

  // ==========================================================================
  // 6. CAMERA PRESETS & INTERACTION
  // ==========================================================================
  setCameraPreset(name) {
    const { escapePos, balancePos, centerPos } = this.positions;
    const presets = {
      overview: {
        pos: new THREE.Vector3(0.5, 11.5, 11.5),
        target: new THREE.Vector3(0.2, 0.4, 0.2),
      },
      escapement: {
        pos: new THREE.Vector3(escapePos.x + 1.8, 3.6, escapePos.y + 3.2),
        target: new THREE.Vector3(
          (escapePos.x + balancePos.x) * 0.5,
          0.8,
          (escapePos.y + balancePos.y) * 0.5
        ),
      },
      train: {
        pos: new THREE.Vector3(0.1, 13.5, 0.2),
        target: new THREE.Vector3(centerPos.x, 0.5, centerPos.y),
      },
      balance: {
        pos: new THREE.Vector3(balancePos.x + 2.1, 3.4, balancePos.y + 2.8),
        target: new THREE.Vector3(balancePos.x, 1.05, balancePos.y),
      },
      side: {
        pos: new THREE.Vector3(12.5, 2.2, 4.5),
        target: new THREE.Vector3(0, 0.9, 0),
      },
    };
    const p = presets[name];
    if (!p) return;
    this.camTween = {
      startPos: this.camera.position.clone(),
      startTarget: this.controls.target.clone(),
      endPos: p.pos,
      endTarget: p.target,
      t: 0,
    };
  }

  updateInspector(key) {
    const info = PART_INFO[key];
    if (!info) return;
    this.selectedKey = key;
    document.getElementById('insp-title').textContent = info.title;
    document.getElementById('insp-badge').textContent = info.badge;
    document.getElementById('insp-desc').textContent = info.desc;
    document.getElementById('insp-teeth').textContent = info.teeth;

    const rateScale = this.beatRateVph / 18000;
    const liveRpm = info.baseRpm * rateScale * this.timeScale;
    document.getElementById('insp-rpm').textContent =
      info.baseRpm > 0 ? `${liveRpm.toFixed(3)} RPM` : `${(this.beatRateVph / 3600).toFixed(1)} Hz`;
  }

  initEvents() {
    window.addEventListener('resize', () => {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    // Click to inspect 3D part
    let downPos = { x: 0, y: 0 };
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    });
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.inspectables, false);
      if (hits.length > 0 && hits[0].object.userData.partKey) {
        this.updateInspector(hits[0].object.userData.partKey);
      }
    });

    // Camera preset buttons
    document.querySelectorAll('.watch-cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.watch-cam-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.setCameraPreset(btn.dataset.cam);
      });
    });

    // Play / Pause
    const playBtn = document.getElementById('btn-play');
    playBtn.addEventListener('click', () => {
      this.isPlaying = !this.isPlaying;
      playBtn.textContent = this.isPlaying ? 'Pause' : 'Play';
    });

    // Step 1 Beat
    document.getElementById('btn-step').addEventListener('click', () => {
      this.isPlaying = false;
      playBtn.textContent = 'Play';
      const beatDuration = 3600 / this.beatRateVph;
      this.simTime += beatDuration;
    });

    // Wind Crown
    document.getElementById('btn-wind').addEventListener('click', () => {
      this.powerReserve = Math.min(1, this.powerReserve + 0.25);
      this.crownSpinVel = 18;
    });

    // Sound Toggle
    const soundBtn = document.getElementById('btn-sound');
    soundBtn.addEventListener('click', () => {
      this.soundEnabled = !this.soundEnabled;
      if (this.soundEnabled && !this.audioCtx) {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }
      soundBtn.textContent = this.soundEnabled ? 'Sound: On' : 'Sound: Off';
      soundBtn.classList.toggle('is-active', this.soundEnabled);
    });

    // Speed buttons
    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.timeScale = parseFloat(btn.dataset.speed);
        document.getElementById('val-speed').textContent = `${this.timeScale.toFixed(2)}×`;
        this.updateInspector(this.selectedKey);
      });
    });

    // Beat Rate buttons
    document.querySelectorAll('.vph-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.vph-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.beatRateVph = parseInt(btn.dataset.vph, 10);
        document.getElementById('val-vph').textContent = `${this.beatRateVph.toLocaleString()} vph`;
        this.updateInspector(this.selectedKey);
      });
    });

    // Explode Slider
    const explodeRange = document.getElementById('range-explode');
    explodeRange.addEventListener('input', () => {
      this.explodeFactor = parseInt(explodeRange.value, 10) / 100;
      document.getElementById('val-explode').textContent = `${explodeRange.value}%`;
    });

    // Layer Toggles
    const bridgesBtn = document.getElementById('btn-bridges');
    bridgesBtn.addEventListener('click', () => {
      this.showBridges = !this.showBridges;
      this.bridgesGroup.visible = this.showBridges;
      this.balanceCockGroup.visible = this.showBridges;
      bridgesBtn.classList.toggle('is-active', this.showBridges);
    });

    const handsBtn = document.getElementById('btn-hands');
    handsBtn.addEventListener('click', () => {
      this.showHands = !this.showHands;
      this.handsGroup.visible = this.showHands;
      handsBtn.classList.toggle('is-active', this.showHands);
    });
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const now = performance.now();
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;

    this.updateKinematics(dt);

    // Smooth camera preset tween
    if (this.camTween) {
      this.camTween.t = Math.min(1, this.camTween.t + dt * 2.4);
      const ease = 1 - Math.pow(1 - this.camTween.t, 3);
      this.camera.position.lerpVectors(this.camTween.startPos, this.camTween.endPos, ease);
      this.controls.target.lerpVectors(this.camTween.startTarget, this.camTween.endTarget, ease);
      if (this.camTween.t >= 1) this.camTween = null;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

// Initialize on DOM ready
const viewport = document.getElementById('watch-viewport');
if (viewport) {
  new WatchMovementApp(viewport);
}
