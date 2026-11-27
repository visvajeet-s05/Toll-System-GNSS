import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { sampleCorridorByDistanceKm } from '../data/corridorRoutes';
import {
  CameraPreset,
  DriveControlMode,
  HighwayCorridor,
  SimulationPhase,
  SimulationScenario,
  TamperMode,
  TelemetrySnapshot,
  TimeOfDay,
} from '../types/tolling';
import {
  create5GV2XUnit,
  createGNSSSatellite,
  createHighwayOverpass,
  createHighwaySignage,
  createHighwayStreetlight,
  createHighwayTunnel,
  createMilestoneStone,
  createRealisticTree,
  createRollingHill,
  createTrafficVehicle,
  createVirtusGT,
  HeroVehicleRig,
  TrafficVehicleRig,
} from './models';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

export interface SceneControlState {
  phase: SimulationPhase;
  scenario: SimulationScenario;
  tamperMode: TamperMode;
  timeOfDay: TimeOfDay;
  cameraPreset: CameraPreset;
  cutawayActive: boolean;
  playing: boolean;
  speedMultiplier: number;
  driveMode: DriveControlMode;
  corridor: HighwayCorridor;
}

export interface ManualDriveInput {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
}

// Scratch math helpers
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _colorTarget = new THREE.Color();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _quatScratch = new THREE.Quaternion();
const _dummy = new THREE.Object3D();

const HIGHWAY_LENGTH = 360;
const WORLD_WRAP_MIN = -200;
const WORLD_WRAP_MAX = 180;
const WORLD_WRAP_SPAN = WORLD_WRAP_MAX - WORLD_WRAP_MIN; // 380m seamless loop outside fog

function wrapWorldZ(z: number): number {
  let out = ((z - WORLD_WRAP_MIN) % WORLD_WRAP_SPAN + WORLD_WRAP_SPAN) % WORLD_WRAP_SPAN + WORLD_WRAP_MIN;
  return out;
}

/**
 * Evaluates lateral road centerline offset X at world Z for smooth sweeping expressway curves.
 */
function roadBendX(z: number, curvature: number): number {
  return curvature * z * z * 0.0014;
}

function roadBendSlope(z: number, curvature: number): number {
  return curvature * z * 0.0028;
}

/**
 * Generates an extruded segmented mesh along Z that bends dynamically with road curvature.
 */
function createBendableStripGeometry(
  profilePoints: Array<[number, number]>,
  length: number,
  zSegments: number
): { geometry: THREE.BufferGeometry; baseX: Float32Array; baseZ: Float32Array } {
  const nProf = profilePoints.length;
  const cols = nProf;
  const rows = zSegments + 1;
  const positions = new Float32Array(rows * cols * 3);
  const normals = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const baseX = new Float32Array(rows * cols);
  const baseZ = new Float32Array(rows * cols);

  for (let iz = 0; iz < rows; iz++) {
    const tZ = iz / zSegments;
    const z = -length * 0.5 + tZ * length;
    for (let ip = 0; ip < cols; ip++) {
      const idx = iz * cols + ip;
      const [px, py] = profilePoints[ip];
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = z;
      baseX[idx] = px;
      baseZ[idx] = z;
      normals[idx * 3] = 0;
      normals[idx * 3 + 1] = 1;
      normals[idx * 3 + 2] = 0;
      uvs[idx * 2] = ip / (cols - 1);
      uvs[idx * 2 + 1] = tZ;
    }
  }

  const indices: number[] = [];
  for (let iz = 0; iz < zSegments; iz++) {
    for (let ip = 0; ip < cols - 1; ip++) {
      const a = iz * cols + ip;
      const b = a + 1;
      const c = (iz + 1) * cols + ip;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, baseX, baseZ };
}

export function mountPureGnssScene(
  container: HTMLElement,
  initialState: SceneControlState,
  onTelemetryUpdate: (snapshot: TelemetrySnapshot) => void
) {
  const isSoftwareGl = (() => {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  })();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(
    container.clientWidth || window.innerWidth,
    container.clientHeight || window.innerHeight
  );
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x8bb9dc, 0.0024);
  scene.fog = fog;
  scene.background = new THREE.Color(0x8bb9dc);

  // Calibrated Atmospheric Sky Dome (rich daytime azure, golden sunset, night sky without HDR white-out)
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x1f5296) },
    horizonColor: { value: new THREE.Color(0x9bc7e8) },
    sunColor: { value: new THREE.Color(0xfff4d4) },
    sunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
    sunGlow: { value: 0.45 },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(560, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        uniform float sunGlow;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
          float sunAmt = max(dot(dir, normalize(sunDir)), 0.0);
          col += sunColor * pow(sunAmt, 16.0) * 0.25 * sunGlow;
          col += sunColor * pow(sunAmt, 280.0) * 0.85 * sunGlow;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  scene.add(skyDome);

  const camera = new THREE.PerspectiveCamera(
    48,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.1,
    750
  );
  camera.position.set(-2.2, 2.15, 6.75);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 0.6;
  controls.maxDistance = 180;

  let userControlling = false;
  let transitionActive = true;
  controls.addEventListener('start', () => {
    userControlling = true;
    transitionActive = false;
  });
  controls.addEventListener('end', () => {
    userControlling = false;
  });

  // Bake PMREM environment from calibrated outdoor sky-to-asphalt dome
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vPos;
        void main() {
          float y = normalize(vPos).y;
          vec3 groundCol = vec3(0.04, 0.05, 0.07);
          vec3 horizonCol = vec3(0.42, 0.62, 0.80);
          vec3 zenithCol = vec3(0.11, 0.28, 0.56);
          vec3 col = y < 0.0 ? mix(horizonCol, groundCol, clamp(-y * 3.5, 0.0, 1.0)) : mix(horizonCol, zenithCol, pow(y, 0.65));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(envSky);
  const envSun = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff5dc })
  );
  envSun.position.set(8, 12, 6);
  envScene.add(envSun);
  const envTex = pmremGenerator.fromScene(envScene, 0.04).texture;
  pmremGenerator.dispose();
  scene.environment = envTex;

  const hemiLight = new THREE.HemisphereLight(0xcbe2fa, 0x2c3647, 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff4db, 1.82);
  keyLight.position.set(28, 42, 22);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 140;
  keyLight.shadow.camera.left = -36;
  keyLight.shadow.camera.right = 36;
  keyLight.shadow.camera.top = 36;
  keyLight.shadow.camera.bottom = -36;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.72);
  rimLight.position.set(-22, 14, -28);
  scene.add(rimLight);

  const textures: ProceduralTextureSet = createProceduralTextures(
    renderer.capabilities.getMaxAnisotropy()
  );
  textures.updateHighwaySignage(
    initialState.corridor.code,
    initialState.corridor.originLabel.split(',')[0],
    initialState.corridor.destinationLabel.split(',')[0]
  );

  // Soft Drifting Cumulus Cloud Layer
  const cloudMat = new THREE.MeshBasicMaterial({
    map: textures.cloudTexture,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    fog: false,
  });
  const cloudPlane = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), cloudMat);
  cloudPlane.rotation.x = Math.PI / 2;
  cloudPlane.position.y = 145;
  scene.add(cloudPlane);

  // Post-Processing Composer (Subtle Optical Bloom for Headlights, Tail-Lights, Cat's-Eyes & LEDs)
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!isSoftwareGl) {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    // High threshold (2.1) ensures ONLY true LED emitters/headlights bloom—never daylight sky, lane lines, or car paint
    bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.35, 2.1);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  // 1. Ground Terrain
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainAlbedo,
    roughness: 0.95,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(760, 760), terrainMat);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.y = -0.05;
  terrain.receiveShadow = true;
  scene.add(terrain);

  // 2. Bendable 6-Lane Expressway Asphalt Deck + Paved Shoulders + Jersey Median + Guardrails
  const bendableMeshes: Array<{
    mesh: THREE.Mesh;
    baseX: Float32Array;
    baseZ: Float32Array;
  }> = [];

  const deckData = createBendableStripGeometry(
    [
      [-14.2, -0.02],
      [-13.0, 0.0],
      [-6.5, 0.02],
      [0.0, 0.03],
      [6.5, 0.02],
      [13.0, 0.0],
      [14.2, -0.02],
    ],
    HIGHWAY_LENGTH,
    72
  );
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltAlbedo,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.032,
    roughness: 0.76,
    metalness: 0.12,
  });
  const highwayDeck = new THREE.Mesh(deckData.geometry, roadMat);
  highwayDeck.receiveShadow = true;
  scene.add(highwayDeck);
  bendableMeshes.push({ mesh: highwayDeck, baseX: deckData.baseX, baseZ: deckData.baseZ });

  // Gravel & Sandstone Roadside Verges flanking asphalt shoulders + Parallel Non-Tollable Service Road
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: textures.shoulderGravelTexture,
    roughness: 0.94,
    metalness: 0.02,
  });
  for (const [sx1, sx2] of [
    [-18.5, -13.1],
    [13.1, 19.5],
  ] as const) {
    const shData = createBendableStripGeometry(
      [
        [sx1, -0.04],
        [(sx1 + sx2) * 0.5, -0.02],
        [sx2, -0.01],
      ],
      HIGHWAY_LENGTH,
      48
    );
    const shMesh = new THREE.Mesh(shData.geometry, shoulderMat);
    shMesh.receiveShadow = true;
    scene.add(shMesh);
    bendableMeshes.push({ mesh: shMesh, baseX: shData.baseX, baseZ: shData.baseZ });
  }

  // Parallel Non-Tollable Service Road Carriageway (x = [-25.5, -18.5], lighter local asphalt)
  const serviceRoadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltAlbedo,
    roughnessMap: textures.asphaltRoughness,
    color: 0x9aa4b2,
    roughness: 0.88,
    metalness: 0.05,
  });
  const svcDeckData = createBendableStripGeometry(
    [
      [-26.2, -0.06],
      [-25.5, -0.03],
      [-22.0, 0.0],
      [-18.5, -0.03],
    ],
    HIGHWAY_LENGTH,
    64
  );
  const serviceDeck = new THREE.Mesh(svcDeckData.geometry, serviceRoadMat);
  serviceDeck.receiveShadow = true;
  scene.add(serviceDeck);
  bendableMeshes.push({ mesh: serviceDeck, baseX: svcDeckData.baseX, baseZ: svcDeckData.baseZ });

  // White broken lane stripe along service road center
  const svcStripeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.75,
  });
  const svcStripeData = createBendableStripGeometry(
    [
      [-22.08, 0.015],
      [-21.92, 0.015],
    ],
    HIGHWAY_LENGTH,
    36
  );
  const svcStripe = new THREE.Mesh(svcStripeData.geometry, svcStripeMat);
  scene.add(svcStripe);
  bendableMeshes.push({ mesh: svcStripe, baseX: svcStripeData.baseX, baseZ: svcStripeData.baseZ });

  // Sloped Concrete Jersey Median Barrier
  const medianData = createBendableStripGeometry(
    [
      [-0.48, 0.0],
      [-0.42, 0.18],
      [-0.22, 0.78],
      [0.22, 0.78],
      [0.42, 0.18],
      [0.48, 0.0],
    ],
    HIGHWAY_LENGTH,
    64
  );
  const medianBarrierMat = new THREE.MeshStandardMaterial({
    map: textures.medianConcreteTexture,
    roughness: 0.86,
    metalness: 0.06,
  });
  const centralMedian = new THREE.Mesh(medianData.geometry, medianBarrierMat);
  centralMedian.castShadow = true;
  centralMedian.receiveShadow = true;
  scene.add(centralMedian);
  bendableMeshes.push({ mesh: centralMedian, baseX: medianData.baseX, baseZ: medianData.baseZ });

  // Outer Galvanized Steel Corrugated W-Beam Crash Guardrails (Left & Right)
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ec,
    roughness: 0.26,
    metalness: 0.88,
  });
  for (const gx of [-13.25, 13.25]) {
    const sgn = gx < 0 ? 1 : -1;
    const gData = createBendableStripGeometry(
      [
        [gx - 0.06 * sgn, 0.36],
        [gx + 0.06 * sgn, 0.43],
        [gx - 0.04 * sgn, 0.52],
        [gx + 0.06 * sgn, 0.61],
        [gx - 0.06 * sgn, 0.68],
      ],
      HIGHWAY_LENGTH,
      64
    );
    const guard = new THREE.Mesh(gData.geometry, railMat);
    guard.castShadow = true;
    scene.add(guard);
    bendableMeshes.push({ mesh: guard, baseX: gData.baseX, baseZ: gData.baseZ });
  }

  // 3. Repeating Seamless Roadside Props (Independent modular Z wrap!)
  interface WrappedProp {
    obj: THREE.Object3D;
    baseX: number;
    baseZ: number;
    baseY: number;
    followsCurve: boolean;
  }
  const wrappedProps: WrappedProp[] = [];

  // Rolling Hills
  for (let i = 0; i < 20; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = 42 + ((i * 19) % 26);
    const h = 19 + ((i * 13) % 18);
    const rz = 46 + ((i * 23) % 28);
    const hill = createRollingHill(rx, h, rz);
    const bx = side * (130 + ((i * 31) % 68));
    const bz = WORLD_WRAP_MIN + (i / 20) * WORLD_WRAP_SPAN;
    scene.add(hill);
    wrappedProps.push({ obj: hill, baseX: bx, baseZ: bz, baseY: 0, followsCurve: false });
  }

  // Natural Roadside Shade Trees (alpha-tested botanical foliage cards)
  for (let i = 0; i < 42; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tree = createRealisticTree(textures);
    const minOuterX = side < 0 ? 28.5 : 19.5;
    const bx = side * (minOuterX + ((i * 14) % 34));
    const bz = WORLD_WRAP_MIN + (i / 42) * WORLD_WRAP_SPAN;
    const scale = 0.85 + ((i * 17) % 32) / 100;
    tree.scale.set(scale, scale, scale);
    tree.rotation.y = (i * 1.3) % (Math.PI * 2);
    scene.add(tree);
    wrappedProps.push({ obj: tree, baseX: bx, baseZ: bz, baseY: 0, followsCurve: true });
  }

  // Peri-Urban Highway Logistics Parks & Concrete Structures along outer Maduravoyal Service Corridor
  const bldgWallPalette = [0xcbd5e1, 0x94a3b8, 0xd6cfc2, 0xb8c4d0];
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.18 });
  const winBandMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.25, metalness: 0.72 });
  for (let i = 0; i < 16; i++) {
    const side = i % 3 === 0 ? 1 : -1;
    const bw = 9 + ((i * 5) % 8);
    const bh = 4.2 + ((i * 3.7) % 7.5);
    const bd = 12 + ((i * 7) % 10);
    const group = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({
      color: bldgWallPalette[i % bldgWallPalette.length],
      roughness: 0.88,
      metalness: 0.04,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), wallMat);
    body.position.y = bh / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.4, 0.35, bd + 0.4), roofMat);
    roof.position.y = bh + 0.15;
    group.add(roof);

    if (bh > 5.5) {
      const glassBand = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.08, 1.1, bd * 0.78), winBandMat);
      glassBand.position.y = bh * 0.62;
      group.add(glassBand);
    }

    const bx = side < 0 ? -(36 + ((i * 11) % 24)) : 32 + ((i * 13) % 26);
    const bz = WORLD_WRAP_MIN + 15 + (i / 16) * WORLD_WRAP_SPAN;
    scene.add(group);
    wrappedProps.push({ obj: group, baseX: bx, baseZ: bz, baseY: 0, followsCurve: true });
  }

  // 5G V2X Roadside Units (RSUs)
  const v2xUnits: Array<{ obj: THREE.Object3D; baseX: number; baseZ: number }> = [];
  for (let i = 0; i < 5; i++) {
    const rsu = create5GV2XUnit();
    const bz = WORLD_WRAP_MIN + (i / 5) * WORLD_WRAP_SPAN;
    scene.add(rsu);
    wrappedProps.push({ obj: rsu, baseX: -14.1, baseZ: bz, baseY: 0, followsCurve: true });
    v2xUnits.push({ obj: rsu, baseX: -14.1, baseZ: bz });
  }

  // Dual-Arm LED Streetlights along median
  const streetLampMats: THREE.MeshStandardMaterial[] = [];
  const streetLights: Array<{ obj: THREE.Object3D; baseZ: number }> = [];
  for (let i = 0; i < 9; i++) {
    const { group: pole, lampMat } = createHighwayStreetlight();
    const bz = WORLD_WRAP_MIN + (i / 9) * WORLD_WRAP_SPAN;
    scene.add(pole);
    wrappedProps.push({ obj: pole, baseX: 0, baseZ: bz, baseY: 0, followsCurve: true });
    streetLampMats.push(lampMat);
    streetLights.push({ obj: pole, baseZ: bz });
  }

  // Milestone Stones
  for (let i = 0; i < 4; i++) {
    const ms = createMilestoneStone(textures);
    const bz = WORLD_WRAP_MIN + 25 + (i / 4) * WORLD_WRAP_SPAN;
    scene.add(ms);
    wrappedProps.push({ obj: ms, baseX: -14.0, baseZ: bz, baseY: 0, followsCurve: true });
  }

  // Landmarks: Overpass, Overhead NHAI Signage, and Tunnel
  const overpass = createHighwayOverpass();
  scene.add(overpass);
  const overpassSpec = { obj: overpass, baseX: 0, baseZ: 75, baseY: 0, followsCurve: true };
  wrappedProps.push(overpassSpec);

  const { group: signage } = createHighwaySignage(textures);
  scene.add(signage);
  const signageSpec = { obj: signage, baseX: 0, baseZ: -35, baseY: 0, followsCurve: true };
  wrappedProps.push(signageSpec);

  const { group: tunnel, jetFans } = createHighwayTunnel(textures);
  scene.add(tunnel);
  const tunnelSpec = { obj: tunnel, baseX: 0, baseZ: -145, baseY: 0, followsCurve: true };
  wrappedProps.push(tunnelSpec);

  // Instanced Guardrail Steel Posts (left & right shoulders)
  const postCountPerSide = 64;
  const postGeo = new THREE.BoxGeometry(0.1, 0.78, 0.1);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.8 });
  const guardPosts = new THREE.InstancedMesh(postGeo, postMat, postCountPerSide * 2);
  scene.add(guardPosts);

  // Instanced Median Oleander Scrub (crossed alpha-tested botanical foliage cards — no green balls)
  const shrubCount = 96;
  const shrubGeo = new THREE.PlaneGeometry(1.15, 0.92);
  const shrubMat = new THREE.MeshStandardMaterial({
    map: textures.oleanderShrubTexture,
    alphaTest: 0.35,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const medianShrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount * 2);
  scene.add(medianShrubs);

  // Instanced Reflective Road Studs (Cat's Eyes)
  const studZSteps = 32;
  const studLanes = [-4.3, -7.3, 4.3, 7.3];
  const studGeo = new THREE.BoxGeometry(0.14, 0.028, 0.14);
  const studMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const studs = new THREE.InstancedMesh(studGeo, studMat, studZSteps * studLanes.length);
  scene.add(studs);

  // 4. Primary Hero Vehicle: Deep Black Pearl VW Virtus GT
  const heroRig: HeroVehicleRig = createVirtusGT(textures, isSoftwareGl);
  let heroX = -4.3;
  heroRig.root.position.set(heroX, 0, 0);
  scene.add(heroRig.root);

  // 5. Indian Highway Traffic Fleet with Spinning Wheels & Curved 3D V2V Link Ribbons
  interface TrafficActor {
    rig: TrafficVehicleRig;
    laneX: number;
    speedOffset: number;
    direction: 1 | -1;
    v2vBeam: THREE.Mesh;
    v2vMat: THREE.MeshBasicMaterial;
  }
  const trafficActors: TrafficActor[] = [];

  const fleetSpecs: Array<{
    type: 'sedan' | 'truck' | 'bus' | 'suv';
    color: number;
    laneX: number;
    z: number;
    dir: 1 | -1;
  }> = [
    { type: 'truck', color: 0xd97706, laneX: -10.2, z: 32, dir: -1 },
    { type: 'bus', color: 0x059669, laneX: -7.3, z: -48, dir: -1 },
    { type: 'suv', color: 0x991b1b, laneX: -4.3, z: -92, dir: -1 },
    { type: 'truck', color: 0x1e3a8a, laneX: -10.2, z: -130, dir: -1 },
    { type: 'bus', color: 0x0284c7, laneX: 7.3, z: -38, dir: 1 },
    { type: 'truck', color: 0xb45309, laneX: 10.2, z: 45, dir: 1 },
    { type: 'suv', color: 0x475569, laneX: 4.3, z: -74, dir: 1 },
    { type: 'sedan', color: 0x2563eb, laneX: 4.3, z: 18, dir: 1 },
  ];

  for (const spec of fleetSpecs) {
    const rig = createTrafficVehicle(spec.type, spec.color, textures);
    rig.root.position.set(spec.laneX, 0, spec.z);
    if (spec.dir === 1) rig.root.rotation.y = Math.PI;
    scene.add(rig.root);

    // Volumetric glowing 3D V2V arc tube (unit cylinder stretched & arched between vehicles)
    const v2vMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const v2vGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 8, 1, false);
    const v2vBeam = new THREE.Mesh(v2vGeo, v2vMat);
    scene.add(v2vBeam);

    trafficActors.push({
      rig,
      laneX: spec.laneX,
      speedOffset: spec.type === 'truck' ? -18 : spec.type === 'bus' ? -8 : 8,
      direction: spec.dir,
      v2vBeam,
      v2vMat,
    });
  }

  // 6. Multi-Constellation GNSS Satellites & Volumetric Beam Cones
  const satConfigs = [
    { name: 'NavIC-1I (IRNSS)', color: 0x06b6d4, pos: new THREE.Vector3(-18, 32, -22), isNavIC: true },
    { name: 'GPS-III (SV04)', color: 0x38bdf8, pos: new THREE.Vector3(20, 36, -16), isNavIC: false },
    { name: 'Galileo (GSAT0219)', color: 0x60a5fa, pos: new THREE.Vector3(-15, 34, 22), isNavIC: false },
    { name: 'GLONASS-K2', color: 0x22d3ee, pos: new THREE.Vector3(18, 30, 24), isNavIC: false },
  ];

  const satellites: Array<{
    group: THREE.Group;
    basePos: THREE.Vector3;
    beamMesh: THREE.Mesh;
    beamMat: THREE.MeshBasicMaterial;
  }> = [];

  for (const cfg of satConfigs) {
    const satGroup = createGNSSSatellite(cfg.color, cfg.isNavIC);
    satGroup.position.copy(cfg.pos);
    scene.add(satGroup);

    const beamGeo = new THREE.CylinderGeometry(0.055, 0.015, 1, 8, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: cfg.color,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    scene.add(beamMesh);

    satellites.push({ group: satGroup, basePos: cfg.pos, beamMesh, beamMat });
  }

  // 7. Bendable Map-Matched GNSS Trajectory Ribbon & Amber Dead-Reckoning Ribbon
  const trajData = createBendableStripGeometry(
    [
      [-0.55, 0.036],
      [0.55, 0.036],
    ],
    34,
    24
  );
  const gnssTrajectoryMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const gnssTrajectory = new THREE.Mesh(trajData.geometry, gnssTrajectoryMat);
  gnssTrajectory.position.set(heroX, 0, 17);
  scene.add(gnssTrajectory);

  const imuTrajectoryMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const imuTrajectory = new THREE.Mesh(trajData.geometry, imuTrajectoryMat);
  imuTrajectory.position.set(heroX, 0.006, 17);
  scene.add(imuTrajectory);

  // 8. 5G V2X Hexagonal Wireless Waves & Volumetric Packet Link
  const v2xWaveRingMat = new THREE.MeshBasicMaterial({
    map: textures.v2xHexWaveTexture,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const v2xWaveRing = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), v2xWaveRingMat);
  v2xWaveRing.rotation.x = -Math.PI / 2;
  v2xWaveRing.position.set(heroX, 0.06, 0);
  scene.add(v2xWaveRing);

  const packetMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.95,
  });
  const packetOrb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), packetMat);
  packetOrb.visible = false;
  scene.add(packetOrb);

  const packetLinkMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const packetLinkMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 1, 8, 1, false),
    packetLinkMat
  );
  scene.add(packetLinkMesh);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // Simulation State Variables
  let currentState: SceneControlState = { ...initialState };
  let manualInput: ManualDriveInput = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
  };
  let scrollZ = 0;
  let elapsedSimTime = 0;
  let accumulatedDistanceKm = 18.4;
  let nonTollableDistanceKm = 0;
  let lastTelemetryPush = 0;
  let currentCutaway = initialState.cutawayActive ? 1 : 0;
  let packetProgress = 0;
  let v2xPacketsSent = 142;

  let currentSpeedKmh = initialState.phase === 'startup' ? 0 : 96;
  let currentSteerAngle = 0;
  let currentPitch = 0;
  let currentRoll = 0;
  let smoothedRoadCurvature = 0;

  const timeConfigs: Record<
    TimeOfDay,
    {
      skyTop: number;
      skyHorizon: number;
      fogColor: number;
      keyColor: number;
      keyInt: number;
      hemiSky: number;
      hemiInt: number;
      exposure: number;
      headInt: number;
      lampInt: number;
      sunGlow: number;
    }
  > = {
    daylight: {
      skyTop: 0x1e5294,
      skyHorizon: 0x99c6e8,
      fogColor: 0x8bb9dc,
      keyColor: 0xfff4db,
      keyInt: 1.82,
      hemiSky: 0xcbe2fa,
      hemiInt: 0.72,
      exposure: 1.04,
      headInt: 1.0,
      lampInt: 0.1,
      sunGlow: 0.45,
    },
    golden: {
      skyTop: 0x33416e,
      skyHorizon: 0xe29258,
      fogColor: 0xd08652,
      keyColor: 0xffa44d,
      keyInt: 1.95,
      hemiSky: 0xfde68a,
      hemiInt: 0.62,
      exposure: 1.04,
      headInt: 2.0,
      lampInt: 1.4,
      sunGlow: 0.9,
    },
    night: {
      skyTop: 0x030712,
      skyHorizon: 0x0f172a,
      fogColor: 0x090e1a,
      keyColor: 0x64748b,
      keyInt: 0.7,
      hemiSky: 0x1e293b,
      hemiInt: 0.42,
      exposure: 1.15,
      headInt: 4.2,
      lampInt: 3.0,
      sunGlow: 0.04,
    },
  };

  function applyState(next: Partial<SceneControlState>) {
    const prevCamera = currentState.cameraPreset;
    const prevScenario = currentState.scenario;
    const prevCorridorId = currentState.corridor.id;
    currentState = { ...currentState, ...next };

    if (next.corridor && next.corridor.id !== prevCorridorId) {
      textures.updateHighwaySignage(
        next.corridor.code,
        next.corridor.originLabel.split(',')[0],
        next.corridor.destinationLabel.split(',')[0]
      );
    }

    if (next.cameraPreset && next.cameraPreset !== prevCamera) {
      transitionActive = true;
      userControlling = false;
    }

    if (next.scenario && next.scenario !== prevScenario) {
      transitionActive = true;
      if (next.scenario === 'tunnel_entry') {
        scrollZ = 82;
      } else if (next.scenario === 'tunnel_exit') {
        scrollZ = 188;
      } else if (next.scenario === 'corridor') {
        scrollZ = 25;
      } else if (next.scenario === 'service_exit') {
        nonTollableDistanceKm = 0;
      } else if (next.scenario === 'service_only') {
        accumulatedDistanceKm = 0;
        nonTollableDistanceKm = 0;
      } else if (next.scenario === 'normal') {
        scrollZ = 45;
      }
    }
  }

  function setManualInput(next: Partial<ManualDriveInput>) {
    manualInput = { ...manualInput, ...next };
  }

  function jumpToTunnel() {
    scrollZ = 82;
    transitionActive = true;
  }

  function jumpToTunnelExit() {
    scrollZ = 188;
    transitionActive = true;
  }

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer?.setSize(w, h);
  };
  window.addEventListener('resize', handleResize);

  let frameId = 0;
  let disposed = false;
  let lastNow = performance.now();

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const rawDt = Math.min((now - lastNow) / 1000, 0.08);
    lastNow = now;

    const dt = currentState.playing ? rawDt * currentState.speedMultiplier : 0;
    elapsedSimTime += dt;

    const phase = currentState.phase;
    const scenario = currentState.scenario;
    const tamper =
      scenario === 'tamper' || phase === 'tamper' ? currentState.tamperMode : 'none';

    // Sample real Google Maps / Catmull-Rom road pose for current corridor distance
    const roadPose = sampleCorridorByDistanceKm(currentState.corridor, accumulatedDistanceKm);

    // Tunnel world position & occlusion check
    const showTunnel = currentState.corridor.hasTunnelSection || scenario === 'tunnel_entry' || scenario === 'tunnel_exit';
    tunnel.visible = showTunnel;
    const tunnelWorldZ = wrapWorldZ(tunnelSpec.baseZ + scrollZ);
    const inTunnel = showTunnel && Math.abs(tunnelWorldZ) < 46;

    // Smooth road curvature eases near tunnel portals so concrete tunnel portal stays straight & clean
    const tunnelFlatten = showTunnel
      ? THREE.MathUtils.clamp((Math.abs(tunnelWorldZ) - 48) / 38, 0, 1)
      : 1;
    const targetCurvature =
      (roadPose.curvatureNorm * 0.42 + Math.sin(elapsedSimTime * 0.14) * 0.16) * tunnelFlatten;
    smoothedRoadCurvature = THREE.MathUtils.damp(smoothedRoadCurvature, targetCurvature, 2.2, rawDt);

    // Driving Controls: Manual vs Autopilot
    let isBraking = false;
    if (currentState.driveMode === 'manual' && phase !== 'startup') {
      if (manualInput.throttle) {
        currentSpeedKmh = Math.min(150, currentSpeedKmh + 45 * rawDt);
      } else if (manualInput.brake) {
        currentSpeedKmh = Math.max(0, currentSpeedKmh - 80 * rawDt);
        isBraking = true;
      } else {
        currentSpeedKmh = Math.max(0, currentSpeedKmh - 8 * rawDt);
      }

      const targetSteer =
        manualInput.steerLeft && !manualInput.steerRight
          ? -1
          : manualInput.steerRight && !manualInput.steerLeft
          ? 1
          : 0;
      currentSteerAngle = THREE.MathUtils.damp(currentSteerAngle, targetSteer, 8.5, rawDt);

      const lateralVel = currentSteerAngle * Math.min(1, currentSpeedKmh / 28) * 4.8;
      heroX = THREE.MathUtils.clamp(heroX + lateralVel * dt, -24.2, -2.1);
      if (
        (heroX <= -24.15 && currentSteerAngle < 0) ||
        (heroX >= -2.15 && currentSteerAngle > 0)
      ) {
        currentSteerAngle *= 0.25;
      }
    } else {
      let autoTarget = 98;
      if (phase === 'startup') autoTarget = 0;
      else if (scenario === 'tunnel_entry') autoTarget = 80;
      else if (scenario === 'tunnel_exit') autoTarget = 102;
      else if (scenario === 'service_exit') autoTarget = 42;
      else if (scenario === 'service_only') autoTarget = 44;
      else if (phase === 'privacy') autoTarget = 86;
      else if (tamper === 'casing') autoTarget = 45;

      currentSpeedKmh = THREE.MathUtils.damp(currentSpeedKmh, autoTarget, 3.2, rawDt);
      const baseLaneX =
        scenario === 'service_exit' || scenario === 'service_only' ? -21.8 : -4.3;
      const gentleLaneTarget = baseLaneX + Math.sin(elapsedSimTime * 0.2) * 0.14;
      const dx = gentleLaneTarget - heroX;
      heroX = THREE.MathUtils.damp(
        heroX,
        gentleLaneTarget,
        scenario === 'service_exit' || scenario === 'service_only' ? 1.8 : 2.5,
        rawDt
      );
      currentSteerAngle = THREE.MathUtils.clamp(
        dx * 0.8 + smoothedRoadCurvature * 0.38,
        -0.45,
        0.45
      );
    }

    const isOnNonTollableRoad =
      scenario === 'service_only' ||
      heroX < -13.6 ||
      (scenario === 'service_exit' && heroX < -10.5);

    const worldSpeedUnits = (currentSpeedKmh / 3.6) * 0.65;
    if (dt > 0) {
      scrollZ += worldSpeedUnits * dt;
      const stepKm = (currentSpeedKmh / 3600) * dt * 2.5;
      if (isOnNonTollableRoad || tamper !== 'none') {
        nonTollableDistanceKm += stepKm;
      } else {
        accumulatedDistanceKm += stepKm;
      }
    }

    const scrollMod = scrollZ % WORLD_WRAP_SPAN;
    textures.asphaltAlbedo.offset.y = -(scrollZ / HIGHWAY_LENGTH) * 18;
    textures.asphaltRoughness.offset.y = -(scrollZ / HIGHWAY_LENGTH) * 32;
    textures.asphaltBump.offset.y = -(scrollZ / HIGHWAY_LENGTH) * 36;
    textures.shoulderGravelTexture.offset.y = -(scrollZ / HIGHWAY_LENGTH) * 48;
    textures.medianConcreteTexture.offset.y = -(scrollZ / HIGHWAY_LENGTH) * 36;
    textures.terrainAlbedo.offset.y = -(scrollZ / 760) * 20;
    textures.cloudTexture.offset.x = (elapsedSimTime * 0.0025) % 1;
    textures.cloudTexture.offset.y = (elapsedSimTime * 0.0012) % 1;

    // Bend road deck, median & guardrails smoothly to match curvature
    for (const bm of bendableMeshes) {
      const posAttr = bm.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < bm.baseX.length; i++) {
        arr[i * 3] = bm.baseX[i] + roadBendX(bm.baseZ[i], smoothedRoadCurvature);
      }
      posAttr.needsUpdate = true;
    }

    // Update seamless wrapped roadside props & landmarks
    for (const wp of wrappedProps) {
      const wz = wrapWorldZ(wp.baseZ + scrollZ);
      const bx = wp.followsCurve ? wp.baseX + roadBendX(wz, smoothedRoadCurvature) : wp.baseX;
      wp.obj.position.set(bx, wp.baseY, wz);
      if (wp.followsCurve && wp.obj !== tunnel) {
        wp.obj.rotation.y = -Math.atan(roadBendSlope(wz, smoothedRoadCurvature));
      }
    }

    // Hide streetlights that pass inside the tunnel shell
    for (const sl of streetLights) {
      const wz = wrapWorldZ(sl.baseZ + scrollZ);
      sl.obj.visible = !showTunnel || Math.abs(wz - tunnelWorldZ) > 49;
    }

    // Spin tunnel jet fans
    if (showTunnel) {
      for (const jf of jetFans) {
        jf.rotation.z += dt * 4.5;
      }
    }

    // Update Instanced Guardrail Posts, Median Oleander Shrubs & Cat's-Eye Studs
    let postIdx = 0;
    for (let i = 0; i < postCountPerSide; i++) {
      const wz = wrapWorldZ(WORLD_WRAP_MIN + (i / postCountPerSide) * WORLD_WRAP_SPAN + scrollMod);
      const curveX = roadBendX(wz, smoothedRoadCurvature);
      for (const sideX of [-13.35, 13.35]) {
        _dummy.position.set(sideX + curveX, 0.39, wz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        guardPosts.setMatrixAt(postIdx++, _dummy.matrix);
      }
    }
    guardPosts.instanceMatrix.needsUpdate = true;

    let shrubIdx = 0;
    for (let i = 0; i < shrubCount; i++) {
      const wz = wrapWorldZ(WORLD_WRAP_MIN + (i / shrubCount) * WORLD_WRAP_SPAN + scrollMod);
      const hiddenByTunnel = showTunnel && Math.abs(wz - tunnelWorldZ) < 48;
      const curveX = roadBendX(wz, smoothedRoadCurvature);
      const s = hiddenByTunnel ? 0.001 : 0.85 + ((i * 7) % 5) * 0.08;
      for (const ang of [0.55, -0.55]) {
        _dummy.position.set(curveX, 1.12, wz);
        _dummy.rotation.set(0, ang + ((i * 0.37) % 0.6), 0);
        _dummy.scale.set(s, s, s);
        _dummy.updateMatrix();
        medianShrubs.setMatrixAt(shrubIdx++, _dummy.matrix);
      }
    }
    medianShrubs.instanceMatrix.needsUpdate = true;

    let studIdx = 0;
    for (let i = 0; i < studZSteps; i++) {
      const wz = wrapWorldZ(WORLD_WRAP_MIN + (i / studZSteps) * WORLD_WRAP_SPAN + scrollMod);
      const curveX = roadBendX(wz, smoothedRoadCurvature);
      for (const lx of studLanes) {
        _dummy.position.set(lx + curveX, 0.025, wz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        studs.setMatrixAt(studIdx++, _dummy.matrix);
      }
    }
    studs.instanceMatrix.needsUpdate = true;

    // Hero Vehicle Rig Positioning & Dynamic Pitch / Roll / Curve Alignment
    heroRig.root.position.x = heroX;
    heroRig.root.position.y =
      currentSpeedKmh > 1 ? Math.sin(elapsedSimTime * 9.5) * 0.0045 : 0;
    heroRig.root.rotation.y = -currentSteerAngle * 0.08;

    const targetRoll = -currentSteerAngle * (currentSpeedKmh / 120) * 0.032;
    const targetPitch = isBraking
      ? -0.024
      : manualInput.throttle && currentSpeedKmh > 10
      ? 0.016
      : 0;
    currentRoll = THREE.MathUtils.damp(currentRoll, targetRoll, 9, rawDt);
    currentPitch = THREE.MathUtils.damp(currentPitch, targetPitch, 8, rawDt);
    heroRig.bodyGroup.rotation.z = currentRoll;
    heroRig.bodyGroup.rotation.x = currentPitch;

    heroRig.frontLeftPivot.rotation.y = -currentSteerAngle * 0.35;
    heroRig.frontRightPivot.rotation.y = -currentSteerAngle * 0.35;
    heroRig.steeringWheel.rotation.z = -currentSteerAngle * 0.75;

    // Headlights, Volumetric Beams & Brake Glow
    const wantHeadlightsOn =
      currentState.timeOfDay === 'night' || inTunnel || currentState.timeOfDay === 'golden';
    heroRig.headlightLightL.intensity = THREE.MathUtils.damp(
      heroRig.headlightLightL.intensity,
      wantHeadlightsOn ? 44 : 6,
      6,
      rawDt
    );
    heroRig.headlightLightR.intensity = THREE.MathUtils.damp(
      heroRig.headlightLightR.intensity,
      wantHeadlightsOn ? 44 : 6,
      6,
      rawDt
    );
    const beamMat = heroRig.headlightBeamL.material as THREE.MeshBasicMaterial;
    beamMat.opacity = THREE.MathUtils.damp(
      beamMat.opacity,
      currentState.timeOfDay === 'night' || inTunnel ? 0.14 : 0.0,
      5,
      rawDt
    );

    heroRig.brakeLightMat.emissiveIntensity = THREE.MathUtils.damp(
      heroRig.brakeLightMat.emissiveIntensity,
      isBraking || currentSpeedKmh < 2 ? 3.6 : 0.85,
      10,
      rawDt
    );
    heroRig.brakeLightGlow.intensity = THREE.MathUtils.damp(
      heroRig.brakeLightGlow.intensity,
      isBraking ? 18 : 0.5,
      10,
      rawDt
    );

    // Wheel spin rotation (Hero)
    const wheelSpin = worldSpeedUnits * dt * 2.8;
    for (const w of heroRig.wheels) {
      w.rotation.x -= wheelSpin;
    }

    // Bend trajectory ribbons to match road curve
    const trajPosAttr = gnssTrajectory.geometry.getAttribute('position') as THREE.BufferAttribute;
    const trajArr = trajPosAttr.array as Float32Array;
    for (let i = 0; i < trajData.baseX.length; i++) {
      const worldZ = trajData.baseZ[i] + 17;
      trajArr[i * 3] = trajData.baseX[i] + roadBendX(worldZ, smoothedRoadCurvature);
    }
    trajPosAttr.needsUpdate = true;
    gnssTrajectory.position.x = heroX;
    imuTrajectory.position.x = heroX;
    v2xWaveRing.position.x = heroX;

    // Traffic Actor Updates (Curve-Aligned + Spinning Wheels + Volumetric 3D V2V Links)
    for (const actor of trafficActors) {
      const relSpeed =
        actor.direction === -1
          ? worldSpeedUnits * 0.18 + actor.speedOffset * 0.1
          : -worldSpeedUnits * 1.45;
      actor.rig.root.position.z += relSpeed * dt;
      if (actor.rig.root.position.z > 145) actor.rig.root.position.z = -175;
      if (actor.rig.root.position.z < -180) actor.rig.root.position.z = 140;

      const az = actor.rig.root.position.z;
      const curveX = roadBendX(az, smoothedRoadCurvature);
      actor.rig.root.position.x = actor.laneX + curveX;
      const slopeYaw = -Math.atan(roadBendSlope(az, smoothedRoadCurvature));
      actor.rig.root.rotation.y = (actor.direction === 1 ? Math.PI : 0) + slopeYaw;

      // Spin all traffic wheels proportionally
      const trafficWorldSpeed =
        actor.direction === -1 ? worldSpeedUnits * 0.82 - actor.speedOffset * 0.1 : worldSpeedUnits * 0.95;
      const actorSpin = trafficWorldSpeed * dt * 2.2;
      for (const tw of actor.rig.wheels) {
        tw.rotation.x -= actorSpin;
      }

      actor.rig.headlightMat.emissiveIntensity = wantHeadlightsOn ? 3.2 : 1.5;
      actor.rig.taillightMat.emissiveIntensity = wantHeadlightsOn ? 2.4 : 1.3;

      // Volumetric 3D V2V Sidelink Beam
      const distToHero = actor.rig.root.position.distanceTo(heroRig.root.position);
      if (distToHero < 34 && phase !== 'startup') {
        actor.v2vMat.opacity = THREE.MathUtils.clamp((1 - distToHero / 34) * 0.55, 0, 0.55);
        _vec3B.set(heroX, 1.35, -0.64);
        _vec3C.set(actor.rig.root.position.x, 1.4, az);
        const midX = (_vec3B.x + _vec3C.x) * 0.5;
        const midY = (_vec3B.y + _vec3C.y) * 0.5 + 0.6;
        const midZ = (_vec3B.z + _vec3C.z) * 0.5;
        actor.v2vBeam.position.set(midX, midY, midZ);
        actor.v2vBeam.scale.set(1, _vec3B.distanceTo(_vec3C), 1);
        _quatScratch.setFromUnitVectors(_upAxis, _vec3C.clone().sub(_vec3B).normalize());
        actor.v2vBeam.quaternion.copy(_quatScratch);
      } else {
        actor.v2vMat.opacity = 0;
      }
    }

    // Cutaway body transparency logic (clean opaque rendering when closed)
    const wantCutaway =
      currentState.cameraPreset === 'cockpit'
        ? currentState.cutawayActive
        : currentState.cutawayActive ||
          phase === 'startup' ||
          phase === 'privacy' ||
          phase === 'tamper';
    currentCutaway = THREE.MathUtils.damp(currentCutaway, wantCutaway ? 1 : 0, 5.5, rawDt);
    const cutawayOpen = currentCutaway > 0.02;

    for (const mesh of heroRig.bodyParts) {
      const m = mesh.material as THREE.Material & { opacity: number; transparent: boolean; depthWrite: boolean };
      if (m.transparent !== cutawayOpen) {
        m.transparent = cutawayOpen;
        m.depthWrite = !cutawayOpen;
        m.needsUpdate = true;
      }
      m.opacity = cutawayOpen ? THREE.MathUtils.lerp(1, 0.14, currentCutaway) : 1;
    }
    for (const mesh of heroRig.glassParts) {
      const m = mesh.material as THREE.Material & { opacity: number };
      const baseGlassOp =
        currentState.cameraPreset === 'cockpit' ? 0.15 : isSoftwareGl ? 0.36 : 0.78;
      m.opacity = THREE.MathUtils.lerp(baseGlassOp, 0.09, currentCutaway);
    }

    // OBU Internal Simulation (Tamper & Vault)
    heroRig.obuVault.rotation.y += rawDt * (phase === 'privacy' ? 2.0 : 0.8);
    heroRig.obuAntennaCover.visible = tamper === 'antenna';

    if (tamper === 'power') {
      heroRig.obuPowerCable.position.x = 0.16;
      heroRig.obuPowerCableMat.color.setHex(0xef4444);
      heroRig.obuBatteryMat.emissive.setHex(0xf59e0b);
      heroRig.obuBatteryMat.emissiveIntensity = 2.6;
    } else {
      heroRig.obuPowerCable.position.x = 0;
      heroRig.obuPowerCableMat.color.setHex(0x334155);
      heroRig.obuBatteryMat.emissive.setHex(0x059669);
      heroRig.obuBatteryMat.emissiveIntensity = 0.9;
    }

    if (tamper === 'casing') {
      heroRig.obuLid.position.y = THREE.MathUtils.damp(heroRig.obuLid.position.y, 0.105, 6, rawDt);
      heroRig.obuLid.rotation.z = THREE.MathUtils.damp(heroRig.obuLid.rotation.z, 0.25, 6, rawDt);
    } else {
      heroRig.obuLid.position.y = THREE.MathUtils.damp(heroRig.obuLid.position.y, 0.032, 6, rawDt);
      heroRig.obuLid.rotation.z = THREE.MathUtils.damp(heroRig.obuLid.rotation.z, 0, 6, rawDt);
    }

    if (tamper !== 'none') {
      heroRig.obuLedMat.color.setHex(0xef4444);
      heroRig.obuLedMat.emissive.setHex(0xef4444);
    } else if (inTunnel) {
      heroRig.obuLedMat.color.setHex(0xf59e0b);
      heroRig.obuLedMat.emissive.setHex(0xf59e0b);
    } else if (phase === 'privacy') {
      heroRig.obuLedMat.color.setHex(0x10b981);
      heroRig.obuLedMat.emissive.setHex(0x10b981);
    } else {
      heroRig.obuLedMat.color.setHex(0x06b6d4);
      heroRig.obuLedMat.emissive.setHex(0x06b6d4);
    }

    // GNSS Satellites & Volumetric Beam Cones
    const gnssOccluded = inTunnel || tamper === 'antenna';
    _vec3A.set(
      heroX,
      heroRig.root.position.y + heroRig.obuAntennaTipPos.y,
      heroRig.root.position.z + heroRig.obuAntennaTipPos.z
    );

    satellites.forEach((sat, idx) => {
      sat.group.position.x = sat.basePos.x + Math.sin(elapsedSimTime * 0.35 + idx) * 2.2;
      sat.group.position.z = sat.basePos.z + Math.cos(elapsedSimTime * 0.28 + idx * 1.4) * 2.5;
      sat.group.lookAt(_vec3A);

      _vec3B.set(sat.group.position.x, sat.group.position.y - 0.85, sat.group.position.z);
      const dist = _vec3B.distanceTo(_vec3A);
      sat.beamMesh.position.lerpVectors(_vec3B, _vec3A, 0.5);
      sat.beamMesh.scale.set(1, dist, 1);
      _quatScratch.setFromUnitVectors(_upAxis, _vec3B.clone().sub(_vec3A).normalize());
      sat.beamMesh.quaternion.copy(_quatScratch);

      const targetBeamOp = gnssOccluded ? 0.015 : 0.2;
      sat.beamMat.opacity = THREE.MathUtils.damp(sat.beamMat.opacity, targetBeamOp, 6, rawDt);
    });

    gnssTrajectoryMat.opacity = THREE.MathUtils.damp(
      gnssTrajectoryMat.opacity,
      gnssOccluded || phase === 'startup' ? 0.05 : 0.62,
      5,
      rawDt
    );
    imuTrajectoryMat.opacity = THREE.MathUtils.damp(
      imuTrajectoryMat.opacity,
      gnssOccluded && phase !== 'startup' ? 0.82 : 0.0,
      5,
      rawDt
    );

    // 5G V2X Hexagonal Waves
    const waveScale = 0.75 + ((elapsedSimTime * 0.72) % 1.45);
    v2xWaveRing.scale.set(waveScale, waveScale, 1);
    v2xWaveRingMat.opacity = Math.max(0, 0.6 * (1 - (waveScale - 0.75) / 1.45));
    v2xWaveRingMat.color.setHex(
      tamper !== 'none' ? 0xef4444 : phase === 'privacy' ? 0x10b981 : 0x38bdf8
    );

    // Closest RSU Packet Transmission
    let closestRsuPos = _vec3B.set(-14.1, 8.2, -20);
    let minDist = Infinity;
    for (const rsu of v2xUnits) {
      const wz = wrapWorldZ(rsu.baseZ + scrollZ);
      const d = Math.abs(wz);
      if (d < minDist) {
        minDist = d;
        closestRsuPos = _vec3C.set(rsu.baseX + roadBendX(wz, smoothedRoadCurvature), 8.2, wz);
      }
    }

    const showPacket =
      phase === 'privacy' ||
      tamper !== 'none' ||
      phase === 'highway' ||
      phase === 'startup' ||
      scenario === 'corridor';
    packetOrb.visible = showPacket;
    packetLinkMesh.visible = showPacket;
    if (showPacket) {
      const prevProg = packetProgress;
      packetProgress = (packetProgress + rawDt * (tamper !== 'none' ? 1.4 : 0.65)) % 1;
      if (packetProgress < prevProg) v2xPacketsSent += 1;

      packetOrb.position.lerpVectors(_vec3A, closestRsuPos, packetProgress);
      const col = tamper !== 'none' ? 0xef4444 : phase === 'privacy' ? 0x10b981 : 0x38bdf8;
      packetMat.color.setHex(col);
      packetLinkMat.color.setHex(col);
      packetLinkMat.opacity = tamper !== 'none' ? 0.72 : 0.36;

      const linkDist = _vec3A.distanceTo(closestRsuPos);
      packetLinkMesh.position.lerpVectors(_vec3A, closestRsuPos, 0.5);
      packetLinkMesh.scale.set(1, linkDist, 1);
      _quatScratch.setFromUnitVectors(_upAxis, closestRsuPos.clone().sub(_vec3A).normalize());
      packetLinkMesh.quaternion.copy(_quatScratch);
    }

    // Atmospheric Exposure, Sky Dome & Lighting
    const tc = timeConfigs[currentState.timeOfDay];
    const targetExposure = inTunnel ? 0.85 : tc.exposure;
    renderer.toneMappingExposure = THREE.MathUtils.damp(
      renderer.toneMappingExposure,
      targetExposure,
      3.2,
      rawDt
    );

    const skyLerp = 1 - Math.exp(-3.5 * rawDt);
    _colorTarget.setHex(inTunnel ? 0x0b101b : tc.fogColor);
    (scene.background as THREE.Color).lerp(_colorTarget, skyLerp);
    fog.color.copy(scene.background as THREE.Color);

    skyUniforms.topColor.value.lerp(_colorTarget.setHex(inTunnel ? 0x050811 : tc.skyTop), skyLerp);
    skyUniforms.horizonColor.value.lerp(_colorTarget.setHex(inTunnel ? 0x0b101b : tc.skyHorizon), skyLerp);
    skyUniforms.sunGlow.value = THREE.MathUtils.damp(skyUniforms.sunGlow.value, inTunnel ? 0 : tc.sunGlow, 3.5, rawDt);
    skyDome.visible = !inTunnel;
    cloudPlane.visible = !inTunnel && currentState.timeOfDay !== 'night';
    cloudMat.opacity = THREE.MathUtils.damp(
      cloudMat.opacity,
      currentState.timeOfDay === 'golden' ? 0.5 : 0.65,
      3.0,
      rawDt
    );
    if (bloomPass) {
      bloomPass.strength = THREE.MathUtils.damp(
        bloomPass.strength,
        currentState.timeOfDay === 'night' || inTunnel ? 0.45 : 0.25,
        3.5,
        rawDt
      );
    }

    _colorTarget.setHex(tc.keyColor);
    keyLight.color.lerp(_colorTarget, skyLerp);
    keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, inTunnel ? 0.35 : tc.keyInt, 3.5, rawDt);

    _colorTarget.setHex(tc.hemiSky);
    hemiLight.color.lerp(_colorTarget, skyLerp);
    hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, inTunnel ? 0.35 : tc.hemiInt, 3.5, rawDt);

    for (const lm of streetLampMats) {
      lm.emissiveIntensity = THREE.MathUtils.damp(lm.emissiveIntensity, tc.lampInt, 3.5, rawDt);
    }

    // Camera Presets
    let preset = currentState.cameraPreset;
    if (
      preset === 'follow' &&
      (phase === 'startup' || phase === 'privacy' || phase === 'tamper')
    ) {
      preset = 'obu';
    } else if (phase === 'scale' && preset === 'follow') {
      preset = 'aerial';
    }

    if (preset === 'cockpit') {
      controls.enabled = false;
      const speedBob = currentSpeedKmh > 2 ? Math.sin(elapsedSimTime * 11) * 0.003 : 0;
      _camTargetPos.set(heroX + 0.36, 1.18 + speedBob, 0.14);
      _camTargetLook.set(
        heroX + 0.32 + currentSteerAngle * 3.8 + roadBendX(-18, smoothedRoadCurvature),
        1.04 - currentPitch * 4.2,
        -18
      );
      const alpha = 1 - Math.exp(-12 * rawDt);
      camera.position.lerp(_camTargetPos, alpha);
      controls.target.lerp(_camTargetLook, alpha);
    } else {
      controls.enabled = true;
      if (
        transitionActive ||
        preset === 'orbital' ||
        (preset === 'follow' && !userControlling)
      ) {
        if (preset === 'obu') {
          _camTargetPos.set(heroX + 1.25, 1.72, -2.05);
          _camTargetLook.set(heroX, 1.32, -0.64);
        } else if (preset === 'orbital') {
          const ang = elapsedSimTime * 0.22;
          _camTargetPos.set(heroX + Math.cos(ang) * 8.6, 2.75, Math.sin(ang) * 8.6);
          _camTargetLook.set(heroX - 0.55, 0.52, 0);
        } else if (preset === 'aerial') {
          _camTargetPos.set(-16, 38, 35);
          _camTargetLook.set(roadBendX(-20, smoothedRoadCurvature), 0.5, -20);
        } else if (preset === 'tunnel') {
          _camTargetPos.set(heroX + 0.5, 2.2, 5.0);
          _camTargetLook.set(heroX + roadBendX(-40, smoothedRoadCurvature), 1.8, -40);
        } else {
          _camTargetPos.set(heroX + currentSteerAngle * 0.65 + 2.35, 2.15, 6.75);
          _camTargetLook.set(heroX + roadBendX(-10, smoothedRoadCurvature) * 0.4, 0.45, -8.5);
        }

        const lambda = preset === 'follow' ? 6.5 : 4.2;
        const alpha = 1 - Math.exp(-lambda * rawDt);
        camera.position.lerp(_camTargetPos, alpha);
        controls.target.lerp(_camTargetLook, alpha);

        if (
          camera.position.distanceTo(_camTargetPos) < 0.08 &&
          preset !== 'orbital' &&
          preset !== 'follow'
        ) {
          transitionActive = false;
        }
      }
    }

    controls.update();
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    // High-Fidelity Telemetry Broadcast (~10 Hz)
    if (now - lastTelemetryPush > 100) {
      lastTelemetryPush = now;
      const fee = accumulatedDistanceKm * currentState.corridor.tariffPerKmInr;
      const speedShown = Math.round(
        currentSpeedKmh +
          (currentSpeedKmh > 5 && currentState.driveMode === 'autopilot'
            ? Math.sin(elapsedSimTime * 1.3) * 1.2
            : 0)
      );
      const laneLabel =
        heroX < -13.6
          ? 'Service Road (Toll-Free)'
          : heroX < -10.2
          ? 'Exit Ramp Lane'
          : heroX > -5.8
          ? 'Fast Lane (L1)'
          : 'Cruise Lane (L2)';
      const steeringDeg = Math.round(currentSteerAngle * 28);

      const distSignalFactor = Math.min(8, Math.round(minDist * 0.14));
      const obuSignalDbm =
        tamper === 'power'
          ? -96
          : tamper === 'antenna'
          ? -108
          : inTunnel
          ? -78 - Math.round(Math.abs(Math.sin(elapsedSimTime * 2)) * 4)
          : -63 - distSignalFactor - Math.round(Math.sin(elapsedSimTime * 1.7) * 2);

      const obuSnrDb =
        tamper !== 'none'
          ? 7.2
          : inTunnel
          ? 18.5
          : Number((34.8 - distSignalFactor * 0.4 + Math.cos(elapsedSimTime) * 0.8).toFixed(1));

      const gnssAccuracyMeters =
        tamper === 'antenna'
          ? 48.0
          : inTunnel
          ? 4.6
          : Number((1.6 + Math.abs(Math.sin(elapsedSimTime * 0.8)) * 0.4).toFixed(1));

      const gnssHdop =
        tamper === 'antenna'
          ? 8.4
          : inTunnel
          ? 2.8
          : Number((0.68 + Math.abs(Math.cos(elapsedSimTime * 0.7)) * 0.12).toFixed(2));

      const gnssSatellitesLocked = tamper === 'antenna' ? 0 : inTunnel ? 2 : 24;
      const navicSatellitesLocked = tamper === 'antenna' ? 0 : inTunnel ? 0 : 7;
      const gpsSatellitesLocked = tamper === 'antenna' ? 0 : inTunnel ? 2 : 12;

      const v2xLatencyMs =
        tamper !== 'none'
          ? 2
          : inTunnel
          ? 8 + Math.round(Math.abs(Math.sin(elapsedSimTime * 3)) * 2)
          : 3 + Math.round(Math.abs(Math.sin(elapsedSimTime * 2.1)) * 2);

      const v2xJitterMs =
        tamper !== 'none'
          ? 0.2
          : inTunnel
          ? 1.1
          : Number((0.3 + Math.abs(Math.cos(elapsedSimTime * 2.6)) * 0.25).toFixed(2));

      textures.updateCockpitDisplays({
        speedKmh: speedShown,
        tolledDistanceKm: accumulatedDistanceKm,
        calculatedFeeInr: fee,
        inTunnel,
        tamperAlert: tamper !== 'none',
        v2xLatencyMs,
        corridorCode: currentState.corridor.code,
        laneLabel,
        steeringNorm: currentSteerAngle,
        obuSignalDbm,
        gnssAccuracyMeters,
      });

      const gnssStatus =
        tamper === 'antenna'
          ? 'Tamper Occluded'
          : inTunnel
          ? 'Occluded (IMU Dead Reckoning)'
          : 'Simulated GNSS Fix';

      const navicStatus =
        tamper === 'antenna'
          ? 'Tamper Cut'
          : inTunnel
          ? 'Signal Occluded'
          : 'Simulated L5 Lock';

      const obuStatus =
        tamper !== 'none'
          ? 'Tamper Alarm'
          : inTunnel
          ? 'IMU Fallback Active'
          : phase === 'privacy'
          ? 'Encrypted Vault Active'
          : 'Operational (Enclave Active)';

      const geofenceStatus =
        isOnNonTollableRoad
          ? 'Exit Reconciled'
          : scenario === 'corridor' && accumulatedDistanceKm < 2.0
          ? 'Entry Detected'
          : 'Active Toll Zone';

      const roadClassification =
        heroX < -13.6
          ? 'SERVICE_ROAD'
          : scenario === 'service_exit' && heroX < -8.0
          ? 'EXIT_RAMP'
          : 'TOLLABLE_HIGHWAY';

      onTelemetryUpdate({
        phase,
        scenario,
        vehicleId: 'DL 01 GT 4821',
        vehicleModel: 'VW Virtus GT · Deep Black Pearl',
        speedKmh: speedShown,
        tolledDistanceKm: Number(accumulatedDistanceKm.toFixed(2)),
        distanceTravelledKm: Number(accumulatedDistanceKm.toFixed(2)),
        nonTollableDistanceKm: Number(nonTollableDistanceKm.toFixed(2)),
        tollTrackingActive: !isOnNonTollableRoad && tamper === 'none' && phase !== 'startup',
        roadClassification,
        tollState: isOnNonTollableRoad ? 'NON_TOLLABLE_ROAD' : tamper !== 'none' ? 'DEVICE_TAMPERED' : 'TOLL_TRACKING_ACTIVE',
        calculatedFeeInr: Number(fee.toFixed(2)),
        tollAmountInr: Number(fee.toFixed(2)),
        anonymousToken: 'TKN-8F3A-91C2',
        highwayName: currentState.corridor.name,
        highwayCode: currentState.corridor.code,
        gnssStatus,
        navicStatus,
        obuStatus,
        gnssConstellations: gnssOccluded
          ? ['IMU Extended Kalman Filter (EKF)']
          : ['NavIC L5/S', 'GPS L1/L5', 'Galileo E1', 'GLONASS'],
        gnssAccuracyMeters,
        gnssHdop,
        gnssSatellitesLocked,
        navicSatellitesLocked,
        gpsSatellitesLocked,
        inTunnel,
        deadReckoningActive: gnssOccluded && phase !== 'startup',
        imuAx: Number((currentPitch * 9.8).toFixed(2)),
        imuAy: Number((currentRoll * 9.8).toFixed(2)),
        imuYawRate: Number((currentSteerAngle * 12.5).toFixed(1)),
        v2xLinkMode:
          tamper !== 'none'
            ? '5G Priority Alert'
            : inTunnel
            ? '5G PC5 Sidelink'
            : '5G Uu + PC5',
        v2xLatencyMs,
        v2xJitterMs,
        v2xPacketsSent,
        obuSignalDbm,
        obuSnrDb,
        heartbeatStatus: tamper !== 'none' ? 'Tamper Alert' : 'Healthy',
        backupBatteryPercent: tamper === 'power' ? 94 : 100,
        tamperMode: tamper,
        mapMatchConfidence: inTunnel ? 98.8 : 99.7,
        geofenceStatus,
        settlementState:
          tamper === 'casing'
            ? 'RC Flagged'
            : phase === 'privacy'
            ? 'Encrypted Packet Sent'
            : phase === 'startup'
            ? 'Active Session'
            : 'Local Vault Locked',
        driveMode: currentState.driveMode,
        laneLabel,
        steeringDeg,
        brakeActive: isBraking,
        gpsPosition: roadPose.position,
        altitudeM: roadPose.altitudeM,
        headingDeg: roadPose.headingDeg,
      });
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    applyState,
    setManualInput,
    jumpToTunnel,
    jumpToTunnelExit,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      composer?.dispose();
      textures.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
