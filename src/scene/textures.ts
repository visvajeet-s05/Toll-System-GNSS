import * as THREE from 'three';

export interface CockpitDisplayPayload {
  speedKmh: number;
  tolledDistanceKm: number;
  calculatedFeeInr: number;
  inTunnel: boolean;
  tamperAlert: boolean;
  v2xLatencyMs: number;
  corridorCode: string;
  laneLabel: string;
  steeringNorm: number;
  obuSignalDbm: number;
  gnssAccuracyMeters: number;
}

export interface ProceduralTextureSet {
  asphaltAlbedo: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  shoulderGravelTexture: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  grilleMeshTexture: THREE.CanvasTexture;
  cloudTexture: THREE.CanvasTexture;
  terrainAlbedo: THREE.CanvasTexture;
  medianConcreteTexture: THREE.CanvasTexture;
  foliageCardTexture: THREE.CanvasTexture;
  oleanderShrubTexture: THREE.CanvasTexture;
  barkTexture: THREE.CanvasTexture;
  coachSideTexture: THREE.CanvasTexture;
  tunnelLiningAlbedo: THREE.CanvasTexture;
  tunnelLiningRoughness: THREE.CanvasTexture;
  signageTexture: THREE.CanvasTexture;
  tunnelPortalTexture: THREE.CanvasTexture;
  milestoneTexture: THREE.CanvasTexture;
  privatePlateTexture: THREE.CanvasTexture;
  commercialPlateTexture: THREE.CanvasTexture;
  busPlateTexture: THREE.CanvasTexture;
  truckArtTexture: THREE.CanvasTexture;
  busDecalTexture: THREE.CanvasTexture;
  contactShadowTexture: THREE.CanvasTexture;
  v2xHexWaveTexture: THREE.CanvasTexture;
  clusterTexture: THREE.CanvasTexture;
  infotainmentTexture: THREE.CanvasTexture;
  updateCockpitDisplays: (payload: CockpitDisplayPayload) => void;
  updateHighwaySignage: (corridorCode: string, originName: string, destName: string) => void;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));

  // 1. Realistic Multi-Lane Indian National Highway Asphalt (2048x1024)
  // Compliant with IRC:SP:99-2019 expressway standards
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 2048;
  roadCanvas.height = 1024;
  const rctx = roadCanvas.getContext('2d')!;

  // Base asphalt tone - realistic weathered bitumen
  rctx.fillStyle = '#1c1f26';
  rctx.fillRect(0, 0, 2048, 1024);

  // Micro-aggregate gravel noise (2 passes for fine and coarse texture)
  for (let i = 0; i < 45000; i++) {
    const x = Math.random() * 2048;
    const y = Math.random() * 1024;
    const v = 22 + Math.floor(Math.random() * 32);
    rctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 4})`;
    rctx.fillRect(x, y, 1.5, 1.5);
  }
  for (let i = 0; i < 8000; i++) {
    const x = Math.random() * 2048;
    const y = Math.random() * 1024;
    const v = 38 + Math.floor(Math.random() * 24);
    rctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 3})`;
    rctx.fillRect(x, y, 2.5, 2.5);
  }

  // Realistic tyre wear grooves in lane wheel tracks
  // 3 Lanes each way: Lane 1 (Fast), Lane 2 (Cruising), Lane 3 (Heavy/Truck)
  const laneCenters = [280, 580, 880, 1168, 1468, 1768];
  for (const cx of laneCenters) {
    // Left wheel track
    const gradL = rctx.createLinearGradient(cx - 75, 0, cx - 25, 0);
    gradL.addColorStop(0, 'rgba(10, 12, 16, 0)');
    gradL.addColorStop(0.5, 'rgba(8, 10, 14, 0.42)');
    gradL.addColorStop(1, 'rgba(10, 12, 16, 0)');
    rctx.fillStyle = gradL;
    rctx.fillRect(cx - 75, 0, 50, 1024);

    // Right wheel track
    const gradR = rctx.createLinearGradient(cx + 25, 0, cx + 75, 0);
    gradR.addColorStop(0, 'rgba(10, 12, 16, 0)');
    gradR.addColorStop(0.5, 'rgba(8, 10, 14, 0.42)');
    gradR.addColorStop(1, 'rgba(10, 12, 16, 0)');
    rctx.fillStyle = gradR;
    rctx.fillRect(cx + 25, 0, 50, 1024);

    // Center oil drip line
    const gradC = rctx.createLinearGradient(cx - 15, 0, cx + 15, 0);
    gradC.addColorStop(0, 'rgba(12, 14, 18, 0)');
    gradC.addColorStop(0.5, 'rgba(6, 8, 10, 0.22)');
    gradC.addColorStop(1, 'rgba(12, 14, 18, 0)');
    rctx.fillStyle = gradC;
    rctx.fillRect(cx - 15, 0, 30, 1024);
  }

  // IRC Standard Markings:
  // Solid Outer Shoulder Edge Lines (Continuous White 150mm equivalent)
  rctx.fillStyle = '#f1f5f9';
  rctx.fillRect(100, 0, 16, 1024);
  rctx.fillRect(1932, 0, 16, 1024);

  // Rumble Strips on outer shoulder edges (ribbed acoustic strips)
  rctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
  for (let y = 0; y < 1024; y += 32) {
    rctx.fillRect(68, y, 24, 14);
    rctx.fillRect(1956, y, 24, 14);
  }

  // Median Edge Lines (Continuous Solid Yellow next to median crash barrier)
  rctx.fillStyle = '#f59e0b';
  rctx.fillRect(1010, 0, 14, 1024);
  rctx.fillRect(1038, 0, 14, 1024);

  // Dashed Lane Separators (IRC 3m stripe, 6m gap pattern)
  rctx.fillStyle = '#f8fafc';
  for (let y = 30; y < 1024; y += 170) {
    // Westbound carriageway (Left side)
    rctx.fillRect(430, y, 12, 95);
    rctx.fillRect(730, y, 12, 95);
    // Eastbound carriageway (Right side)
    rctx.fillRect(1318, y, 12, 95);
    rctx.fillRect(1618, y, 12, 95);
  }

  // Transverse Speed / Geofence Entry Warning Marking approaching virtual gantry
  rctx.fillStyle = 'rgba(241, 245, 249, 0.75)';
  for (let y = 720; y <= 760; y += 12) {
    rctx.fillRect(116, y, 894, 6);
    rctx.fillRect(1052, y, 880, 6);
  }

  // Speed Limit Pavement Decal "120" & "100"
  rctx.save();
  rctx.fillStyle = 'rgba(248, 250, 252, 0.45)';
  rctx.font = 'bold 58px "Inter", "Segoe UI", sans-serif';
  rctx.textAlign = 'center';
  rctx.fillText('120', 580, 420);
  rctx.fillText('100', 880, 420);
  rctx.fillText('120', 1468, 420);
  rctx.fillText('100', 1768, 420);
  rctx.restore();

  const asphaltAlbedo = new THREE.CanvasTexture(roadCanvas);
  asphaltAlbedo.colorSpace = THREE.SRGBColorSpace;
  asphaltAlbedo.wrapS = THREE.RepeatWrapping;
  asphaltAlbedo.wrapT = THREE.RepeatWrapping;
  asphaltAlbedo.repeat.set(1, 16);
  asphaltAlbedo.anisotropy = aniso;

  // 2. Asphalt Roughness Data Map
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const gctx = roughCanvas.getContext('2d')!;
  gctx.fillStyle = '#b0b8c4';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const v = 140 + Math.floor(Math.random() * 95);
    gctx.fillStyle = `rgb(${v},${v},${v})`;
    gctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  const asphaltRoughness = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughness.colorSpace = THREE.NoColorSpace;
  asphaltRoughness.wrapS = THREE.RepeatWrapping;
  asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.repeat.set(2, 28);
  asphaltRoughness.anisotropy = aniso;

  // 3. Indian Highway Roadside Terrain (Realistic soil, scrub & gravel layers)
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = 1024;
  terrainCanvas.height = 1024;
  const tctx = terrainCanvas.getContext('2d')!;
  tctx.fillStyle = '#3a4435'; // Dry semi-arid vegetation base
  tctx.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 35000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const p = Math.random();
    if (p < 0.4) {
      tctx.fillStyle = 'rgba(102, 85, 58, 0.45)'; // Ochre soil/gravel
    } else if (p < 0.75) {
      tctx.fillStyle = 'rgba(48, 64, 40, 0.42)'; // Scrub foliage
    } else {
      tctx.fillStyle = 'rgba(135, 120, 95, 0.35)'; // Sandstone rocks
    }
    tctx.fillRect(x, y, 3.5, 3.5);
  }
  const terrainAlbedo = new THREE.CanvasTexture(terrainCanvas);
  terrainAlbedo.colorSpace = THREE.SRGBColorSpace;
  terrainAlbedo.wrapS = THREE.RepeatWrapping;
  terrainAlbedo.wrapT = THREE.RepeatWrapping;
  terrainAlbedo.repeat.set(20, 20);
  terrainAlbedo.anisotropy = aniso;

  // 4. Concrete Highway Tunnel Segment Lining Texture (1024x1024)
  const tunnelCanvas = document.createElement('canvas');
  tunnelCanvas.width = 1024;
  tunnelCanvas.height = 1024;
  const tnctx = tunnelCanvas.getContext('2d')!;

  // Smooth precast reinforced concrete panels
  tnctx.fillStyle = '#384152';
  tnctx.fillRect(0, 0, 1024, 1024);

  // Concrete speckle noise
  for (let i = 0; i < 20000; i++) {
    const v = 48 + Math.floor(Math.random() * 26);
    tnctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`;
    tnctx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }

  // Precast concrete panel seam grooves
  tnctx.strokeStyle = '#1e2430';
  tnctx.lineWidth = 4;
  for (let y = 0; y < 1024; y += 128) {
    tnctx.beginPath();
    tnctx.moveTo(0, y);
    tnctx.lineTo(1024, y);
    tnctx.stroke();
  }
  for (let x = 0; x < 1024; x += 256) {
    tnctx.beginPath();
    tnctx.moveTo(x, 0);
    tnctx.lineTo(x, 1024);
    tnctx.stroke();
  }

  // Reflective Tunnel Wall Markers (Red and White vertical delineators)
  tnctx.fillStyle = '#ef4444';
  for (let y = 64; y < 1024; y += 128) {
    tnctx.fillRect(40, y - 20, 14, 40);
  }
  tnctx.fillStyle = '#f8fafc';
  for (let y = 64; y < 1024; y += 128) {
    tnctx.fillRect(970, y - 20, 14, 40);
  }

  // Emergency SOS niche markings
  tnctx.fillStyle = '#0284c7';
  tnctx.fillRect(480, 480, 64, 64);
  tnctx.fillStyle = '#ffffff';
  tnctx.font = 'bold 24px sans-serif';
  tnctx.textAlign = 'center';
  tnctx.fillText('SOS', 512, 522);

  const tunnelLiningAlbedo = new THREE.CanvasTexture(tunnelCanvas);
  tunnelLiningAlbedo.colorSpace = THREE.SRGBColorSpace;
  tunnelLiningAlbedo.wrapS = THREE.RepeatWrapping;
  tunnelLiningAlbedo.wrapT = THREE.RepeatWrapping;
  tunnelLiningAlbedo.repeat.set(1, 6);
  tunnelLiningAlbedo.anisotropy = aniso;

  const tunnelRoughCanvas = document.createElement('canvas');
  tunnelRoughCanvas.width = 512;
  tunnelRoughCanvas.height = 512;
  const trctx = tunnelRoughCanvas.getContext('2d')!;
  trctx.fillStyle = '#8a94a4';
  trctx.fillRect(0, 0, 512, 512);
  const tunnelLiningRoughness = new THREE.CanvasTexture(tunnelRoughCanvas);
  tunnelLiningRoughness.colorSpace = THREE.NoColorSpace;
  tunnelLiningRoughness.wrapS = THREE.RepeatWrapping;
  tunnelLiningRoughness.wrapT = THREE.RepeatWrapping;
  tunnelLiningRoughness.repeat.set(1, 6);

  // 5. Bilingual NHAI Highway Overhead Signage (IRC:67 Compliant)
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 384;
  const sctx = signCanvas.getContext('2d')!;

  const renderSign = (code: string, origin: string, dest: string) => {
    sctx.fillStyle = '#005a36'; // NHAI Forest Green
    sctx.fillRect(0, 0, 1024, 384);

    // Inner yellow border
    sctx.strokeStyle = '#facc15';
    sctx.lineWidth = 14;
    sctx.strokeRect(16, 16, 992, 352);

    // Top Header: Highway Code & Free-Flow Notice
    sctx.fillStyle = '#fef08a';
    sctx.font = 'bold 26px "Inter", "Segoe UI", sans-serif';
    sctx.textAlign = 'left';
    sctx.fillText(`भारतीय राष्ट्रीय राजमार्ग प्राधिकरण · NHAI`, 45, 60);

    sctx.fillStyle = '#38bdf8';
    sctx.font = 'bold 22px monospace';
    sctx.textAlign = 'right';
    sctx.fillText(`GNSS VIRTUAL TOLL ZONE`, 975, 58);

    // Center divider
    sctx.strokeStyle = 'rgba(250, 204, 21, 0.4)';
    sctx.lineWidth = 3;
    sctx.beginPath();
    sctx.moveTo(45, 82);
    sctx.lineTo(975, 82);
    sctx.stroke();

    // Main bilingual directions
    sctx.fillStyle = '#ffffff';
    sctx.textAlign = 'left';
    sctx.font = 'bold 36px "Segoe UI", sans-serif';
    sctx.fillText(`${dest.toUpperCase()} INTERCHANGE`, 45, 140);
    sctx.font = 'bold 26px "Segoe UI", sans-serif';
    sctx.fillStyle = '#e2e8f0';
    sctx.fillText(`${origin.toUpperCase()} → ${dest.toUpperCase()} · FREE-FLOW CORRIDOR`, 45, 185);

    // Virtual Toll rate badge
    sctx.fillStyle = '#0f172a';
    sctx.fillRect(45, 225, 420, 95);
    sctx.strokeStyle = '#38bdf8';
    sctx.lineWidth = 2;
    sctx.strokeRect(45, 225, 420, 95);

    sctx.fillStyle = '#38bdf8';
    sctx.font = 'bold 20px monospace';
    sctx.fillText('NO BOOTHS · ZERO STOPPING', 65, 260);
    sctx.fillStyle = '#4ade80';
    sctx.font = 'bold 24px monospace';
    sctx.fillText('Pure-GNSS + NavIC Dynamic Toll', 65, 298);

    // Right side: Speed Limit & Route Marker
    sctx.fillStyle = '#f8fafc';
    sctx.font = 'bold 64px "Segoe UI", sans-serif';
    sctx.textAlign = 'right';
    sctx.fillText(`↑ ${code}`, 975, 180);

    // 120 Speed Limit Circle
    sctx.beginPath();
    sctx.arc(880, 275, 45, 0, Math.PI * 2);
    sctx.fillStyle = '#ffffff';
    sctx.fill();
    sctx.strokeStyle = '#dc2626';
    sctx.lineWidth = 10;
    sctx.stroke();
    sctx.fillStyle = '#0f172a';
    sctx.font = 'bold 36px sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText('120', 880, 288);
  };
  renderSign('NE-4', 'Sohna', 'Dausa');

  const signageTexture = new THREE.CanvasTexture(signCanvas);
  signageTexture.colorSpace = THREE.SRGBColorSpace;
  signageTexture.anisotropy = aniso;

  // 6. Tunnel Portal Signboard Texture (NHAI Standard Tunnel Headboard)
  const portalCanvas = document.createElement('canvas');
  portalCanvas.width = 1024;
  portalCanvas.height = 256;
  const pctx = portalCanvas.getContext('2d')!;
  pctx.fillStyle = '#1e293b';
  pctx.fillRect(0, 0, 1024, 256);
  pctx.strokeStyle = '#f59e0b';
  pctx.lineWidth = 8;
  pctx.strokeRect(10, 10, 1004, 236);

  pctx.fillStyle = '#ffffff';
  pctx.font = 'bold 38px "Segoe UI", sans-serif';
  pctx.textAlign = 'center';
  pctx.fillText('अरावली सुरंग · ARAVALLI HIGHWAY TUNNEL', 512, 70);

  pctx.fillStyle = '#fef08a';
  pctx.font = 'bold 26px "Segoe UI", sans-serif';
  pctx.fillText('TUNNEL LENGTH: 2.4 KM · GNSS OCCLUSION ZONE', 512, 120);

  pctx.fillStyle = '#38bdf8';
  pctx.font = 'bold 24px monospace';
  pctx.fillText('AUTOMATIC OBU INERTIAL DEAD RECKONING (EKF) ENGAGED', 512, 170);

  pctx.fillStyle = '#f87171';
  pctx.font = 'bold 20px sans-serif';
  pctx.fillText('SWITCH ON HEADLIGHTS · MAINTAIN 80 KM/H · NO LANE CHANGE', 512, 215);

  const tunnelPortalTexture = new THREE.CanvasTexture(portalCanvas);
  tunnelPortalTexture.colorSpace = THREE.SRGBColorSpace;
  tunnelPortalTexture.anisotropy = aniso;

  // 7. Indian NH Kilometer Milestone (Yellow top = National Highway, White body)
  const msCanvas = document.createElement('canvas');
  msCanvas.width = 256;
  msCanvas.height = 512;
  const msctx = msCanvas.getContext('2d')!;
  msctx.fillStyle = '#ffffff';
  msctx.fillRect(0, 0, 256, 512);
  // NH Yellow Crown
  msctx.fillStyle = '#f59e0b';
  msctx.fillRect(0, 0, 256, 175);
  msctx.fillStyle = '#0f172a';
  msctx.font = 'bold 44px sans-serif';
  msctx.textAlign = 'center';
  msctx.fillText('NH', 128, 85);
  msctx.fillText('48', 128, 145);
  // White section
  msctx.fillStyle = '#1e293b';
  msctx.font = 'bold 36px sans-serif';
  msctx.fillText('DAUSA', 128, 250);
  msctx.font = 'bold 54px monospace';
  msctx.fillText('165', 128, 335);
  msctx.font = 'bold 24px sans-serif';
  msctx.fillText('GNSS TOLL', 128, 430);

  const milestoneTexture = new THREE.CanvasTexture(msCanvas);
  milestoneTexture.colorSpace = THREE.SRGBColorSpace;

  // 8. Authentic Indian HSRP Number Plates
  // Private Car Plate (White background with blue IND band)
  const pvCanvas = document.createElement('canvas');
  pvCanvas.width = 512;
  pvCanvas.height = 128;
  const pvctx = pvCanvas.getContext('2d')!;
  pvctx.fillStyle = '#ffffff';
  pvctx.fillRect(0, 0, 512, 128);
  pvctx.strokeStyle = '#0f172a';
  pvctx.lineWidth = 4;
  pvctx.strokeRect(4, 4, 504, 120);
  // Blue IND left strip
  pvctx.fillStyle = '#1e3a8a';
  pvctx.fillRect(4, 4, 48, 120);
  pvctx.fillStyle = '#fbbf24';
  pvctx.font = 'bold 16px sans-serif';
  pvctx.textAlign = 'center';
  pvctx.fillText('IND', 28, 70);
  // Plate number
  pvctx.fillStyle = '#0f172a';
  pvctx.font = 'bold 54px "Arial Black", sans-serif';
  pvctx.textAlign = 'center';
  pvctx.fillText('DL 01 GT 4821', 285, 84);

  const privatePlateTexture = new THREE.CanvasTexture(pvCanvas);
  privatePlateTexture.colorSpace = THREE.SRGBColorSpace;

  // Commercial Truck Plate (Yellow background)
  const comCanvas = document.createElement('canvas');
  comCanvas.width = 512;
  comCanvas.height = 128;
  const comctx = comCanvas.getContext('2d')!;
  comctx.fillStyle = '#facc15';
  comctx.fillRect(0, 0, 512, 128);
  comctx.strokeStyle = '#0f172a';
  comctx.lineWidth = 4;
  comctx.strokeRect(4, 4, 504, 120);
  comctx.fillStyle = '#1e3a8a';
  comctx.fillRect(4, 4, 48, 120);
  comctx.fillStyle = '#ffffff';
  comctx.font = 'bold 16px sans-serif';
  comctx.textAlign = 'center';
  comctx.fillText('IND', 28, 70);
  comctx.fillStyle = '#0f172a';
  comctx.font = 'bold 54px "Arial Black", sans-serif';
  comctx.textAlign = 'center';
  comctx.fillText('HR 55 AT 9024', 285, 84);

  const commercialPlateTexture = new THREE.CanvasTexture(comCanvas);
  commercialPlateTexture.colorSpace = THREE.SRGBColorSpace;

  // Luxury Bus Plate (Yellow commercial)
  const busPlateCanvas = document.createElement('canvas');
  busPlateCanvas.width = 512;
  busPlateCanvas.height = 128;
  const bplctx = busPlateCanvas.getContext('2d')!;
  bplctx.fillStyle = '#facc15';
  bplctx.fillRect(0, 0, 512, 128);
  bplctx.strokeStyle = '#0f172a';
  bplctx.lineWidth = 4;
  bplctx.strokeRect(4, 4, 504, 120);
  bplctx.fillStyle = '#1e3a8a';
  bplctx.fillRect(4, 4, 48, 120);
  bplctx.fillStyle = '#ffffff';
  bplctx.font = 'bold 16px sans-serif';
  bplctx.textAlign = 'center';
  bplctx.fillText('IND', 28, 70);
  bplctx.fillStyle = '#0f172a';
  bplctx.font = 'bold 54px "Arial Black", sans-serif';
  bplctx.textAlign = 'center';
  bplctx.fillText('MH 12 QX 7714', 285, 84);

  const busPlateTexture = new THREE.CanvasTexture(busPlateCanvas);
  busPlateTexture.colorSpace = THREE.SRGBColorSpace;

  // 9. Indian Truck Rear Art / NH Livery
  const artCanvas = document.createElement('canvas');
  artCanvas.width = 512;
  artCanvas.height = 256;
  const artctx = artCanvas.getContext('2d')!;
  artctx.fillStyle = '#dc2626';
  artctx.fillRect(0, 0, 512, 256);
  artctx.strokeStyle = '#facc15';
  artctx.lineWidth = 6;
  artctx.strokeRect(10, 10, 492, 236);

  artctx.fillStyle = '#facc15';
  artctx.font = 'bold 36px "Segoe UI", sans-serif';
  artctx.textAlign = 'center';
  artctx.fillText('HORN PLEASE', 256, 75);

  artctx.fillStyle = '#ffffff';
  artctx.font = 'bold 28px "Segoe UI", sans-serif';
  artctx.fillText('ALL INDIA PERMIT · GOODS CARRIER', 256, 140);

  artctx.fillStyle = '#38bdf8';
  artctx.font = 'bold 22px monospace';
  artctx.fillText('SPEED 80 KM/H · USE DIPPER AT NIGHT', 256, 205);

  const truckArtTexture = new THREE.CanvasTexture(artCanvas);
  truckArtTexture.colorSpace = THREE.SRGBColorSpace;

  // 10. Luxury Coach Bus LED Destination Board
  const busDecalCanvas = document.createElement('canvas');
  busDecalCanvas.width = 512;
  busDecalCanvas.height = 128;
  const bdctx = busDecalCanvas.getContext('2d')!;
  bdctx.fillStyle = '#020617';
  bdctx.fillRect(0, 0, 512, 128);
  bdctx.fillStyle = '#f59e0b';
  bdctx.font = 'bold 44px monospace';
  bdctx.textAlign = 'center';
  bdctx.fillText('DELHI - JAIPUR EXP', 256, 75);
  bdctx.font = 'bold 22px monospace';
  bdctx.fillStyle = '#38bdf8';
  bdctx.fillText('AIR-CONDITIONED MULTI-AXLE', 256, 110);

  const busDecalTexture = new THREE.CanvasTexture(busDecalCanvas);
  busDecalTexture.colorSpace = THREE.SRGBColorSpace;

  // 11. Soft Radial Contact Shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const shctx = shadowCanvas.getContext('2d')!;
  const shGrad = shctx.createRadialGradient(128, 128, 30, 128, 128, 128);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
  shGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.45)');
  shGrad.addColorStop(0.85, 'rgba(0, 0, 0, 0.12)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shctx.fillStyle = shGrad;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadowTexture = new THREE.CanvasTexture(shadowCanvas);

  // 12. 5G V2X Hexagonal Wireless Signal Wave
  const waveCanvas = document.createElement('canvas');
  waveCanvas.width = 512;
  waveCanvas.height = 512;
  const wctx = waveCanvas.getContext('2d')!;
  const drawHex = (cx: number, cy: number, radius: number, alpha: number, width: number) => {
    wctx.save();
    wctx.strokeStyle = `rgba(56, 189, 248, ${alpha})`;
    wctx.lineWidth = width;
    wctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 - Math.PI / 6;
      const px = cx + Math.cos(ang) * radius;
      const py = cy + Math.sin(ang) * radius;
      if (i === 0) wctx.moveTo(px, py);
      else wctx.lineTo(px, py);
    }
    wctx.closePath();
    wctx.stroke();
    wctx.restore();
  };
  drawHex(256, 256, 78, 0.9, 5);
  drawHex(256, 256, 132, 0.65, 4);
  drawHex(256, 256, 188, 0.42, 3.5);
  drawHex(256, 256, 238, 0.22, 3);
  const v2xHexWaveTexture = new THREE.CanvasTexture(waveCanvas);
  v2xHexWaveTexture.colorSpace = THREE.SRGBColorSpace;

  // 13. VW Digital Instrument Cockpit (1024x512)
  const clusterCanvas = document.createElement('canvas');
  clusterCanvas.width = 1024;
  clusterCanvas.height = 512;
  const cctx = clusterCanvas.getContext('2d')!;

  const renderCluster = (p: CockpitDisplayPayload) => {
    cctx.fillStyle = '#06090e';
    cctx.fillRect(0, 0, 1024, 512);

    // Speedometer Gauge Arc Left
    cctx.strokeStyle = '#1e293b';
    cctx.lineWidth = 14;
    cctx.beginPath();
    cctx.arc(260, 260, 170, Math.PI * 0.75, Math.PI * 2.25);
    cctx.stroke();

    const speedFrac = Math.min(1, p.speedKmh / 200);
    cctx.strokeStyle = p.speedKmh > 120 ? '#ef4444' : '#38bdf8';
    cctx.lineWidth = 14;
    cctx.beginPath();
    cctx.arc(260, 260, 170, Math.PI * 0.75, Math.PI * (0.75 + speedFrac * 1.5));
    cctx.stroke();

    cctx.fillStyle = '#ffffff';
    cctx.font = 'bold 96px "Inter", sans-serif';
    cctx.textAlign = 'center';
    cctx.fillText(Math.round(p.speedKmh).toString(), 260, 275);
    cctx.font = 'bold 22px sans-serif';
    cctx.fillStyle = '#94a3b8';
    cctx.fillText('KM/H', 260, 320);

    // Center Display: NavIC / OBU Status
    cctx.fillStyle = '#0e1726';
    cctx.fillRect(450, 60, 520, 390);
    cctx.strokeStyle = '#1e293b';
    cctx.lineWidth = 2;
    cctx.strokeRect(450, 60, 520, 390);

    cctx.fillStyle = p.tamperAlert ? '#ef4444' : p.inTunnel ? '#f59e0b' : '#10b981';
    cctx.font = 'bold 28px sans-serif';
    cctx.textAlign = 'left';
    cctx.fillText(
      p.tamperAlert
        ? '● TAMPER ALARM TRIGGERED'
        : p.inTunnel
        ? '● IMU DEAD RECKONING ACTIVE'
        : '● NavIC L5 + GPS RTK FIXED',
      475,
      115
    );

    cctx.font = 'bold 22px sans-serif';
    cctx.fillStyle = '#94a3b8';
    cctx.fillText(`CORRIDOR: ${p.corridorCode} (${p.laneLabel})`, 475, 170);
    cctx.fillText(`DISTANCE: ${p.tolledDistanceKm.toFixed(2)} KM`, 475, 215);
    cctx.fillText(`DYNAMIC TOLL: ₹${p.calculatedFeeInr.toFixed(2)}`, 475, 260);
    cctx.fillText(`V2X LATENCY: ${p.v2xLatencyMs} ms · SNR 34 dB`, 475, 305);
    cctx.fillText(`GNSS CEP: ±${p.gnssAccuracyMeters.toFixed(1)}m`, 475, 350);

    // OBU Encrypted Vault Status Indicator
    cctx.fillStyle = '#38bdf8';
    cctx.font = 'bold 20px monospace';
    cctx.fillText('OBU VAULT: SECURE ENCLAVE ACTIVE', 475, 410);
  };

  renderCluster({
    speedKmh: 98,
    tolledDistanceKm: 18.4,
    calculatedFeeInr: 39.56,
    inTunnel: false,
    tamperAlert: false,
    v2xLatencyMs: 4,
    corridorCode: 'NE-4 / NH-48',
    laneLabel: 'Fast Lane (L1)',
    steeringNorm: 0,
    obuSignalDbm: -66,
    gnssAccuracyMeters: 1.8,
  });

  const clusterTexture = new THREE.CanvasTexture(clusterCanvas);
  clusterTexture.colorSpace = THREE.SRGBColorSpace;

  // 14. Center Infotainment Navigation Screen (1024x512)
  const infoCanvas = document.createElement('canvas');
  infoCanvas.width = 1024;
  infoCanvas.height = 512;
  const ictx = infoCanvas.getContext('2d')!;

  const renderInfo = (p: CockpitDisplayPayload) => {
    ictx.fillStyle = '#080d1a';
    ictx.fillRect(0, 0, 1024, 512);

    // Live Map Graphic Simulation
    ictx.strokeStyle = '#1e293b';
    ictx.lineWidth = 1;
    for (let x = 0; x < 600; x += 40) {
      ictx.beginPath();
      ictx.moveTo(x, 0);
      ictx.lineTo(x, 512);
      ictx.stroke();
    }
    for (let y = 0; y < 512; y += 40) {
      ictx.beginPath();
      ictx.moveTo(0, y);
      ictx.lineTo(600, y);
      ictx.stroke();
    }

    // Curved highway route path
    ictx.strokeStyle = '#38bdf8';
    ictx.lineWidth = 10;
    ictx.beginPath();
    ictx.moveTo(300, 512);
    ictx.quadraticCurveTo(320, 260, 290, 0);
    ictx.stroke();

    // Vehicle position blip
    ictx.fillStyle = '#ef4444';
    ictx.beginPath();
    ictx.arc(305, 340, 10, 0, Math.PI * 2);
    ictx.fill();
    ictx.strokeStyle = '#ffffff';
    ictx.lineWidth = 3;
    ictx.stroke();

    // Right Telemetry Panel
    ictx.fillStyle = '#0c1322';
    ictx.fillRect(600, 0, 424, 512);
    ictx.fillStyle = '#38bdf8';
    ictx.font = 'bold 26px sans-serif';
    ictx.textAlign = 'left';
    ictx.fillText('NavIC SPATIAL STUDIO', 630, 60);

    ictx.fillStyle = '#94a3b8';
    ictx.font = '20px sans-serif';
    ictx.fillText('Live Geofence Telemetry', 630, 100);

    ictx.fillStyle = '#e2e8f0';
    ictx.font = 'bold 22px monospace';
    ictx.fillText(`TOLL: ₹${p.calculatedFeeInr.toFixed(2)}`, 630, 160);
    ictx.fillText(`DIST: ${p.tolledDistanceKm.toFixed(1)} KM`, 630, 205);
    ictx.fillText(`SPEED: ${Math.round(p.speedKmh)} KM/H`, 630, 250);
    ictx.fillText(`V2X: 5G Uu + PC5`, 630, 295);

    ictx.fillStyle = '#10b981';
    ictx.font = 'bold 20px monospace';
    ictx.fillText('ZERO DATA LEAKAGE', 630, 360);
    ictx.font = '16px sans-serif';
    ictx.fillStyle = '#64748b';
    ictx.fillText('Privacy-first On-Board Unit', 630, 395);
  };
  renderInfo({
    speedKmh: 98,
    tolledDistanceKm: 18.4,
    calculatedFeeInr: 39.56,
    inTunnel: false,
    tamperAlert: false,
    v2xLatencyMs: 4,
    corridorCode: 'NE-4',
    laneLabel: 'Fast Lane',
    steeringNorm: 0,
    obuSignalDbm: -66,
    gnssAccuracyMeters: 1.8,
  });

  const infotainmentTexture = new THREE.CanvasTexture(infoCanvas);
  infotainmentTexture.colorSpace = THREE.SRGBColorSpace;

  // 15. Weathered Precast Concrete Jersey Median Barrier Texture (with NHAI Kerb Stripes)
  const medCanvas = document.createElement('canvas');
  medCanvas.width = 512;
  medCanvas.height = 512;
  const mctx = medCanvas.getContext('2d')!;
  mctx.fillStyle = '#7b8490';
  mctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const v = 95 + Math.floor(Math.random() * 48);
    mctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 4}, 0.42)`;
    mctx.fillRect(Math.random() * 512, Math.random() * 512, 2.5, 2.5);
  }
  // Precast vertical expansion seams
  mctx.strokeStyle = 'rgba(30, 36, 46, 0.55)';
  mctx.lineWidth = 4;
  for (let y = 0; y < 512; y += 128) {
    mctx.beginPath();
    mctx.moveTo(0, y);
    mctx.lineTo(512, y);
    mctx.stroke();
  }
  // Road-level grime + NHAI black/yellow kerb accent strips on outer lower skirts
  const grimeL = mctx.createLinearGradient(0, 0, 95, 0);
  grimeL.addColorStop(0, 'rgba(28, 32, 38, 0.65)');
  grimeL.addColorStop(1, 'rgba(28, 32, 38, 0)');
  mctx.fillStyle = grimeL;
  mctx.fillRect(0, 0, 95, 512);
  const grimeR = mctx.createLinearGradient(417, 0, 512, 0);
  grimeR.addColorStop(0, 'rgba(28, 32, 38, 0)');
  grimeR.addColorStop(1, 'rgba(28, 32, 38, 0.65)');
  mctx.fillStyle = grimeR;
  mctx.fillRect(417, 0, 95, 512);
  for (let y = 0; y < 512; y += 64) {
    mctx.fillStyle = (y / 64) % 2 === 0 ? '#eab308' : '#111827';
    mctx.fillRect(0, y, 24, 64);
    mctx.fillRect(488, y, 24, 64);
  }
  const medianConcreteTexture = new THREE.CanvasTexture(medCanvas);
  medianConcreteTexture.colorSpace = THREE.SRGBColorSpace;
  medianConcreteTexture.wrapS = THREE.RepeatWrapping;
  medianConcreteTexture.wrapT = THREE.RepeatWrapping;
  medianConcreteTexture.repeat.set(1, 36);
  medianConcreteTexture.anisotropy = aniso;

  // 16. Botanical Alpha-Tested Tree Foliage Card (Neem / Acacia leaf clusters)
  const folCanvas = document.createElement('canvas');
  folCanvas.width = 512;
  folCanvas.height = 512;
  const fctx = folCanvas.getContext('2d')!;
  fctx.clearRect(0, 0, 512, 512);
  const leafPalette = ['#234424', '#2e572c', '#376432', '#1d381e', '#46743a'];
  for (let i = 0; i < 620; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.pow(Math.random(), 0.6) * 215;
    const lx = 256 + Math.cos(ang) * rad;
    const ly = 256 + Math.sin(ang) * rad * 0.86;
    const w = 14 + Math.random() * 18;
    const h = 6 + Math.random() * 8;
    fctx.save();
    fctx.translate(lx, ly);
    fctx.rotate(Math.random() * Math.PI);
    fctx.fillStyle = leafPalette[i % leafPalette.length];
    fctx.beginPath();
    fctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    fctx.fill();
    fctx.restore();
  }
  const foliageCardTexture = new THREE.CanvasTexture(folCanvas);
  foliageCardTexture.colorSpace = THREE.SRGBColorSpace;
  foliageCardTexture.anisotropy = aniso;

  // 17. Median Oleander Scrub Alpha Card (Realistic narrow leaves + sparse white/pink blossoms)
  const olCanvas = document.createElement('canvas');
  olCanvas.width = 256;
  olCanvas.height = 256;
  const octx = olCanvas.getContext('2d')!;
  octx.clearRect(0, 0, 256, 256);
  const olPalette = ['#254225', '#2f532c', '#3c6334', '#1d361d'];
  for (let i = 0; i < 240; i++) {
    const lx = 34 + Math.random() * 188;
    const ly = 44 + Math.random() * 195;
    octx.save();
    octx.translate(lx, ly);
    octx.rotate(-Math.PI * 0.5 + (Math.random() - 0.5) * 1.4);
    octx.fillStyle = olPalette[i % olPalette.length];
    octx.beginPath();
    octx.ellipse(0, 0, 14, 3.5, 0, 0, Math.PI * 2);
    octx.fill();
    octx.restore();
  }
  for (let i = 0; i < 26; i++) {
    octx.fillStyle = i % 2 === 0 ? '#f472b6' : '#fce7f3';
    octx.beginPath();
    octx.arc(48 + Math.random() * 160, 48 + Math.random() * 120, 3.5, 0, Math.PI * 2);
    octx.fill();
  }
  const oleanderShrubTexture = new THREE.CanvasTexture(olCanvas);
  oleanderShrubTexture.colorSpace = THREE.SRGBColorSpace;
  oleanderShrubTexture.anisotropy = aniso;

  // 18. Weathered Tree Bark Texture
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 256;
  barkCanvas.height = 256;
  const bkctx = barkCanvas.getContext('2d')!;
  bkctx.fillStyle = '#473628';
  bkctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 320; i++) {
    bkctx.fillStyle = i % 2 === 0 ? 'rgba(30, 21, 14, 0.55)' : 'rgba(96, 75, 56, 0.35)';
    bkctx.fillRect(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 5, 22 + Math.random() * 40);
  }
  const barkTexture = new THREE.CanvasTexture(barkCanvas);
  barkTexture.colorSpace = THREE.SRGBColorSpace;

  // 19. Luxury Intercity AC Coach Side Livery (Volvo 9600 Pearl White + Slate Teal Graphics)
  const coachCanvas = document.createElement('canvas');
  coachCanvas.width = 1024;
  coachCanvas.height = 256;
  const chctx = coachCanvas.getContext('2d')!;
  chctx.fillStyle = '#e5e9f0';
  chctx.fillRect(0, 0, 1024, 256);
  // Lower metallic skirt & luggage bay doors
  chctx.fillStyle = '#1e293b';
  chctx.fillRect(0, 206, 1024, 50);
  chctx.fillStyle = '#cbd5e1';
  chctx.fillRect(0, 152, 1024, 54);
  chctx.strokeStyle = '#64748b';
  chctx.lineWidth = 2;
  for (let x = 140; x <= 840; x += 140) {
    chctx.strokeRect(x, 154, 136, 50);
  }
  // Sweeping express wave stripe
  chctx.fillStyle = '#0284c7';
  chctx.beginPath();
  chctx.moveTo(0, 134);
  chctx.bezierCurveTo(320, 148, 680, 114, 1024, 128);
  chctx.lineTo(1024, 154);
  chctx.lineTo(0, 154);
  chctx.closePath();
  chctx.fill();
  // Tinted panoramic passenger window band with glass reflection gradient
  const winGrad = chctx.createLinearGradient(0, 28, 0, 126);
  winGrad.addColorStop(0, '#090d16');
  winGrad.addColorStop(0.55, '#131d2e');
  winGrad.addColorStop(1, '#070a11');
  chctx.fillStyle = winGrad;
  chctx.fillRect(46, 26, 932, 100);
  chctx.strokeStyle = '#05070b';
  chctx.lineWidth = 4;
  for (let x = 150; x < 970; x += 116) {
    chctx.beginPath();
    chctx.moveTo(x, 26);
    chctx.lineTo(x, 126);
    chctx.stroke();
  }
  const coachSideTexture = new THREE.CanvasTexture(coachCanvas);
  coachSideTexture.colorSpace = THREE.SRGBColorSpace;
  coachSideTexture.anisotropy = aniso;

  // 20. Asphalt Bump Map (Micro-aggregate grain + subtle paving seam relief)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bpctx = bumpCanvas.getContext('2d')!;
  bpctx.fillStyle = '#808080';
  bpctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 24000; i++) {
    const v = 70 + Math.floor(Math.random() * 130);
    bpctx.fillStyle = `rgb(${v},${v},${v})`;
    bpctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(bumpCanvas);
  asphaltBump.colorSpace = THREE.NoColorSpace;
  asphaltBump.wrapS = THREE.RepeatWrapping;
  asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.repeat.set(3, 36);
  asphaltBump.anisotropy = aniso;

  // 21. Highway Shoulder Gravel & Sandstone Verge Texture
  const shvCanvas = document.createElement('canvas');
  shvCanvas.width = 512;
  shvCanvas.height = 512;
  const shvctx = shvCanvas.getContext('2d')!;
  shvctx.fillStyle = '#5a5346';
  shvctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const v = 58 + Math.floor(Math.random() * 75);
    shvctx.fillStyle = `rgb(${v + 10},${v + 4},${v - 6})`;
    shvctx.fillRect(Math.random() * 512, Math.random() * 512, 2.5, 2.5);
  }
  const shoulderGravelTexture = new THREE.CanvasTexture(shvCanvas);
  shoulderGravelTexture.colorSpace = THREE.SRGBColorSpace;
  shoulderGravelTexture.wrapS = THREE.RepeatWrapping;
  shoulderGravelTexture.wrapT = THREE.RepeatWrapping;
  shoulderGravelTexture.repeat.set(2, 48);
  shoulderGravelTexture.anisotropy = aniso;

  // 22. Automotive Tire Chevron Tread Bump Map
  const treadCanvas = document.createElement('canvas');
  treadCanvas.width = 256;
  treadCanvas.height = 512;
  const trdctx = treadCanvas.getContext('2d')!;
  trdctx.fillStyle = '#c8c8c8';
  trdctx.fillRect(0, 0, 256, 512);
  trdctx.fillStyle = '#202020';
  // Longitudinal water-evacuation grooves
  trdctx.fillRect(68, 0, 14, 512);
  trdctx.fillRect(121, 0, 14, 512);
  trdctx.fillRect(174, 0, 14, 512);
  // Diagonal shoulder sipes
  trdctx.lineWidth = 8;
  trdctx.strokeStyle = '#262626';
  for (let y = -32; y < 544; y += 32) {
    trdctx.beginPath();
    trdctx.moveTo(0, y);
    trdctx.lineTo(128, y + 24);
    trdctx.lineTo(256, y);
    trdctx.stroke();
  }
  const tireTreadBump = new THREE.CanvasTexture(treadCanvas);
  tireTreadBump.colorSpace = THREE.NoColorSpace;
  tireTreadBump.wrapS = THREE.RepeatWrapping;
  tireTreadBump.wrapT = THREE.RepeatWrapping;
  tireTreadBump.repeat.set(1, 3);

  // 23. Honeycomb Automotive Grille Mesh Texture
  const grCanvas = document.createElement('canvas');
  grCanvas.width = 256;
  grCanvas.height = 128;
  const grctx = grCanvas.getContext('2d')!;
  grctx.fillStyle = '#07090d';
  grctx.fillRect(0, 0, 256, 128);
  grctx.strokeStyle = '#272f3d';
  grctx.lineWidth = 3;
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 256; x += 18) {
      const ox = (y / 16) % 2 === 0 ? 0 : 9;
      grctx.strokeRect(x + ox, y, 12, 10);
    }
  }
  const grilleMeshTexture = new THREE.CanvasTexture(grCanvas);
  grilleMeshTexture.colorSpace = THREE.SRGBColorSpace;
  grilleMeshTexture.wrapS = THREE.RepeatWrapping;
  grilleMeshTexture.wrapT = THREE.RepeatWrapping;
  grilleMeshTexture.repeat.set(3, 1);

  // 24. High-Altitude Soft Cumulus Cloud Sky Layer
  const cldCanvas = document.createElement('canvas');
  cldCanvas.width = 1024;
  cldCanvas.height = 1024;
  const clctx = cldCanvas.getContext('2d')!;
  clctx.clearRect(0, 0, 1024, 1024);
  for (let c = 0; c < 42; c++) {
    const cx = 80 + Math.random() * 864;
    const cy = 80 + Math.random() * 864;
    for (let puff = 0; puff < 7; puff++) {
      const px = cx + (Math.random() - 0.5) * 140;
      const py = cy + (Math.random() - 0.5) * 70;
      const rad = 45 + Math.random() * 85;
      const grad = clctx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.32)');
      grad.addColorStop(0.55, 'rgba(241, 245, 249, 0.14)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      clctx.fillStyle = grad;
      clctx.beginPath();
      clctx.arc(px, py, rad, 0, Math.PI * 2);
      clctx.fill();
    }
  }
  const cloudTexture = new THREE.CanvasTexture(cldCanvas);
  cloudTexture.colorSpace = THREE.SRGBColorSpace;
  cloudTexture.wrapS = THREE.RepeatWrapping;
  cloudTexture.wrapT = THREE.RepeatWrapping;
  cloudTexture.repeat.set(2, 2);

  return {
    asphaltAlbedo,
    asphaltRoughness,
    asphaltBump,
    shoulderGravelTexture,
    tireTreadBump,
    grilleMeshTexture,
    cloudTexture,
    terrainAlbedo,
    medianConcreteTexture,
    foliageCardTexture,
    oleanderShrubTexture,
    barkTexture,
    coachSideTexture,
    tunnelLiningAlbedo,
    tunnelLiningRoughness,
    signageTexture,
    tunnelPortalTexture,
    milestoneTexture,
    privatePlateTexture,
    commercialPlateTexture,
    busPlateTexture,
    truckArtTexture,
    busDecalTexture,
    contactShadowTexture,
    v2xHexWaveTexture,
    clusterTexture,
    infotainmentTexture,
    updateCockpitDisplays: (p: CockpitDisplayPayload) => {
      renderCluster(p);
      clusterTexture.needsUpdate = true;
      renderInfo(p);
      infotainmentTexture.needsUpdate = true;
    },
    updateHighwaySignage: (code: string, origin: string, dest: string) => {
      renderSign(code, origin, dest);
      signageTexture.needsUpdate = true;
    },
    dispose: () => {
      asphaltAlbedo.dispose();
      asphaltRoughness.dispose();
      asphaltBump.dispose();
      shoulderGravelTexture.dispose();
      tireTreadBump.dispose();
      grilleMeshTexture.dispose();
      cloudTexture.dispose();
      terrainAlbedo.dispose();
      medianConcreteTexture.dispose();
      foliageCardTexture.dispose();
      oleanderShrubTexture.dispose();
      barkTexture.dispose();
      coachSideTexture.dispose();
      tunnelLiningAlbedo.dispose();
      tunnelLiningRoughness.dispose();
      signageTexture.dispose();
      tunnelPortalTexture.dispose();
      milestoneTexture.dispose();
      privatePlateTexture.dispose();
      commercialPlateTexture.dispose();
      busPlateTexture.dispose();
      truckArtTexture.dispose();
      busDecalTexture.dispose();
      contactShadowTexture.dispose();
      v2xHexWaveTexture.dispose();
      clusterTexture.dispose();
      infotainmentTexture.dispose();
    },
  };
}
