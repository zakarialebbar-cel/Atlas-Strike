import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARENA_WIDTH, CombatSimulation, FLOOR_Y } from '../combatEngine';
import { getFighter } from '../fighters';
import { StageDef } from '../types';
import { Arena3DHandle, buildArena3D } from './arena3D';
import { buildFighter3D, Fighter3DRig } from './fighter3D';
import { createProceduralTextureSet, ProceduralTextureSet } from './materials';
import { createElementVfxPool, ElementVfxPool } from './vfx3D';

const SIM_TO_WORLD = 0.0112;

function simXToWorld(x: number): number {
  return (x - ARENA_WIDTH * 0.5) * SIM_TO_WORLD;
}

function simYToWorld(y: number): number {
  return Math.max(0, (FLOOR_Y - y) * SIM_TO_WORLD);
}

export interface Combat3DArenaController {
  isSoftwareGl: boolean;
  setMatch: (p1Id: string, p2Id: string, stage: StageDef) => void;
  renderFrame: (sim: CombatSimulation, dt: number, elapsed: number) => void;
  afterDraw: (cb: () => void) => number;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

interface PooledProjectileMesh {
  id: number;
  group: THREE.Group;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  ring1: THREE.Mesh;
  ring2: THREE.Mesh;
  halo: THREE.Sprite;
  element: string;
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

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _lookCurrent = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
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

export function createCombat3DArena(
  mountEl: HTMLElement,
  initialP1Id: string,
  initialP2Id: string,
  initialStage: StageDef
): Combat3DArenaController {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.setAttribute('data-testid', 'fighting-canvas');

  mountEl.innerHTML = '';
  mountEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const initFogHex = initialStage.theme === 'planet_green' ? '#9BD6B8' : initialStage.skyBottom;
  const initFogDensity = initialStage.theme === 'planet_green' ? 0.011 : 0.023;
  scene.background = new THREE.Color(initFogHex);
  scene.fog = new THREE.FogExp2(initFogHex, initFogDensity);

  // Mandatory Studio Environment Reflection for metallic armor, brass lanterns, and glasses
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const initW = Math.max(1, mountEl.clientWidth || window.innerWidth);
  const initH = Math.max(1, mountEl.clientHeight || window.innerHeight);
  const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 180);
  camera.position.set(0, 1.85, 8.6);
  _lookCurrent.set(0, 1.18, 0);
  let cameraNeedsSnap = true;

  // ==================== 3-POINT WARM/COOL LIGHTING RIG ====================
  const hemiLight = new THREE.HemisphereLight('#BFDBFE', '#5C3B22', 0.96);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#FFE4B8', 2.75);
  keyLight.position.set(7.5, 11.5, 7.8);
  keyLight.castShadow = !isSoftwareGl;
  if (keyLight.castShadow) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 30;
    const d = 9.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  // Crisp cool dramatic Tekken-8 rim backlight separating fighter silhouettes
  const rimLight = new THREE.DirectionalLight('#93C5FD', 1.65);
  rimLight.position.set(-6.5, 5.2, -6.5);
  scene.add(rimLight);

  // Dynamic moving combat accent light (tracks active fireballs / psychic orbs / hits)
  const fxLight = new THREE.PointLight('#F97316', 0, 9.5, 1.6);
  fxLight.position.set(0, 1.4, 1.5);
  scene.add(fxLight);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // ==================== ACTIVE MATCH ASSETS ====================
  let textures: ProceduralTextureSet | null = null;
  let arena: Arena3DHandle | null = null;
  let elementVfx: ElementVfxPool | null = null;
  let p1Rig: Fighter3DRig | null = null;
  let p2Rig: Fighter3DRig | null = null;
  let currentStageId = '';
  let currentP1Id = '';
  let currentP2Id = '';

  const projectileMap = new Map<number, PooledProjectileMesh>();
  const projectileRoot = new THREE.Group();
  scene.add(projectileRoot);

  const sharedProjGeo = new THREE.SphereGeometry(1, 14, 12);
  const sharedBoulderGeo = new THREE.DodecahedronGeometry(1, 0);
  const sharedTorusGeo = new THREE.TorusGeometry(1.38, 0.12, 8, 22);
  const sharedRingGeo = new THREE.RingGeometry(0.68, 1.0, 24);
  sharedRingGeo.rotateX(-Math.PI / 2);

  // Pooled 3D sparks / debris particles (zero GC per hit)
  const sparkGeo = new THREE.OctahedronGeometry(0.085, 0);
  const particles: PooledParticle[] = [];
  const particleGroup = new THREE.Group();
  scene.add(particleGroup);
  for (let i = 0; i < 42; i++) {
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
    particles.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
  }

  // Pooled shockwave / teleport portal rings
  const shockRings: PooledRing[] = [];
  const ringGroup = new THREE.Group();
  scene.add(ringGroup);
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: '#A855F7',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(sharedRingGeo, mat);
    mesh.visible = false;
    ringGroup.add(mesh);
    shockRings.push({ mesh, life: 0, maxLife: 0.45, startScale: 0.4, endScale: 2.2 });
  }

  // Arena Orbs (Atay +EX, Argan +HP, Atlas Fury)
  const orbMeshes = new Map<number, THREE.Mesh>();
  const orbGeo = new THREE.OctahedronGeometry(0.28, 0);
  const orbGroup = new THREE.Group();
  scene.add(orbGroup);

  const spawnBurst = (wx: number, wy: number, color: string, count = 10, speed = 4.2) => {
    let spawned = 0;
    for (let i = 0; i < particles.length && spawned < count; i++) {
      const pt = particles[i];
      if (pt.life <= 0) {
        pt.life = 0.28 + Math.random() * 0.24;
        pt.maxLife = pt.life;
        pt.mesh.position.set(wx, wy, (Math.random() - 0.5) * 0.4);
        const ang = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.2) * 3.2;
        pt.vx = Math.cos(ang) * speed * (0.4 + Math.random() * 0.8);
        pt.vy = elev + 1.4;
        pt.vz = Math.sin(ang) * speed * 0.55;
        pt.mesh.visible = true;
        (pt.mesh.material as THREE.MeshBasicMaterial).color.set(color);
        spawned++;
      }
    }
  };

  const spawnRing = (wx: number, wy: number, color: string, startS = 0.3, endS = 1.9, vertical = false) => {
    for (let i = 0; i < shockRings.length; i++) {
      const sr = shockRings[i];
      if (sr.life <= 0) {
        sr.life = 0.38;
        sr.maxLife = 0.38;
        sr.startScale = startS;
        sr.endScale = endS;
        sr.mesh.position.set(wx, wy, 0.08);
        sr.mesh.rotation.set(vertical ? Math.PI / 2 : 0, 0, 0);
        sr.mesh.visible = true;
        (sr.mesh.material as THREE.MeshBasicMaterial).color.set(color);
        return;
      }
    }
  };

  const clearProjectiles = () => {
    projectileMap.forEach((p) => {
      projectileRoot.remove(p.group);
      (p.core.material as THREE.Material).dispose();
      (p.shell.material as THREE.Material).dispose();
      (p.ring1.material as THREE.Material).dispose();
      (p.ring2.material as THREE.Material).dispose();
      (p.halo.material as THREE.Material).dispose();
    });
    projectileMap.clear();
  };

  const setMatch = (p1Id: string, p2Id: string, stage: StageDef) => {
    const needStage = currentStageId !== stage.id || !textures || !arena;
    if (needStage) {
      if (arena) {
        scene.remove(arena.group);
        arena.dispose();
        arena = null;
      }
      if (elementVfx) {
        elementVfx.dispose();
        elementVfx = null;
      }
      if (textures) {
        textures.dispose();
        textures = null;
      }
      const wallBase =
        stage.theme === 'chefchaouen'
          ? '#3B82C4'
          : stage.theme === 'snow_temple'
            ? '#CBD5E1'
            : '#C99E76';
      textures = createProceduralTextureSet(stage.floorTop, stage.floorBottom, stage.accentColor, wallBase, maxAniso);
      arena = buildArena3D(stage, textures, isSoftwareGl);
      scene.add(arena.group);
      elementVfx = createElementVfxPool(scene, textures.glowSprite, textures.ringTexture);
      const fogHex = stage.theme === 'planet_green' ? '#9BD6B8' : stage.skyBottom;
      const fogDensity = stage.theme === 'planet_green' ? 0.011 : 0.023;
      scene.background = new THREE.Color(fogHex);
      scene.fog = new THREE.FogExp2(fogHex, fogDensity);
      hemiLight.color.set(stage.theme === 'planet_green' ? '#E2FBE8' : '#BFDBFE');
      hemiLight.groundColor.set(stage.floorTop);
      hemiLight.intensity = stage.theme === 'planet_green' ? 1.15 : 0.96;
      rimLight.color.set(stage.accentColor);
      currentStageId = stage.id;
    }

    if (textures && (currentP1Id !== p1Id || !p1Rig || needStage)) {
      if (p1Rig) {
        scene.remove(p1Rig.root);
        p1Rig.dispose();
      }
      p1Rig = buildFighter3D(getFighter(p1Id), textures, isSoftwareGl);
      scene.add(p1Rig.root);
      currentP1Id = p1Id;
    }

    if (textures && (currentP2Id !== p2Id || !p2Rig || needStage)) {
      if (p2Rig) {
        scene.remove(p2Rig.root);
        p2Rig.dispose();
      }
      p2Rig = buildFighter3D(getFighter(p2Id), textures, isSoftwareGl);
      scene.add(p2Rig.root);
      currentP2Id = p2Id;
    }

    elementVfx?.clear();
    clearProjectiles();
  };

  setMatch(initialP1Id, initialP2Id, initialStage);
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let prevP1HitFlash = 0;
  let prevP2HitFlash = 0;
  let prevP1X = 0;
  let prevP2X = 0;
  let prevP1State = '';
  let prevP2State = '';
  let prevP1Move = '';
  let prevP2Move = '';
  let prevP1MoveTimer = 0;
  let prevP2MoveTimer = 0;
  let fovPunch = 0;

  const renderFrame = (sim: CombatSimulation, rawDt: number, elapsed: number) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (arena) arena.update(elapsed, dt);
    if (elementVfx) elementVfx.update(dt);
    fovPunch = THREE.MathUtils.damp(fovPunch, 0, 8, dt);

    const p1x = simXToWorld(sim.p1.x);
    const p1y = simYToWorld(sim.p1.y);
    const p2x = simXToWorld(sim.p2.x);
    const p2y = simYToWorld(sim.p2.y);

    if (p1Rig) p1Rig.update(sim.p1, { x: sim.p2.x, y: sim.p2.y }, p1x, p1y, dt, elapsed);
    if (p2Rig) p2Rig.update(sim.p2, { x: sim.p1.x, y: sim.p1.y }, p2x, p2y, dt, elapsed);

    // Distinct 12-element 3D VFX bursts when casting Special1 / Special2 / Ultimate or Power-Canceling!
    const handleSpecialCast = (
      fighter: typeof sim.p1,
      wx: number,
      wy: number,
      prevMove: string,
      prevTimer: number
    ) => {
      const m = fighter.state === 'attack' ? fighter.activeMove ?? '' : '';
      const isNewMove = m !== '' && (m !== prevMove || fighter.moveTimer < prevTimer);
      if (isNewMove) {
        const def = getFighter(fighter.fighterId);
        const isPower = m === 'special1' || m === 'special2' || m === 'ultimate';
        const isCancel = (prevMove === 'light' || prevMove === 'heavy' || prevMove === 'special1') && isPower;
        if (isCancel) {
          elementVfx?.spawnCancelFlash(wx, wy, def.palette.primary);
          fovPunch = Math.max(fovPunch, m === 'ultimate' ? 4.8 : 2.6);
        }
        if (isPower) {
          elementVfx?.spawnSpecialBurst(
            wx,
            wy,
            def.element,
            def.palette.primary,
            def.palette.glow,
            fighter.facing,
            m === 'ultimate'
          );
          fxLight.color.set(def.palette.primary);
          fxLight.position.set(wx + fighter.facing * 0.5, wy + 1.4, 1.35);
          fxLight.intensity = m === 'ultimate' ? 6.5 : 4.2;
          if (m === 'ultimate') fovPunch = Math.max(fovPunch, 5.5);
        }
      }
      return { move: m, timer: fighter.moveTimer };
    };
    const r1 = handleSpecialCast(sim.p1, p1x, p1y, prevP1Move, prevP1MoveTimer);
    prevP1Move = r1.move;
    prevP1MoveTimer = r1.timer;
    const r2 = handleSpecialCast(sim.p2, p2x, p2y, prevP2Move, prevP2MoveTimer);
    prevP2Move = r2.move;
    prevP2MoveTimer = r2.timer;

    // Hit sparks, elemental impact bursts & shockwave rings
    if (sim.p1.hitFlashTimer > prevP1HitFlash && prevP1HitFlash < 0.04) {
      const def2 = getFighter(sim.p2.fighterId);
      const isSpecialHit = sim.p2.activeMove === 'special1' || sim.p2.activeMove === 'special2' || sim.p2.activeMove === 'ultimate';
      spawnBurst(p1x, p1y + 1.25, def2.palette.primary, isSpecialHit ? 18 : 12, isSpecialHit ? 5.6 : 4.6);
      spawnRing(p1x, p1y + 1.25, def2.palette.secondary, 0.25, isSpecialHit ? 2.1 : 1.55, true);
      if (isSpecialHit) {
        fovPunch = Math.max(fovPunch, sim.p2.activeMove === 'ultimate' ? 5.0 : 2.2);
      }
      fxLight.color.set(def2.palette.primary);
      fxLight.position.set(p1x, p1y + 1.35, 1.2);
      fxLight.intensity = isSpecialHit ? 5.8 : 4.2;
    }
    if (sim.p2.hitFlashTimer > prevP2HitFlash && prevP2HitFlash < 0.04) {
      const def1 = getFighter(sim.p1.fighterId);
      const isSpecialHit = sim.p1.activeMove === 'special1' || sim.p1.activeMove === 'special2' || sim.p1.activeMove === 'ultimate';
      spawnBurst(p2x, p2y + 1.25, def1.palette.primary, isSpecialHit ? 18 : 12, isSpecialHit ? 5.6 : 4.6);
      spawnRing(p2x, p2y + 1.25, def1.palette.secondary, 0.25, isSpecialHit ? 2.1 : 1.55, true);
      if (isSpecialHit) {
        fovPunch = Math.max(fovPunch, sim.p1.activeMove === 'ultimate' ? 5.0 : 2.2);
      }
      fxLight.color.set(def1.palette.primary);
      fxLight.position.set(p2x, p2y + 1.35, 1.2);
      fxLight.intensity = isSpecialHit ? 5.8 : 4.2;
    }
    prevP1HitFlash = sim.p1.hitFlashTimer;
    prevP2HitFlash = sim.p2.hitFlashTimer;

    // Teleportation Portal Rings (Riyad blink / warp!)
    if (Math.abs(p1x - prevP1X) > 1.35 && (sim.p1.state === 'dash' || sim.p1.state === 'attack')) {
      spawnRing(prevP1X, p1y + 1.1, '#C084FC', 0.2, 1.9, true);
      spawnRing(p1x, p1y + 1.1, '#A855F7', 0.2, 2.0, true);
      spawnBurst(p1x, p1y + 1.1, '#C084FC', 12, 3.8);
    }
    if (Math.abs(p2x - prevP2X) > 1.35 && (sim.p2.state === 'dash' || sim.p2.state === 'attack')) {
      spawnRing(prevP2X, p2y + 1.1, '#C084FC', 0.2, 1.9, true);
      spawnRing(p2x, p2y + 1.1, '#A855F7', 0.2, 2.0, true);
      spawnBurst(p2x, p2y + 1.1, '#C084FC', 12, 3.8);
    }
    prevP1X = p1x;
    prevP2X = p2x;

    // Landing dust ring
    if (prevP1State === 'jump' && sim.p1.isGrounded) {
      spawnRing(p1x, 0.04, '#E2E8F0', 0.2, 1.15, false);
    }
    if (prevP2State === 'jump' && sim.p2.isGrounded) {
      spawnRing(p2x, 0.04, '#E2E8F0', 0.2, 1.15, false);
    }
    prevP1State = sim.p1.state;
    prevP2State = sim.p2.state;

    // ==================== 3D PROJECTILES ====================
    const aliveIds = new Set<number>();
    let lightAssigned = false;

    for (const pr of sim.projectiles) {
      aliveIds.add(pr.id);
      let meshObj = projectileMap.get(pr.id);
      if (!meshObj) {
        const grp = new THREE.Group();
        const isFire = pr.element === 'fire' || pr.element === 'phoenix';
        const isRock = pr.element === 'strength' || pr.element === 'seismic';

        const coreColor = isFire ? '#FEF08A' : '#FFFFFF';
        const core = new THREE.Mesh(
          isRock ? sharedBoulderGeo : sharedProjGeo,
          new THREE.MeshBasicMaterial({ color: coreColor })
        );
        const shell = new THREE.Mesh(
          isRock ? sharedBoulderGeo : sharedProjGeo,
          new THREE.MeshStandardMaterial({
            color: isRock ? '#57534E' : pr.color,
            emissive: new THREE.Color(pr.glow || pr.color),
            emissiveIntensity: isRock ? 1.1 : 1.7,
            transparent: !isRock,
            opacity: isRock ? 1.0 : 0.74,
            roughness: isRock ? 0.78 : 0.16,
            metalness: isRock ? 0.2 : 0.15,
          })
        );
        shell.scale.setScalar(1.28);

        const ringColor = pr.element === 'fire' ? '#3B82F6' : pr.glow || pr.color;
        const ring1 = new THREE.Mesh(
          sharedTorusGeo,
          new THREE.MeshBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        const ring2 = new THREE.Mesh(
          sharedTorusGeo,
          new THREE.MeshBasicMaterial({
            color: pr.color,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        ring2.rotation.x = Math.PI / 2;

        const haloMatParams: THREE.SpriteMaterialParameters = {
          color: pr.glow || pr.color,
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        };
        if (textures?.glowSprite) {
          haloMatParams.map = textures.glowSprite;
        }
        const halo = new THREE.Sprite(new THREE.SpriteMaterial(haloMatParams));
        halo.scale.setScalar(4.0);

        grp.add(core, shell, ring1, ring2, halo);
        projectileRoot.add(grp);
        meshObj = { id: pr.id, group: grp, core, shell, ring1, ring2, halo, element: pr.element };
        projectileMap.set(pr.id, meshObj);
      }

      const wx = simXToWorld(pr.x);
      const wy = Math.max(0.28, simYToWorld(pr.y));
      const scale = Math.max(0.18, pr.radius * SIM_TO_WORLD * 0.92);
      meshObj.group.position.set(wx, wy, 0.08);
      meshObj.group.scale.setScalar(scale);
      meshObj.shell.rotation.x = elapsed * 5.2;
      meshObj.shell.rotation.y = elapsed * 7.4;
      meshObj.ring1.rotation.z = elapsed * 8.5;
      meshObj.ring2.rotation.y = -elapsed * 7.1;

      if (!lightAssigned) {
        fxLight.color.set(pr.glow || pr.color);
        fxLight.position.set(wx, wy, 1.3);
        fxLight.intensity = pr.isSuper ? 6.0 : 3.2;
        lightAssigned = true;
      }
    }

    projectileMap.forEach((p, id) => {
      if (!aliveIds.has(id)) {
        spawnBurst(p.group.position.x, p.group.position.y, '#FDE047', 6, 2.8);
        projectileRoot.remove(p.group);
        (p.core.material as THREE.Material).dispose();
        (p.shell.material as THREE.Material).dispose();
        (p.ring1.material as THREE.Material).dispose();
        (p.ring2.material as THREE.Material).dispose();
        (p.halo.material as THREE.Material).dispose();
        projectileMap.delete(id);
      }
    });

    if (!lightAssigned) {
      fxLight.intensity = THREE.MathUtils.damp(fxLight.intensity, 0, 10, dt);
    }

    // ==================== 3D ARENA ORBS ====================
    const aliveOrbs = new Set<number>();
    for (const orb of sim.arenaOrbs) {
      aliveOrbs.add(orb.id);
      let m = orbMeshes.get(orb.id);
      if (!m) {
        const col = orb.type === 'atay_ex' ? '#38BDF8' : orb.type === 'argan_heal' ? '#22C55E' : '#F97316';
        m = new THREE.Mesh(
          orbGeo,
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: new THREE.Color(col),
            emissiveIntensity: 1.5,
            roughness: 0.15,
            metalness: 0.65,
          })
        );
        orbGroup.add(m);
        orbMeshes.set(orb.id, m);
      }
      m.position.set(
        simXToWorld(orb.x),
        simYToWorld(orb.y) + Math.sin(elapsed * 4 + orb.bobPhase) * 0.16,
        0.12
      );
      m.rotation.y = elapsed * 2.8;
      m.rotation.x = Math.sin(elapsed * 2) * 0.35;
    }
    orbMeshes.forEach((m, id) => {
      if (!aliveOrbs.has(id)) {
        orbGroup.remove(m);
        (m.material as THREE.Material).dispose();
        orbMeshes.delete(id);
      }
    });

    // ==================== POOLED PARTICLES & SHOCK RINGS ====================
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (pt.life > 0) {
        pt.life -= dt;
        if (pt.life <= 0) {
          pt.mesh.visible = false;
        } else {
          pt.vy -= 9.5 * dt;
          pt.mesh.position.x += pt.vx * dt;
          pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
          pt.mesh.position.z += pt.vz * dt;
          pt.mesh.rotation.x += 8 * dt;
          pt.mesh.rotation.y += 6 * dt;
          const t = pt.life / pt.maxLife;
          (pt.mesh.material as THREE.MeshBasicMaterial).opacity = t;
          pt.mesh.scale.setScalar(0.45 + t * 0.9);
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

    // ==================== RESPONSIVE TEKKEN-8 PERSPECTIVE CAMERA ====================
    const aspect = camera.aspect;
    const isPortrait = aspect < 0.95;
    const midX = (p1x + p2x) * 0.5;
    const midY = Math.max(0, (p1y + p2y) * 0.5);
    const sep = Math.abs(p1x - p2x);

    // Automatically adjust FOV & pullback distance using TRUE HORIZONTAL FOV so BOTH fighters
    // are 100% cleanly framed on portrait mobile (390x844), landscape phone, and desktop!
    const targetFov = (isPortrait ? 56 : 38) - fovPunch;
    camera.fov = cameraNeedsSnap
      ? targetFov
      : THREE.MathUtils.damp(camera.fov, targetFov, 9, dt);
    camera.updateProjectionMatrix();

    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const halfTanH = Math.max(0.14, Math.tan(vFovRad * 0.5) * Math.max(0.32, aspect));
    const neededHalfW = Math.max(isPortrait ? 3.25 : 2.9, sep * 0.5 + (isPortrait ? 1.85 : 1.75));
    const hDist = neededHalfW / halfTanH;
    const baseDist = isPortrait
      ? THREE.MathUtils.clamp(hDist, 11.4, 26.0)
      : THREE.MathUtils.clamp(Math.max(hDist, 6.8 + sep * 0.36), 6.8, 11.6);

    let desiredX = THREE.MathUtils.clamp(midX * 0.85, -3.6, 3.6);
    let desiredY = (isPortrait ? 2.65 : 1.68) + midY * 0.35;
    let desiredZ = baseDist;
    _lookTarget.set(THREE.MathUtils.clamp(midX * 0.88, -3.8, 3.8), (isPortrait ? 1.18 : 1.22) + midY * 0.35, 0);

    // Cinematic Super Art Cut-In Camera Sweep!
    if (sim.superCutIn && sim.superCutIn.active) {
      const casterX = sim.superCutIn.slot === 1 ? p1x : p2x;
      const casterY = sim.superCutIn.slot === 1 ? p1y : p2y;
      const side = sim.superCutIn.slot === 1 ? 1.0 : -1.0;
      desiredX = casterX + side * 1.45;
      desiredY = casterY + 1.38;
      desiredZ = isPortrait ? 6.8 : 4.35;
      _lookTarget.set(casterX, casterY + 1.32, 0);
    } else if (sim.phase === 'ko' || sim.phase === 'match_over') {
      const winX = sim.winnerSlot === 1 ? p1x : sim.winnerSlot === 2 ? p2x : midX;
      const winY = sim.winnerSlot === 1 ? p1y : sim.winnerSlot === 2 ? p2y : midY;
      desiredX = winX + Math.sin(elapsed * 0.45) * 1.1;
      desiredY = 1.65 + winY * 0.3;
      desiredZ = isPortrait ? 9.4 : 5.8;
      _lookTarget.set(winX, 1.25 + winY * 0.25, 0);
    }

    _camDesired.set(desiredX, desiredY, desiredZ);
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

    // Impact Camera Shake from CombatSimulation
    const shakeAmp = Math.min(0.28, sim.shakeTrauma * 0.24);
    const sx = shakeAmp > 0.005 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
    const sy = shakeAmp > 0.005 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
    _camTarget.set(_lookCurrent.x + sx * 0.4, _lookCurrent.y + sy * 0.4, _lookCurrent.z);
    camera.position.x += sx;
    camera.position.y += sy;
    camera.lookAt(_camTarget);

    // Keep unused helper quiet if needed
    void _tmpPos;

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
    clearProjectiles();
    orbMeshes.forEach((m) => (m.material as THREE.Material).dispose());
    orbMeshes.clear();
    particles.forEach((p) => (p.mesh.material as THREE.Material).dispose());
    shockRings.forEach((s) => (s.mesh.material as THREE.Material).dispose());
    sharedProjGeo.dispose();
    sharedBoulderGeo.dispose();
    sharedTorusGeo.dispose();
    sharedRingGeo.dispose();
    sparkGeo.dispose();
    orbGeo.dispose();

    if (p1Rig) p1Rig.dispose();
    if (p2Rig) p2Rig.dispose();
    if (elementVfx) elementVfx.dispose();
    if (arena) arena.dispose();
    if (textures) textures.dispose();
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
