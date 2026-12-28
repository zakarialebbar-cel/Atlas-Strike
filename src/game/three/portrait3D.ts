import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getFighter } from '../fighters';
import { buildFighter3D } from './fighter3D';
import { createProceduralTextureSet, ProceduralTextureSet } from './materials';

const PORTRAIT_SIZE = 320;
const portraitCache = new Map<string, string>();
const pendingQueue: string[] = [];
const queuedSet = new Set<string>();
const listeners = new Map<string, Set<(url: string) => void>>();

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let envTarget: THREE.WebGLRenderTarget | null = null;
let sharedTextures: ProceduralTextureSet | null = null;
let keyLight: THREE.DirectionalLight | null = null;
let rimLight: THREE.DirectionalLight | null = null;
let accentLight: THREE.PointLight | null = null;
let fillLight: THREE.DirectionalLight | null = null;
let processing = false;
let webglUnavailable = false;
const _headPos = new THREE.Vector3();

function ensurePortraitEngine(): boolean {
  if (webglUnavailable) return false;
  if (renderer && scene && camera && sharedTextures) return true;
  if (typeof document === 'undefined') return false;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = PORTRAIT_SIZE;
    canvas.height = PORTRAIT_SIZE;

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.setSize(PORTRAIT_SIZE, PORTRAIT_SIZE, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.shadowMap.enabled = false;

    scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);

    // Balanced soft studio fill so white shirts, lab coats, dark hair & skin tones read true to photos
    const hemi = new THREE.HemisphereLight('#F1F5F9', '#4A392E', 0.88);
    scene.add(hemi);

    // Warm flattering front-3/4 portrait key light
    keyLight = new THREE.DirectionalLight('#FFF7ED', 1.75);
    keyLight.position.set(1.9, 1.9, 2.5);
    scene.add(keyLight);

    // Soft cool bounce keeping dark jackets/turtlenecks legible without harsh black crush
    fillLight = new THREE.DirectionalLight('#DBEAFE', 0.65);
    fillLight.position.set(-2.3, 1.1, 1.9);
    scene.add(fillLight);

    // Subtle crisp elemental rim separating hair & shoulders cleanly from dark backdrop
    rimLight = new THREE.DirectionalLight('#93C5FD', 1.15);
    rimLight.position.set(-2.1, 1.7, -1.9);
    scene.add(rimLight);

    // Gentle hair-light accent so curly/straight dark hair shows natural sheen
    accentLight = new THREE.PointLight('#FDE68A', 0.52, 4.5, 1.5);
    accentLight.position.set(0.9, 1.9, 1.1);
    scene.add(accentLight);

    sharedTextures = createProceduralTextureSet('#334155', '#1E293B', '#F59E0B', '#64748B', 1);
    return true;
  } catch {
    webglUnavailable = true;
    renderer = null;
    scene = null;
    camera = null;
    return false;
  }
}

function buildStudioBackdropTexture(primaryHex: string, secondaryHex: string, glowHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#162033');
  bg.addColorStop(0.54, '#1B263B');
  bg.addColorStop(1, '#0C1220');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  const outer = ctx.createRadialGradient(128, 108, 18, 128, 108, 134);
  outer.addColorStop(0, `${primaryHex}62`);
  outer.addColorStop(0.5, `${glowHex}24`);
  outer.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, 256, 256);

  const inner = ctx.createRadialGradient(128, 94, 4, 128, 94, 72);
  inner.addColorStop(0, `${secondaryHex}2C`);
  inner.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = inner;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function renderPortraitNow(fighterId: string): string | null {
  if (!ensurePortraitEngine() || !renderer || !scene || !camera || !sharedTextures) return null;

  const def = getFighter(fighterId);
  const rig = buildFighter3D(def, sharedTextures, true);
  rig.setPortraitPose(0.25);

  const bgTex = buildStudioBackdropTexture(def.palette.primary, def.palette.secondary, def.palette.glow);
  scene.background = bgTex;

  if (rimLight) rimLight.color.set(def.palette.primary);
  if (accentLight) accentLight.color.set(def.palette.secondary);

  scene.add(rig.root);
  rig.root.updateMatrixWorld(true);
  rig.headGroup.getWorldPosition(_headPos);

  // Frame head, hair/cap, face, shoulders & chest emblem cleanly above card labels
  const lookY = _headPos.y - 0.19;
  camera.fov = 31;
  camera.updateProjectionMatrix();
  camera.position.set(0.18, _headPos.y - 0.08, 1.8);
  camera.lookAt(0, lookY, 0);

  renderer.render(scene, camera);
  let dataUrl: string | null = null;
  try {
    dataUrl = renderer.domElement.toDataURL('image/png');
  } catch {
    dataUrl = null;
  }

  scene.remove(rig.root);
  scene.background = null;
  bgTex.dispose();
  rig.dispose();

  if (dataUrl) {
    portraitCache.set(fighterId, dataUrl);
  }
  return dataUrl;
}

function processQueue() {
  if (processing) return;
  if (pendingQueue.length === 0) return;
  processing = true;

  const nextId = pendingQueue.shift()!;
  queuedSet.delete(nextId);

  const run = () => {
    try {
      const url = portraitCache.get(nextId) ?? renderPortraitNow(nextId);
      if (url) {
        const subs = listeners.get(nextId);
        if (subs) {
          subs.forEach((cb) => cb(url));
          listeners.delete(nextId);
        }
      }
    } finally {
      processing = false;
      if (pendingQueue.length > 0) {
        window.setTimeout(processQueue, 12);
      }
    }
  };

  window.setTimeout(run, 8);
}

export function getCachedPortrait3D(fighterId: string): string | null {
  return portraitCache.get(fighterId) ?? null;
}

export function requestPortrait3D(fighterId: string, onReady: (dataUrl: string) => void): () => void {
  const cached = portraitCache.get(fighterId);
  if (cached) {
    onReady(cached);
    return () => {};
  }
  if (webglUnavailable) return () => {};

  let set = listeners.get(fighterId);
  if (!set) {
    set = new Set();
    listeners.set(fighterId, set);
  }
  set.add(onReady);

  if (!queuedSet.has(fighterId)) {
    queuedSet.add(fighterId);
    pendingQueue.push(fighterId);
    processQueue();
  }

  return () => {
    const s = listeners.get(fighterId);
    if (s) {
      s.delete(onReady);
      if (s.size === 0) listeners.delete(fighterId);
    }
  };
}
