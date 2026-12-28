import * as THREE from 'three';

export interface ProceduralTextureSet {
  zelligeAlbedo: THREE.CanvasTexture;
  zelligeBump: THREE.CanvasTexture;
  zelligeRoughness: THREE.CanvasTexture;
  stoneAlbedo: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  armorHexBump: THREE.CanvasTexture;
  hairBump: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  ringTexture: THREE.CanvasTexture;
  godRayTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function shiftHex(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * factor)}, ${clamp(g * factor)}, ${clamp(b * factor)})`;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Generates authentic Moroccan octagonal Zellige mosaic tile PBR textures
 * (albedo in sRGB, bump & roughness in linear space) without external files.
 */
function buildZelligeTextures(
  floorTop: string,
  floorBottom: string,
  accent: string,
  maxAniso: number
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = shiftHex(floorBottom, 0.52);
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#2A2A2A';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#DCDCDC';
  rCtx.fillRect(0, 0, size, size);

  const cells = 4;
  const step = size / cells;
  const pad = 4;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let gx = 0; gx < cells; gx++) {
    for (let gy = 0; gy < cells; gy++) {
      const cx = gx * step + step * 0.5;
      const cy = gy * step + step * 0.5;
      const r = step * 0.5 - pad;
      const checker = (gx + gy) % 2 === 0;
      const tileTone = checker
        ? shiftHex(floorTop, 0.94 + rand() * 0.14)
        : shiftHex(floorBottom, 1.06 + rand() * 0.16);

      const drawOctagon = (ctx: CanvasRenderingContext2D, rad: number) => {
        const cut = rad * 0.36;
        ctx.beginPath();
        ctx.moveTo(cx - rad + cut, cy - rad);
        ctx.lineTo(cx + rad - cut, cy - rad);
        ctx.lineTo(cx + rad, cy - rad + cut);
        ctx.lineTo(cx + rad, cy + rad - cut);
        ctx.lineTo(cx + rad - cut, cy + rad);
        ctx.lineTo(cx - rad + cut, cy + rad);
        ctx.lineTo(cx - rad, cy + rad - cut);
        ctx.lineTo(cx - rad, cy - rad + cut);
        ctx.closePath();
      };

      drawOctagon(aCtx, r);
      aCtx.fillStyle = tileTone;
      aCtx.fill();

      // Subtle marble vein highlight
      aCtx.strokeStyle = 'rgba(255,255,255,0.09)';
      aCtx.lineWidth = 2;
      aCtx.stroke();

      for (let i = 0; i < 3; i++) {
        aCtx.strokeStyle = rand() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(0,0,0,0.06)';
        aCtx.lineWidth = 1.2;
        aCtx.beginPath();
        const vx = cx + (rand() - 0.5) * r * 0.9;
        const vy = cy + (rand() - 0.5) * r * 0.9;
        aCtx.moveTo(vx, vy);
        aCtx.quadraticCurveTo(
          cx + (rand() - 0.5) * r * 0.6,
          cy + (rand() - 0.5) * r * 0.6,
          cx + (rand() - 0.5) * r * 1.1,
          cy + (rand() - 0.5) * r * 1.1
        );
        aCtx.stroke();
      }

      for (let i = 0; i < 28; i++) {
        const sx = cx + (rand() - 0.5) * r * 1.4;
        const sy = cy + (rand() - 0.5) * r * 1.4;
        aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)';
        aCtx.fillRect(sx, sy, 2 + rand() * 3.5, 2 + rand() * 2.8);
      }

      const drawStar = (ctx: CanvasRenderingContext2D, outer: number, inner: number) => {
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const ang = (i * Math.PI) / 8;
          const rad = i % 2 === 0 ? outer : inner;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      drawStar(aCtx, r * 0.44, r * 0.2);
      aCtx.fillStyle = checker ? shiftHex(accent, 0.78) : shiftHex(floorTop, 0.8);
      aCtx.globalAlpha = checker ? 0.45 : 0.28;
      aCtx.fill();
      aCtx.globalAlpha = 1;

      drawStar(aCtx, r * 0.17, r * 0.085);
      aCtx.fillStyle = shiftHex('#FCECC9', 0.82);
      aCtx.globalAlpha = 0.28;
      aCtx.fill();
      aCtx.globalAlpha = 1;

      drawOctagon(bCtx, r);
      bCtx.fillStyle = '#DBDBDB';
      bCtx.fill();
      drawStar(bCtx, r * 0.44, r * 0.2);
      bCtx.strokeStyle = '#686868';
      bCtx.lineWidth = 2.2;
      bCtx.stroke();

      drawOctagon(rCtx, r);
      const roughVal = Math.round(74 + rand() * 38); // Slight polished marble sheen for Tekken 8 feel
      rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rCtx.fill();
      drawStar(rCtx, r * 0.44, r * 0.2);
      rCtx.fillStyle = checker ? '#3A3A3A' : '#646464';
      rCtx.fill();
    }
  }

  for (let gx = 0; gx <= cells; gx++) {
    for (let gy = 0; gy <= cells; gy++) {
      const ix = gx * step;
      const iy = gy * step;
      const d = step * 0.165;
      const drawDiamond = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(ix, iy - d);
        ctx.lineTo(ix + d, iy);
        ctx.lineTo(ix, iy + d);
        ctx.lineTo(ix - d, iy);
        ctx.closePath();
      };
      drawDiamond(aCtx);
      aCtx.fillStyle = shiftHex(accent, 0.88);
      aCtx.fill();
      drawDiamond(bCtx);
      bCtx.fillStyle = '#F2F2F2';
      bCtx.fill();
      drawDiamond(rCtx);
      rCtx.fillStyle = '#2E2E2E';
      rCtx.fill();
    }
  }

  const albedo = new THREE.CanvasTexture(albedoC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(6, 4);
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bumpC);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(6, 4);
  bump.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughC);
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(6, 4);
  roughness.anisotropy = maxAniso;

  return { albedo, bump, roughness };
}

/**
 * Generates Moroccan carved sandstone / tadelakt plaster masonry texture.
 */
function buildStoneTextures(
  baseHex: string,
  maxAniso: number
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);

  aCtx.fillStyle = shiftHex(baseHex, 0.92);
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#A0A0A0';
  bCtx.fillRect(0, 0, size, size);

  let seed = 4201;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : 32;
    for (let x = -64; x < size + 64; x += 64) {
      const bx = x + offset;
      const by = r * rowH;
      aCtx.fillStyle = shiftHex(baseHex, 0.85 + rand() * 0.24);
      aCtx.fillRect(bx + 2, by + 2, 60, rowH - 4);
      bCtx.fillStyle = `rgb(${155 + Math.round(rand() * 48)},${155 + Math.round(rand() * 48)},${155 + Math.round(rand() * 48)})`;
      bCtx.fillRect(bx + 2, by + 2, 60, rowH - 4);

      aCtx.strokeStyle = 'rgba(20,15,10,0.36)';
      aCtx.lineWidth = 2;
      aCtx.strokeRect(bx + 1, by + 1, 62, rowH - 2);
      bCtx.strokeStyle = '#323232';
      bCtx.lineWidth = 2;
      bCtx.strokeRect(bx + 1, by + 1, 62, rowH - 2);
    }
  }

  for (let i = 0; i < 800; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const sz = 1 + rand() * 2.4;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,244,225,0.06)' : 'rgba(20,14,10,0.075)';
    aCtx.fillRect(gx, gy, sz, sz);
    bCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
    bCtx.fillRect(gx, gy, sz, sz);
  }

  const albedo = new THREE.CanvasTexture(albedoC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bumpC);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 2);
  bump.anisotropy = maxAniso;

  return { albedo, bump };
}

function buildFabricBump(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = alt ? '#ADADAD' : '#555555';
      ctx.fillRect(x, y, 2, 4);
      ctx.fillStyle = alt ? '#666666' : '#A0A0A0';
      ctx.fillRect(x + 2, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Hexagonal carbon-fiber tactical weave bump for armored hero suits & jumpsuits.
 */
function buildArmorHexBump(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#505050';
  ctx.fillRect(0, 0, size, size);
  const r = 10;
  const dx = r * 1.75;
  const dy = r * 1.5;
  ctx.fillStyle = '#CFCFCF';
  ctx.strokeStyle = '#303030';
  ctx.lineWidth = 1.6;
  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
      const cy = row * dy;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        const px = cx + Math.cos(a) * (r - 1.2);
        const py = cy + Math.sin(a) * (r - 1.2);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Anisotropic vertical hair-strand bump map for realistic hair locks & sheen.
 */
function buildHairBump(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);
  let s = 9001;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let x = 0; x < size; x += 2) {
    const shade = 95 + Math.round(rand() * 125);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(x, 0, 1.5, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Pebble-grain leather bump texture for combat boots, belts, and gloves.
 */
function buildLeatherBump(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#7A7A7A';
  ctx.fillRect(0, 0, size, size);
  let s = 31337;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 1.1 + rand() * 2.1;
    const v = rand() > 0.45 ? 168 : 68;
    ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAniso;
  return tex;
}

export type BrocadeMotif =
  | 'wave'
  | 'phoenix'
  | 'flame'
  | 'psychic'
  | 'ink'
  | 'spirit'
  | 'silk'
  | 'plasma'
  | 'armor'
  | 'lotus'
  | 'holo'
  | 'seismic';

/**
 * Generates ornate silk-brocade / jacquard martial-arts fabric albedo + bump textures
 * with subtle woven sheen and fighter-specific embroidered motifs trimmed in gold.
 */
export function buildSilkBrocadeTexture(
  baseHex: string,
  accentHex: string,
  goldHex: string,
  motif: BrocadeMotif
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const [aC, aCtx] = makeCanvas(size, size);
  const [bC, bCtx] = makeCanvas(size, size);

  // Subtle vertical satin silk sheen gradient so light outfits show rich pearl depth
  const grad = aCtx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, shiftHex(baseHex, 1.05));
  grad.addColorStop(0.45, baseHex);
  grad.addColorStop(1.0, shiftHex(baseHex, 0.86));
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#7C7C7C';
  bCtx.fillRect(0, 0, size, size);

  // Fine satin diagonal twill weave micro-texture
  aCtx.fillStyle = 'rgba(255,255,255,0.035)';
  bCtx.fillStyle = '#929292';
  for (let y = 0; y < size; y += 6) {
    for (let x = (y % 12 === 0 ? 0 : 3); x < size; x += 8) {
      aCtx.fillRect(x, y, 3, 2);
      bCtx.fillRect(x, y, 3, 2);
    }
  }

  const drawCloud = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, Math.PI * 0.2, Math.PI * 1.85);
    ctx.arc(cx + r * 0.42, cy - r * 0.1, r * 0.34, Math.PI * 0.8, Math.PI * 2.2);
    ctx.arc(cx - r * 0.38, cy + r * 0.08, r * 0.32, Math.PI * 0.4, Math.PI * 1.65);
    ctx.stroke();
  };

  const accent = hexToRgb(accentHex);
  const gold = hexToRgb(goldHex);
  const accentStroke = `rgba(${accent.r},${accent.g},${accent.b},0.46)`;
  const accentSoft = `rgba(${accent.r},${accent.g},${accent.b},0.18)`;
  const goldStroke = `rgba(${gold.r},${gold.g},${gold.b},0.65)`;

  aCtx.lineCap = 'round';
  aCtx.lineJoin = 'round';
  bCtx.lineCap = 'round';

  if (motif === 'wave' || motif === 'spirit' || motif === 'silk') {
    // Flowing auspicious Asian/Moroccan cloud-scroll & wave embroidery (Chun-Li style!)
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        const cx = col * 92 + (row % 2) * 44;
        const cy = row * 68 + 26;
        aCtx.strokeStyle = accentStroke;
        aCtx.lineWidth = motif === 'silk' ? 2.2 : 3.2;
        drawCloud(aCtx, cx, cy, 28);
        aCtx.strokeStyle = goldStroke;
        aCtx.lineWidth = 1.4;
        drawCloud(aCtx, cx + 2, cy - 2, 22);

        bCtx.strokeStyle = '#C8C8C8';
        bCtx.lineWidth = 3.0;
        drawCloud(bCtx, cx, cy, 28);
      }
    }
    if (motif === 'silk') {
      // Diagonal razor silver silk thread lines
      aCtx.strokeStyle = goldStroke;
      aCtx.lineWidth = 1.2;
      for (let i = -size; i < size * 2; i += 34) {
        aCtx.beginPath();
        aCtx.moveTo(i, 0);
        aCtx.lineTo(i + size * 0.65, size);
        aCtx.stroke();
      }
    }
  } else if (motif === 'phoenix' || motif === 'flame') {
    // Sweeping rising flame/feather filigree curves
    for (let i = 0; i < 10; i++) {
      const bx = (i % 5) * 56 + 18;
      const by = Math.floor(i / 5) * 128 + 110;
      aCtx.fillStyle = accentSoft;
      aCtx.beginPath();
      aCtx.moveTo(bx, by);
      aCtx.quadraticCurveTo(bx - 24, by - 44, bx + 6, by - 92);
      aCtx.quadraticCurveTo(bx + 26, by - 48, bx, by);
      aCtx.fill();

      aCtx.strokeStyle = goldStroke;
      aCtx.lineWidth = 2.1;
      aCtx.stroke();

      bCtx.strokeStyle = '#D4D4D4';
      bCtx.lineWidth = 2.4;
      bCtx.beginPath();
      bCtx.moveTo(bx, by);
      bCtx.quadraticCurveTo(bx - 20, by - 42, bx + 6, by - 88);
      bCtx.stroke();
    }
  } else if (motif === 'lotus') {
    // Delicate Moroccan-Eastern golden lotus medallions
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const cx = col * 92 + (row % 2) * 46;
        const cy = row * 92 + 32;
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          aCtx.save();
          aCtx.translate(cx, cy);
          aCtx.rotate(ang);
          aCtx.fillStyle = accentSoft;
          aCtx.strokeStyle = goldStroke;
          aCtx.lineWidth = 1.6;
          aCtx.beginPath();
          aCtx.ellipse(0, -16, 6, 14, 0, 0, Math.PI * 2);
          aCtx.fill();
          aCtx.stroke();
          aCtx.restore();

          bCtx.save();
          bCtx.translate(cx, cy);
          bCtx.rotate(ang);
          bCtx.strokeStyle = '#C8C8C8';
          bCtx.lineWidth = 2;
          bCtx.beginPath();
          bCtx.ellipse(0, -16, 6, 14, 0, 0, Math.PI * 2);
          bCtx.stroke();
          bCtx.restore();
        }
      }
    }
  } else if (motif === 'psychic' || motif === 'ink') {
    // Concentric swirling calligraphy / telekinetic spiral arcs
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const cx = col * 96 + (row % 2) * 42;
        const cy = row * 92 + 36;
        aCtx.strokeStyle = accentStroke;
        aCtx.lineWidth = motif === 'ink' ? 4.2 : 2.2;
        aCtx.beginPath();
        for (let t = 0; t < 24; t++) {
          const a = t * 0.42;
          const r = 4 + t * 1.15;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (t === 0) aCtx.moveTo(px, py);
          else aCtx.lineTo(px, py);
        }
        aCtx.stroke();
        aCtx.strokeStyle = goldStroke;
        aCtx.lineWidth = 1.2;
        aCtx.beginPath();
        aCtx.arc(cx, cy, 12, 0, Math.PI * 1.4);
        aCtx.stroke();
      }
    }
  } else if (motif === 'plasma' || motif === 'holo') {
    // Sleek geometric circuit-diamond martial weave
    aCtx.strokeStyle = accentStroke;
    aCtx.lineWidth = 1.8;
    bCtx.strokeStyle = '#C0C0C0';
    bCtx.lineWidth = 2.0;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const cx = col * 64 + 32;
        const cy = row * 64 + 32;
        aCtx.beginPath();
        aCtx.moveTo(cx, cy - 22);
        aCtx.lineTo(cx + 22, cy);
        aCtx.lineTo(cx, cy + 22);
        aCtx.lineTo(cx - 22, cy);
        aCtx.closePath();
        aCtx.stroke();
        bCtx.strokeRect(cx - 14, cy - 14, 28, 28);

        aCtx.strokeStyle = goldStroke;
        aCtx.lineWidth = 1.2;
        aCtx.beginPath();
        aCtx.moveTo(cx - 10, cy);
        aCtx.lineTo(cx + 10, cy);
        aCtx.stroke();
        aCtx.strokeStyle = accentStroke;
        aCtx.lineWidth = 1.8;
      }
    }
  } else {
    // 'armor' / 'seismic' — sculpted layered Moroccan-geometric chevron plates with gold bevel seams
    for (let row = 0; row < 6; row++) {
      const y = row * 44 + 14;
      aCtx.strokeStyle = goldStroke;
      aCtx.lineWidth = 2.0;
      bCtx.strokeStyle = '#D8D8D8';
      bCtx.lineWidth = 3.2;
      aCtx.beginPath();
      bCtx.beginPath();
      for (let x = 0; x <= size; x += 64) {
        aCtx.moveTo(x, y);
        aCtx.lineTo(x + 32, y + 18);
        aCtx.lineTo(x + 64, y);
        bCtx.moveTo(x, y);
        bCtx.lineTo(x + 32, y + 18);
        bCtx.lineTo(x + 64, y);
      }
      aCtx.stroke();
      bCtx.stroke();
      aCtx.fillStyle = accentSoft;
      for (let x = 16; x < size; x += 64) {
        aCtx.fillRect(x, y + 14, 32, 8);
      }
    }
  }

  // Subtle decorative horizontal gold hem bands at bottom & top edge
  aCtx.fillStyle = `rgba(${gold.r},${gold.g},${gold.b},0.32)`;
  aCtx.fillRect(0, 0, size, 6);
  aCtx.fillRect(0, size - 6, size, 6);

  const albedo = new THREE.CanvasTexture(aC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(1.5, 1.5);

  const bump = new THREE.CanvasTexture(bC);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(1.5, 1.5);

  return { albedo, bump };
}

/**
 * Generates an embossed metallic gold filigree / geometric diamond bump map
 * for ornate collars, cuffs, belts, and spiked wrist bracers.
 */
export function buildGoldFiligreeBump(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#555555';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#EAEAEA';
  ctx.lineWidth = 4;
  for (let x = -size; x < size * 2; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 64, size);
    ctx.moveTo(x + 64, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  for (let y = 16; y < size; y += 32) {
    for (let x = 16; x < size; x += 32) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

/**
 * Generates a delicate, feathered translucent anime elemental splash texture
 * (organic curving wisps, dynamic water/fire/silk spray droplets, soft alpha falloff)
 * replacing thick blocky 3D tubes behind fighters.
 */
export function buildElementSplashTexture(
  primaryHex: string,
  secondaryHex: string,
  glowHex: string
): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.54;
  ctx.clearRect(0, 0, size, size);

  const pRgb = hexToRgb(primaryHex);
  const sRgb = hexToRgb(secondaryHex);
  const gRgb = hexToRgb(glowHex);

  // Soft outer luminous mist halo
  const mist = ctx.createRadialGradient(cx, cy, 24, cx, cy, 240);
  mist.addColorStop(0.0, `rgba(${sRgb.r},${sRgb.g},${sRgb.b},0.34)`);
  mist.addColorStop(0.45, `rgba(${pRgb.r},${pRgb.g},${pRgb.b},0.22)`);
  mist.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, size, size);

  // Draw graceful sweeping feathered ribbon arcs fanning behind shoulders (Chun-Li splash silhouette!)
  const drawWisp = (
    startX: number,
    startY: number,
    cp1X: number,
    cp1Y: number,
    cp2X: number,
    cp2Y: number,
    endX: number,
    endY: number,
    width: number,
    colorStr: string,
    alpha: number
  ) => {
    ctx.save();
    ctx.strokeStyle = colorStr;
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.bezierCurveTo(cp1X, cp1Y, cp2X, cp2Y, endX, endY);
    ctx.stroke();

    // Crisp bright inner core highlight filament
    ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, alpha * 0.85)})`;
    ctx.lineWidth = Math.max(2, width * 0.24);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.bezierCurveTo(cp1X, cp1Y, cp2X, cp2Y, endX, endY);
    ctx.stroke();
    ctx.restore();
  };

  for (const dir of [-1, 1]) {
    // Primary sweeping dynamic wave curling outward & upward from lower waist
    drawWisp(
      cx + dir * 32, cy + 165,
      cx + dir * 185, cy + 120,
      cx + dir * 218, cy - 35,
      cx + dir * 120, cy - 190,
      26,
      `rgba(${pRgb.r},${pRgb.g},${pRgb.b},1)`,
      0.52
    );
    // Secondary crisp splash curl
    drawWisp(
      cx + dir * 55, cy + 145,
      cx + dir * 225, cy + 65,
      cx + dir * 190, cy - 95,
      cx + dir * 72, cy - 210,
      14,
      `rgba(${sRgb.r},${sRgb.g},${sRgb.b},1)`,
      0.48
    );
    // Fine dynamic energy tendril
    drawWisp(
      cx + dir * 18, cy + 135,
      cx + dir * 145, cy + 50,
      cx + dir * 170, cy - 60,
      cx + dir * 185, cy - 150,
      7,
      `rgba(${gRgb.r},${gRgb.g},${gRgb.b},1)`,
      0.6
    );
  }

  // Organic floating energy droplets / ember sparks spraying along the outer arc
  let s = 4127;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 48; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const t = rand();
    const ang = -1.2 + t * 2.5;
    const rad = 115 + rand() * 115;
    const dx = cx + side * Math.cos(ang) * rad;
    const dy = cy + Math.sin(ang) * rad * 0.9 - 18;
    const r = 2 + rand() * 7;
    const dg = ctx.createRadialGradient(dx, dy, 0, dx, dy, r);
    dg.addColorStop(0, `rgba(255,255,255,${0.65 + rand() * 0.3})`);
    dg.addColorStop(0.5, `rgba(${sRgb.r},${sRgb.g},${sRgb.b},0.48)`);
    dg.addColorStop(1, `rgba(${pRgb.r},${pRgb.g},${pRgb.b},0)`);
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a realistic semi-realistic ANIME facial skin albedo texture (porcelain smooth glow,
 * soft rosy cheek blush, delicate winged eyeliner & upper eyelid crease shading, nose bridge highlight,
 * glossy coral/crimson lip warmth, and natural jawline stubble for bearded male fighters).
 */
export function buildFaceSkinTexture(
  skinHex: string,
  hairHex: string,
  opts: { female: boolean; hasBeard?: boolean; accentHex?: string }
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const { r, g, b } = hexToRgb(skinHex);

  // Rich sculpted porcelain subsurface gradient (dimension on forehead, cheekbones, soft jaw shadow)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, shiftHex(skinHex, 0.88));
  bg.addColorStop(0.28, shiftHex(skinHex, 1.02));
  bg.addColorStop(0.56, shiftHex(skinHex, 0.96));
  bg.addColorStop(0.8, shiftHex(skinHex, 0.8));
  bg.addColorStop(1.0, shiftHex(skinHex, 0.68));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const faceX = w * 0.5;

  // Soft side-cheek & temple sculpting shadows so faces never look flat or doll-like
  for (const dir of [-1, 1]) {
    const sideShade = ctx.createRadialGradient(faceX + dir * 135, h * 0.52, 16, faceX + dir * 135, h * 0.52, 118);
    sideShade.addColorStop(0, `rgba(${Math.max(0, r - 76)},${Math.max(0, g - 68)},${Math.max(0, b - 58)},0.38)`);
    sideShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sideShade;
    ctx.fillRect(0, 0, w, h);

    // Subsurface peach-rose cheek blush
    const cx = faceX + dir * 60;
    const cy = h * 0.55;
    const blush = ctx.createRadialGradient(cx, cy, 8, cx, cy, 56);
    blush.addColorStop(0, opts.female ? 'rgba(222, 78, 96, 0.36)' : 'rgba(188, 86, 68, 0.22)');
    blush.addColorStop(0.55, opts.female ? 'rgba(222, 98, 108, 0.14)' : 'rgba(188, 98, 76, 0.08)');
    blush.addColorStop(1, 'rgba(222, 78, 96, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(cx - 64, cy - 64, 128, 128);

    // Sculpted upper eyelid & anime crease shadow
    const sx = faceX + dir * 46;
    const sy = h * 0.43;
    const socket = ctx.createRadialGradient(sx, sy - 6, 8, sx, sy, 48);
    socket.addColorStop(
      0,
      opts.female
        ? 'rgba(156, 56, 52, 0.32)'
        : `rgba(${Math.max(0, r - 82)}, ${Math.max(0, g - 74)}, ${Math.max(0, b - 64)}, 0.44)`
    );
    socket.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = socket;
    ctx.fillRect(sx - 52, sy - 52, 104, 104);

    // Subtle natural upper lash line
    ctx.strokeStyle = 'rgba(20, 14, 12, 0.56)';
    ctx.lineWidth = opts.female ? 3.8 : 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - dir * 22, sy + 5);
    ctx.quadraticCurveTo(sx, sy - 8, sx + dir * 24, sy + (opts.female ? -3 : 2));
    ctx.stroke();
  }

  // Soft natural nose bridge highlight + subtle tip warmth
  const noseGrad = ctx.createLinearGradient(faceX, h * 0.36, faceX, h * 0.61);
  noseGrad.addColorStop(0, 'rgba(255, 248, 238, 0.16)');
  noseGrad.addColorStop(0.7, 'rgba(255, 246, 236, 0.10)');
  noseGrad.addColorStop(1, 'rgba(186, 98, 86, 0.16)');
  ctx.fillStyle = noseGrad;
  ctx.fillRect(faceX - 8, h * 0.36, 16, h * 0.25);

  const lipGlow = ctx.createRadialGradient(faceX, h * 0.66, 6, faceX, h * 0.66, 32);
  lipGlow.addColorStop(0, opts.female ? 'rgba(186, 86, 86, 0.22)' : 'rgba(156, 88, 76, 0.14)');
  lipGlow.addColorStop(1, 'rgba(186, 86, 86, 0)');
  ctx.fillStyle = lipGlow;
  ctx.fillRect(faceX - 42, h * 0.58, 84, 72);

  if (opts.hasBeard) {
    const stubble = ctx.createRadialGradient(faceX, h * 0.78, 24, faceX, h * 0.78, 124);
    const hr = hexToRgb(hairHex);
    stubble.addColorStop(0, `rgba(${hr.r},${hr.g},${hr.b},0.52)`);
    stubble.addColorStop(0.58, `rgba(${hr.r},${hr.g},${hr.b},0.22)`);
    stubble.addColorStop(1, `rgba(${hr.r},${hr.g},${hr.b},0)`);
    ctx.fillStyle = stubble;
    ctx.fillRect(faceX - 132, h * 0.6, 264, h * 0.4);
  }

  let s = 7771;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 1100; i++) {
    const px = rand() * w;
    const py = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,242,0.03)' : 'rgba(60,30,15,0.035)';
    ctx.fillRect(px, py, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Luminous semi-realistic jewel ANIME iris texture with moody upper shadow lid band,
 * glowing lower crescent, radial fiber starbursts, deep pupil, and crisp dual catchlights.
 */
export function buildIrisTexture(irisHex: string, glowing = false): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#07050A';
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fill();

  const vGrad = ctx.createLinearGradient(0, 12, 0, size - 12);
  vGrad.addColorStop(0.0, shiftHex(irisHex, 0.14));
  vGrad.addColorStop(0.36, shiftHex(irisHex, 0.45));
  vGrad.addColorStop(0.68, irisHex);
  vGrad.addColorStop(0.9, glowing ? '#F3E8FF' : shiftHex(irisHex, 1.55));
  vGrad.addColorStop(1.0, shiftHex(irisHex, 0.85));
  ctx.fillStyle = vGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 51, 0, Math.PI * 2);
  ctx.fill();

  const glowCrescent = ctx.createRadialGradient(cx, cy + 20, 4, cx, cy + 20, 30);
  glowCrescent.addColorStop(0, glowing ? 'rgba(255,255,255,0.78)' : 'rgba(255,244,214,0.52)');
  glowCrescent.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glowCrescent;
  ctx.beginPath();
  ctx.arc(cx, cy + 16, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
    ctx.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
    ctx.stroke();
  }

  // Deep focused pupil
  ctx.fillStyle = '#050307';
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fill();

  // Moody upper eyelid cast shadow across top of iris for intense warrior gaze
  const shadowBand = ctx.createLinearGradient(0, cy - 52, 0, cy + 4);
  shadowBand.addColorStop(0, 'rgba(8,5,12,0.72)');
  shadowBand.addColorStop(1, 'rgba(8,5,12,0)');
  ctx.fillStyle = shadowBand;
  ctx.beginPath();
  ctx.arc(cx, cy, 51, 0, Math.PI * 2);
  ctx.fill();

  // Crisp upper-left key specular catchlight + tiny lower-right secondary glint
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(cx - 16, cy - 16, 9, 7.5, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(cx + 14, cy + 16, 4.4, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildContactShadow(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.8)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(0.8, 'rgba(0, 0, 0, 0.14)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGlowSprite(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.82)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRingTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * size * 0.3, cy + Math.sin(a) * size * 0.3);
    ctx.lineTo(cx + Math.cos(a) * size * 0.46, cy + Math.sin(a) * size * 0.46);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft vertical light-shaft gradient texture for volumetric sunbeams through the Bab gateway.
 */
function buildGodRayTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(255, 240, 200, 0.0)');
  vGrad.addColorStop(0.22, 'rgba(255, 232, 175, 0.42)');
  vGrad.addColorStop(0.72, 'rgba(255, 215, 145, 0.14)');
  vGrad.addColorStop(1.0, 'rgba(255, 200, 120, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  hGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  hGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextureSet(
  floorTop: string,
  floorBottom: string,
  accent: string,
  wallBase: string,
  maxAniso: number
): ProceduralTextureSet {
  const zellige = buildZelligeTextures(floorTop, floorBottom, accent, maxAniso);
  const stone = buildStoneTextures(wallBase, maxAniso);
  const fabricBump = buildFabricBump(maxAniso);
  const armorHexBump = buildArmorHexBump(maxAniso);
  const hairBump = buildHairBump(maxAniso);
  const leatherBump = buildLeatherBump(maxAniso);
  const contactShadow = buildContactShadow();
  const glowSprite = buildGlowSprite();
  const ringTexture = buildRingTexture();
  const godRayTexture = buildGodRayTexture();

  return {
    zelligeAlbedo: zellige.albedo,
    zelligeBump: zellige.bump,
    zelligeRoughness: zellige.roughness,
    stoneAlbedo: stone.albedo,
    stoneBump: stone.bump,
    fabricBump,
    armorHexBump,
    hairBump,
    leatherBump,
    contactShadow,
    glowSprite,
    ringTexture,
    godRayTexture,
    dispose: () => {
      zellige.albedo.dispose();
      zellige.bump.dispose();
      zellige.roughness.dispose();
      stone.albedo.dispose();
      stone.bump.dispose();
      fabricBump.dispose();
      armorHexBump.dispose();
      hairBump.dispose();
      leatherBump.dispose();
      contactShadow.dispose();
      glowSprite.dispose();
      ringTexture.dispose();
      godRayTexture.dispose();
    },
  };
}
