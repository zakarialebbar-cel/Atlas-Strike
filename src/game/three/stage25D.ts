import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARENA_WIDTH, CombatSimulation, FLOOR_Y } from '../combatEngine';
import { getFighter } from '../fighters';
import {
  FIGHTER_SPRITE_CANVAS_SIZE,
  FIGHTER_SPRITE_PIVOT_Y,
  renderFighterSpriteToCanvas,
} from '../renderer';
import { StageDef } from '../types';
import { createProceduralTextureSet, ProceduralTextureSet } from './materials';

const SIM_TO_WORLD = 0.0088;
const SPRITE_WORLD_SIZE = FIGHTER_SPRITE_CANVAS_SIZE * SIM_TO_WORLD;
const SPRITE_FOOT_OFFSET = (FIGHTER_SPRITE_CANVAS_SIZE - FIGHTER_SPRITE_PIVOT_Y) * SIM_TO_WORLD;
const SPRITE_BASE_CENTER_Y = SPRITE_WORLD_SIZE * 0.5 - SPRITE_FOOT_OFFSET;

function simXToWorld(x: number): number {
  return (x - ARENA_WIDTH * 0.5) * SIM_TO_WORLD;
}

function simYToWorld(y: number): number {
  return Math.max(0, (FLOOR_Y - y) * SIM_TO_WORLD);
}

export interface Stage25DController {
  isSoftwareGl: boolean;
  setMatch: (p1Id: string, p2Id: string, stage: StageDef) => void;
  renderFrame: (sim: CombatSimulation, dt: number, elapsed: number) => void;
  afterDraw: (cb: () => void) => number;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

interface SpriteFighterPlane {
  group: THREE.Group;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  reflection: THREE.Mesh;
  shadow: THREE.Mesh;
}

interface PooledProjectileMesh {
  id: number;
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
  halo: THREE.Sprite;
}

interface PooledParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface PooledRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

// Reusable scratch vectors (zero GC in render loop)
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _lookCurrent = new THREE.Vector3();
const _lookWithShake = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Slices the real stage artwork into:
 * - upper city backdrop texture (full width, top 77%)
 * - seamless stone floor texture (bottom 23%, mirrored vertically to remove horizon seam)
 * - left & right midground parallax wing slices
 */
function buildSlicedStageTextures(
  img: HTMLImageElement,
  maxAniso: number
): {
  city: THREE.CanvasTexture;
  floor: THREE.CanvasTexture;
  leftWing: THREE.CanvasTexture;
  rightWing: THREE.CanvasTexture;
  topEdgeColor: string;
} {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const splitY = Math.round(ih * 0.77);

  // 1. Far city backdrop (top 77%) with soft bottom fade so it melts into the 3D stone floor
  const cityCanvas = document.createElement('canvas');
  cityCanvas.width = 1024;
  cityCanvas.height = 512;
  const cctx = cityCanvas.getContext('2d')!;
  cctx.drawImage(img, 0, 0, iw, splitY, 0, 0, cityCanvas.width, cityCanvas.height);

  // Sample average top edge sky color to seamlessly extend portrait top sky
  const sample = cctx.getImageData(0, 2, cityCanvas.width, 1).data;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const count = cityCanvas.width;
  for (let i = 0; i < count; i++) {
    sr += sample[i * 4];
    sg += sample[i * 4 + 1];
    sb += sample[i * 4 + 2];
  }
  const topEdgeColor = `rgb(${Math.round(sr / count)}, ${Math.round(sg / count)}, ${Math.round(sb / count)})`;

  // Subtle warm atmospheric haze along the bottom 10% of city layer
  const botHaze = cctx.createLinearGradient(0, cityCanvas.height * 0.88, 0, cityCanvas.height);
  const fSample = (() => {
    const tmp = document.createElement('canvas');
    tmp.width = 16;
    tmp.height = 8;
    const tctx = tmp.getContext('2d')!;
    tctx.drawImage(img, 0, splitY, iw, Math.max(1, ih - splitY), 0, 0, 16, 8);
    const pd = tctx.getImageData(8, 2, 1, 1).data;
    return `rgba(${pd[0]}, ${pd[1]}, ${pd[2]},`;
  })();
  botHaze.addColorStop(0.0, `${fSample} 0)`);
  botHaze.addColorStop(1.0, `${fSample} 0.55)`);
  cctx.fillStyle = botHaze;
  cctx.fillRect(0, cityCanvas.height * 0.88, cityCanvas.width, cityCanvas.height * 0.12);

  const city = new THREE.CanvasTexture(cityCanvas);
  city.colorSpace = THREE.SRGBColorSpace;
  city.wrapS = THREE.ClampToEdgeWrapping;
  city.wrapT = THREE.ClampToEdgeWrapping;
  city.anisotropy = maxAniso;

  // 2. Real stone ground plane texture (seamless single courtyard, excluding dark JPG bottom border)
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 1024;
  floorCanvas.height = 512;
  const fctx = floorCanvas.getContext('2d')!;
  const safeTopY = Math.min(ih - 8, splitY + Math.round(ih * 0.015));
  const safeBotTrim = Math.round(ih * 0.025);
  const floorSrcH = Math.max(1, ih - safeTopY - safeBotTrim);
  fctx.drawImage(img, 0, safeTopY, iw, floorSrcH, 0, 0, floorCanvas.width, floorCanvas.height);

  // Softly cross-blend the far left & right edges horizontally for seamless RepeatWrapping
  const edgeW = 64;
  fctx.save();
  fctx.globalAlpha = 0.5;
  fctx.drawImage(floorCanvas, 0, 0, edgeW, floorCanvas.height, floorCanvas.width - edgeW, 0, edgeW, floorCanvas.height);
  fctx.restore();

  const floor = new THREE.CanvasTexture(floorCanvas);
  floor.colorSpace = THREE.SRGBColorSpace;
  floor.wrapS = THREE.RepeatWrapping;
  floor.wrapT = THREE.ClampToEdgeWrapping;
  floor.repeat.set(1, 1);
  floor.anisotropy = maxAniso;

  // 3. Left & right angled midground parallax wings (outer arches + crowds)
  const makeWing = (srcXRatio: number, srcWRatio: number): THREE.CanvasTexture => {
    const wc = document.createElement('canvas');
    wc.width = 384;
    wc.height = 512;
    const wctx = wc.getContext('2d')!;
    const sx = Math.round(iw * srcXRatio);
    const sw = Math.round(iw * srcWRatio);
    wctx.drawImage(img, sx, 0, sw, splitY, 0, 0, wc.width, wc.height);
    // Soft alpha fade along inner edge so wings blend cleanly over far city
    wctx.globalCompositeOperation = 'destination-in';
    const grad = wctx.createLinearGradient(0, 0, wc.width, 0);
    if (srcXRatio < 0.5) {
      grad.addColorStop(0.0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.76, 'rgba(255,255,255,0.92)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
    } else {
      grad.addColorStop(0.0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.24, 'rgba(255,255,255,0.92)');
      grad.addColorStop(1.0, 'rgba(255,255,255,1)');
    }
    wctx.fillStyle = grad;
    wctx.fillRect(0, 0, wc.width, wc.height);
    wctx.globalCompositeOperation = 'source-over';
    const tex = new THREE.CanvasTexture(wc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  };

  return {
    city,
    floor,
    leftWing: makeWing(0.0, 0.34),
    rightWing: makeWing(0.66, 0.34),
    topEdgeColor,
  };
}

/**
 * Builds simple, lightweight composite 3D Moroccan foreground props:
 * - Moroccan horseshoe arch pillars
 * - Market stalls (timber poles, sloped striped awning, table, spice cones)
 * - Hanging brass lanterns with warm glowing core and halo
 */
function buildForegroundProps(
  stage: StageDef,
  textures: ProceduralTextureSet
): {
  group: THREE.Group;
  lanterns: THREE.Group[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const lanterns: THREE.Group[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const stoneHex =
    stage.theme === 'chefchaouen'
      ? '#3B82C4'
      : stage.theme === 'snow_temple'
        ? '#CBD5E1'
        : stage.theme === 'casablanca_mosque'
          ? '#DFD9CE'
          : '#C18B5B';

  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.025,
      color: stoneHex,
      roughness: 0.82,
      metalness: 0.04,
    })
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#5A3A24', roughness: 0.72, metalness: 0.1 })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#D4AF37',
      roughness: 0.25,
      metalness: 0.9,
      emissive: new THREE.Color('#5C3906'),
      emissiveIntensity: 0.15,
    })
  );
  const lanternCoreMat = trackMat(new THREE.MeshBasicMaterial({ color: '#FEF08A' }));
  const stripeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#FEF3C7', roughness: 0.86 }));
  const spiceColors = ['#F59E0B', '#DC2626', '#EAB308', '#EA580C'];

  const createLantern = (x: number, y: number, z: number, scale = 1): THREE.Group => {
    const lGrp = new THREE.Group();
    lGrp.position.set(x, y, z);
    lGrp.scale.setScalar(scale);

    const chain = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 5)),
      woodMat
    );
    chain.position.y = -0.39;

    const capTop = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.24, 0.22, 6)), brassMat);
    capTop.position.y = -0.68;

    const body = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), lanternCoreMat);
    body.scale.set(0.84, 1.28, 0.84);
    body.position.y = -0.96;

    const capBot = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.18, 0.2, 6)), brassMat);
    capBot.rotation.x = Math.PI;
    capBot.position.y = -1.24;

    const halo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.75, 1.75)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.glowSprite,
          color: '#F59E0B',
          transparent: true,
          opacity: 0.36,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    halo.position.y = -0.96;

    lGrp.add(chain, capTop, body, capBot, halo);
    group.add(lGrp);
    lanterns.push(lGrp);
    return lGrp;
  };

  // Left & Right 3D Moroccan Horseshoe Arches framing the battle corridor nicely
  const buildMoroccanArch = (side: -1 | 1, zPos: number, xOffset: number, scale: number) => {
    const archGrp = new THREE.Group();
    archGrp.position.set(side * xOffset, 0, zPos);
    archGrp.rotation.y = -side * 0.28;
    archGrp.scale.setScalar(scale);

    const colGeo = trackGeo(new THREE.BoxGeometry(0.46, 3.3, 0.46));
    const plinthGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.36, 0.62));
    const capGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.18, 0.64));

    for (const cx of [-1.05, 1.05]) {
      const col = new THREE.Mesh(colGeo, stoneMat);
      col.position.set(cx, 1.65, 0);
      const plinth = new THREE.Mesh(plinthGeo, woodMat);
      plinth.position.set(cx, 0.18, 0);
      const cap = new THREE.Mesh(capGeo, brassMat);
      cap.position.set(cx, 3.35, 0);
      archGrp.add(col, plinth, cap);
    }

    // Carved horseshoe arch curve cleanly visible inside viewport
    const archCurve = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.02, 0.17, 8, 20, Math.PI * 1.18)),
      stoneMat
    );
    archCurve.position.set(0, 3.18, 0);
    archCurve.rotation.z = -Math.PI * 0.09;

    const archTrim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.88, 0.048, 6, 20, Math.PI * 1.18)),
      brassMat
    );
    archTrim.position.set(0, 3.18, 0.18);
    archTrim.rotation.z = -Math.PI * 0.09;

    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.85, 0.36, 0.56)), stoneMat);
    lintel.position.set(0, 4.32, 0);

    const crest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.98, 0.12, 0.66)), brassMat);
    crest.position.set(0, 4.54, 0);

    archGrp.add(archCurve, archTrim, lintel, crest);
    group.add(archGrp);

    // Hang a swaying brass lantern inside each arch
    createLantern(side * xOffset, 4.02 * scale, zPos + 0.08, 0.78 * scale);
  };

  buildMoroccanArch(-1, -3.9, 6.45, 0.94);
  buildMoroccanArch(1, -3.9, 6.45, 0.94);
  // Subtle deeper outer framing arches outside fighter play area
  buildMoroccanArch(-1, 1.4, 9.1, 1.04);
  buildMoroccanArch(1, 1.4, 9.1, 1.04);

  // Market stalls nestled neatly beside the outer arch corridors
  const buildMarketStall = (side: -1 | 1) => {
    const stall = new THREE.Group();
    stall.position.set(side * 6.95, 0, -2.1);
    stall.rotation.y = -side * 0.42;
    stall.scale.setScalar(0.86);

    const awningColor = side < 0 ? '#C2410C' : '#0F766E';
    const awningMat = trackMat(
      new THREE.MeshStandardMaterial({ color: awningColor, roughness: 0.88, metalness: 0.03 })
    );

    const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.45, 0.09, 1.25)), awningMat);
    awning.position.set(0, 2.25, 0);
    awning.rotation.x = 0.28;
    stall.add(awning);

    for (let sx = -0.82; sx <= 0.82; sx += 0.82) {
      const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.1, 1.26)), stripeMat);
      stripe.position.set(sx, 2.25, 0);
      stripe.rotation.x = 0.28;
      stall.add(stripe);
    }

    for (const px of [-1.06, 1.06]) {
      for (const pz of [-0.52, 0.52]) {
        const pole = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 2.18, 6)),
          woodMat
        );
        pole.position.set(px, 1.09, pz);
        stall.add(pole);
      }
    }

    const table = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.15, 0.65, 0.72)), woodMat);
    table.position.set(0, 0.325, 0.05);
    stall.add(table);

    for (let i = 0; i < 4; i++) {
      const bx = -0.68 + i * 0.45;
      const basket = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.18, 0.14, 0.14, 8)),
        stoneMat
      );
      basket.position.set(bx, 0.72, 0.12);
      const cone = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.15, 0.26, 8)),
        trackMat(
          new THREE.MeshStandardMaterial({
            color: spiceColors[(i + (side > 0 ? 1 : 0)) % spiceColors.length],
            roughness: 0.94,
          })
        )
      );
      cone.position.set(bx, 0.92, 0.12);
      stall.add(basket, cone);
    }

    // Soft contact shadow under each market stall
    const stallShadow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(3.1, 1.6)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.contactShadow,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      )
    );
    stallShadow.rotation.x = -Math.PI / 2;
    stallShadow.position.set(0, 0.009, 0.05);
    stall.add(stallShadow);

    group.add(stall);
  };

  buildMarketStall(-1);
  buildMarketStall(1);

  return {
    group,
    lanterns,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

function createSpriteFighterPlane(
  contactShadowTex: THREE.CanvasTexture
): SpriteFighterPlane {
  const canvas = document.createElement('canvas');
  canvas.width = FIGHTER_SPRITE_CANVAS_SIZE;
  canvas.height = FIGHTER_SPRITE_CANVAS_SIZE;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const group = new THREE.Group();

  const geo = new THREE.PlaneGeometry(SPRITE_WORLD_SIZE, SPRITE_WORLD_SIZE);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.02,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, SPRITE_BASE_CENTER_Y, 0);
  mesh.renderOrder = 3;

  // Subtle planar floor reflection hint directly under the fighter's boots (single cheap quad)
  const reflMat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const reflection = new THREE.Mesh(geo, reflMat);
  reflection.rotation.x = -Math.PI / 2;
  reflection.scale.set(1, -0.45, 1);
  reflection.position.set(0, 0.008, SPRITE_BASE_CENTER_Y * 0.42);
  reflection.renderOrder = 1;

  // Soft radial shadow grounded right beneath the fighter's feet
  const shadowGeo = new THREE.PlaneGeometry(2.15, 0.92);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.016, 0);
  shadow.renderOrder = 2;

  group.add(reflection, shadow, mesh);
  return { group, canvas, ctx, texture, mesh, reflection, shadow };
}

export function createStage25D(
  mountEl: HTMLElement,
  initialP1Id: string,
  initialP2Id: string,
  initialStage: StageDef
): Stage25DController {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Cap DPR at 1.75 on mobile GPUs for silky 60fps, 1.0 on software WebGL
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = false; // Lightweight soft radial contact shadows keep 60fps on mobile
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.setAttribute('data-testid', 'fighting-canvas');

  mountEl.innerHTML = '';
  mountEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(initialStage.skyMid);
  scene.fog = new THREE.FogExp2(initialStage.skyBottom, 0.018);

  // Lightweight procedural studio reflections for brass arches & lanterns
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const initW = Math.max(1, mountEl.clientWidth || window.innerWidth);
  const initH = Math.max(1, mountEl.clientHeight || window.innerHeight);
  const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 140);
  camera.position.set(0, 2.05, 8.2);
  _lookCurrent.set(0, 1.55, 0);
  let cameraNeedsSnap = true;

  // Warm Moroccan sunset key + cool sky hemisphere fill
  const hemiLight = new THREE.HemisphereLight('#DBEAFE', '#6B4423', 1.12);
  scene.add(hemiLight);
  const keyLight = new THREE.DirectionalLight('#FFE4B8', 2.0);
  keyLight.position.set(5, 9, 6);
  scene.add(keyLight);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // ==================== SKY DOME (fills entire portrait viewport!) ====================
  const skyGeo = new THREE.SphereGeometry(85, 22, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(initialStage.skyTop) },
      uMid: { value: new THREE.Color(initialStage.skyMid) },
      uBot: { value: new THREE.Color(initialStage.skyBottom) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uBot;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y * 1.15 + 0.08, 0.0, 1.0);
        vec3 col = mix(uBot, uMid, smoothstep(0.0, 0.38, h));
        col = mix(col, uTop, smoothstep(0.32, 0.92, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // ==================== 2.5D FLOOR & PARALLAX CITY LAYERS ====================
  const floorGeo = new THREE.PlaneGeometry(38, 36);
  const floorMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.72,
    metalness: 0.06,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, 7.5);
  scene.add(floorMesh);

  // Far parallax city artwork plane (top 77% of current stage art, grounded smoothly at horizon y = -0.35)
  const farCityGeo = new THREE.PlaneGeometry(34, 15.8);
  const farCityMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    fog: false,
  });
  const farCityMesh = new THREE.Mesh(farCityGeo, farCityMat);
  farCityMesh.position.set(0, 6.95, -11.5);
  scene.add(farCityMesh);

  // Seamless upper sky cap above far city for tall portrait phones (zero empty gap!)
  const skyCapGeo = new THREE.PlaneGeometry(46, 18);
  const skyCapMat = new THREE.MeshBasicMaterial({
    color: initialStage.skyTop,
    fog: false,
    depthWrite: false,
  });
  const skyCapMesh = new THREE.Mesh(skyCapGeo, skyCapMat);
  skyCapMesh.position.set(0, 22.8, -11.8);
  scene.add(skyCapMesh);

  // Left & Right midground parallax colonnade wings
  const wingGeo = new THREE.PlaneGeometry(11.5, 11.8);
  const leftWingMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    depthWrite: false,
    fog: false,
    opacity: 0,
  });
  const rightWingMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    depthWrite: false,
    fog: false,
    opacity: 0,
  });
  const leftWingMesh = new THREE.Mesh(wingGeo, leftWingMat);
  leftWingMesh.position.set(-10.8, 5.4, -6.2);
  leftWingMesh.rotation.y = 0.24;
  const rightWingMesh = new THREE.Mesh(wingGeo, rightWingMat);
  rightWingMesh.position.set(10.8, 5.4, -6.2);
  rightWingMesh.rotation.y = -0.24;
  scene.add(leftWingMesh, rightWingMesh);

  // ==================== STAGE STATE & ASSETS ====================
  let textures: ProceduralTextureSet | null = null;
  let props: ReturnType<typeof buildForegroundProps> | null = null;
  let p1Plane: SpriteFighterPlane | null = null;
  let p2Plane: SpriteFighterPlane | null = null;
  let currentStageId = '';
  let slicedTextures: ReturnType<typeof buildSlicedStageTextures> | null = null;
  let stageLoadToken = 0;

  // Lightweight atmospheric weather particles
  const pCount = isSoftwareGl ? 36 : 72;
  const weatherPositions = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    weatherPositions[i * 3] = (Math.random() - 0.5) * 20;
    weatherPositions[i * 3 + 1] = Math.random() * 8.5;
    weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 10 - 1;
  }
  const weatherGeo = new THREE.BufferGeometry();
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(weatherPositions, 3));
  const weatherMat = new THREE.PointsMaterial({
    color: '#FDE68A',
    size: 0.14,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const weatherPts = new THREE.Points(weatherGeo, weatherMat);
  scene.add(weatherPts);

  // Pooled 3D projectiles, orbs, impact sparks & shock rings
  const projGroup = new THREE.Group();
  scene.add(projGroup);
  const projectileMap = new Map<number, PooledProjectileMesh>();
  const sharedProjGeo = new THREE.SphereGeometry(1, 12, 10);
  const sharedTorusGeo = new THREE.TorusGeometry(1.32, 0.11, 6, 18);
  const sharedRingGeo = new THREE.RingGeometry(0.65, 1.0, 20);
  sharedRingGeo.rotateX(-Math.PI / 2);

  const orbGroup = new THREE.Group();
  scene.add(orbGroup);
  const orbMeshes = new Map<number, THREE.Mesh>();
  const orbGeo = new THREE.OctahedronGeometry(0.24, 0);

  const sparkGeo = new THREE.OctahedronGeometry(0.075, 0);
  const particles: PooledParticle[] = [];
  const particleGroup = new THREE.Group();
  scene.add(particleGroup);
  for (let i = 0; i < 28; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: '#FDE047',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    mesh.visible = false;
    particleGroup.add(mesh);
    particles.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.35 });
  }

  const shockRings: PooledRing[] = [];
  const ringGroup = new THREE.Group();
  scene.add(ringGroup);
  for (let i = 0; i < 6; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(sharedRingGeo, mat);
    mesh.visible = false;
    ringGroup.add(mesh);
    shockRings.push({ mesh, life: 0, maxLife: 0.35, startScale: 0.3, endScale: 1.8 });
  }

  const disposeSlicedTextures = () => {
    if (!slicedTextures) return;
    slicedTextures.city.dispose();
    slicedTextures.floor.dispose();
    slicedTextures.leftWing.dispose();
    slicedTextures.rightWing.dispose();
    slicedTextures = null;
  };

  const clearProjectiles = () => {
    projectileMap.forEach((p) => {
      projGroup.remove(p.group);
      (p.core.material as THREE.Material).dispose();
      (p.ring.material as THREE.Material).dispose();
      (p.halo.material as THREE.Material).dispose();
    });
    projectileMap.clear();
  };

  const spawnBurst = (wx: number, wy: number, color: string, count = 8, speed = 3.8) => {
    let spawned = 0;
    for (let i = 0; i < particles.length && spawned < count; i++) {
      const pt = particles[i];
      if (pt.life <= 0) {
        pt.life = 0.24 + Math.random() * 0.2;
        pt.maxLife = pt.life;
        pt.mesh.position.set(wx, wy, 0.15 + (Math.random() - 0.5) * 0.2);
        const ang = Math.random() * Math.PI * 2;
        pt.vx = Math.cos(ang) * speed * (0.4 + Math.random() * 0.7);
        pt.vy = (Math.random() - 0.15) * 3.0 + 1.1;
        pt.vz = Math.sin(ang) * speed * 0.35;
        pt.mesh.visible = true;
        (pt.mesh.material as THREE.MeshBasicMaterial).color.set(color);
        spawned++;
      }
    }
  };

  const spawnRing = (wx: number, wy: number, color: string, startS = 0.25, endS = 1.6) => {
    for (let i = 0; i < shockRings.length; i++) {
      const sr = shockRings[i];
      if (sr.life <= 0) {
        sr.life = 0.34;
        sr.maxLife = 0.34;
        sr.startScale = startS;
        sr.endScale = endS;
        sr.mesh.position.set(wx, wy, 0.12);
        sr.mesh.rotation.set(Math.PI / 2, 0, 0);
        sr.mesh.visible = true;
        (sr.mesh.material as THREE.MeshBasicMaterial).color.set(color);
        return;
      }
    }
  };

  let activeStage = initialStage;

  const setMatch = (_p1Id: string, _p2Id: string, stage: StageDef) => {
    if (currentStageId === stage.id && textures && props && p1Plane && p2Plane) return;
    currentStageId = stage.id;
    activeStage = stage;

    if (props) {
      scene.remove(props.group);
      props.dispose();
      props = null;
    }
    if (textures) {
      textures.dispose();
      textures = null;
    }
    disposeSlicedTextures();

    const wallBase =
      stage.theme === 'chefchaouen'
        ? '#3B82C4'
        : stage.theme === 'snow_temple'
          ? '#CBD5E1'
          : '#C18B5B';
    textures = createProceduralTextureSet(
      stage.floorTop,
      stage.floorBottom,
      stage.accentColor,
      wallBase,
      maxAniso
    );

    // Apply procedural floor immediately until real stage artwork slices decode
    floorMat.map = textures.zelligeAlbedo;
    floorMat.bumpMap = textures.zelligeBump;
    floorMat.bumpScale = 0.025;
    floorMat.needsUpdate = true;

    skyMat.uniforms.uTop.value.set(stage.skyTop);
    skyMat.uniforms.uMid.value.set(stage.skyMid);
    skyMat.uniforms.uBot.value.set(stage.skyBottom);
    skyCapMat.color.set(stage.skyTop);
    scene.background = new THREE.Color(stage.skyMid);
    scene.fog = new THREE.FogExp2(stage.skyBottom, 0.018);

    hemiLight.groundColor.set(stage.floorTop);
    weatherMat.map = textures.glowSprite;
    weatherMat.color.set(
      stage.weather === 'snow'
        ? '#F8FAFC'
        : stage.weather === 'mist'
          ? '#BAE6FD'
          : '#FDE68A'
    );
    weatherMat.needsUpdate = true;

    farCityMat.map = null;
    farCityMat.color.set(stage.skyMid);
    farCityMat.needsUpdate = true;
    leftWingMat.opacity = 0;
    rightWingMat.opacity = 0;

    props = buildForegroundProps(stage, textures);
    scene.add(props.group);

    if (!p1Plane) {
      p1Plane = createSpriteFighterPlane(textures.contactShadow);
      scene.add(p1Plane.group);
    } else {
      (p1Plane.shadow.material as THREE.MeshBasicMaterial).map = textures.contactShadow;
    }
    if (!p2Plane) {
      p2Plane = createSpriteFighterPlane(textures.contactShadow);
      scene.add(p2Plane.group);
    } else {
      (p2Plane.shadow.material as THREE.MeshBasicMaterial).map = textures.contactShadow;
    }

    // Load current stage city artwork asynchronously & slice floor + parallax layers
    const loadId = ++stageLoadToken;
    if (stage.backgroundUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (loadId !== stageLoadToken || !img.naturalWidth || !img.naturalHeight) return;
        const sliced = buildSlicedStageTextures(img, maxAniso);
        disposeSlicedTextures();
        slicedTextures = sliced;

        farCityMat.map = sliced.city;
        farCityMat.color.set('#FFFFFF');
        farCityMat.needsUpdate = true;

        skyCapMat.color.set(sliced.topEdgeColor);

        floorMat.map = sliced.floor;
        floorMat.bumpMap = textures?.zelligeBump ?? null;
        floorMat.bumpScale = 0.015;
        floorMat.needsUpdate = true;

        leftWingMat.map = sliced.leftWing;
        leftWingMat.opacity = 0.92;
        leftWingMat.needsUpdate = true;

        rightWingMat.map = sliced.rightWing;
        rightWingMat.opacity = 0.92;
        rightWingMat.needsUpdate = true;
      };
      img.src = stage.backgroundUrl;
    }

    clearProjectiles();
  };

  setMatch(initialP1Id, initialP2Id, initialStage);
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let prevP1HitFlash = 0;
  let prevP2HitFlash = 0;
  let lastIntroRound = -1;
  let prevP1SpecialCast = false;
  let prevP2SpecialCast = false;
  let fovPunch = 0;

  const renderFrame = (sim: CombatSimulation, rawDt: number, elapsed: number) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    fovPunch = THREE.MathUtils.damp(fovPunch, 0, 8, dt);

    const p1x = simXToWorld(sim.p1.x);
    const p1y = simYToWorld(sim.p1.y);
    const p2x = simXToWorld(sim.p2.x);
    const p2y = simYToWorld(sim.p2.y);

    // Round-start entrance elemental aura rings & sparks for both fighters
    if (sim.phase === 'intro' && sim.round !== lastIntroRound) {
      lastIntroRound = sim.round;
      const p1Col = getFighter(sim.p1.fighterId).palette.primary;
      const p2Col = getFighter(sim.p2.fighterId).palette.primary;
      spawnRing(p1x, p1y + 1.45, p1Col, 0.35, 2.2);
      spawnBurst(p1x, p1y + 1.35, p1Col, 12, 3.6);
      spawnRing(p2x, p2y + 1.45, p2Col, 0.35, 2.2);
      spawnBurst(p2x, p2y + 1.35, p2Col, 12, 3.6);
    } else if (sim.phase === 'fight' && lastIntroRound !== sim.round) {
      lastIntroRound = sim.round;
    }

    // Power cast rings on Hadouken / Special / Ultimate
    const p1SpecialNow =
      sim.p1.state === 'attack' &&
      (sim.p1.activeMove === 'special1' || sim.p1.activeMove === 'special2' || sim.p1.activeMove === 'ultimate');
    const p2SpecialNow =
      sim.p2.state === 'attack' &&
      (sim.p2.activeMove === 'special1' || sim.p2.activeMove === 'special2' || sim.p2.activeMove === 'ultimate');
    if (p1SpecialNow && !prevP1SpecialCast) {
      const col = getFighter(sim.p1.fighterId).palette.primary;
      spawnRing(p1x, p1y + 1.4, col, 0.3, sim.p1.activeMove === 'ultimate' ? 2.6 : 1.9);
      spawnBurst(p1x + sim.p1.facing * 0.65, p1y + 1.45, col, 10, 3.8);
    }
    if (p2SpecialNow && !prevP2SpecialCast) {
      const col = getFighter(sim.p2.fighterId).palette.primary;
      spawnRing(p2x, p2y + 1.4, col, 0.3, sim.p2.activeMove === 'ultimate' ? 2.6 : 1.9);
      spawnBurst(p2x + sim.p2.facing * 0.65, p2y + 1.45, col, 10, 3.8);
    }
    prevP1SpecialCast = p1SpecialNow;
    prevP2SpecialCast = p2SpecialNow;

    // Update fighter sprite planes & grounded soft contact shadows
    const updateFighterPlane = (
      plane: SpriteFighterPlane | null,
      f: typeof sim.p1,
      opp: typeof sim.p2,
      wx: number,
      wy: number,
      renderOrder: number
    ) => {
      if (!plane) return;
      renderFighterSpriteToCanvas(
        plane.ctx,
        f,
        elapsed,
        'arena25d',
        opp,
        sim.phase,
        sim.phaseTimer
      );
      plane.texture.needsUpdate = true;
      plane.group.position.set(wx, 0, f.state === 'attack' ? 0.14 : 0.04);
      plane.mesh.position.y = SPRITE_BASE_CENTER_Y + wy;
      plane.mesh.renderOrder = renderOrder;

      // Ground reflection softly fades when fighter jumps
      const heightFade = Math.max(0, 1 - wy * 0.45);
      (plane.reflection.material as THREE.MeshBasicMaterial).opacity = 0.16 * heightFade;

      // Soft contact shadow shrinks and softens as fighter rises off the stone floor
      const sScale = Math.max(0.42, 1 - wy * 0.22);
      plane.shadow.scale.set(sScale, sScale, 1);
      (plane.shadow.material as THREE.MeshBasicMaterial).opacity = 0.56 * heightFade;
    };

    const p1Front = sim.p1.state === 'attack' && sim.p2.state !== 'attack';
    updateFighterPlane(p1Plane, sim.p1, sim.p2, p1x, p1y, p1Front ? 4 : 3);
    updateFighterPlane(p2Plane, sim.p2, sim.p1, p2x, p2y, p1Front ? 3 : 4);

    // Hit sparks & shockwaves
    if (sim.p1.hitFlashTimer > prevP1HitFlash && prevP1HitFlash < 0.03) {
      spawnBurst(p1x, p1y + 1.45, '#FACC15', 10, 4.2);
      spawnRing(p1x, p1y + 1.45, '#F59E0B', 0.25, 1.5);
      fovPunch = Math.max(fovPunch, 1.8);
    }
    if (sim.p2.hitFlashTimer > prevP2HitFlash && prevP2HitFlash < 0.03) {
      spawnBurst(p2x, p2y + 1.45, '#FACC15', 10, 4.2);
      spawnRing(p2x, p2y + 1.45, '#F59E0B', 0.25, 1.5);
      fovPunch = Math.max(fovPunch, 1.8);
    }
    prevP1HitFlash = sim.p1.hitFlashTimer;
    prevP2HitFlash = sim.p2.hitFlashTimer;

    // 3D glowing projectiles
    const aliveIds = new Set<number>();
    for (const pr of sim.projectiles) {
      aliveIds.add(pr.id);
      let obj = projectileMap.get(pr.id);
      if (!obj) {
        const grp = new THREE.Group();
        const core = new THREE.Mesh(
          sharedProjGeo,
          new THREE.MeshBasicMaterial({ color: pr.color })
        );
        const ring = new THREE.Mesh(
          sharedTorusGeo,
          new THREE.MeshBasicMaterial({
            color: pr.glow || pr.color,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: textures?.glowSprite ?? null,
            color: pr.glow || pr.color,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.scale.setScalar(3.6);
        grp.add(core, ring, halo);
        projGroup.add(grp);
        obj = { id: pr.id, group: grp, core, ring, halo };
        projectileMap.set(pr.id, obj);
      }
      const wx = simXToWorld(pr.x);
      const wy = Math.max(0.35, simYToWorld(pr.y));
      const scale = Math.max(0.18, pr.radius * SIM_TO_WORLD * 1.15);
      obj.group.position.set(wx, wy, 0.22);
      obj.group.scale.setScalar(scale);
      obj.ring.rotation.z = elapsed * 8;
      obj.ring.rotation.y = elapsed * 5;
    }
    projectileMap.forEach((p, id) => {
      if (!aliveIds.has(id)) {
        spawnBurst(p.group.position.x, p.group.position.y, '#FDE047', 6, 2.5);
        projGroup.remove(p.group);
        (p.core.material as THREE.Material).dispose();
        (p.ring.material as THREE.Material).dispose();
        (p.halo.material as THREE.Material).dispose();
        projectileMap.delete(id);
      }
    });

    // Arena Orbs
    const aliveOrbs = new Set<number>();
    for (const orb of sim.arenaOrbs) {
      aliveOrbs.add(orb.id);
      let m = orbMeshes.get(orb.id);
      if (!m) {
        const col = orb.type === 'atay_ex' ? '#38BDF8' : orb.type === 'argan_heal' ? '#22C55E' : '#F97316';
        m = new THREE.Mesh(
          orbGeo,
          new THREE.MeshBasicMaterial({ color: col })
        );
        orbGroup.add(m);
        orbMeshes.set(orb.id, m);
      }
      m.position.set(
        simXToWorld(orb.x),
        simYToWorld(orb.y) + Math.sin(elapsed * 4 + orb.bobPhase) * 0.14,
        0.18
      );
      m.rotation.y = elapsed * 2.5;
    }
    orbMeshes.forEach((m, id) => {
      if (!aliveOrbs.has(id)) {
        orbGroup.remove(m);
        (m.material as THREE.Material).dispose();
        orbMeshes.delete(id);
      }
    });

    // Animate lanterns gently & drift weather dust
    if (props) {
      for (let i = 0; i < props.lanterns.length; i++) {
        props.lanterns[i].rotation.z = Math.sin(elapsed * 1.45 + i * 1.8) * 0.055;
      }
    }
    const wAttr = weatherGeo.getAttribute('position') as THREE.BufferAttribute;
    const isRise = activeStage.weather === 'sparks' || activeStage.weather === 'ectoplasm';
    for (let i = 0; i < pCount; i++) {
      let x = wAttr.getX(i);
      let y = wAttr.getY(i);
      if (isRise) {
        y += dt * (0.7 + (i % 4) * 0.2);
        if (y > 8.5) y = 0.2;
      } else {
        y -= dt * (activeStage.weather === 'snow' ? 0.95 : 0.28);
        x += dt * (activeStage.weather === 'sandstorm' ? 2.1 : 0.18);
        if (y < 0.15) y = 8.5;
        if (x > 10) x = -10;
      }
      wAttr.setXY(i, x, y);
    }
    wAttr.needsUpdate = true;

    // Pooled sparks & shock rings
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (pt.life > 0) {
        pt.life -= dt;
        if (pt.life <= 0) {
          pt.mesh.visible = false;
        } else {
          pt.vy -= 9 * dt;
          pt.mesh.position.x += pt.vx * dt;
          pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
          pt.mesh.position.z += pt.vz * dt;
          const t = pt.life / pt.maxLife;
          (pt.mesh.material as THREE.MeshBasicMaterial).opacity = t;
          pt.mesh.scale.setScalar(0.5 + t * 0.7);
        }
      }
    }
    for (let i = 0; i < shockRings.length; i++) {
      const sr = shockRings[i];
      if (sr.life > 0) {
        sr.life -= dt;
        if (sr.life <= 0) {
          sr.mesh.visible = false;
        } else {
          const p = 1 - sr.life / sr.maxLife;
          sr.mesh.scale.setScalar(THREE.MathUtils.lerp(sr.startScale, sr.endScale, p));
          (sr.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
        }
      }
    }

    // ==================== 2.5D PERSPECTIVE CAMERA (FOLLOW MIDPOINT + AUTO ZOOM) ====================
    const aspect = camera.aspect;
    const isPortrait = aspect < 0.95;
    const midX = (p1x + p2x) * 0.5;
    const midY = Math.max(0, (p1y + p2y) * 0.5);
    const sep = Math.abs(p1x - p2x);

    const targetFov = (isPortrait ? 54 : 38) - fovPunch;
    camera.fov = cameraNeedsSnap
      ? targetFov
      : THREE.MathUtils.damp(camera.fov, targetFov, 9, dt);
    camera.updateProjectionMatrix();

    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const halfTanH = Math.max(0.16, Math.tan(vFovRad * 0.5) * Math.max(0.35, aspect));
    const neededHalfW = Math.max(isPortrait ? 3.25 : 3.2, sep * 0.5 + (isPortrait ? 1.8 : 1.7));
    const hDist = neededHalfW / halfTanH;
    const targetZ = isPortrait
      ? THREE.MathUtils.clamp(hDist, 10.6, 20.5)
      : THREE.MathUtils.clamp(Math.max(hDist, 7.2 + sep * 0.34), 7.2, 11.4);

    const desiredX = THREE.MathUtils.clamp(midX * 0.82, -2.8, 2.8);
    const desiredY = (isPortrait ? 2.55 : 2.02) + midY * 0.32;
    _camDesired.set(desiredX, desiredY, targetZ);
    _lookTarget.set(
      THREE.MathUtils.clamp(midX * 0.86, -3.0, 3.0),
      (isPortrait ? 1.48 : 1.56) + midY * 0.3,
      0
    );

    if (cameraNeedsSnap) {
      camera.position.copy(_camDesired);
      _lookCurrent.copy(_lookTarget);
      cameraNeedsSnap = false;
    } else {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camDesired.x, 7.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camDesired.y, 7.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camDesired.z, 6.2, dt);

      _lookCurrent.x = THREE.MathUtils.damp(_lookCurrent.x, _lookTarget.x, 8.5, dt);
      _lookCurrent.y = THREE.MathUtils.damp(_lookCurrent.y, _lookTarget.y, 8.5, dt);
      _lookCurrent.z = THREE.MathUtils.damp(_lookCurrent.z, _lookTarget.z, 8.5, dt);
    }

    // Subtle parallax shift on far city layer vs foreground wings
    farCityMesh.position.x = camera.position.x * 0.28;
    skyCapMesh.position.x = camera.position.x * 0.28;
    leftWingMesh.position.x = -10.8 + camera.position.x * 0.1;
    rightWingMesh.position.x = 10.8 + camera.position.x * 0.1;

    // Impact shake from CombatSimulation
    const shakeAmp = Math.min(0.24, sim.shakeTrauma * 0.22);
    const sx = shakeAmp > 0.005 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
    const sy = shakeAmp > 0.005 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
    _lookWithShake.set(_lookCurrent.x + sx * 0.35, _lookCurrent.y + sy * 0.35, _lookCurrent.z);
    camera.position.x += sx;
    camera.position.y += sy;
    camera.lookAt(_lookWithShake);

    renderer.render(scene, camera);
  };

  const afterDraw = (cb: () => void): number => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      return window.setTimeout(cb, 80);
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    let timerId = 0;
    const poll = () => {
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        timerId = window.setTimeout(cb, 80);
      }
    };
    timerId = window.setTimeout(poll, 5);
    return timerId;
  };

  const resize = (width: number, height: number) => {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    cameraNeedsSnap = true;
    renderer.setSize(w, h, false);
  };

  resize(initW, initH);

  const dispose = () => {
    stageLoadToken++;
    clearProjectiles();
    orbMeshes.forEach((m) => (m.material as THREE.Material).dispose());
    orbMeshes.clear();
    particles.forEach((p) => (p.mesh.material as THREE.Material).dispose());
    shockRings.forEach((s) => (s.mesh.material as THREE.Material).dispose());

    if (p1Plane) {
      p1Plane.mesh.geometry.dispose();
      (p1Plane.mesh.material as THREE.Material).dispose();
      (p1Plane.reflection.material as THREE.Material).dispose();
      p1Plane.shadow.geometry.dispose();
      (p1Plane.shadow.material as THREE.Material).dispose();
      p1Plane.texture.dispose();
      p1Plane = null;
    }
    if (p2Plane) {
      p2Plane.mesh.geometry.dispose();
      (p2Plane.mesh.material as THREE.Material).dispose();
      (p2Plane.reflection.material as THREE.Material).dispose();
      p2Plane.shadow.geometry.dispose();
      (p2Plane.shadow.material as THREE.Material).dispose();
      p2Plane.texture.dispose();
      p2Plane = null;
    }

    disposeSlicedTextures();
    if (props) props.dispose();
    if (textures) textures.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    floorGeo.dispose();
    floorMat.dispose();
    farCityGeo.dispose();
    farCityMat.dispose();
    skyCapGeo.dispose();
    skyCapMat.dispose();
    wingGeo.dispose();
    leftWingMat.dispose();
    rightWingMat.dispose();
    weatherGeo.dispose();
    weatherMat.dispose();
    sharedProjGeo.dispose();
    sharedTorusGeo.dispose();
    sharedRingGeo.dispose();
    orbGeo.dispose();
    sparkGeo.dispose();
    envTarget.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === mountEl) {
      mountEl.removeChild(renderer.domElement);
    }
  };

  return {
    isSoftwareGl,
    setMatch,
    renderFrame,
    afterDraw,
    resize,
    dispose,
  };
}
