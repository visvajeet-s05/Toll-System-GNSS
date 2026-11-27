import * as THREE from 'three';
import { LatLngLiteral } from '../types/tolling';
import { createMapOverlayVehicle } from './models';

export interface OverlayVehicleActor {
  position: LatLngLiteral;
  headingDeg: number;
  isHero: boolean;
  colorHex: number;
}

export interface OverlayRenderState {
  hero: OverlayVehicleActor | null;
  traffic: OverlayVehicleActor[];
  inTunnel: boolean;
}

export interface WebGLOverlayViewInstance {
  onAdd: () => void;
  onContextRestored: (opts: { gl: WebGLRenderingContext }) => void;
  onDraw: (opts: {
    gl: WebGLRenderingContext;
    transformer: {
      fromLatLngAltitude: (pos: { lat: number; lng: number; altitude?: number }) => Float64Array;
      getCameraParams: () => { zoom?: number };
    };
  }) => void;
  onContextLost: () => void;
  onRemove: () => void;
  requestRedraw: () => void;
  setMap: (map: unknown | null) => void;
}

export type WebGLOverlayViewCtor = new () => WebGLOverlayViewInstance;

/**
 * Attaches a Three.js WebGLOverlayView directly onto a Vector Google Map so real 3D vehicles
 * and animated 5G V2X pulse rings render georeferenced onto Google Maps roads.
 */
export function createGoogleMaps3DVehicleOverlay(
  map: unknown,
  WebGLOverlayViewClass: WebGLOverlayViewCtor,
  getState: () => OverlayRenderState
): {
  destroy: () => void;
  requestRedraw: () => void;
} {
  const overlay = new WebGLOverlayViewClass();

  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let heroGroup: THREE.Group | null = null;
  let pulseRing: THREE.Mesh | null = null;
  let trafficGroups: THREE.Group[] = [];
  let disposed = false;

  const anchorMatrix = new THREE.Matrix4();
  const modelMatrix = new THREE.Matrix4();
  const rotEuler = new THREE.Euler();
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  overlay.onAdd = () => {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera();

    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    const sun = new THREE.DirectionalLight(0xfff4db, 1.85);
    sun.position.set(0.4, -0.5, 1.0).normalize();
    scene.add(ambient, sun);

    heroGroup = createMapOverlayVehicle(true, 0x0b0f17);
    heroGroup.rotation.x = Math.PI / 2;
    scene.add(heroGroup);

    const ringGeo = new THREE.RingGeometry(2.6, 3.3, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    pulseRing = new THREE.Mesh(ringGeo, ringMat);
    pulseRing.position.z = 0.25;
    scene.add(pulseRing);

    const trafficColors = [0xd97706, 0x059669, 0x991b1b];
    trafficGroups = trafficColors.map((col) => {
      const g = createMapOverlayVehicle(false, col);
      g.rotation.x = Math.PI / 2;
      g.visible = false;
      scene!.add(g);
      return g;
    });
  };

  overlay.onContextRestored = ({ gl }) => {
    renderer = new THREE.WebGLRenderer({
      canvas: gl.canvas,
      context: gl,
      ...gl.getContextAttributes(),
    });
    renderer.autoClear = false;
  };

  overlay.onDraw = ({ gl, transformer }) => {
    if (disposed || !renderer || !scene || !camera || !heroGroup) return;

    const state = getState();
    const camParams = transformer.getCameraParams();
    const zoom = camParams.zoom ?? 15;
    const worldScale = zoom >= 16.5 ? 1.45 : Math.min(28, Math.pow(2, 16.5 - zoom) * 1.45);

    if (state.hero) {
      heroGroup.visible = true;
      const anchor = { lat: state.hero.position.lat, lng: state.hero.position.lng, altitude: 0.4 };
      const rawMat = transformer.fromLatLngAltitude(anchor);
      anchorMatrix.fromArray(rawMat as unknown as number[]);

      const rad = -(state.hero.headingDeg * Math.PI) / 180;
      camera.projectionMatrix.copy(anchorMatrix);

      heroGroup.position.set(0, 0, 0);
      heroGroup.rotation.set(Math.PI / 2, rad, 0, 'ZXY');
      heroGroup.scale.setScalar(worldScale);

      if (pulseRing) {
        pulseRing.visible = true;
        const pulse = 1 + ((performance.now() * 0.0014) % 1.2);
        pulseRing.scale.setScalar(worldScale * pulse);
        const pMat = pulseRing.material as THREE.MeshBasicMaterial;
        pMat.opacity = Math.max(0, 0.65 * (1 - (pulse - 1) / 1.2));
        pMat.color.setHex(state.inTunnel ? 0xf59e0b : 0x22d3ee);
      }

      const metersPerDegLat = 111320;
      const metersPerDegLng = 111320 * Math.cos((anchor.lat * Math.PI) / 180);

      trafficGroups.forEach((tg, i) => {
        const actor = state.traffic[i];
        if (!actor) {
          tg.visible = false;
          return;
        }
        tg.visible = true;
        const dx = (actor.position.lng - anchor.lng) * metersPerDegLng;
        const dy = (actor.position.lat - anchor.lat) * metersPerDegLat;
        const actorRad = -(actor.headingDeg * Math.PI) / 180;
        posVec.set(dx, dy, 0.3);
        rotEuler.set(Math.PI / 2, actorRad, 0, 'ZXY');
        quat.setFromEuler(rotEuler);
        scaleVec.setScalar(worldScale);
        modelMatrix.compose(posVec, quat, scaleVec);
        tg.matrixAutoUpdate = false;
        tg.matrix.copy(modelMatrix);
      });
    } else {
      heroGroup.visible = false;
      if (pulseRing) pulseRing.visible = false;
      trafficGroups.forEach((tg) => {
        tg.visible = false;
      });
    }

    renderer.resetState();
    renderer.render(scene, camera);
    gl.flush();
  };

  overlay.onContextLost = () => {
    renderer?.dispose();
    renderer = null;
  };

  overlay.onRemove = () => {
    scene = null;
    camera = null;
    heroGroup = null;
    pulseRing = null;
    trafficGroups = [];
  };

  overlay.setMap(map);

  return {
    requestRedraw: () => {
      if (!disposed) overlay.requestRedraw();
    },
    destroy: () => {
      disposed = true;
      overlay.setMap(null);
      renderer?.dispose();
      renderer = null;
    },
  };
}
