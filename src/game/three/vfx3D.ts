import * as THREE from 'three';
import { ElementType } from '../types';

export interface ActiveElementVfx {
  group: THREE.Group;
  element: ElementType;
  life: number;
  maxLife: number;
  isSuper: boolean;
  updateFn: (progress: number, dt: number) => void;
  disposeFn: () => void;
}

export interface ElementVfxPool {
  spawnSpecialBurst: (
    wx: number,
    wy: number,
    element: ElementType,
    primaryColor: string,
    glowColor: string,
    facing: 1 | -1,
    isSuper: boolean
  ) => void;
  spawnCancelFlash: (wx: number, wy: number, color: string) => void;
  update: (dt: number) => void;
  clear: () => void;
  dispose: () => void;
}

/**
 * Distinct high-impact 3D elemental VFX pool for all 12 fighters' signature powers
 * (les pouvoirs): pillars, phoenix wings, psychic warp rifts, lightning bolts, water geysers,
 * seismic fissures, silk slashes, healing halos, holo-scan grids, ghost wisps, and ink bursts.
 */
export function createElementVfxPool(
  scene: THREE.Scene,
  glowSprite: THREE.CanvasTexture,
  ringTexture: THREE.CanvasTexture
): ElementVfxPool {
  const active: ActiveElementVfx[] = [];
  const root = new THREE.Group();
  scene.add(root);

  // Shared reusable geometries (disposed cleanly on teardown)
  const pillarGeo = new THREE.CylinderGeometry(0.45, 0.95, 4.4, 14, 1, true);
  const coneGeo = new THREE.ConeGeometry(0.72, 2.2, 10, 1, true);
  const ringGeo = new THREE.RingGeometry(0.6, 1.0, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const planeGeo = new THREE.PlaneGeometry(2.6, 2.6);
  const torusGeo = new THREE.TorusGeometry(0.95, 0.06, 8, 28);
  const boltGeo = new THREE.BoxGeometry(0.08, 2.8, 0.08);
  const wingGeo = new THREE.ConeGeometry(0.65, 2.6, 4);
  wingGeo.scale(1.0, 1.0, 0.14);
  const slashGeo = new THREE.TorusGeometry(1.15, 0.045, 6, 24, Math.PI * 0.95);
  const shardGeo = new THREE.OctahedronGeometry(0.18, 0);

  const registerEffect = (
    element: ElementType,
    maxLife: number,
    isSuper: boolean,
    group: THREE.Group,
    mats: THREE.Material[],
    updateFn: (progress: number, dt: number) => void
  ) => {
    root.add(group);
    active.push({
      group,
      element,
      life: maxLife,
      maxLife,
      isSuper,
      updateFn,
      disposeFn: () => {
        root.remove(group);
        for (const m of mats) m.dispose();
      },
    });
    // Cap active complex FX for rock-solid Android framerate
    if (active.length > 10) {
      const oldest = active.shift();
      oldest?.disposeFn();
    }
  };

  const makeAddMat = (color: string, opacity = 0.85, map?: THREE.Texture) => {
    const params: THREE.MeshBasicMaterialParameters = {
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    };
    if (map) params.map = map;
    return new THREE.MeshBasicMaterial(params);
  };

  const spawnCancelFlash = (wx: number, wy: number, color: string) => {
    const grp = new THREE.Group();
    grp.position.set(wx, wy + 1.15, 0.18);
    const mats: THREE.Material[] = [];

    const ringMat = makeAddMat('#FEF08A', 0.95, ringTexture);
    mats.push(ringMat);
    const ring = new THREE.Mesh(planeGeo, ringMat);
    grp.add(ring);

    const outerMat = makeAddMat(color, 0.85);
    mats.push(outerMat);
    const outer = new THREE.Mesh(torusGeo, outerMat);
    grp.add(outer);

    registerEffect('phoenix', 0.34, false, grp, mats, (p) => {
      const ease = 1 - Math.pow(1 - p, 3);
      ring.scale.setScalar(0.35 + ease * 1.45);
      ring.rotation.z = p * 2.2;
      ringMat.opacity = (1 - p) * 0.95;
      outer.scale.setScalar(0.45 + ease * 1.65);
      outerMat.opacity = (1 - p) * 0.85;
    });
  };

  const spawnSpecialBurst = (
    wx: number,
    wy: number,
    element: ElementType,
    primaryColor: string,
    glowColor: string,
    facing: 1 | -1,
    isSuper: boolean
  ) => {
    const grp = new THREE.Group();
    grp.position.set(wx, wy, 0.1);
    const mats: THREE.Material[] = [];
    const scaleBoost = isSuper ? 1.5 : 1.0;

    if (element === 'phoenix' || element === 'fire') {
      // Rising inferno pillar + dual golden phoenix wings + swirling anime flame ribbons
      const pMat = makeAddMat(primaryColor, 0.85);
      const innerMat = makeAddMat(element === 'fire' ? '#38BDF8' : '#FEF08A', 0.78);
      const floorMat = makeAddMat(glowColor, 0.9, ringTexture);
      const swirlMat = makeAddMat(element === 'phoenix' ? '#FDE047' : '#F97316', 0.92);
      mats.push(pMat, innerMat, floorMat, swirlMat);

      const pillar = new THREE.Mesh(pillarGeo, pMat);
      pillar.position.y = 2.0;
      const core = new THREE.Mesh(coneGeo, innerMat);
      core.position.y = 1.25;
      const ground = new THREE.Mesh(planeGeo, floorMat);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0.04;
      const swirl1 = new THREE.Mesh(slashGeo, swirlMat);
      swirl1.position.set(0, 1.4, 0.14);
      swirl1.rotation.x = 0.4;
      const swirl2 = new THREE.Mesh(slashGeo, swirlMat);
      swirl2.position.set(0, 1.75, -0.12);
      swirl2.rotation.x = -0.35;
      swirl2.rotation.z = Math.PI;
      grp.add(pillar, core, ground, swirl1, swirl2);

      let wingL: THREE.Mesh | null = null;
      let wingR: THREE.Mesh | null = null;
      if (element === 'phoenix' || isSuper) {
        const wMat = makeAddMat(element === 'phoenix' ? '#FBBF24' : '#F97316', 0.9);
        mats.push(wMat);
        wingL = new THREE.Mesh(wingGeo, wMat);
        wingR = new THREE.Mesh(wingGeo, wMat);
        wingL.position.set(-0.65, 1.5, -0.2);
        wingR.position.set(0.65, 1.5, -0.2);
        wingL.rotation.z = 1.05;
        wingR.rotation.z = -1.05;
        grp.add(wingL, wingR);
      }

      registerEffect(element, isSuper ? 0.82 : 0.56, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        pillar.scale.set((0.45 + p * 0.95) * scaleBoost, (0.7 + p * 0.75) * scaleBoost, (0.45 + p * 0.95) * scaleBoost);
        pillar.rotation.y = p * 6.5;
        pMat.opacity = fade * 0.72;
        core.scale.setScalar((0.6 + p * 0.9) * scaleBoost);
        core.rotation.y = -p * 8.0;
        innerMat.opacity = fade * 0.82;
        ground.scale.setScalar((0.55 + p * 1.4) * scaleBoost);
        ground.rotation.z = p * 3.0;
        floorMat.opacity = fade * 0.9;
        swirl1.scale.setScalar((0.65 + p * 1.5) * scaleBoost);
        swirl1.rotation.z = p * 7.8;
        swirl2.scale.setScalar((0.55 + p * 1.65) * scaleBoost);
        swirl2.rotation.z = Math.PI - p * 7.2;
        swirlMat.opacity = fade * 0.9;
        if (wingL && wingR) {
          const spread = 0.65 + p * 1.55;
          wingL.position.x = -spread * scaleBoost * 0.7;
          wingR.position.x = spread * scaleBoost * 0.7;
          wingL.rotation.z = 0.95 - p * 0.5;
          wingR.rotation.z = -0.95 + p * 0.5;
          wingL.scale.setScalar((0.7 + p * 0.85) * scaleBoost);
          wingR.scale.setScalar((0.7 + p * 0.85) * scaleBoost);
        }
      });
      return;
    }

    if (element === 'telekinesis' || element === 'ghost') {
      // Swirling psychic warp vortex rings + floating runes/wisps (Riyad / Malak)
      const r1Mat = makeAddMat(primaryColor, 0.92);
      const r2Mat = makeAddMat(glowColor, 0.82);
      const auraMat = makeAddMat(primaryColor, 0.7, glowSprite);
      mats.push(r1Mat, r2Mat, auraMat);

      const r1 = new THREE.Mesh(torusGeo, r1Mat);
      r1.position.y = 1.25;
      const r2 = new THREE.Mesh(torusGeo, r2Mat);
      r2.position.y = 1.25;
      r2.rotation.x = Math.PI / 2;
      const glow = new THREE.Mesh(planeGeo, auraMat);
      glow.position.set(0, 1.25, -0.08);
      grp.add(r1, r2, glow);

      const orbs: THREE.Mesh[] = [];
      const orbMat = makeAddMat(element === 'ghost' ? '#5EEAD4' : '#E9D5FF', 0.9);
      mats.push(orbMat);
      for (let i = 0; i < 6; i++) {
        const orb = new THREE.Mesh(shardGeo, orbMat);
        grp.add(orb);
        orbs.push(orb);
      }

      registerEffect(element, isSuper ? 0.78 : 0.54, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        r1.scale.setScalar((0.3 + p * 1.9) * scaleBoost);
        r1.rotation.z = p * 7.2;
        r1.rotation.y = p * 3.1;
        r1Mat.opacity = fade * 0.92;
        r2.scale.setScalar((0.45 + p * 1.65) * scaleBoost);
        r2.rotation.z = -p * 6.0;
        r2Mat.opacity = fade * 0.8;
        glow.scale.setScalar((0.75 + p * 1.25) * scaleBoost);
        auraMat.opacity = fade * 0.65;
        orbs.forEach((o, i) => {
          const ang = (i / orbs.length) * Math.PI * 2 + p * 6.2;
          const rad = (0.55 + p * 1.55) * scaleBoost;
          o.position.set(Math.cos(ang) * rad, 1.25 + Math.sin(ang * 2) * 0.55, Math.sin(ang) * 0.7);
          o.rotation.y = p * 9;
        });
      });
      return;
    }

    if (element === 'plasma' || element === 'intel') {
      // Jagged vertical electric lightning bolts (Zakaria) or cyan tactical holo-scan grid (DrZack)
      const bMat = makeAddMat(element === 'intel' ? '#7DD3FC' : '#38BDF8', 0.95);
      const rMat = makeAddMat(primaryColor, 0.9, ringTexture);
      mats.push(bMat, rMat);

      const bolts: THREE.Mesh[] = [];
      for (let i = 0; i < (isSuper ? 5 : 3); i++) {
        const b = new THREE.Mesh(boltGeo, bMat);
        b.position.set((i - (isSuper ? 2 : 1)) * 0.58 * facing, 1.45, (i % 2 === 0 ? 0.12 : -0.12));
        b.rotation.z = (Math.random() - 0.5) * 0.42;
        grp.add(b);
        bolts.push(b);
      }

      const ring = new THREE.Mesh(planeGeo, rMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      grp.add(ring);

      registerEffect(element, isSuper ? 0.62 : 0.42, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        const flicker = 0.65 + Math.abs(Math.sin(p * 34)) * 0.35;
        bMat.opacity = fade * flicker;
        bolts.forEach((b, idx) => {
          b.scale.set(fade * scaleBoost * 1.2, (0.85 + p * 0.45) * scaleBoost, fade * 1.2);
          b.position.x += Math.sin(p * 40 + idx) * 0.015;
        });
        ring.scale.setScalar((0.5 + p * 1.5) * scaleBoost);
        ring.rotation.z = p * (element === 'intel' ? 4.8 : -2.2);
        rMat.opacity = fade * 0.9;
      });
      return;
    }

    if (element === 'water') {
      // Rising spiral waterfall cyclone + glossy swirling anime water ribbon arcs (Mehdi)
      const colMat = makeAddMat('#22D3EE', 0.8);
      const splashMat = makeAddMat('#E0F2FE', 0.85, ringTexture);
      const ribbonMat = makeAddMat('#38BDF8', 0.92);
      mats.push(colMat, splashMat, ribbonMat);

      const cyclone = new THREE.Mesh(pillarGeo, colMat);
      cyclone.position.y = 1.85;
      const splash = new THREE.Mesh(planeGeo, splashMat);
      splash.rotation.x = -Math.PI / 2;
      splash.position.y = 0.04;
      const arc1 = new THREE.Mesh(slashGeo, ribbonMat);
      arc1.position.set(0, 1.45, 0.12);
      arc1.rotation.x = 0.35;
      const arc2 = new THREE.Mesh(slashGeo, ribbonMat);
      arc2.position.set(0, 1.75, -0.1);
      arc2.rotation.x = -0.35;
      arc2.rotation.z = Math.PI;
      grp.add(cyclone, splash, arc1, arc2);

      registerEffect(element, isSuper ? 0.78 : 0.54, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        cyclone.scale.set((0.45 + p * 1.1) * scaleBoost, (0.65 + p * 0.65) * scaleBoost, (0.45 + p * 1.1) * scaleBoost);
        cyclone.rotation.y = p * 8.4;
        colMat.opacity = fade * 0.78;
        splash.scale.setScalar((0.5 + p * 1.75) * scaleBoost);
        splashMat.opacity = fade * 0.88;
        arc1.scale.setScalar((0.65 + p * 1.45) * scaleBoost);
        arc1.rotation.z = p * 7.2;
        arc2.scale.setScalar((0.55 + p * 1.65) * scaleBoost);
        arc2.rotation.z = Math.PI - p * 6.8;
        ribbonMat.opacity = fade * 0.9;
      });
      return;
    }

    if (element === 'silk' || element === 'ink') {
      // Razor-sharp crescent slash arcs (Jaouhara / Simo)
      const arcMat1 = makeAddMat(element === 'ink' ? '#F59E0B' : '#F8FAFC', 0.92);
      const arcMat2 = makeAddMat(primaryColor, 0.88);
      mats.push(arcMat1, arcMat2);

      const arc1 = new THREE.Mesh(slashGeo, arcMat1);
      arc1.position.set(facing * 0.45, 1.25, 0.14);
      arc1.rotation.z = -0.35;
      const arc2 = new THREE.Mesh(slashGeo, arcMat2);
      arc2.position.set(facing * 0.35, 1.15, 0.16);
      arc2.rotation.z = 1.15;
      grp.add(arc1, arc2);

      registerEffect(element, isSuper ? 0.56 : 0.38, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        arc1.scale.setScalar((0.55 + p * 1.35) * scaleBoost);
        arc1.rotation.z = -0.35 + facing * p * 2.6;
        arcMat1.opacity = fade * 0.92;
        arc2.scale.setScalar((0.45 + p * 1.55) * scaleBoost);
        arc2.rotation.z = 1.15 - facing * p * 2.8;
        arcMat2.opacity = fade * 0.88;
      });
      return;
    }

    if (element === 'healing') {
      // Radiant golden sanctuary halo & ascending light ring (Zineb)
      const beamMat = makeAddMat('#FEF08A', 0.72);
      const haloMat = makeAddMat('#FACC15', 0.95, ringTexture);
      mats.push(beamMat, haloMat);

      const beam = new THREE.Mesh(pillarGeo, beamMat);
      beam.position.y = 2.0;
      const halo1 = new THREE.Mesh(planeGeo, haloMat);
      halo1.rotation.x = -Math.PI / 2;
      halo1.position.y = 0.06;
      const halo2 = new THREE.Mesh(planeGeo, haloMat);
      halo2.rotation.x = -Math.PI / 2;
      halo2.position.y = 0.5;
      grp.add(beam, halo1, halo2);

      registerEffect(element, isSuper ? 0.84 : 0.6, isSuper, grp, mats, (p) => {
        const fade = 1 - p;
        beam.scale.set((0.4 + p * 0.55) * scaleBoost, 1.0 * scaleBoost, (0.4 + p * 0.55) * scaleBoost);
        beamMat.opacity = fade * 0.65;
        halo1.scale.setScalar((0.55 + p * 1.35) * scaleBoost);
        halo1.rotation.z = p * 2.5;
        halo2.position.y = 0.25 + p * 2.35;
        halo2.scale.setScalar((0.6 + p * 0.9) * scaleBoost);
        haloMat.opacity = fade * 0.92;
      });
      return;
    }

    // Default Titanic Shockwave Fissure (Badr Strength / Hamada Seismic)
    const shockMat = makeAddMat(primaryColor, 0.95, ringTexture);
    const waveMat = makeAddMat(glowColor, 0.85);
    mats.push(shockMat, waveMat);

    const floorRing = new THREE.Mesh(ringGeo, shockMat);
    floorRing.position.y = 0.05;
    const wave = new THREE.Mesh(torusGeo, waveMat);
    wave.position.set(0, 1.0, 0.06);
    grp.add(floorRing, wave);

    const shards: THREE.Mesh[] = [];
    const shMat = makeAddMat(element === 'seismic' ? '#F59E0B' : '#EF4444', 0.9);
    mats.push(shMat);
    for (let i = 0; i < 6; i++) {
      const sh = new THREE.Mesh(shardGeo, shMat);
      const ang = (i / 6) * Math.PI * 2;
      sh.position.set(Math.cos(ang) * 0.35, 0.2, Math.sin(ang) * 0.35);
      grp.add(sh);
      shards.push(sh);
    }

    registerEffect(element, isSuper ? 0.72 : 0.48, isSuper, grp, mats, (p) => {
      const fade = 1 - p;
      floorRing.scale.setScalar((0.5 + p * 2.8) * scaleBoost);
      shockMat.opacity = fade * 0.95;
      wave.scale.setScalar((0.4 + p * 1.9) * scaleBoost);
      waveMat.opacity = fade * 0.85;
      shards.forEach((sh, i) => {
        const ang = (i / 6) * Math.PI * 2;
        const r = (0.35 + p * 2.2) * scaleBoost;
        sh.position.set(Math.cos(ang) * r, Math.max(0.08, Math.sin(p * Math.PI) * 1.9 * scaleBoost), Math.sin(ang) * r * 0.6);
        sh.rotation.x = p * 9;
        sh.rotation.y = p * 7;
      });
    });
  };

  const update = (dt: number) => {
    for (let i = active.length - 1; i >= 0; i--) {
      const fx = active[i];
      fx.life -= dt;
      if (fx.life <= 0) {
        fx.disposeFn();
        active.splice(i, 1);
      } else {
        const progress = Math.min(1, 1 - fx.life / fx.maxLife);
        fx.updateFn(progress, dt);
      }
    }
  };

  const clear = () => {
    for (const fx of active) fx.disposeFn();
    active.length = 0;
  };

  const dispose = () => {
    clear();
    scene.remove(root);
    pillarGeo.dispose();
    coneGeo.dispose();
    ringGeo.dispose();
    planeGeo.dispose();
    torusGeo.dispose();
    boltGeo.dispose();
    wingGeo.dispose();
    slashGeo.dispose();
    shardGeo.dispose();
  };

  return {
    spawnSpecialBurst,
    spawnCancelFlash,
    update,
    clear,
    dispose,
  };
}
