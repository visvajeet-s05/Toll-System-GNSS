import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { ProceduralTextureSet } from './textures';

export interface HeroVehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  bodyParts: THREE.Mesh[];
  glassParts: THREE.Mesh[];
  wheels: THREE.Group[];
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  steeringWheel: THREE.Group;
  headlightMat: THREE.MeshStandardMaterial;
  drlMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightLightL: THREE.SpotLight;
  headlightLightR: THREE.SpotLight;
  headlightBeamL: THREE.Mesh;
  headlightBeamR: THREE.Mesh;
  brakeLightGlow: THREE.PointLight;
  obuGroup: THREE.Group;
  obuCasing: THREE.Mesh;
  obuLid: THREE.Mesh;
  obuLedMat: THREE.MeshStandardMaterial;
  obuVault: THREE.Mesh;
  obuVaultMat: THREE.MeshStandardMaterial;
  obuBattery: THREE.Mesh;
  obuBatteryMat: THREE.MeshStandardMaterial;
  obuPowerCable: THREE.Mesh;
  obuPowerCableMat: THREE.MeshStandardMaterial;
  obuAntennaCover: THREE.Mesh;
  obuAntennaTipPos: THREE.Vector3;
  contactShadow: THREE.Mesh;
}

export interface TrafficVehicleRig {
  root: THREE.Group;
  wheels: THREE.Group[];
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
}

interface BodyStation {
  z: number;
  halfW: number;
  rockerY: number;
  lowerFlareW: number;
  beltY: number;
  crownY: number;
}

interface CabinStation {
  z: number;
  baseW: number;
  topW: number;
  baseY: number;
  topY: number;
}

function sampleStationSpline(
  stations: BodyStation[],
  z: number
): Omit<BodyStation, 'z'> {
  if (z <= stations[0].z) return stations[0];
  if (z >= stations[stations.length - 1].z) return stations[stations.length - 1];

  let idx = 0;
  for (let i = 0; i < stations.length - 1; i++) {
    if (z >= stations[i].z && z <= stations[i + 1].z) {
      idx = i;
      break;
    }
  }
  const s0 = stations[Math.max(0, idx - 1)];
  const s1 = stations[idx];
  const s2 = stations[idx + 1];
  const s3 = stations[Math.min(stations.length - 1, idx + 2)];
  const span = Math.max(1e-5, s2.z - s1.z);
  const t = (z - s1.z) / span;
  const t2 = t * t;
  const t3 = t2 * t;

  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

  return {
    halfW: cr(s0.halfW, s1.halfW, s2.halfW, s3.halfW),
    rockerY: cr(s0.rockerY, s1.rockerY, s2.rockerY, s3.rockerY),
    lowerFlareW: cr(s0.lowerFlareW, s1.lowerFlareW, s2.lowerFlareW, s3.lowerFlareW),
    beltY: cr(s0.beltY, s1.beltY, s2.beltY, s3.beltY),
    crownY: cr(s0.crownY, s1.crownY, s2.crownY, s3.crownY),
  };
}

/**
 * Generates a high-density Catmull-Rom automotive body with semicircular wheel-arch cutouts,
 * flared fender lips, verified outward winding, and split crease normals (toCreasedNormals)
 * so stamped character lines remain razor-sharp while curves stay smooth.
 */
function createSculptedBodyGeometry(
  controlStations: BodyStation[],
  axles?: Array<{ z: number; centerY: number; archRadius: number }>,
  zSlices = 72
): THREE.BufferGeometry {
  const zMin = controlStations[0].z;
  const zMax = controlStations[controlStations.length - 1].z;

  const zList: number[] = [];
  for (let i = 0; i <= zSlices; i++) {
    zList.push(zMin + ((zMax - zMin) * i) / zSlices);
  }
  zList.sort((a, b) => a - b);

  const ptsPerStation = 14;
  const n = zList.length;
  const positions = new Float32Array((n * ptsPerStation + 2) * 3);

  for (let i = 0; i < n; i++) {
    const z = zList[i];
    const base = sampleStationSpline(controlStations, z);
    let rockerY = base.rockerY;
    let archFlare = 0;

    if (axles) {
      for (const ax of axles) {
        const dz = Math.abs(z - ax.z);
        if (dz < ax.archRadius) {
          const archH = ax.centerY + Math.sqrt(Math.max(0, ax.archRadius * ax.archRadius - dz * dz));
          if (archH > rockerY) {
            rockerY = Math.min(base.beltY - 0.08, archH);
          }
        }
        const lipSpan = ax.archRadius + 0.1;
        if (dz < lipSpan) {
          archFlare = Math.max(archFlare, 0.026 * Math.cos((dz / lipSpan) * (Math.PI * 0.5)));
        }
      }
    }

    const hw = base.halfW + archFlare * 0.65;
    const lw = base.lowerFlareW + archFlare;
    const sillW = hw * 0.74;
    const lowerSideY = rockerY + (base.beltY - rockerY) * 0.25;
    const midSideY = rockerY + (base.beltY - rockerY) * 0.68;
    const upperShoulderY = base.beltY + (base.crownY - base.beltY) * 0.62;

    const ring: Array<[number, number]> = [
      [sillW, rockerY],
      [lw * 0.96, lowerSideY],
      [lw, midSideY],
      [hw, base.beltY],
      [hw * 0.85, upperShoulderY],
      [hw * 0.45, base.crownY - 0.012],
      [0, base.crownY],
      [-hw * 0.45, base.crownY - 0.012],
      [-hw * 0.85, upperShoulderY],
      [-hw, base.beltY],
      [-lw, midSideY],
      [-lw * 0.96, lowerSideY],
      [-sillW, rockerY],
      [0, Math.min(rockerY, base.rockerY)],
    ];

    for (let j = 0; j < ptsPerStation; j++) {
      const idx = (i * ptsPerStation + j) * 3;
      positions[idx] = ring[j][0];
      positions[idx + 1] = ring[j][1];
      positions[idx + 2] = z;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < ptsPerStation; j++) {
      const nextJ = (j + 1) % ptsPerStation;
      const a = i * ptsPerStation + j;
      const b = i * ptsPerStation + nextJ;
      const c = (i + 1) * ptsPerStation + j;
      const d = (i + 1) * ptsPerStation + nextJ;
      indices.push(a, b, c, b, d, c);
    }
  }

  const frontCenterIdx = n * ptsPerStation;
  const rearCenterIdx = frontCenterIdx + 1;
  const s0 = controlStations[0];
  positions[frontCenterIdx * 3] = 0;
  positions[frontCenterIdx * 3 + 1] = (s0.rockerY + s0.beltY) * 0.5;
  positions[frontCenterIdx * 3 + 2] = s0.z - 0.025;

  const sLast = controlStations[controlStations.length - 1];
  positions[rearCenterIdx * 3] = 0;
  positions[rearCenterIdx * 3 + 1] = (sLast.rockerY + sLast.beltY) * 0.5;
  positions[rearCenterIdx * 3 + 2] = sLast.z + 0.025;

  for (let j = 0; j < ptsPerStation; j++) {
    const nextJ = (j + 1) % ptsPerStation;
    indices.push(frontCenterIdx, nextJ, j);
    const base = (n - 1) * ptsPerStation;
    indices.push(rearCenterIdx, base + j, base + nextJ);
  }

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  rawGeo.setIndex(indices);
  return toCreasedNormals(rawGeo, Math.PI / 5.5);
}

function createSculptedGreenhouseGeometry(
  stations: CabinStation[],
  creaseAngle = Math.PI / 4
): THREE.BufferGeometry {
  const ptsPerStation = 7;
  const n = stations.length;
  const positions = new Float32Array(n * ptsPerStation * 3);

  for (let i = 0; i < n; i++) {
    const s = stations[i];
    const midW = (s.baseW + s.topW) * 0.53;
    const midY = (s.baseY + s.topY) * 0.52;
    const ring: Array<[number, number]> = [
      [s.baseW, s.baseY],
      [midW, midY],
      [s.topW, s.topY],
      [0, s.topY + 0.024],
      [-s.topW, s.topY],
      [-midW, midY],
      [-s.baseW, s.baseY],
    ];
    for (let j = 0; j < ptsPerStation; j++) {
      const idx = (i * ptsPerStation + j) * 3;
      positions[idx] = ring[j][0];
      positions[idx + 1] = ring[j][1];
      positions[idx + 2] = s.z;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < ptsPerStation - 1; j++) {
      const a = i * ptsPerStation + j;
      const b = a + 1;
      const c = (i + 1) * ptsPerStation + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  rawGeo.setIndex(indices);
  return toCreasedNormals(rawGeo, creaseAngle);
}

/**
 * Multi-part automotive wheel assembly with real tire tread bump map,
 * diamond-cut twin-spoke alloy rim, lug bolts, ventilated brake rotor, and caliper.
 */
export function createWheelAssembly(
  radius: number,
  width: number,
  isLeft: boolean,
  darkAlloy = false,
  withRedCaliper = false,
  isTruck = false,
  textures?: ProceduralTextureSet
): THREE.Group {
  const wheel = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0f1217,
    bumpMap: textures?.tireTreadBump ?? null,
    bumpScale: 0.015,
    roughness: 0.88,
    metalness: 0.05,
  });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, isTruck ? 26 : 36);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheel.add(tire);

  const sidewallMat = new THREE.MeshStandardMaterial({
    color: 0x161a21,
    roughness: 0.72,
    metalness: 0.06,
  });
  const sideGeo = new THREE.TorusGeometry(radius * 0.77, width * 0.16, 12, isTruck ? 24 : 32);
  sideGeo.rotateY(Math.PI / 2);
  const sideOuter = new THREE.Mesh(sideGeo, sidewallMat);
  sideOuter.position.x = isLeft ? -width * 0.37 : width * 0.37;
  wheel.add(sideOuter);

  if (!isTruck) {
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.24,
      metalness: 0.92,
    });
    const rotorGeo = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width * 0.14, 22);
    rotorGeo.rotateZ(Math.PI / 2);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = isLeft ? -width * 0.12 : width * 0.12;
    wheel.add(rotor);

    if (withRedCaliper) {
      const caliperMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        roughness: 0.28,
        metalness: 0.55,
      });
      const caliper = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.26, radius * 0.26, radius * 0.18),
        caliperMat
      );
      caliper.position.set(isLeft ? -width * 0.16 : width * 0.16, radius * 0.3, radius * 0.25);
      wheel.add(caliper);
    }
  }

  const rimMat = new THREE.MeshStandardMaterial({
    color: darkAlloy ? 0x323b4a : isTruck ? 0x526074 : 0xe2e8f0,
    roughness: darkAlloy ? 0.18 : isTruck ? 0.38 : 0.14,
    metalness: isTruck ? 0.78 : 0.94,
  });

  const rimRingGeo = new THREE.TorusGeometry(radius * 0.63, 0.022, 10, 30);
  rimRingGeo.rotateY(Math.PI / 2);
  const rimRing = new THREE.Mesh(rimRingGeo, rimMat);
  rimRing.position.x = isLeft ? -width * 0.45 : width * 0.45;
  wheel.add(rimRing);

  const spokeGeo = new THREE.BoxGeometry(0.018, radius * 1.18, 0.028);
  const spokeCount = isTruck ? 6 : 5;
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = isLeft ? -width * 0.44 : width * 0.44;
    spoke.rotation.x = (i * Math.PI) / spokeCount;
    wheel.add(spoke);
  }

  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.22,
    metalness: 0.88,
  });
  const hubGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, width + 0.02, 16);
  hubGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(hubGeo, hubMat));

  // 5 Chrome Lug Bolts
  const boltGeo = new THREE.CylinderGeometry(0.012, 0.012, width * 0.15, 6);
  boltGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5;
    const bolt = new THREE.Mesh(boltGeo, rimMat);
    bolt.position.set(
      isLeft ? -width * 0.46 : width * 0.46,
      Math.cos(ang) * radius * 0.23,
      Math.sin(ang) * radius * 0.23
    );
    wheel.add(bolt);
  }

  return wheel;
}

/**
 * Hero Vehicle: Volkswagen Virtus GT Fastback Sedan (RHD Indian Spec)
 * Creased-normal stamped panels, flared wheel-arch moldings, honeycomb grille,
 * clear-lens projector headlamps, smoked LED tail-lights, ORVMs, windshield wipers,
 * RHD interior, and windshield-mounted high-security OBU enclave.
 */
export function createVirtusGT(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): HeroVehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyParts: THREE.Mesh[] = [];
  const glassParts: THREE.Mesh[] = [];

  const shadowGeo = new THREE.PlaneGeometry(2.5, 5.1);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowTexture,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.024;
  root.add(contactShadow);

  const blackPearlMat = new THREE.MeshPhysicalMaterial({
    color: 0x05070b,
    roughness: 0.16,
    metalness: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 0.5,
  });

  const glossBlackTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x05070b,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 1.0,
    envMapIntensity: 0.5,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    map: textures.grilleMeshTexture,
    roughness: 0.72,
    metalness: 0.25,
  });

  const matteTrimMat = new THREE.MeshStandardMaterial({
    color: 0x10141c,
    roughness: 0.86,
    metalness: 0.08,
  });

  const wheelWellMat = new THREE.MeshStandardMaterial({
    color: 0x040507,
    roughness: 0.96,
    metalness: 0.0,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.1,
    metalness: 0.96,
    envMapIntensity: 0.95,
  });

  const gtRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.4,
    roughness: 0.24,
    metalness: 0.4,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091322,
    roughness: 0.03,
    metalness: 0.12,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.62 : 0.84,
    ior: 1.52,
    clearcoat: 1.0,
    envMapIntensity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const clearLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.04,
    metalness: 0.05,
    transparent: true,
    opacity: 0.35,
    clearcoat: 1.0,
  });

  // 1. Stamped Lower Body Hull with Creased Character Lines & Semicircular Wheel-Arch Cutouts
  const lowerStations: BodyStation[] = [
    { z: -2.28, halfW: 0.72, rockerY: 0.22, lowerFlareW: 0.74, beltY: 0.52, crownY: 0.64 },
    { z: -2.14, halfW: 0.84, rockerY: 0.21, lowerFlareW: 0.86, beltY: 0.74, crownY: 0.8 },
    { z: -1.72, halfW: 0.87, rockerY: 0.21, lowerFlareW: 0.89, beltY: 0.84, crownY: 0.89 },
    { z: -1.35, halfW: 0.88, rockerY: 0.21, lowerFlareW: 0.91, beltY: 0.88, crownY: 0.92 },
    { z: -0.96, halfW: 0.88, rockerY: 0.21, lowerFlareW: 0.89, beltY: 0.92, crownY: 0.95 },
    { z: 0.0, halfW: 0.88, rockerY: 0.21, lowerFlareW: 0.89, beltY: 0.95, crownY: 0.96 },
    { z: 0.9, halfW: 0.88, rockerY: 0.21, lowerFlareW: 0.9, beltY: 0.97, crownY: 0.98 },
    { z: 1.3, halfW: 0.88, rockerY: 0.22, lowerFlareW: 0.91, beltY: 0.99, crownY: 1.0 },
    { z: 1.78, halfW: 0.85, rockerY: 0.24, lowerFlareW: 0.87, beltY: 1.02, crownY: 1.05 },
    { z: 2.18, halfW: 0.79, rockerY: 0.28, lowerFlareW: 0.81, beltY: 1.01, crownY: 1.04 },
    { z: 2.28, halfW: 0.71, rockerY: 0.31, lowerFlareW: 0.73, beltY: 0.88, crownY: 0.94 },
  ];
  const axles = [
    { z: -1.35, centerY: 0.34, archRadius: 0.41 },
    { z: 1.3, centerY: 0.34, archRadius: 0.41 },
  ];
  const lowerHull = new THREE.Mesh(createSculptedBodyGeometry(lowerStations, axles, 76), blackPearlMat);
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  bodyGroup.add(lowerHull);
  bodyParts.push(lowerHull);

  // Underbody & Inner Wheel Well Housings + Arch Trim Lips
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 3.6), wheelWellMat);
  floorPan.position.set(0, 0.24, 0);
  bodyGroup.add(floorPan);

  const archLipGeo = new THREE.TorusGeometry(0.415, 0.022, 8, 22, Math.PI);
  archLipGeo.rotateY(Math.PI / 2);
  for (const [wx, lx, wz] of [
    [-0.73, -0.895, -1.35],
    [0.73, 0.895, -1.35],
    [-0.73, -0.895, 1.3],
    [0.73, 0.895, 1.3],
  ] as const) {
    const wellGeo = new THREE.CylinderGeometry(0.39, 0.39, 0.32, 22, 1, false, 0, Math.PI);
    wellGeo.rotateZ(Math.PI / 2);
    const well = new THREE.Mesh(wellGeo, wheelWellMat);
    well.position.set(wx, 0.34, wz);
    const lip = new THREE.Mesh(archLipGeo, glossBlackTrimMat);
    lip.position.set(lx, 0.34, wz);
    bodyGroup.add(well, lip);
    bodyParts.push(lip);
  }

  // 2. Flush Curved Glasshouse + Stamped Roof + Pillars + Wipers + Door Handles
  const glasshouse = new THREE.Mesh(
    createSculptedGreenhouseGeometry(
      [
        { z: -0.96, baseW: 0.74, topW: 0.69, baseY: 0.93, topY: 0.96 },
        { z: -0.32, baseW: 0.76, topW: 0.63, baseY: 0.95, topY: 1.43 },
        { z: 0.28, baseW: 0.76, topW: 0.62, baseY: 0.96, topY: 1.45 },
        { z: 0.78, baseW: 0.75, topW: 0.62, baseY: 0.97, topY: 1.42 },
        { z: 1.62, baseW: 0.72, topW: 0.62, baseY: 1.0, topY: 1.04 },
      ],
      Math.PI / 4
    ),
    glassMat
  );
  glasshouse.renderOrder = 4;
  bodyGroup.add(glasshouse);
  glassParts.push(glasshouse);

  const roofCap = new THREE.Mesh(
    createSculptedGreenhouseGeometry(
      [
        { z: -0.33, baseW: 0.64, topW: 0.56, baseY: 1.425, topY: 1.455 },
        { z: 0.28, baseW: 0.63, topW: 0.56, baseY: 1.445, topY: 1.475 },
        { z: 0.79, baseW: 0.63, topW: 0.56, baseY: 1.415, topY: 1.445 },
      ],
      Math.PI / 5
    ),
    blackPearlMat
  );
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);
  bodyParts.push(roofCap);

  for (const side of [-1, 1]) {
    const aCurve = new THREE.LineCurve3(
      new THREE.Vector3(side * 0.745, 0.95, -0.95),
      new THREE.Vector3(side * 0.635, 1.43, -0.32)
    );
    const aPillar = new THREE.Mesh(new THREE.TubeGeometry(aCurve, 4, 0.03, 8, false), blackPearlMat);
    const cCurve = new THREE.LineCurve3(
      new THREE.Vector3(side * 0.625, 1.42, 0.78),
      new THREE.Vector3(side * 0.725, 1.02, 1.61)
    );
    const cPillar = new THREE.Mesh(new THREE.TubeGeometry(cCurve, 4, 0.038, 8, false), blackPearlMat);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.11), glossBlackTrimMat);
    bPillar.position.set(side * 0.7, 1.2, 0.2);
    bPillar.rotation.z = side * 0.26;
    bodyGroup.add(aPillar, cPillar, bPillar);
    bodyParts.push(aPillar, cPillar, bPillar);

    // Flush Body-Colored Door Handles (Front & Rear)
    for (const hz of [-0.26, 0.54]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.15), blackPearlMat);
      h.position.set(side * 0.895, 0.86, hz);
      bodyGroup.add(h);
      bodyParts.push(h);
    }

    // Wing Mirrors (ORVMs) with LED Turn Strip
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.036, 0.045), matteTrimMat);
    stalk.position.set(side * 0.88, 0.99, -0.56);
    const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.11), blackPearlMat);
    mirrorCap.position.set(side * 0.96, 1.02, -0.54);
    mirrorCap.rotation.y = side * -0.18;
    bodyGroup.add(stalk, mirrorCap);
    bodyParts.push(stalk, mirrorCap);
  }

  // Windshield Wiper Arms at Base Cowl
  for (const wx of [-0.32, 0.22]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.014, 0.018), matteTrimMat);
    wiper.position.set(wx, 0.955, -0.97);
    wiper.rotation.y = 0.14;
    bodyGroup.add(wiper);
  }

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.13, 4), glossBlackTrimMat);
  sharkFin.position.set(0, 1.5, 0.64);
  sharkFin.rotation.x = -0.38;
  bodyGroup.add(sharkFin);
  bodyParts.push(sharkFin);

  const beltGeo = new THREE.BoxGeometry(0.018, 0.018, 2.22);
  const beltL = new THREE.Mesh(beltGeo, chromeMat);
  beltL.position.set(-0.865, 0.955, 0.24);
  const beltR = new THREE.Mesh(beltGeo, chromeMat);
  beltR.position.set(0.865, 0.955, 0.24);
  bodyGroup.add(beltL, beltR);
  bodyParts.push(beltL, beltR);

  // Front Fascia: Honeycomb Lower Intake, Twin Chrome Grille, VW Emblem, GT Red Blade
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.048, 0.14), glossBlackTrimMat);
  frontLip.position.set(0, 0.22, -2.25);
  const lowerIntake = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 0.04), grilleMat);
  lowerIntake.position.set(0, 0.34, -2.29);
  const upperGrille = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.13, 0.04), grilleMat);
  upperGrille.position.set(0, 0.63, -2.275);
  const grilleSlat = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.016, 0.05), chromeMat);
  grilleSlat.position.set(0, 0.67, -2.28);
  const frontGtStrip = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.018, 0.04), gtRedMat);
  frontGtStrip.position.set(0, 0.56, -2.285);
  const vwRing = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 10, 24), chromeMat);
  vwRing.position.set(0, 0.63, -2.295);

  // Rear Fascia: GT Spoiler, Reflectors, Finned Diffuser, Dual Exhausts
  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 0.1), matteTrimMat);
  rearDiffuser.position.set(0, 0.32, 2.25);
  const gtSpoiler = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.032, 0.11), glossBlackTrimMat);
  gtSpoiler.position.set(0, 1.05, 2.15);
  gtSpoiler.rotation.x = -0.14;
  bodyGroup.add(frontLip, lowerIntake, upperGrille, grilleSlat, frontGtStrip, vwRing, rearDiffuser, gtSpoiler);
  bodyParts.push(frontLip, lowerIntake, upperGrille, grilleSlat, frontGtStrip, vwRing, rearDiffuser, gtSpoiler);

  for (const rx of [-0.62, 0.62]) {
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.025), gtRedMat);
    refl.position.set(rx, 0.42, 2.27);
    bodyGroup.add(refl);
  }

  const exGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.1, 14);
  exGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exGeo, chromeMat);
  exL.position.set(-0.52, 0.28, 2.29);
  const exR = new THREE.Mesh(exGeo, chromeMat);
  exR.position.set(-0.41, 0.28, 2.29);
  bodyGroup.add(exL, exR);
  bodyParts.push(exL, exR);

  // 3. Clear-Lens Projector LED Headlights & Volumetric Cones
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 3.4,
    roughness: 0.08,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.8,
    roughness: 0.1,
  });

  const hlHousingGeo = new THREE.BoxGeometry(0.32, 0.1, 0.06);
  const hlLensCoverGeo = new THREE.BoxGeometry(0.33, 0.105, 0.02);
  const hlProjGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.04, 14);
  hlProjGeo.rotateX(Math.PI / 2);
  const drlGeo = new THREE.BoxGeometry(0.28, 0.016, 0.035);

  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(hlHousingGeo, glossBlackTrimMat);
    housing.position.set(side * 0.58, 0.65, -2.23);
    housing.rotation.y = side * 0.2;
    const lens = new THREE.Mesh(hlProjGeo, headlightMat);
    lens.position.set(side * 0.56, 0.66, -2.255);
    const drl = new THREE.Mesh(drlGeo, drlMat);
    drl.position.set(side * 0.58, 0.61, -2.258);
    drl.rotation.y = side * 0.2;
    const cover = new THREE.Mesh(hlLensCoverGeo, clearLensMat);
    cover.position.set(side * 0.58, 0.65, -2.265);
    cover.rotation.y = side * 0.2;
    bodyGroup.add(housing, lens, drl, cover);
  }

  const headlightLightL = new THREE.SpotLight(0xfff8ee, 35, 70, Math.PI / 7, 0.45, 1.4);
  headlightLightL.position.set(-0.58, 0.68, -2.28);
  const targetL = new THREE.Object3D();
  targetL.position.set(-0.58, 0.0, -32);
  root.add(targetL);
  headlightLightL.target = targetL;
  root.add(headlightLightL);

  const headlightLightR = new THREE.SpotLight(0xfff8ee, 35, 70, Math.PI / 7, 0.45, 1.4);
  headlightLightR.position.set(0.58, 0.68, -2.28);
  const targetR = new THREE.Object3D();
  targetR.position.set(0.58, 0.0, -32);
  root.add(targetR);
  headlightLightR.target = targetR;
  root.add(headlightLightR);

  const beamConeGeo = new THREE.ConeGeometry(2.5, 18, 20, 1, true);
  beamConeGeo.translate(0, -9, 0);
  beamConeGeo.rotateX(Math.PI / 2);
  const beamConeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const headlightBeamL = new THREE.Mesh(beamConeGeo, beamConeMat);
  headlightBeamL.position.set(-0.58, 0.65, -2.29);
  const headlightBeamR = new THREE.Mesh(beamConeGeo, beamConeMat);
  headlightBeamR.position.set(0.58, 0.65, -2.29);
  root.add(headlightBeamL, headlightBeamR);

  // Smoked Clear-Lens LED Tail-Lights with Crimson Light-Guide Pipes
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 1.7,
    roughness: 0.12,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });

  for (const side of [-1, 1]) {
    const tlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.095, 0.05), glossBlackTrimMat);
    tlHousing.position.set(side * 0.52, 0.87, 2.24);
    tlHousing.rotation.y = side * -0.18;
    const tlBlade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.038, 0.03), taillightMat);
    tlBlade.position.set(side * 0.52, 0.875, 2.262);
    tlBlade.rotation.y = side * -0.18;
    const tlCover = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.1, 0.015), clearLensMat);
    tlCover.position.set(side * 0.52, 0.87, 2.275);
    tlCover.rotation.y = side * -0.18;
    bodyGroup.add(tlHousing, tlBlade, tlCover);
  }
  const centerBar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.02, 0.025), taillightMat);
  centerBar.position.set(0, 0.88, 2.265);
  const brakeCenterStrip = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.016, 0.025), brakeLightMat);
  brakeCenterStrip.position.set(0, 1.07, 1.58);
  bodyGroup.add(centerBar, brakeCenterStrip);

  const brakeLightGlow = new THREE.PointLight(0xff0000, 0.0, 14);
  brakeLightGlow.position.set(0, 0.84, 2.8);
  root.add(brakeLightGlow);

  // HSRP Number Plates
  const plateMat = new THREE.MeshStandardMaterial({
    map: textures.privatePlateTexture,
    roughness: 0.35,
  });
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.11), plateMat);
  frontPlate.position.set(0, 0.44, -2.31);
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.11), plateMat);
  rearPlate.position.set(0, 0.62, 2.29);
  rearPlate.rotation.y = Math.PI;
  bodyGroup.add(frontPlate, rearPlate);

  // 4. RHD Cabin Interior
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x0e1219, roughness: 0.84 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x141923, roughness: 0.76 });

  const dashboard = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 0.4), cabinMat);
  dashboard.position.set(0, 0.88, -0.74);
  const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 1.0), cabinMat);
  centerConsole.position.set(0, 0.54, -0.2);
  bodyGroup.add(dashboard, centerConsole);

  for (const sx of [-0.34, 0.34]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.42), seatMat);
    cushion.position.set(sx, 0.52, -0.05);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.1), seatMat);
    backrest.position.set(sx, 0.8, 0.16);
    backrest.rotation.x = 0.18;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.08), seatMat);
    headrest.position.set(sx, 1.11, 0.23);
    const gtStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.11), gtRedMat);
    gtStripe.position.set(sx, 0.98, 0.19);
    bodyGroup.add(cushion, backrest, headrest, gtStripe);
  }

  const clusterMat = new THREE.MeshBasicMaterial({ map: textures.clusterTexture });
  const clusterMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), clusterMat);
  clusterMesh.position.set(0.34, 0.99, -0.6);
  clusterMesh.rotation.x = -0.22;
  const infoMat = new THREE.MeshBasicMaterial({ map: textures.infotainmentTexture });
  const infoMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), infoMat);
  infoMesh.position.set(-0.04, 0.97, -0.6);
  infoMesh.rotation.x = -0.22;
  bodyGroup.add(clusterMesh, infoMesh);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.34, 0.9, -0.5);
  steeringWheel.rotation.x = -0.38;
  const steerRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.145, 0.016, 10, 26),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 })
  );
  const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 14), matteTrimMat);
  steerHub.rotation.x = Math.PI / 2;
  const steerSpokeH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.014), chromeMat);
  const steerSpokeV = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.11, 0.014), chromeMat);
  steerSpokeV.position.y = -0.055;
  steeringWheel.add(steerRim, steerHub, steerSpokeH, steerSpokeV);
  bodyGroup.add(steeringWheel);

  // Wheels with tire tread bump & lug nuts
  const wheels: THREE.Group[] = [];
  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-0.79, 0.34, -1.35);
  const flWheel = createWheelAssembly(0.34, 0.21, true, true, true, false, textures);
  frontLeftPivot.add(flWheel);
  root.add(frontLeftPivot);
  wheels.push(flWheel);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(0.79, 0.34, -1.35);
  const frWheel = createWheelAssembly(0.34, 0.21, false, true, true, false, textures);
  frontRightPivot.add(frWheel);
  root.add(frontRightPivot);
  wheels.push(frWheel);

  const rlWheel = createWheelAssembly(0.34, 0.21, true, true, false, false, textures);
  rlWheel.position.set(-0.79, 0.34, 1.3);
  root.add(rlWheel);
  wheels.push(rlWheel);

  const rrWheel = createWheelAssembly(0.34, 0.21, false, true, false, false, textures);
  rrWheel.position.set(0.79, 0.34, 1.3);
  root.add(rrWheel);
  wheels.push(rrWheel);

  // 5. Rearview Mirror & Sealed High-Security OBU Enclave
  const obuGroup = new THREE.Group();
  obuGroup.position.set(0, 1.32, -0.56);

  const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.045), glossBlackTrimMat);
  mirrorHousing.position.set(0, -0.055, 0.09);
  obuGroup.add(mirrorHousing);

  const obuCasingMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.45,
  });
  const obuCasing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.052, 0.16), obuCasingMat);
  obuGroup.add(obuCasing);

  const obuLidMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.18,
    metalness: 0.78,
    clearcoat: 0.9,
  });
  const obuLid = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.015, 0.15), obuLidMat);
  obuLid.position.y = 0.032;
  obuGroup.add(obuLid);

  const obuLedMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 2.5,
  });
  const obuLed = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.02, 12), obuLedMat);
  obuLed.position.set(-0.082, 0.038, 0.042);
  obuGroup.add(obuLed);

  const obuVaultMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.9,
  });
  const obuVault = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), obuVaultMat);
  obuVault.position.set(-0.01, 0.016, 0);
  obuGroup.add(obuVault);

  const obuBatteryMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x15803d,
    emissiveIntensity: 0.9,
    roughness: 0.35,
    metalness: 0.45,
  });
  const obuBattery = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.026, 0.082), obuBatteryMat);
  obuBattery.position.set(0.064, 0.008, 0);
  obuGroup.add(obuBattery);

  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 0.0, 0),
    new THREE.Vector3(0.29, 0.035, -0.02),
    new THREE.Vector3(0.52, -0.13, -0.04),
  ]);
  const obuPowerCableMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.65,
    metalness: 0.15,
  });
  const obuPowerCable = new THREE.Mesh(
    new THREE.TubeGeometry(cableCurve, 12, 0.009, 8, false),
    obuPowerCableMat
  );
  obuGroup.add(obuPowerCable);

  const obuAntennaCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.044, 0.2),
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.4,
      metalness: 0.85,
      transparent: true,
      opacity: 0.88,
    })
  );
  obuAntennaCover.position.set(0, 0.078, 0);
  obuAntennaCover.visible = false;
  obuGroup.add(obuAntennaCover);

  bodyGroup.add(obuGroup);

  return {
    root,
    bodyGroup,
    bodyParts,
    glassParts,
    wheels,
    frontLeftPivot,
    frontRightPivot,
    steeringWheel,
    headlightMat,
    drlMat,
    taillightMat,
    brakeLightMat,
    headlightLightL,
    headlightLightR,
    headlightBeamL,
    headlightBeamR,
    brakeLightGlow,
    obuGroup,
    obuCasing,
    obuLid,
    obuLedMat,
    obuVault,
    obuVaultMat,
    obuBattery,
    obuBatteryMat,
    obuPowerCable,
    obuPowerCableMat,
    obuAntennaCover,
    obuAntennaTipPos: new THREE.Vector3(0, 1.32, -0.56),
    contactShadow,
  };
}

/**
 * Indian Heavy Commercial Freight Truck (Tata Prima / Signa Multi-Axle)
 */
export function createIndianTruck(textures: ProceduralTextureSet): TrafficVehicleRig {
  const truck = new THREE.Group();
  const wheels: THREE.Group[] = [];

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 9.4),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  truck.add(shadow);

  const cabPaint = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a8a,
    roughness: 0.25,
    metalness: 0.5,
    clearcoat: 0.85,
    envMapIntensity: 0.65,
  });
  const cabStations: BodyStation[] = [
    { z: -3.56, halfW: 1.06, rockerY: 0.54, lowerFlareW: 1.12, beltY: 1.46, crownY: 1.56 },
    { z: -3.4, halfW: 1.17, rockerY: 0.54, lowerFlareW: 1.2, beltY: 2.38, crownY: 2.52 },
    { z: -2.4, halfW: 1.19, rockerY: 0.54, lowerFlareW: 1.22, beltY: 2.65, crownY: 2.86 },
    { z: -1.52, halfW: 1.19, rockerY: 0.54, lowerFlareW: 1.2, beltY: 2.68, crownY: 2.88 },
  ];
  const cab = new THREE.Mesh(createSculptedBodyGeometry(cabStations, undefined, 26), cabPaint);
  cab.castShadow = true;
  truck.add(cab);

  const bumper = new THREE.Mesh(
    new THREE.BoxGeometry(2.42, 0.32, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.3 })
  );
  bumper.position.set(0, 0.66, -3.56);
  truck.add(bumper);

  const mirrorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 });
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.16), mirrorMat);
    m.position.set(side * 1.32, 2.02, -3.22);
    truck.add(m);
  }

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x09111e,
    roughness: 0.05,
    metalness: 0.15,
    clearcoat: 1.0,
  });
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.8, 0.08), glassMat);
  windshield.position.set(0, 1.98, -3.5);
  windshield.rotation.x = -0.14;
  truck.add(windshield);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfef08a,
    emissiveIntensity: 2.2,
  });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.06), headlightMat);
  hlL.position.set(-0.92, 0.72, -3.65);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.06), headlightMat);
  hlR.position.set(0.92, 0.72, -3.65);
  truck.add(hlL, hlR);

  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.4 });
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 8.2), chassisMat);
  railL.position.set(-0.65, 0.65, 0.2);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 8.2), chassisMat);
  railR.position.set(0.65, 0.65, 0.2);
  const tankGeo = new THREE.CylinderGeometry(0.32, 0.32, 1.5, 16);
  tankGeo.rotateX(Math.PI / 2);
  const tank = new THREE.Mesh(
    tankGeo,
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.88 })
  );
  tank.position.set(-1.08, 0.65, -0.55);
  truck.add(railL, railR, tank);

  const containerMat = new THREE.MeshStandardMaterial({
    color: 0xc26d18,
    roughness: 0.5,
    metalness: 0.28,
  });
  const container = new THREE.Mesh(new THREE.BoxGeometry(2.46, 2.58, 6.1), containerMat);
  container.position.set(0, 2.1, 1.45);
  container.castShadow = true;
  truck.add(container);

  const ribGeo = new THREE.BoxGeometry(2.51, 2.48, 0.08);
  for (let z = -1.4; z <= 4.3; z += 0.56) {
    const rib = new THREE.Mesh(ribGeo, containerMat);
    rib.position.set(0, 2.1, z);
    truck.add(rib);
  }

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.8 });
  for (const rx of [-0.32, 0.32]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.45, 8), steelMat);
    rod.position.set(rx, 2.1, 4.53);
    truck.add(rod);
  }
  const tapeStrip = new THREE.Mesh(
    new THREE.BoxGeometry(2.44, 0.07, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.45 })
  );
  tapeStrip.position.set(0, 0.9, 4.52);
  truck.add(tapeStrip);

  const barMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.7 });
  for (const sx of [-1.2, 1.2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 2.6), barMat);
    bar.position.set(sx, 0.56, 0.2);
    truck.add(bar);
  }

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.16, 0.12), steelMat);
  rearBumper.position.set(0, 0.48, 4.54);
  truck.add(rearBumper);

  const artMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.26, 1.08),
    new THREE.MeshStandardMaterial({ map: textures.truckArtTexture, roughness: 0.4 })
  );
  artMesh.position.set(0, 1.98, 4.515);
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.14),
    new THREE.MeshStandardMaterial({ map: textures.commercialPlateTexture, roughness: 0.35 })
  );
  plateMesh.position.set(0, 0.66, 4.53);

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 1.8,
  });
  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), taillightMat);
  tlL.position.set(-0.98, 0.66, 4.54);
  const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), taillightMat);
  tlR.position.set(0.98, 0.66, 4.54);
  truck.add(artMesh, plateMesh, tlL, tlR);

  for (const [wx, wz, left] of [
    [-1.1, -2.55, true],
    [1.1, -2.55, false],
    [-1.06, 1.85, true],
    [-1.26, 1.85, true],
    [1.06, 1.85, false],
    [1.26, 1.85, false],
    [-1.06, 3.25, true],
    [-1.26, 3.25, true],
    [1.06, 3.25, false],
    [1.26, 3.25, false],
  ] as const) {
    const w = createWheelAssembly(0.48, 0.26, left, false, false, true, textures);
    w.position.set(wx, 0.48, wz);
    truck.add(w);
    wheels.push(w);
  }

  return { root: truck, wheels, headlightMat, taillightMat };
}

/**
 * Indian Intercity Luxury AC Coach (Volvo 9600 / Scania Metrolink Multi-Axle)
 * Rounded bevel-extruded aerodynamic body shell (never a brick!), wheel arch wells,
 * detailed rear engine louver fascia, and express livery.
 */
export function createIndianBus(textures: ProceduralTextureSet): TrafficVehicleRig {
  const bus = new THREE.Group();
  const wheels: THREE.Group[] = [];

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 11.8),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  bus.add(shadow);

  const coachSideMat = new THREE.MeshPhysicalMaterial({
    map: textures.coachSideTexture,
    roughness: 0.24,
    metalness: 0.22,
    clearcoat: 0.85,
    envMapIntensity: 0.65,
  });
  const coachShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e7ee,
    roughness: 0.24,
    metalness: 0.22,
    clearcoat: 0.85,
    envMapIntensity: 0.65,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.2,
  });

  // Rounded-corner coach shell extruded in X-Y with 18cm edge bevels
  const coachShape = new THREE.Shape();
  const hw = 1.24;
  const r = 0.2;
  coachShape.moveTo(-hw + r, 0.52);
  coachShape.lineTo(hw - r, 0.52);
  coachShape.absarc(hw - r, 0.52 + r, r, -Math.PI / 2, 0, false);
  coachShape.lineTo(hw, 3.24 - r);
  coachShape.absarc(hw - r, 3.24 - r, r, 0, Math.PI / 2, false);
  coachShape.lineTo(-hw + r, 3.24);
  coachShape.absarc(-hw + r, 3.24 - r, r, Math.PI / 2, Math.PI, false);
  coachShape.lineTo(-hw, 0.52 + r);
  coachShape.absarc(-hw + r, 0.52 + r, r, Math.PI, Math.PI * 1.5, false);

  const coachGeo = new THREE.ExtrudeGeometry(coachShape, {
    depth: 10.9,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 8,
  });
  coachGeo.translate(0, 0, -5.45);
  const body = new THREE.Mesh(coachGeo, coachShellMat);
  body.castShadow = true;
  bus.add(body);

  // Flush Side Express Livery Panels
  const sidePanelGeo = new THREE.PlaneGeometry(10.8, 2.55);
  const sideL = new THREE.Mesh(sidePanelGeo, coachSideMat);
  sideL.position.set(-1.31, 1.88, 0);
  sideL.rotation.y = -Math.PI / 2;
  const sideR = new THREE.Mesh(sidePanelGeo, coachSideMat);
  sideR.position.set(1.31, 1.88, 0);
  sideR.rotation.y = Math.PI / 2;
  bus.add(sideL, sideR);

  // Aerodynamic Sloped Front Nose
  const nose = new THREE.Mesh(
    createSculptedBodyGeometry(
      [
        { z: -5.82, halfW: 1.12, rockerY: 0.42, lowerFlareW: 1.18, beltY: 1.28, crownY: 1.38 },
        { z: -5.5, halfW: 1.24, rockerY: 0.5, lowerFlareW: 1.26, beltY: 2.95, crownY: 3.24 },
      ],
      undefined,
      12
    ),
    coachShellMat
  );
  bus.add(nose);

  const hvacPod = new THREE.Mesh(
    new THREE.BoxGeometry(1.66, 0.24, 3.8),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.2 })
  );
  hvacPod.position.set(0, 3.44, -0.4);
  bus.add(hvacPod);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060b14,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
  });
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.38, 0.08), glassMat);
  windshield.position.set(0, 2.22, -5.66);
  windshield.rotation.x = -0.16;
  bus.add(windshield);

  const destBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(1.88, 0.38),
    new THREE.MeshStandardMaterial({ map: textures.busDecalTexture, roughness: 0.2 })
  );
  destBoard.position.set(0, 3.04, -5.6);
  bus.add(destBoard);

  // Detailed Rear Engine Fascia
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.82, 0.06), glassMat);
  rearGlass.position.set(0, 2.66, 5.58);
  const enginePanel = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.72, 0.06), darkTrimMat);
  enginePanel.position.set(0, 1.25, 5.58);
  const rearStripe = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 0.24, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3 })
  );
  rearStripe.position.set(0, 1.88, 5.58);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.3, 0.14), darkTrimMat);
  rearBumper.position.set(0, 0.56, 5.58);
  bus.add(rearGlass, enginePanel, rearStripe, rearBumper);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbae6fd,
    emissiveIntensity: 2.5,
  });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.06), headlightMat);
  hlL.position.set(-0.92, 0.78, -5.82);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.06), headlightMat);
  hlR.position.set(0.92, 0.78, -5.82);

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 2.0,
  });
  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.76, 0.06), taillightMat);
  tlL.position.set(-1.1, 1.32, 5.6);
  const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.76, 0.06), taillightMat);
  tlR.position.set(1.1, 1.32, 5.6);
  const highBrake = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.06), taillightMat);
  highBrake.position.set(0, 3.18, 5.6);
  bus.add(hlL, hlR, tlL, tlR, highBrake);

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.14),
    new THREE.MeshStandardMaterial({ map: textures.busPlateTexture, roughness: 0.35 })
  );
  plate.position.set(0, 0.68, 5.66);
  bus.add(plate);

  for (const [wx, wz, left] of [
    [-1.16, -4.2, true],
    [1.16, -4.2, false],
    [-1.16, 2.8, true],
    [1.16, 2.8, false],
    [-1.16, 4.2, true],
    [1.16, 4.2, false],
  ] as const) {
    const w = createWheelAssembly(0.48, 0.26, left, false, false, true, textures);
    w.position.set(wx, 0.48, wz);
    bus.add(w);
    wheels.push(w);
  }

  return { root: bus, wheels, headlightMat, taillightMat };
}

/**
 * Indian Mid-Size SUV (Mahindra XUV700 / Tata Safari style)
 */
export function createIndianSUV(
  colorHex: number,
  textures: ProceduralTextureSet
): TrafficVehicleRig {
  const suv = new THREE.Group();
  const wheels: THREE.Group[] = [];

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.0),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  suv.add(shadow);

  const suvPaint = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.2,
    metalness: 0.5,
    clearcoat: 0.95,
    envMapIntensity: 0.68,
  });
  const wellMat = new THREE.MeshStandardMaterial({ color: 0x040507, roughness: 0.96 });

  const lowerStations: BodyStation[] = [
    { z: -2.28, halfW: 0.78, rockerY: 0.28, lowerFlareW: 0.81, beltY: 0.76, crownY: 0.84 },
    { z: -1.82, halfW: 0.91, rockerY: 0.27, lowerFlareW: 0.94, beltY: 0.98, crownY: 1.04 },
    { z: -1.0, halfW: 0.92, rockerY: 0.27, lowerFlareW: 0.94, beltY: 1.08, crownY: 1.12 },
    { z: 0.5, halfW: 0.92, rockerY: 0.27, lowerFlareW: 0.94, beltY: 1.12, crownY: 1.14 },
    { z: 1.95, halfW: 0.89, rockerY: 0.29, lowerFlareW: 0.91, beltY: 1.14, crownY: 1.16 },
    { z: 2.26, halfW: 0.78, rockerY: 0.34, lowerFlareW: 0.81, beltY: 1.02, crownY: 1.08 },
  ];
  const axles = [
    { z: -1.35, centerY: 0.4, archRadius: 0.47 },
    { z: 1.35, centerY: 0.4, archRadius: 0.47 },
  ];
  const body = new THREE.Mesh(createSculptedBodyGeometry(lowerStations, axles, 60), suvPaint);
  body.castShadow = true;
  suv.add(body);

  for (const [wx, wz] of [
    [-0.76, -1.35],
    [0.76, -1.35],
    [-0.76, 1.35],
    [0.76, 1.35],
  ] as const) {
    const wellGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.34, 20, 1, false, 0, Math.PI);
    wellGeo.rotateZ(Math.PI / 2);
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx, 0.4, wz);
    suv.add(well);
  }

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060c16,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
  });
  const cabinGlass = new THREE.Mesh(
    createSculptedGreenhouseGeometry([
      { z: -1.04, baseW: 0.79, topW: 0.7, baseY: 1.09, topY: 1.14 },
      { z: -0.45, baseW: 0.81, topW: 0.67, baseY: 1.11, topY: 1.71 },
      { z: 1.45, baseW: 0.79, topW: 0.66, baseY: 1.13, topY: 1.71 },
      { z: 2.12, baseW: 0.74, topW: 0.63, baseY: 1.13, topY: 1.4 },
    ]),
    glassMat
  );
  const roofCap = new THREE.Mesh(
    createSculptedGreenhouseGeometry([
      { z: -0.46, baseW: 0.68, topW: 0.6, baseY: 1.7, topY: 1.74 },
      { z: 1.46, baseW: 0.67, topW: 0.59, baseY: 1.7, topY: 1.74 },
    ]),
    suvPaint
  );
  suv.add(cabinGlass, roofCap);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbae6fd,
    emissiveIntensity: 2.6,
  });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.05), headlightMat);
  hlL.position.set(-0.62, 0.84, -2.26);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.05), headlightMat);
  hlR.position.set(0.62, 0.84, -2.26);

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 1.8,
  });
  const tlBar = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.08, 0.05), taillightMat);
  tlBar.position.set(0, 1.0, 2.25);
  suv.add(hlL, hlR, tlBar);

  for (const [wx, wz, left] of [
    [-0.84, -1.35, true],
    [0.84, -1.35, false],
    [-0.84, 1.35, true],
    [0.84, 1.35, false],
  ] as const) {
    const w = createWheelAssembly(0.4, 0.24, left, true, false, false, textures);
    w.position.set(wx, 0.4, wz);
    suv.add(w);
    wheels.push(w);
  }

  return { root: suv, wheels, headlightMat, taillightMat };
}

export function createTrafficVehicle(
  type: 'sedan' | 'truck' | 'bus' | 'suv',
  colorHex: number,
  textures: ProceduralTextureSet
): TrafficVehicleRig {
  if (type === 'truck') return createIndianTruck(textures);
  if (type === 'bus') return createIndianBus(textures);
  if (type === 'suv') return createIndianSUV(colorHex, textures);

  const group = new THREE.Group();
  const wheels: THREE.Group[] = [];

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.45, 4.85),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  group.add(shadow);

  const paint = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.2,
    metalness: 0.5,
    clearcoat: 0.95,
    envMapIntensity: 0.68,
  });
  const wellMat = new THREE.MeshStandardMaterial({ color: 0x040507, roughness: 0.96 });

  const bodyStations: BodyStation[] = [
    { z: -2.24, halfW: 0.7, rockerY: 0.23, lowerFlareW: 0.73, beltY: 0.54, crownY: 0.62 },
    { z: -1.72, halfW: 0.85, rockerY: 0.22, lowerFlareW: 0.87, beltY: 0.84, crownY: 0.89 },
    { z: -0.92, halfW: 0.86, rockerY: 0.22, lowerFlareW: 0.88, beltY: 0.92, crownY: 0.95 },
    { z: 0.85, halfW: 0.86, rockerY: 0.22, lowerFlareW: 0.88, beltY: 0.96, crownY: 0.98 },
    { z: 1.85, halfW: 0.83, rockerY: 0.25, lowerFlareW: 0.85, beltY: 0.99, crownY: 1.02 },
    { z: 2.24, halfW: 0.7, rockerY: 0.3, lowerFlareW: 0.72, beltY: 0.86, crownY: 0.92 },
  ];
  const axles = [
    { z: -1.3, centerY: 0.34, archRadius: 0.4 },
    { z: 1.3, centerY: 0.34, archRadius: 0.4 },
  ];
  const body = new THREE.Mesh(createSculptedBodyGeometry(bodyStations, axles, 56), paint);
  body.castShadow = true;
  group.add(body);

  for (const [wx, wz] of [
    [-0.71, -1.3],
    [0.71, -1.3],
    [-0.71, 1.3],
    [0.71, 1.3],
  ] as const) {
    const wellGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 18, 1, false, 0, Math.PI);
    wellGeo.rotateZ(Math.PI / 2);
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx, 0.34, wz);
    group.add(well);
  }

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060c16,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
  });
  const cabinGlass = new THREE.Mesh(
    createSculptedGreenhouseGeometry([
      { z: -0.94, baseW: 0.73, topW: 0.66, baseY: 0.93, topY: 0.97 },
      { z: -0.35, baseW: 0.75, topW: 0.62, baseY: 0.95, topY: 1.4 },
      { z: 0.82, baseW: 0.74, topW: 0.61, baseY: 0.97, topY: 1.38 },
      { z: 1.62, baseW: 0.72, topW: 0.6, baseY: 0.99, topY: 1.03 },
    ]),
    glassMat
  );
  const roofCap = new THREE.Mesh(
    createSculptedGreenhouseGeometry([
      { z: -0.36, baseW: 0.63, topW: 0.56, baseY: 1.395, topY: 1.43 },
      { z: 0.83, baseW: 0.62, topW: 0.55, baseY: 1.375, topY: 1.41 },
    ]),
    paint
  );
  group.add(cabinGlass, roofCap);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbae6fd,
    emissiveIntensity: 2.6,
  });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.05), headlightMat);
  hlL.position.set(-0.56, 0.66, -2.22);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.05), headlightMat);
  hlR.position.set(0.56, 0.66, -2.22);

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 1.8,
  });
  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.05), taillightMat);
  tlL.position.set(-0.52, 0.84, 2.22);
  const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.05), taillightMat);
  tlR.position.set(0.52, 0.84, 2.22);
  group.add(hlL, hlR, tlL, tlR);

  for (const [wx, wz, left] of [
    [-0.78, -1.3, true],
    [0.78, -1.3, false],
    [-0.78, 1.3, true],
    [0.78, 1.3, false],
  ] as const) {
    const w = createWheelAssembly(0.34, 0.2, left, true, false, false, textures);
    w.position.set(wx, 0.34, wz);
    group.add(w);
    wheels.push(w);
  }

  return { root: group, wheels, headlightMat, taillightMat };
}

export function createMapOverlayVehicle(isHero: boolean, colorHex: number): THREE.Group {
  const car = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: isHero ? 0.18 : 0.3,
    metalness: isHero ? 0.6 : 0.5,
  });

  const hull = new THREE.Mesh(
    createSculptedBodyGeometry(
      [
        { z: -2.28, halfW: 0.72, rockerY: 0.22, lowerFlareW: 0.74, beltY: 0.54, crownY: 0.62 },
        { z: -1.2, halfW: 0.88, rockerY: 0.22, lowerFlareW: 0.9, beltY: 0.9, crownY: 0.94 },
        { z: 1.2, halfW: 0.88, rockerY: 0.22, lowerFlareW: 0.9, beltY: 0.98, crownY: 1.0 },
        { z: 2.26, halfW: 0.72, rockerY: 0.3, lowerFlareW: 0.74, beltY: 0.86, crownY: 0.92 },
      ],
      undefined,
      24
    ),
    bodyMat
  );
  car.add(hull);

  const cabin = new THREE.Mesh(
    createSculptedGreenhouseGeometry([
      { z: -0.94, baseW: 0.73, topW: 0.65, baseY: 0.94, topY: 0.98 },
      { z: -0.35, baseW: 0.75, topW: 0.62, baseY: 0.96, topY: 1.42 },
      { z: 0.85, baseW: 0.74, topW: 0.62, baseY: 0.97, topY: 1.38 },
      { z: 1.64, baseW: 0.72, topW: 0.6, baseY: 0.99, topY: 1.03 },
    ]),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.8 })
  );
  car.add(cabin);

  const hl = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.09, 0.07),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
  );
  hl.position.set(0, 0.56, -2.27);
  const tl = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 0.09, 0.07),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  tl.position.set(0, 0.78, 2.26);
  car.add(hl, tl);

  if (isHero) {
    const obuBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.08, 16),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee })
    );
    obuBeacon.position.set(0, 1.46, -0.2);
    car.add(obuBeacon);
  }

  return car;
}

export function createHighwayStreetlight(): {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.34,
    metalness: 0.82,
  });

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 9.2, 12), poleMat);
  mast.position.y = 4.6;
  mast.castShadow = true;
  group.add(mast);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.09, 0.09), poleMat);
  arm.position.set(0, 9.15, 0);
  group.add(arm);

  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfbbf24,
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });
  const lampL = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.32), lampMat);
  lampL.position.set(-2.0, 9.05, 0);
  const lampR = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.32), lampMat);
  lampR.position.set(2.0, 9.05, 0);
  group.add(lampL, lampR);

  return { group, lampMat };
}

export function createHighwayOverpass(): THREE.Group {
  const overpass = new THREE.Group();

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.86,
    metalness: 0.06,
  });
  const earthMat = new THREE.MeshStandardMaterial({
    color: 0x454337,
    roughness: 0.96,
    metalness: 0.02,
  });

  const centerPier = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 7.8, 16), concreteMat);
  centerPier.position.set(0, 3.9, 0);
  centerPier.castShadow = true;
  const leftPier = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 7.8, 16), concreteMat);
  leftPier.position.set(-14.5, 3.9, 0);
  const rightPier = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 7.8, 16), concreteMat);
  rightPier.position.set(14.5, 3.9, 0);
  overpass.add(centerPier, leftPier, rightPier);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(64.0, 1.1, 10.5), concreteMat);
  deck.position.set(0, 8.35, 0);
  deck.castShadow = true;
  overpass.add(deck);

  for (const side of [-1, 1]) {
    const abutment = new THREE.Mesh(new THREE.BoxGeometry(28, 8.0, 13), earthMat);
    abutment.position.set(side * 34, 4.0, 0);
    overpass.add(abutment);
  }

  const railMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.4,
    metalness: 0.6,
  });
  const railF = new THREE.Mesh(new THREE.BoxGeometry(64.0, 0.95, 0.28), railMat);
  railF.position.set(0, 9.35, -5.1);
  const railB = new THREE.Mesh(new THREE.BoxGeometry(64.0, 0.95, 0.28), railMat);
  railB.position.set(0, 9.35, 5.1);
  overpass.add(railF, railB);

  return overpass;
}

export function createHighwayTunnel(textures: ProceduralTextureSet): {
  group: THREE.Group;
  portalSign: THREE.Mesh;
  jetFans: THREE.Group[];
} {
  const group = new THREE.Group();
  const jetFans: THREE.Group[] = [];

  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.tunnelLiningAlbedo,
    roughnessMap: textures.tunnelLiningRoughness,
    roughness: 0.88,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const outerShape = new THREE.Shape();
  outerShape.moveTo(-13.8, 0);
  outerShape.lineTo(-13.8, 4.8);
  outerShape.absarc(0, 4.8, 13.8, Math.PI, 0, true);
  outerShape.lineTo(13.8, 0);
  outerShape.lineTo(12.2, 0);
  outerShape.lineTo(12.2, 4.8);
  outerShape.absarc(0, 4.8, 12.2, 0, Math.PI, false);
  outerShape.lineTo(-12.2, 0);
  outerShape.closePath();

  const tunnelGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 96,
    bevelEnabled: false,
    curveSegments: 32,
  });
  tunnelGeo.translate(0, 0, -48);
  const tunnelMesh = new THREE.Mesh(tunnelGeo, concreteMat);
  tunnelMesh.receiveShadow = true;
  group.add(tunnelMesh);

  const portalWallMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.9,
    metalness: 0.05,
  });
  const portalShape = new THREE.Shape();
  portalShape.moveTo(-24, 0);
  portalShape.lineTo(-24, 17);
  portalShape.lineTo(24, 17);
  portalShape.lineTo(24, 0);
  portalShape.lineTo(13.8, 0);
  portalShape.lineTo(13.8, 4.8);
  portalShape.absarc(0, 4.8, 13.8, 0, Math.PI, false);
  portalShape.lineTo(-13.8, 0);
  portalShape.closePath();

  const portalGeo = new THREE.ExtrudeGeometry(portalShape, { depth: 3.5, bevelEnabled: false });
  portalGeo.translate(0, 0, 45.5);
  const portalMeshFront = new THREE.Mesh(portalGeo, portalWallMat);
  const portalMeshBack = new THREE.Mesh(portalGeo, portalWallMat);
  portalMeshBack.position.z = -94.5;
  group.add(portalMeshFront, portalMeshBack);

  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x4a4538,
    roughness: 0.96,
    metalness: 0.02,
  });
  for (const side of [-1, 1]) {
    const cliff = createRollingHill(46, 28, 62);
    cliff.position.set(side * 44, 0, 0);
    group.add(cliff);
  }
  const crownGeo = new THREE.CylinderGeometry(18, 22, 92, 18, 1, false, -Math.PI * 0.5, Math.PI);
  crownGeo.rotateX(Math.PI / 2);
  crownGeo.scale(1.4, 0.52, 1);
  const crown = new THREE.Mesh(crownGeo, hillMat);
  crown.position.set(0, 12.2, 0);
  group.add(crown);

  const portalSign = new THREE.Mesh(
    new THREE.PlaneGeometry(16.5, 3.8),
    new THREE.MeshStandardMaterial({
      map: textures.tunnelPortalTexture,
      roughness: 0.35,
    })
  );
  portalSign.position.set(0, 14.5, 49.1);
  group.add(portalSign);

  const stripMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 3.0,
  });
  const stripGeo = new THREE.BoxGeometry(0.32, 0.15, 92);
  const stripL = new THREE.Mesh(stripGeo, stripMat);
  stripL.position.set(-8.8, 10.6, 0);
  const stripR = new THREE.Mesh(stripGeo, stripMat);
  stripR.position.set(8.8, 10.6, 0);
  group.add(stripL, stripR);

  const fanMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.35,
    metalness: 0.8,
  });
  for (const z of [-30, 0, 30]) {
    const fanGroup = new THREE.Group();
    fanGroup.position.set(0, 11.6, z);
    const cylGeo = new THREE.CylinderGeometry(0.42, 0.42, 2.2, 18);
    cylGeo.rotateX(Math.PI / 2);
    const fan1 = new THREE.Mesh(cylGeo, fanMat);
    fan1.position.x = -2.2;
    const fan2 = new THREE.Mesh(cylGeo, fanMat);
    fan2.position.x = 2.2;
    fanGroup.add(fan1, fan2);
    group.add(fanGroup);
    jetFans.push(fanGroup);
  }

  return { group, portalSign, jetFans };
}

export function createRealisticTree(textures: ProceduralTextureSet): THREE.Group {
  const tree = new THREE.Group();

  const trunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkTexture,
    roughness: 0.94,
  });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.36, 3.6, 8), trunkMat);
  trunk.position.y = 1.8;
  trunk.castShadow = true;
  tree.add(trunk);

  for (const [bx, rz] of [
    [-0.55, 0.55],
    [0.55, -0.5],
  ] as const) {
    const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 2.1, 6), trunkMat);
    bough.position.set(bx, 3.3, 0);
    bough.rotation.z = rz;
    bough.castShadow = true;
    tree.add(bough);
  }

  const foliageMat = new THREE.MeshStandardMaterial({
    map: textures.foliageCardTexture,
    alphaTest: 0.32,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const cardGeo = new THREE.PlaneGeometry(4.8, 4.2);
  for (let i = 0; i < 4; i++) {
    const card = new THREE.Mesh(cardGeo, foliageMat);
    card.position.set(0, 4.6 + (i % 2) * 0.45, 0);
    card.rotation.y = (i * Math.PI) / 4;
    card.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.18;
    card.castShadow = true;
    tree.add(card);
  }

  const topCard = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), foliageMat);
  topCard.position.y = 5.1;
  topCard.rotation.x = -Math.PI / 2;
  tree.add(topCard);

  return tree;
}

export function createRollingHill(radiusX: number, height: number, radiusZ: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radiusX * 2.2, radiusZ * 2.2, 18, 18);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    const nx = px / radiusX;
    const nz = pz / radiusZ;
    const distSq = nx * nx + nz * nz;
    const envelope = Math.max(0, 1 - distSq);
    const ridgeNoise =
      0.72 +
      0.22 * Math.sin(px * 0.09 + pz * 0.06) +
      0.14 * Math.cos(px * 0.17 - pz * 0.13);
    pos.setY(i, envelope * envelope * height * ridgeNoise);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x4d4a3c,
    roughness: 0.96,
    metalness: 0.02,
  });
  const hill = new THREE.Mesh(geo, mat);
  hill.receiveShadow = true;
  return hill;
}

export function createMilestoneStone(textures: ProceduralTextureSet): THREE.Mesh {
  const stone = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.92, 0.22),
    new THREE.MeshStandardMaterial({ map: textures.milestoneTexture, roughness: 0.78 })
  );
  stone.position.y = 0.46;
  stone.castShadow = true;
  return stone;
}

export function createGNSSSatellite(accentColor: number, isNavIC = false): THREE.Group {
  const sat = new THREE.Group();

  const bus = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 1.3, 8),
    new THREE.MeshStandardMaterial({
      color: isNavIC ? 0xf59e0b : 0xd97706,
      roughness: 0.2,
      metalness: 0.9,
    })
  );
  sat.add(bus);

  const dishPoints = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.32, -0.06),
    new THREE.Vector2(0.68, -0.24),
  ];
  const dishGeo = new THREE.LatheGeometry(dishPoints, 24);
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.9,
    side: THREE.DoubleSide,
  });
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.position.y = -0.72;
  sat.add(dish);

  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a8a,
    roughness: 0.18,
    metalness: 0.82,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.4,
  });
  const wingGeo = new THREE.BoxGeometry(3.6, 0.04, 1.1);
  const wingL = new THREE.Mesh(wingGeo, solarMat);
  wingL.position.x = -2.6;
  const wingR = new THREE.Mesh(wingGeo, solarMat);
  wingR.position.x = 2.6;
  sat.add(wingL, wingR);

  const beacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.045, 8, 24),
    new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 2.5,
      roughness: 0.2,
    })
  );
  beacon.rotation.x = Math.PI / 2;
  beacon.position.y = -0.92;
  sat.add(beacon);

  return sat;
}

export function create5GV2XUnit(): THREE.Group {
  const unit = new THREE.Group();

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.35,
    metalness: 0.8,
  });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 8.0, 12), poleMat);
  pole.position.y = 4.0;
  pole.castShadow = true;
  unit.add(pole);

  const cabinet = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.8, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.25 })
  );
  cabinet.position.set(0, 1.5, 0);
  unit.add(cabinet);

  const radome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.82, 16),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.1 })
  );
  radome.position.y = 8.2;
  unit.add(radome);

  const v2xRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.035, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.0,
    })
  );
  v2xRing.rotation.x = Math.PI / 2;
  v2xRing.position.y = 8.2;
  unit.add(v2xRing);

  return unit;
}

/**
 * Open-Frame Steel Lattice NHAI Overhead Expressway Gantry Sign
 */
export function createHighwaySignage(textures: ProceduralTextureSet): {
  group: THREE.Group;
  board: THREE.Mesh;
} {
  const group = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.34,
    metalness: 0.84,
  });

  // Twin Lattice Columns + Upper/Lower Horizontal Chords + Diagonal Bracing
  for (const sx of [-14.0, 14.0]) {
    const colA = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 8.8, 10), steelMat);
    colA.position.set(sx, 4.4, -0.35);
    const colB = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 8.8, 10), steelMat);
    colB.position.set(sx, 4.4, 0.35);
    group.add(colA, colB);
  }

  const chordBot = new THREE.Mesh(new THREE.BoxGeometry(28.4, 0.16, 0.78), steelMat);
  chordBot.position.set(0, 7.6, 0);
  const chordTop = new THREE.Mesh(new THREE.BoxGeometry(28.4, 0.16, 0.78), steelMat);
  chordTop.position.set(0, 8.8, 0);
  group.add(chordBot, chordTop);

  // Truss Web Struts
  const strutGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.55, 6);
  for (let x = -13.0; x <= 13.0; x += 2.0) {
    const strut = new THREE.Mesh(strutGeo, steelMat);
    strut.position.set(x, 8.2, 0);
    strut.rotation.z = (x / 2) % 2 === 0 ? 0.65 : -0.65;
    group.add(strut);
  }

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(13.2, 4.2, 0.16),
    [
      steelMat,
      steelMat,
      steelMat,
      steelMat,
      new THREE.MeshStandardMaterial({
        map: textures.signageTexture,
        roughness: 0.42,
        metalness: 0.1,
      }),
      steelMat,
    ]
  );
  board.position.set(0, 6.8, 0.48);
  group.add(board);

  return { group, board };
}
