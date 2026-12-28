import * as THREE from 'three';
import { StageDef } from '../types';
import { ProceduralTextureSet } from './materials';

export interface Arena3DHandle {
  group: THREE.Group;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

/**
 * Builds a rich, cinematic, open-horizon Moroccan 3D fighting arena adapted to each StageDef.
 * Features sculpted Atlas mountain ridges, a carved horseshoe Bab gateway with zellige arch trim,
 * Koutoubia-style minaret tower, swaying brass lanterns, flaming braziers, and seamless courtyard floor.
 */
export function buildArena3D(
  stage: StageDef,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): Arena3DHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const shadowReceive = !isSoftwareGl;
  const shadowCast = !isSoftwareGl;

  // ==================== 1. CINEMATIC GRADIENT SKY DOME + SUN/MOON ====================
  const skyGeo = trackGeo(new THREE.SphereGeometry(98, 28, 20));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(stage.skyTop) },
        uMid: { value: new THREE.Color(stage.skyMid) },
        uBot: { value: new THREE.Color(stage.skyBottom) },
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
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(uBot * 0.92, uMid, smoothstep(0.0, 0.34, h));
          col = mix(col, uTop * 0.72, smoothstep(0.24, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // Glowing sunset sun cleanly framed beside the Koutoubia minaret inside the Bab arch
  const sunDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(3.2, 32)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFE599',
        fog: false,
        transparent: true,
        opacity: 0.92,
      })
    )
  );
  sunDisc.position.set(2.4, 6.2, -46);
  group.add(sunDisc);

  const sunHalo = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(24, 24)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.glowSprite,
        color: stage.ambientColor,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    )
  );
  sunHalo.position.set(2.4, 6.2, -46.5);
  group.add(sunHalo);

  // ==================== SPECIAL BONUS ARENA: EMERALD PLANET (3D) ====================
  if (stage.theme === 'planet_green') {
    // Vivid anime emerald sky dome
    skyMat.uniforms.uTop.value.set('#38A832');
    skyMat.uniforms.uMid.value.set('#68CE4C');
    skyMat.uniforms.uBot.value.set('#B4EA88');

    // Hide warm sunset sun & build Twin Golden Suns matching reference art
    sunDisc.visible = false;
    sunHalo.visible = false;
    const sun1 = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(3.1, 32)),
      trackMat(new THREE.MeshBasicMaterial({ color: '#FEF9C3', fog: false }))
    );
    sun1.position.set(-7.5, 11.8, -42);
    const sun2 = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(1.45, 24)),
      trackMat(new THREE.MeshBasicMaterial({ color: '#FEF08A', fog: false }))
    );
    sun2.position.set(-14.2, 9.6, -42);
    group.add(sun1, sun2);

    // Stylized drifting cream-yellow clouds
    const cloudMat = trackMat(new THREE.MeshBasicMaterial({ color: '#F2F9C6', fog: false, transparent: true, opacity: 0.86 }));
    const cloudGeo = trackGeo(new THREE.SphereGeometry(1, 10, 8));
    for (const [cx, cy, cz, sx, sy] of [
      [-18, 12, -38, 5.2, 1.3],
      [6, 13.5, -40, 6.4, 1.5],
      [21, 10.8, -36, 4.8, 1.2],
      [-2, 9.5, -39, 3.8, 0.95],
    ]) {
      const c = new THREE.Mesh(cloudGeo, cloudMat);
      c.position.set(cx, cy, cz);
      c.scale.set(sx, sy, 1.5);
      group.add(c);
    }

    // Blue Lagoon Water & Sandy Fight Shore (top flush at y=0)
    const lagoonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1982C4',
        emissive: new THREE.Color('#0C4A6E'),
        emissiveIntensity: 0.25,
        roughness: 0.14,
        metalness: 0.42,
      })
    );
    const lagoon = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(180, 180)), lagoonMat);
    lagoon.rotation.x = -Math.PI / 2;
    lagoon.position.y = -0.18;
    group.add(lagoon);

    const sandMat = trackMat(new THREE.MeshStandardMaterial({ color: '#D6B97A', roughness: 0.9, metalness: 0.02 }));
    const shoreIsland = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(12.8, 14.5, 0.36, 28)),
      sandMat
    );
    shoreIsland.scale.set(1.35, 1, 0.65);
    shoreIsland.position.set(0, -0.18, 0.8);
    shoreIsland.receiveShadow = shadowReceive;
    group.add(shoreIsland);

    // Grass shoreline rim accents
    const grassMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2B9348', roughness: 0.84, metalness: 0.02 }));
    const grassPatch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11.6, 12.2, 0.08, 24)), grassMat);
    grassPatch.scale.set(1.22, 1, 0.56);
    grassPatch.position.set(0, -0.02, 0.9);
    grassPatch.receiveShadow = shadowReceive;
    group.add(grassPatch);

    // Domed White Alien Cottages connected by curved tunnel
    const domeHouseMat = trackMat(new THREE.MeshStandardMaterial({ color: '#E2F1F8', roughness: 0.48, metalness: 0.08 }));
    const portholeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1E3A8A', emissive: new THREE.Color('#2563EB'), emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.55 }));
    const buildAlienHouse = (hx: number, hz: number, rad: number, hasHorns: boolean) => {
      const hGrp = new THREE.Group();
      hGrp.position.set(hx, 0, hz);
      const body = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(rad, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)), domeHouseMat);
      body.scale.set(1, 0.82, 1);
      body.castShadow = shadowCast;
      hGrp.add(body);
      for (const a of [-0.55, 0, 0.55]) {
        const win = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(rad * 0.14, 10, 8)), portholeMat);
        win.position.set(Math.sin(a) * rad * 0.84, rad * 0.32, Math.cos(a) * rad * 0.84);
        win.scale.set(1, 1, 0.4);
        hGrp.add(win);
      }
      if (hasHorns) {
        for (const s of [-1, 1]) {
          const horn = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(rad * 0.12, rad * 0.72, 8)), domeHouseMat);
          horn.position.set(s * rad * 0.6, rad * 0.78, -rad * 0.15);
          horn.rotation.z = s * -0.58;
          hGrp.add(horn);
        }
      }
      group.add(hGrp);
    };
    buildAlienHouse(-11.2, -9.8, 2.35, false);
    buildAlienHouse(-6.5, -10.4, 2.85, true);
    const tunnel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 3.8, 12)), domeHouseMat);
    tunnel.rotation.z = Math.PI / 2;
    tunnel.position.set(-8.8, 0.7, -10.1);
    group.add(tunnel);

    // Tall slender Alien Trees with vivid Sapphire-Blue puff canopies
    const aTrunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#8A6F55', roughness: 0.9, metalness: 0.02 }));
    const aLeafMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1D4ED8', roughness: 0.76, metalness: 0.04 }));
    const aTreeCoords: Array<[number, number, number]> = [
      [-14.5, -7.2, 1.05], [-3.8, -11.5, 0.95], [4.8, -12.0, 1.1],
      [9.4, -9.2, 0.92], [13.2, -7.0, 1.25], [16.5, -10.5, 1.15],
    ];
    const tGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.13, 5.2, 7));
    const cGeo = trackGeo(new THREE.DodecahedronGeometry(1.18, 1));
    const tInst = new THREE.InstancedMesh(tGeo, aTrunkMat, aTreeCoords.length);
    const cInst = new THREE.InstancedMesh(cGeo, aLeafMat, aTreeCoords.length);
    const dm = new THREE.Object3D();
    aTreeCoords.forEach(([tx, tz, sc], idx) => {
      dm.position.set(tx, 2.55 * sc, tz);
      dm.rotation.set(0, 0, (idx % 2 === 0 ? 1 : -1) * 0.04);
      dm.scale.setScalar(sc);
      dm.updateMatrix();
      tInst.setMatrixAt(idx, dm.matrix);
      dm.position.set(tx, 5.35 * sc, tz);
      dm.scale.set(sc * 0.96, sc * 1.12, sc * 0.96);
      dm.updateMatrix();
      cInst.setMatrixAt(idx, dm.matrix);
    });
    tInst.instanceMatrix.needsUpdate = true;
    cInst.instanceMatrix.needsUpdate = true;
    group.add(tInst, cInst);

    // Pink-salmon craggy rock cliffs with blue grass caps
    const cliffMat = trackMat(new THREE.MeshStandardMaterial({ color: '#D48A94', roughness: 0.92, metalness: 0.03 }));
    const cliffCapMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2563EB', roughness: 0.8, metalness: 0.02 }));
    for (const [cx, cz, sx, sy, sz] of [
      [-18, -22, 6.2, 4.5, 4.2],
      [18.5, -19, 7.2, 5.6, 5.0],
      [10.2, -26, 6.5, 3.8, 4.5],
      [-5.5, -28, 7.0, 3.2, 4.0],
    ]) {
      const mesa = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(sx * 0.72, sx, sy, 8)), cliffMat);
      mesa.position.set(cx, sy * 0.5 - 0.3, cz);
      mesa.scale.set(1, 1, sz / sx);
      const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(sx * 0.76, sx * 0.74, 0.55, 8)), cliffCapMat);
      cap.position.set(cx, sy - 0.25, cz);
      cap.scale.set(1, 1, sz / sx);
      group.add(mesa, cap);
    }

    const update = (elapsed: number) => {
      lagoonMat.emissiveIntensity = 0.22 + Math.sin(elapsed * 1.4) * 0.05;
    };
    const dispose = () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    };
    return { group, update, dispose };
  }

  // ==================== 2. SEAMLESS ZELLIGE COURTYARD TERRACE ====================
  // Vast warm sandstone horizon ground fading smoothly into fog (zero stretched giant tiles on portrait!)
  const plazaTileMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: stage.floorBottom,
      roughness: 0.9,
      metalness: 0.04,
    })
  );
  const outerGround = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(160, 160)), plazaTileMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.14;
  outerGround.receiveShadow = shadowReceive;
  group.add(outerGround);

  // Main polished Moroccan fighting terrace extending generously forward for portrait phones (top flush at y = 0.0)
  const deckGeo = trackGeo(new THREE.BoxGeometry(28, 0.28, 38));
  const dUv = deckGeo.attributes.uv;
  for (let i = 0; i < dUv.count; i++) {
    dUv.setXY(i, dUv.getX(i), dUv.getY(i) * 3.0);
  }
  dUv.needsUpdate = true;
  const deckMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.zelligeAlbedo,
      bumpMap: textures.zelligeBump,
      bumpScale: 0.032,
      roughnessMap: textures.zelligeRoughness,
      roughness: 0.42,
      metalness: 0.18,
    })
  );
  const mainDeck = new THREE.Mesh(deckGeo, deckMat);
  mainDeck.position.set(0, -0.14, 13.0);
  mainDeck.receiveShadow = shadowReceive;
  group.add(mainDeck);

  // Rich carved stone & dark walnut/brass trim materials (avoiding stretched UVs)
  const wallBaseColor =
    stage.theme === 'chefchaouen'
      ? '#3B82C4'
      : stage.theme === 'snow_temple'
        ? '#CBD5E1'
        : stage.theme === 'casablanca_mosque'
          ? '#DFD9CE'
          : '#B8845B';

  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.035,
      color: wallBaseColor,
      roughness: 0.78,
      metalness: 0.05,
    })
  );

  const carvedTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5B3E2B',
      roughness: 0.62,
      metalness: 0.18,
    })
  );

  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#D4AF37',
      roughness: 0.26,
      metalness: 0.92,
      emissive: new THREE.Color('#6B4208'),
      emissiveIntensity: 0.16,
    })
  );

  const accentTileMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.zelligeAlbedo,
      bumpMap: textures.zelligeBump,
      bumpScale: 0.032,
      color: new THREE.Color(stage.accentColor).multiplyScalar(0.84),
      roughness: 0.42,
      metalness: 0.34,
      emissive: new THREE.Color(stage.accentColor),
      emissiveIntensity: 0.06,
    })
  );

  // Crisp beveled front/back curbing (clean solid stone + brass inlay, ZERO stretched brick texture)
  const curbBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, 0.32, 0.55)), carvedTrimMat);
  curbBack.position.set(0, 0.12, -4.65);
  curbBack.receiveShadow = shadowReceive;
  group.add(curbBack);

  const backInlay = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, 0.05, 0.12)), brassMat);
  backInlay.position.set(0, 0.29, -4.42);
  group.add(backInlay);

  // Brass inlay center fighting arena medallion ring
  const ringMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.ringTexture,
      color: '#FDE68A',
      emissive: new THREE.Color(stage.accentColor),
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.78,
      roughness: 0.28,
      metalness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const centerMedallion = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(6.8, 6.8)), ringMat);
  centerMedallion.rotation.x = -Math.PI / 2;
  centerMedallion.position.set(0, 0.012, 0);
  centerMedallion.receiveShadow = shadowReceive;
  group.add(centerMedallion);

  // Subtle glowing fighting boundary brass rails
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.025, 6.2)), brassMat);
    strip.position.set(s * 7.6, 0.01, 0);
    group.add(strip);
  }

  // ==================== 3. MONUMENTAL MOROCCAN HORSESHOE BAB GATEWAY ====================
  const archShape = new THREE.Shape();
  const halfW = 8.4;
  const hWall = 6.6;
  archShape.moveTo(-halfW, 0);
  archShape.lineTo(halfW, 0);
  archShape.lineTo(halfW, hWall);
  archShape.lineTo(-halfW, hWall);
  archShape.closePath();

  const makeArchHole = (cx: number, r: number, bottomH: number) => {
    const hole = new THREE.Path();
    hole.moveTo(cx - r * 0.78, 0);
    hole.lineTo(cx - r * 0.78, bottomH);
    hole.absarc(cx, bottomH + r * 0.56, r, Math.PI * 1.18, -Math.PI * 0.18, true);
    hole.lineTo(cx + r * 0.78, 0);
    hole.closePath();
    return hole;
  };
  archShape.holes.push(makeArchHole(0, 2.45, 2.05));
  archShape.holes.push(makeArchHole(-5.35, 1.25, 1.85));
  archShape.holes.push(makeArchHole(5.35, 1.25, 1.85));

  const gateGeo = trackGeo(
    new THREE.ExtrudeGeometry(archShape, {
      depth: 1.0,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.1,
      bevelSegments: 2,
    })
  );
  const uv = gateGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.24, uv.getY(i) * 0.24);
  }
  uv.needsUpdate = true;

  const gateMesh = new THREE.Mesh(gateGeo, stoneMat);
  gateMesh.position.set(0, 0, -6.4);
  gateMesh.castShadow = shadowCast;
  gateMesh.receiveShadow = shadowReceive;
  group.add(gateMesh);

  // Scalloped Brass & Zellige inner arch border trim around main & side doorways
  const archRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.58, 0.12, 10, 32, Math.PI * 1.32)),
    brassMat
  );
  archRim.position.set(0, 3.42, -5.36);
  archRim.rotation.z = -Math.PI * 0.16;
  group.add(archRim);
  for (const sx of [-5.35, 5.35]) {
    const sideRim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.32, 0.08, 8, 22, Math.PI * 1.32)),
      accentTileMat
    );
    sideRim.position.set(sx, 2.55, -5.34);
    sideRim.rotation.z = -Math.PI * 0.16;
    group.add(sideRim);
  }

  // Decorative emerald/accent ceramic frieze band & dark cedar cornice
  const frieze = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.2, 0.44, 1.38)), accentTileMat);
  frieze.position.set(0, 6.25, -5.85);
  group.add(frieze);
  const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.6, 0.22, 1.56)), carvedTrimMat);
  cornice.position.set(0, 6.58, -5.82);
  group.add(cornice);

  // Stepped Moroccan crenellations (merlons)
  const merlonGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.58, 0.52));
  const merlonCapGeo = trackGeo(new THREE.ConeGeometry(0.45, 0.38, 4));
  for (let x = -7.6; x <= 7.6; x += 1.52) {
    const m = new THREE.Mesh(merlonGeo, stoneMat);
    m.position.set(x, 6.95, -5.85);
    const cap = new THREE.Mesh(merlonCapGeo, stoneMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.set(x, 7.42, -5.85);
    group.add(m, cap);
  }

  // Carved flanking pilasters with dark stone dado base & brass capitals
  const pilasterGeo = trackGeo(new THREE.BoxGeometry(0.72, 6.4, 1.25));
  const dadoGeo = trackGeo(new THREE.BoxGeometry(0.84, 1.45, 1.36));
  for (const px of [-7.8, -3.25, 3.25, 7.8]) {
    const p = new THREE.Mesh(pilasterGeo, stoneMat);
    p.position.set(px, 3.2, -5.85);
    p.castShadow = shadowCast;
    p.receiveShadow = shadowReceive;
    group.add(p);

    const dado = new THREE.Mesh(dadoGeo, accentTileMat);
    dado.position.set(px, 0.725, -5.85);
    group.add(dado);

    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.24, 1.46)), brassMat);
    cap.position.set(px, 6.48, -5.85);
    group.add(cap);
  }

  // ==================== 3B. COLORFUL MOROCCAN SOUKS, BALCONIES, RUGS & SPICE BASKETS ====================
  const awningColors = ['#C2410C', '#0F766E', '#B91C1C', '#D97706'];
  const rugColors = ['#991B1B', '#0369A1', '#B45309', '#047857'];
  const spiceColors = ['#F59E0B', '#DC2626', '#EAB308', '#EA580C', '#06B6D4'];

  const buildSoukWing = (side: -1 | 1) => {
    const wing = new THREE.Group();
    const wx = side * 6.55;
    wing.position.set(wx, 0, -4.45);

    // Upper carved wooden balcony projecting above the side arch
    const balcFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.2, 1.15)), carvedTrimMat);
    balcFloor.position.set(0, 3.85, -0.3);
    const balcRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.56, 0.14)), carvedTrimMat);
    balcRail.position.set(0, 4.22, 0.22);
    wing.add(balcFloor, balcRail);

    // Hanging woven kilim rug draped over balcony railing
    const rugMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: rugColors[side < 0 ? 0 : 1],
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    const rug = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 1.55, 0.08)), rugMat);
    rug.position.set(side * -0.65, 3.58, 0.34);
    wing.add(rug);
    const rugStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.2, 0.22, 0.095)),
      trackMat(new THREE.MeshStandardMaterial({ color: '#FDE68A', roughness: 0.88 }))
    );
    rugStripe.position.set(side * -0.65, 3.3, 0.345);
    wing.add(rugStripe);

    // Second colorful hanging rug near arch pier
    const rug2 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.88, 1.35, 0.08)),
      trackMat(new THREE.MeshStandardMaterial({ color: rugColors[side < 0 ? 2 : 3], roughness: 0.92 }))
    );
    rug2.position.set(side * 1.1, 3.45, 0.34);
    wing.add(rug2);

    // Vibrant sloped fabric market awning + timber poles clearly visible on combat screen
    const awningMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: awningColors[side < 0 ? 0 : 1],
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.45, 0.1, 1.65)), awningMat);
    awning.position.set(side * 0.2, 2.45, 0.55);
    awning.rotation.x = 0.28;
    wing.add(awning);
    const stripeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#FEF3C7', roughness: 0.85 }));
    for (let sx = -1.25; sx <= 1.25; sx += 0.84) {
      const st = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.115, 1.66)), stripeMat);
      st.position.set(side * 0.2 + sx, 2.45, 0.55);
      st.rotation.x = 0.28;
      wing.add(st);
    }

    for (const px of [-1.42, 1.42]) {
      const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.32, 7)), carvedTrimMat);
      pole.position.set(side * 0.2 + px, 1.16, 1.28);
      wing.add(pole);
    }

    // Wooden spice display table with colorful Moroccan spice cones (saffron, paprika, turmeric)
    const table = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.62, 0.78)), carvedTrimMat);
    table.position.set(side * 0.2, 0.31, 0.62);
    wing.add(table);
    for (let i = 0; i < 4; i++) {
      const basket = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.26, 0.2, 0.18, 10)),
        stoneMat
      );
      const bx = side * 0.2 + (-0.88 + i * 0.58);
      basket.position.set(bx, 0.71, 0.66);
      const cone = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.22, 0.36, 10)),
        trackMat(new THREE.MeshStandardMaterial({ color: spiceColors[(i + (side > 0 ? 2 : 0)) % spiceColors.length], roughness: 0.94 }))
      );
      cone.position.set(bx, 0.95, 0.66);
      wing.add(basket, cone);
    }

    // Hammered brass amphora pot beside the stall
    const pot = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 12, 10)), brassMat);
    pot.scale.set(0.85, 1.28, 0.85);
    pot.position.set(side * -1.45, 0.42, 0.95);
    const potNeck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.2, 0.28, 10)), brassMat);
    potNeck.position.set(side * -1.45, 0.8, 0.95);
    wing.add(pot, potNeck);

    group.add(wing);
  };
  buildSoukWing(-1);
  buildSoukWing(1);

  // Warm overhead Moroccan fairy string lanterns clearly visible across the combat frame
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.1, 8, 6));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: '#FEF08A' }));
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = THREE.MathUtils.lerp(-8.2, 8.2, t);
    const sag = Math.sin(t * Math.PI) * 0.95;
    const y = 5.45 - sag;
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(x, y, -4.35);
    group.add(bulb);
  }

  // Distant interior courtyard balustrade visible beyond the arches for atmospheric depth
  const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 1.35, 0.8)), carvedTrimMat);
  backWall.position.set(0, 0.65, -14.5);
  group.add(backWall);

  // ==================== 4. KOUTOUBIA / HASSAN II MINARET TOWER ====================
  const minaretGroup = new THREE.Group();
  minaretGroup.position.set(-1.35, -0.2, -23.5);
  minaretGroup.scale.setScalar(0.56);
  const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 17.5, 3.8)), stoneMat);
  shaft.position.y = 8.75;
  minaretGroup.add(shaft);

  const winMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1E1B18',
      emissive: new THREE.Color('#F59E0B'),
      emissiveIntensity: 0.62,
      roughness: 0.4,
    })
  );
  for (const wy of [7.5, 10.6, 13.5]) {
    for (const wx of [-0.72, 0.72]) {
      const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 1.15, 0.14)), winMat);
      win.position.set(wx, wy, 1.92);
      minaretGroup.add(win);
    }
  }
  const turret = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 2.7, 1.9)), stoneMat);
  turret.position.y = 18.8;
  const dome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.98, 16, 12)), brassMat);
  dome.position.y = 20.4;
  const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8)), brassMat);
  spire.position.y = 21.8;
  const orb1 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 10, 8)), brassMat);
  orb1.position.y = 21.5;
  const orb2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), brassMat);
  orb2.position.y = 22.05;
  const orb3 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 10, 8)), brassMat);
  orb3.position.y = 22.45;
  minaretGroup.add(turret, dome, spire, orb1, orb2, orb3);
  group.add(minaretGroup);

  // ==================== 5. HANGING BRASS LANTERNS & FLAMING BRAZIERS ====================
  const lanterns: THREE.Group[] = [];
  const lanternGlassMat = trackMat(new THREE.MeshBasicMaterial({ color: '#FEF08A' }));
  const lanternCoords = [
    [0, 5.45, -5.85],
    [-5.35, 3.85, -5.85],
    [5.35, 3.85, -5.85],
  ];
  lanternCoords.forEach(([lx, ly, lz]) => {
    const lGrp = new THREE.Group();
    lGrp.position.set(lx, ly, lz);
    const chain = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6)), carvedTrimMat);
    chain.position.y = -0.45;
    const body = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.28, 0)), lanternGlassMat);
    body.scale.set(0.85, 1.32, 0.85);
    body.position.y = -1.05;
    const capTop = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.3, 0.26, 6)), brassMat);
    capTop.position.y = -0.74;
    const capBot = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.24, 0.24, 6)), brassMat);
    capBot.rotation.x = Math.PI;
    capBot.position.y = -1.38;
    const halo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.3, 2.3)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.glowSprite,
          color: '#F59E0B',
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    halo.position.y = -1.05;
    lGrp.add(chain, body, capTop, capBot, halo);
    group.add(lGrp);
    lanterns.push(lGrp);
  });

  // Flanking Flaming Brass Braziers
  const flames: THREE.Mesh[] = [];
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: stage.theme === 'chefchaouen' ? '#38BDF8' : '#FB923C',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  for (const bx of [-7.9, 7.9]) {
    const basePlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.05, 0.25, 1.05)), carvedTrimMat);
    basePlinth.position.set(bx, 0.125, -3.7);
    const pedestal = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 0.98, 10)), stoneMat);
    pedestal.position.set(bx, 0.72, -3.7);
    pedestal.castShadow = shadowCast;
    const bowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 0.26, 0.34, 12)), brassMat);
    bowl.position.set(bx, 1.32, -3.7);
    const flame = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.3, 0.88, 10)), flameMat);
    flame.position.set(bx, 1.82, -3.7);
    const brazierHalo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.5, 2.5)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.glowSprite,
          color: stage.theme === 'chefchaouen' ? '#38BDF8' : '#F97316',
          transparent: true,
          opacity: 0.38,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    brazierHalo.position.set(bx, 1.75, -3.55);
    group.add(basePlinth, pedestal, bowl, flame, brazierHalo);
    flames.push(flame);
  }

  // ==================== 6. BROAD SCULPTED ATLAS MOUNTAIN RIDGE ====================
  const ridgeShape = new THREE.Shape();
  ridgeShape.moveTo(-48, -2);
  ridgeShape.lineTo(-48, 5.5);
  ridgeShape.quadraticCurveTo(-36, 12.2, -26, 6.2);
  ridgeShape.quadraticCurveTo(-18, 11.4, -10, 4.8);
  ridgeShape.quadraticCurveTo(-2, 3.2, 6, 4.4);
  ridgeShape.quadraticCurveTo(16, 10.6, 26, 5.4);
  ridgeShape.quadraticCurveTo(36, 11.8, 48, 4.2);
  ridgeShape.lineTo(48, -2);
  ridgeShape.closePath();

  const ridgeColor =
    stage.theme === 'snow_temple'
      ? '#475569'
      : stage.theme === 'merzouga' || stage.theme === 'dakhla' || stage.theme === 'laayoune'
        ? '#9E5B32'
        : '#352630';
  const ridgeGeo = trackGeo(new THREE.ShapeGeometry(ridgeShape));
  const ridgeMesh = new THREE.Mesh(
    ridgeGeo,
    trackMat(
      new THREE.MeshStandardMaterial({
        color: ridgeColor,
        roughness: 0.95,
        metalness: 0.02,
      })
    )
  );
  ridgeMesh.position.set(0, -0.5, -34);
  group.add(ridgeMesh);

  // Subtle distant Moroccan domes along skyline inside the horizon valley
  const domeGeo = trackGeo(new THREE.SphereGeometry(1.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  for (const [dx, dz, sc] of [[-5.2, -22, 1.0], [5.4, -24, 1.2], [2.2, -26, 0.85]]) {
    const dm = new THREE.Mesh(domeGeo, stoneMat);
    dm.position.set(dx, 1.2, dz);
    dm.scale.setScalar(sc);
    group.add(dm);
  }

  // ==================== 7. WELL-PLACED MOROCCAN DATE PALMS ====================
  const palmPositions: Array<[number, number, number]> = [
    [-11.8, 0, -9.8],
    [-14.6, 0, -13.2],
    [-9.8, 0, -13.5],
    [11.6, 0, -9.4],
    [14.4, 0, -12.8],
    [9.9, 0, -13.8],
  ];
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#54392C', roughness: 0.92, metalness: 0.04 })
  );
  const frondMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: stage.theme === 'snow_temple' ? '#334155' : '#265942',
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  );

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.36, 7.2, 8));
  const frondGeo = trackGeo(new THREE.ConeGeometry(0.42, 3.1, 4));
  frondGeo.scale(1, 1, 0.22);

  const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
  const frondsInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length * 7);
  const dummy = new THREE.Object3D();

  let fi = 0;
  palmPositions.forEach(([px, py, pz], idx) => {
    const scale = 0.92 + (idx % 3) * 0.14;
    const tilt = (px < 0 ? 1 : -1) * 0.1;
    dummy.position.set(px, py + 3.5 * scale, pz);
    dummy.rotation.set(0, idx * 0.5, tilt);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunksInst.setMatrixAt(idx, dummy.matrix);

    const topX = px - Math.sin(tilt) * 3.5 * scale;
    const topY = py + 7.0 * scale;
    for (let f = 0; f < 7; f++) {
      const ang = (f / 7) * Math.PI * 2 + idx * 0.35;
      dummy.position.set(
        topX + Math.cos(ang) * 1.15 * scale,
        topY - 0.18,
        pz + Math.sin(ang) * 1.15 * scale
      );
      dummy.rotation.set(Math.sin(ang) * 1.08, -ang, -Math.cos(ang) * 1.08);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      frondsInst.setMatrixAt(fi++, dummy.matrix);
    }
  });
  trunksInst.instanceMatrix.needsUpdate = true;
  frondsInst.instanceMatrix.needsUpdate = true;
  trunksInst.computeBoundingSphere();
  frondsInst.computeBoundingSphere();
  group.add(trunksInst, frondsInst);

  // Theme-specific landmarks
  if (stage.theme === 'waterfall_shrine') {
    const fall = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(4.4, 8.8)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38BDF8',
          emissive: new THREE.Color('#0284C7'),
          emissiveIntensity: 0.48,
          transparent: true,
          opacity: 0.76,
          roughness: 0.12,
          metalness: 0.22,
        })
      )
    );
    fall.position.set(0, 4.1, -12.5);
    const mistRing = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(7.2, 4.0)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.glowSprite,
          color: '#BAE6FD',
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    mistRing.rotation.x = -Math.PI / 2;
    mistRing.position.set(0, 0.08, -12.2);
    group.add(fall, mistRing);
  } else if (stage.theme === 'merzouga' || stage.theme === 'dakhla' || stage.theme === 'laayoune') {
    const duneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#C27A43', roughness: 0.92, metalness: 0.02 })
    );
    const duneGeo = trackGeo(new THREE.SphereGeometry(10.5, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48));
    for (const [dx, dz, sx, sy, sz] of [
      [-10.5, -19, 1.35, 0.34, 0.85],
      [9.5, -22, 1.5, 0.42, 0.9],
      [0.5, -27, 1.85, 0.48, 0.95],
    ]) {
      const dune = new THREE.Mesh(duneGeo, duneMat);
      dune.position.set(dx, -0.5, dz);
      dune.scale.set(sx, sy, sz);
      group.add(dune);
    }
  } else if (stage.theme === 'chefchaouen') {
    const potMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#B45309', roughness: 0.82, metalness: 0.06 })
    );
    const leafMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#15803D', roughness: 0.72, metalness: 0.05 })
    );
    const potGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.26, 0.62, 10));
    const bushGeo = trackGeo(new THREE.DodecahedronGeometry(0.45, 0));
    for (const px of [-3.9, 3.9, -6.9, 6.9]) {
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.set(px, 0.31, -4.1);
      pot.castShadow = shadowCast;
      const bush = new THREE.Mesh(bushGeo, leafMat);
      bush.position.set(px, 0.86, -4.1);
      bush.scale.set(1.0, 1.25, 1.0);
      group.add(pot, bush);
    }
  } else if (stage.theme === 'snow_temple') {
    const snowMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#F1F5F9', roughness: 0.68, metalness: 0.08 })
    );
    const capGeo = trackGeo(new THREE.ConeGeometry(4.2, 4.6, 7));
    for (const [sx, sy, sz, sc] of [
      [-14, 7.2, -33.2, 1.1],
      [13, 6.8, -33.2, 1.0],
      [2, 5.4, -33.4, 0.72],
    ]) {
      const cap = new THREE.Mesh(capGeo, snowMat);
      cap.position.set(sx, sy, sz);
      cap.scale.set(sc * 1.45, sc * 0.7, 0.45);
      group.add(cap);
    }
  } else if (stage.theme === 'casablanca_mosque' || stage.theme === 'rabat' || stage.theme === 'tangier') {
    const sea = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(80, 26)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#0369A1',
          emissive: new THREE.Color('#0C4A6E'),
          emissiveIntensity: 0.28,
          roughness: 0.14,
          metalness: 0.62,
        })
      )
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -0.08, -26);
    group.add(sea);
  }

  // ==================== 7B. SOFT VOLUMETRIC SUN GOD-RAYS ====================
  const rayMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.godRayTexture,
      color: stage.ambientColor || '#FDE68A',
      transparent: true,
      opacity: isSoftwareGl ? 0.12 : 0.16,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const rayGeo = trackGeo(new THREE.PlaneGeometry(3.8, 12.5));
  for (const [rx, rz, rotZ] of [
    [-1.4, -4.4, -0.32],
    [0.8, -4.6, -0.26],
    [2.8, -4.3, -0.38],
  ]) {
    const ray = new THREE.Mesh(rayGeo, rayMat);
    ray.position.set(rx, 4.6, rz);
    ray.rotation.z = rotZ;
    group.add(ray);
  }

  // ==================== 8. ATMOSPHERIC 3D WEATHER PARTICLES ====================
  const pCount = isSoftwareGl ? 60 : 120;
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 26;
    pPos[i * 3 + 1] = Math.random() * 9.5;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 14 - 2;
  }
  const pGeo = trackGeo(new THREE.BufferGeometry());
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const weatherColor =
    stage.weather === 'snow'
      ? '#F8FAFC'
      : stage.weather === 'sparks'
        ? '#FB923C'
        : stage.weather === 'mist'
          ? '#BAE6FD'
          : stage.weather === 'ectoplasm'
            ? '#2DD4BF'
            : '#FDE68A';
  const weatherPts = new THREE.Points(
    pGeo,
    trackMat(
      new THREE.PointsMaterial({
        color: weatherColor,
        map: textures.glowSprite,
        size: stage.weather === 'snow' ? 0.24 : 0.17,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
  group.add(weatherPts);

  const update = (elapsed: number, dt: number) => {
    for (let i = 0; i < lanterns.length; i++) {
      lanterns[i].rotation.z = Math.sin(elapsed * 1.4 + i * 1.7) * 0.06;
    }
    for (let i = 0; i < flames.length; i++) {
      const f = 0.88 + Math.sin(elapsed * 14 + i * 2.1) * 0.14;
      flames[i].scale.set(f, 1.0 + Math.cos(elapsed * 18 + i) * 0.22, f);
    }
    const attr = pGeo.getAttribute('position') as THREE.BufferAttribute;
    const isRise = stage.weather === 'sparks' || stage.weather === 'ectoplasm';
    for (let i = 0; i < pCount; i++) {
      let x = attr.getX(i);
      let y = attr.getY(i);
      if (isRise) {
        y += dt * (0.9 + (i % 4) * 0.25);
        x += Math.sin(elapsed * 1.8 + i) * dt * 0.35;
        if (y > 9.5) y = 0.2;
      } else {
        y -= dt * (stage.weather === 'snow' ? 1.1 : 0.35);
        x += dt * (stage.weather === 'sandstorm' ? 3.2 : 0.22);
        if (y < 0.1) y = 9.5;
        if (x > 13) x = -13;
      }
      attr.setXY(i, x, y);
    }
    attr.needsUpdate = true;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}
