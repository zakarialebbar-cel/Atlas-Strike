import { PointLight2D, StageLightingProfile } from './graphicsProfile';
import { getProceduralNoiseCanvas, StagePBRTextureSet } from './pbrTextures';

const MAX_LIGHTS = 6;
const BLOOM_SCALE = 0.25; // 320x180 quarter-res separable HDR bloom (blazing fast on mobile & software GL)

const QUAD_VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Pass 1: HDR Emissive Bright-Pass Extraction (preserves saturated elemental glow & suns!)
const BRIGHT_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uScene;
uniform float uThreshold;

void main() {
  vec3 col = texture2D(uScene, vUv).rgb;
  // Convert sRGB-approx to linear HDR energy before thresholding
  vec3 lin = pow(max(col, vec3(0.0)), vec3(2.2));
  float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float maxC = max(lin.r, max(lin.g, lin.b));
  float minC = min(lin.r, min(lin.g, lin.b));
  float sat = maxC - minC;
  // Boost saturated emissive elements (fire, lightning, phoenix, plasma, lasers)
  float energy = max(lum, maxC * 0.8 + sat * 0.28);
  float soft = max(0.0, energy - uThreshold);
  float contrib = clamp(soft / 0.28, 0.0, 1.0);
  contrib = contrib * contrib;
  gl_FragColor = vec4(lin * contrib * (0.52 + energy * 0.35), 1.0);
}
`;

// Pass 2 & 3: Separable 9-tap Gaussian Blur (horizontal & vertical ping-pong)
const BLUR_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;
  sum += texture2D(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  sum += texture2D(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Pass 4: Master PBR Composite Shader
// Combines: Procedural Noise + Normal Mapping + Roughness Map + Ambient Occlusion
//         + Water Caustics + Volumetric Fog + Emissive Bloom + ACES Filmic Tone Mapping
const COMPOSITE_FRAG = `
precision mediump float;
varying vec2 vUv;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uNormal;
uniform sampler2D uRoughness;
uniform sampler2D uAO;
uniform sampler2D uNoise;

uniform float uTime;
uniform vec2 uSunPos; // top-down normalized [0..1]
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uWaterLevel; // top-down normalized [0..1]
uniform float uWaterStrength;
uniform float uAoStrength;
uniform float uNormalStrength;
uniform float uCausticsStrength;
uniform vec3 uCausticsColor;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uSaturation;
uniform float uIsDaylight;
uniform float uParallax;

uniform vec2 uLightPos[6]; // top-down normalized [0..1]
uniform vec3 uLightColor[6];
uniform vec2 uLightParams[6]; // x = radius, y = intensity

// Procedural fBM helper using the pre-baked seamless noise map
float sampleFbm(vec2 uv) {
  float n1 = texture2D(uNoise, fract(uv)).r;
  float n2 = texture2D(uNoise, fract(uv * 2.13 + vec2(0.17, 0.31))).g;
  return n1 * 0.65 + n2 * 0.35;
}

// Animated dual-layer water caustics interference network
float computeWaterCaustics(vec2 uv, float t) {
  vec2 p = vec2(uv.x * 5.4, (uv.y - uWaterLevel) * 10.5);
  vec2 driftA = p * 0.42 + vec2(t * 0.055, -t * 0.025);
  vec2 driftB = p * 0.56 + vec2(-t * 0.042, t * 0.031);
  float cA = texture2D(uNoise, fract(driftA)).b;
  float cB = texture2D(uNoise, fract(driftB + vec2(cA * 0.14))).b;
  float net = pow(clamp(cA * 0.58 + cB * 0.62, 0.0, 1.0), 3.1);
  float sparkle = smoothstep(0.62, 0.96, cA * cB * 1.45);
  return net * 1.15 + sparkle * 0.65;
}

// Narkowicz ACES Filmic Tone Mapping
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  float topY = 1.0 - uv.y;

  // Base 2D rendered frame (already includes planar reflections, soft directional shadows, SSS & Fresnel rim on fighters)
  vec3 baseSrgb = texture2D(uScene, uv).rgb;
  vec3 col = pow(max(baseSrgb, vec3(0.0)), vec3(2.2));

  // Sample baked PBR surface maps (slight parallax shift to lock against stage artwork motion)
  vec2 pbrUv = clamp(vec2(uv.x + uParallax * 0.035, uv.y), 0.002, 0.998);
  vec3 normalSample = texture2D(uNormal, pbrUv).xyz * 2.0 - 1.0;
  float roughness = clamp(texture2D(uRoughness, pbrUv).r, 0.06, 0.98);
  float ao = clamp(texture2D(uAO, pbrUv).r, 0.35, 1.0);

  // Subtle animated procedural ripple normal perturbation on water floor planes
  float floorMask = smoothstep(uWaterLevel - 0.04, uWaterLevel + 0.08, topY);
  if (floorMask > 0.01 && uWaterStrength > 0.05) {
    vec2 ripUv = vec2(uv.x * 3.8 + uTime * 0.04, topY * 6.5 - uTime * 0.03);
    float rN = sampleFbm(ripUv) * 2.0 - 1.0;
    normalSample.x += rN * 0.14 * uWaterStrength * floorMask;
    normalSample.y += (sampleFbm(ripUv + vec2(0.3, 0.15)) * 2.0 - 1.0) * 0.09 * uWaterStrength * floorMask;
  }
  vec3 N = normalize(mix(vec3(0.0, 0.0, 1.0), normalSample, uNormalStrength));

  // Ambient Occlusion (gentle crevice & lower horizon grounding — avoids muting fighter faces!)
  float aoFactor = mix(1.0, ao, uAoStrength * (0.45 + floorMask * 0.55));
  col *= aoFactor;

  // Directional Normal Mapping + Roughness-driven Specular Sheen (GGX-inspired lobe)
  vec2 sunUvTop = vec2(uSunPos.x - uParallax * 0.03, uSunPos.y);
  vec3 L = normalize(vec3(sunUvTop.x - uv.x, -(sunUvTop.y - topY), 0.55));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float ndotl = clamp(dot(N, L), 0.0, 1.0);
  float specPow = mix(64.0, 5.0, roughness * roughness);
  float specStrength = mix(0.24, 0.02, roughness);
  float ndoth = clamp(dot(N, H), 0.0, 1.0);
  float spec = pow(ndoth, specPow) * specStrength;

  // Softly modulate terrain/floor relief using normal mapping & roughness
  float reliefMask = mix(0.28, 0.85, floorMask);
  float keyBoost = 1.0 + (ndotl - 0.55) * 0.16 * uNormalStrength * reliefMask;
  col *= clamp(keyBoost, 0.86, 1.16);
  col += uKeyColor * spec * (0.28 + floorMask * 0.72);

  // Dynamic Point Lights (P1, P2 auras & up to 4 active projectiles relighting normal-mapped floor & walls)
  vec3 dynLight = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec2 lp = uLightPos[i];
    float rad = uLightParams[i].x;
    float inten = uLightParams[i].y;
    if (inten > 0.005) {
      vec2 delta = vec2((lp.x - uv.x) * 1.777, -(lp.y - topY));
      float dist = length(delta);
      float att = clamp(1.0 - dist / max(0.05, rad), 0.0, 1.0);
      att = att * att;
      vec3 pL = normalize(vec3(delta, 0.28));
      vec3 pH = normalize(pL + V);
      float pDiff = clamp(dot(N, pL), 0.15, 1.0);
      float pSpec = pow(clamp(dot(N, pH), 0.0, 1.0), specPow * 0.7) * specStrength * 1.1;
      dynLight += uLightColor[i] * att * inten * (pDiff * 0.24 * floorMask + pSpec * (0.35 + floorMask * 0.95));
    }
  }
  col += dynLight;

  // Animated Water Caustics projected across wet/water floor planes
  if (uCausticsStrength > 0.02 && floorMask > 0.02) {
    float wetness = clamp((1.0 - roughness) * 1.45, 0.0, 1.0);
    float depthFade = smoothstep(uWaterLevel - 0.02, uWaterLevel + 0.1, topY) *
                      (1.0 - smoothstep(0.92, 1.0, topY) * 0.35);
    float caustic = computeWaterCaustics(vec2(uv.x, topY), uTime);
    col += uCausticsColor * caustic * uCausticsStrength * (0.32 + wetness * 0.68) * depthFade * 0.26;
  }

  // Procedural Volumetric Fog & Soft Hazy Sun-Anchored Atmospheric Scattering
  float mistBand = exp(-pow((topY - (uWaterLevel - 0.05)) / 0.17, 2.0));
  float fbmMistA = sampleFbm(vec2(uv.x * 1.6 + uTime * 0.018 - uParallax * 0.08, topY * 1.8));
  float fbmMistB = sampleFbm(vec2(uv.x * 2.4 - uTime * 0.013 - uParallax * 0.12, topY * 2.2 + 0.4));
  float fogNoise = fbmMistA * 0.6 + fbmMistB * 0.4;
  float fogAmt = mistBand * fogNoise * uFogDensity * (uIsDaylight > 0.5 ? 0.16 : 0.22);

  // Soft wide hazy volumetric god-rays (zero hard geometric pinwheel point!)
  vec2 toSun = vec2(uv.x - sunUvTop.x, topY - sunUvTop.y);
  float rayDist = length(toSun);
  float rayAngle = atan(toSun.y, toSun.x);
  float rayBands = pow(clamp(0.5 + 0.5 * sin(rayAngle * 5.0 + uTime * 0.22 + fbmMistA * 2.4), 0.0, 1.0), 2.2);
  float centerSoft = smoothstep(0.02, 0.16, rayDist);
  float rayMask = centerSoft * exp(-rayDist * 1.95) * smoothstep(0.84, 0.04, topY) * (uIsDaylight > 0.5 ? 0.09 : 0.12);
  col += uFogColor * fogAmt;
  col += uKeyColor * rayBands * rayMask * (0.6 + uFogDensity * 0.55);

  // Multi-pass HDR Emissive Bloom composite
  vec3 bloom = texture2D(uBloom, uv).rgb;
  col += bloom * uBloomStrength;

  // Exposure + ACES Filmic Tone Mapping
  col *= uExposure;
  col = acesFilm(col);

  // Subtle rich saturation balance after ACES roll-off
  float lumaOut = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lumaOut), col, uSaturation);

  // Linear -> sRGB display encoding with gentle shadow grounding
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createTexture(
  gl: WebGLRenderingContext,
  w: number,
  h: number,
  wrap: number
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return tex;
}

interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export class WebGLPostProcessor {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private brightProg: WebGLProgram | null = null;
  private blurProg: WebGLProgram | null = null;
  private compProg: WebGLProgram | null = null;

  private sceneTex: WebGLTexture | null = null;
  private normalTex: WebGLTexture | null = null;
  private roughnessTex: WebGLTexture | null = null;
  private aoTex: WebGLTexture | null = null;
  private noiseTex: WebGLTexture | null = null;

  private bloomA: RenderTarget | null = null;
  private bloomB: RenderTarget | null = null;

  private uploadedPbrVersion = -1;
  private noiseUploaded = false;
  private contextLost = false;
  private width: number;
  private height: number;
  private readonly bloomW: number;
  private readonly bloomH: number;

  // Cached uniform locations
  private uBright: Record<string, WebGLUniformLocation | null> = {};
  private uBlur: Record<string, WebGLUniformLocation | null> = {};
  private uComp: Record<string, WebGLUniformLocation | null> = {};

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    this.bloomW = Math.max(160, Math.round(width * BLOOM_SCALE));
    this.bloomH = Math.max(90, Math.round(height * BLOOM_SCALE));
    this.init();
  }

  public isReady(): boolean {
    return Boolean(this.gl && !this.contextLost && this.brightProg && this.blurProg && this.compProg);
  }

  private init(): void {
    const gl =
      (this.canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      }) as WebGLRenderingContext | null) ??
      (this.canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return;
    this.gl = gl;

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.brightProg = linkProgram(gl, QUAD_VERT, BRIGHT_FRAG);
    this.blurProg = linkProgram(gl, QUAD_VERT, BLUR_FRAG);
    this.compProg = linkProgram(gl, QUAD_VERT, COMPOSITE_FRAG);
    if (!this.brightProg || !this.blurProg || !this.compProg) {
      this.gl = null;
      return;
    }

    // Fullscreen quad vertices
    const buf = gl.createBuffer();
    if (!buf) {
      this.gl = null;
      return;
    }
    this.quadBuf = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    // Textures
    this.sceneTex = createTexture(gl, this.width, this.height, gl.CLAMP_TO_EDGE);
    this.normalTex = createTexture(gl, 384, 216, gl.CLAMP_TO_EDGE);
    this.roughnessTex = createTexture(gl, 384, 216, gl.CLAMP_TO_EDGE);
    this.aoTex = createTexture(gl, 384, 216, gl.CLAMP_TO_EDGE);
    this.noiseTex = createTexture(gl, 256, 256, gl.REPEAT);

    // Quarter-res bloom ping-pong FBOs
    this.bloomA = this.createTarget(gl, this.bloomW, this.bloomH);
    this.bloomB = this.createTarget(gl, this.bloomW, this.bloomH);

    // Cache uniform locations
    this.uBright = {
      uScene: gl.getUniformLocation(this.brightProg, 'uScene'),
      uThreshold: gl.getUniformLocation(this.brightProg, 'uThreshold'),
    };
    this.uBlur = {
      uTex: gl.getUniformLocation(this.blurProg, 'uTex'),
      uDir: gl.getUniformLocation(this.blurProg, 'uDir'),
    };
    const names = [
      'uScene',
      'uBloom',
      'uNormal',
      'uRoughness',
      'uAO',
      'uNoise',
      'uTime',
      'uSunPos',
      'uKeyColor',
      'uFillColor',
      'uFogColor',
      'uFogDensity',
      'uWaterLevel',
      'uWaterStrength',
      'uAoStrength',
      'uNormalStrength',
      'uCausticsStrength',
      'uCausticsColor',
      'uBloomStrength',
      'uExposure',
      'uSaturation',
      'uIsDaylight',
      'uParallax',
      'uLightPos',
      'uLightColor',
      'uLightParams',
    ];
    for (const n of names) {
      this.uComp[n] = gl.getUniformLocation(this.compProg, n);
    }

    // Upload procedural tileable noise texture once
    this.uploadNoiseTexture();
  }

  private createTarget(gl: WebGLRenderingContext, w: number, h: number): RenderTarget | null {
    const tex = createTexture(gl, w, h, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  private uploadNoiseTexture(): void {
    const gl = this.gl;
    if (!gl || !this.noiseTex || this.noiseUploaded) return;
    const noiseCanvas = getProceduralNoiseCanvas();
    if (!noiseCanvas) return;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, noiseCanvas);
    this.noiseUploaded = true;
  }

  private uploadStagePBR(pbr: StagePBRTextureSet | null): void {
    const gl = this.gl;
    if (!gl || !pbr || pbr.version === this.uploadedPbrVersion) return;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    if (this.normalTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.normalTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pbr.normalCanvas);
    }
    if (this.roughnessTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.roughnessTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pbr.roughnessCanvas);
    }
    if (this.aoTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.aoTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pbr.aoCanvas);
    }
    this.uploadedPbrVersion = pbr.version;
  }

  private bindQuad(prog: WebGLProgram): void {
    const gl = this.gl!;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  public render(
    sceneCanvas: HTMLCanvasElement,
    profile: StageLightingProfile,
    pbr: StagePBRTextureSet | null,
    lights: PointLight2D[],
    timeSec: number,
    parallaxNorm: number
  ): boolean {
    const gl = this.gl;
    if (!gl || !this.isReady() || !this.sceneTex || !this.bloomA || !this.bloomB) return false;

    this.uploadNoiseTexture();
    this.uploadStagePBR(pbr);

    // Upload live 2D arena scene frame
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sceneCanvas);

    // --- PASS 1: Emissive Bright-Pass -> bloomA ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomW, this.bloomH);
    this.bindQuad(this.brightProg!);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(this.uBright.uScene, 0);
    gl.uniform1f(this.uBright.uThreshold, profile.bloomThreshold);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // --- PASS 2: Separable Horizontal Gaussian Blur -> bloomB ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
    gl.viewport(0, 0, this.bloomW, this.bloomH);
    this.bindQuad(this.blurProg!);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(this.uBlur.uTex, 0);
    gl.uniform2f(this.uBlur.uDir, 1.35 / this.bloomW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // --- PASS 3: Separable Vertical Gaussian Blur -> bloomA ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomW, this.bloomH);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
    gl.uniform2f(this.uBlur.uDir, 0, 1.35 / this.bloomH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Second wider subtle bloom spread for soft cinema halos
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform2f(this.uBlur.uDir, 2.4 / this.bloomW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
    gl.uniform2f(this.uBlur.uDir, 0, 2.4 / this.bloomH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // --- PASS 4: Master PBR Composite + ACES Filmic Tone Mapping -> Screen ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    this.bindQuad(this.compProg!);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(this.uComp.uScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(this.uComp.uBloom, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.normalTex);
    gl.uniform1i(this.uComp.uNormal, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.roughnessTex);
    gl.uniform1i(this.uComp.uRoughness, 3);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.aoTex);
    gl.uniform1i(this.uComp.uAO, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.uniform1i(this.uComp.uNoise, 5);

    gl.uniform1f(this.uComp.uTime, timeSec);
    gl.uniform2f(this.uComp.uSunPos, profile.sunX, profile.sunY);
    gl.uniform3f(this.uComp.uKeyColor, profile.keyColor[0], profile.keyColor[1], profile.keyColor[2]);
    gl.uniform3f(this.uComp.uFillColor, profile.fillColor[0], profile.fillColor[1], profile.fillColor[2]);
    gl.uniform3f(this.uComp.uFogColor, profile.fogColor[0], profile.fogColor[1], profile.fogColor[2]);
    gl.uniform1f(this.uComp.uFogDensity, profile.fogDensity);
    gl.uniform1f(this.uComp.uWaterLevel, profile.waterLevel);
    gl.uniform1f(this.uComp.uWaterStrength, profile.waterStrength);
    gl.uniform1f(this.uComp.uAoStrength, profile.aoStrength);
    gl.uniform1f(this.uComp.uNormalStrength, profile.normalStrength);
    gl.uniform1f(this.uComp.uCausticsStrength, profile.causticsStrength);
    gl.uniform3f(
      this.uComp.uCausticsColor,
      profile.causticsColor[0],
      profile.causticsColor[1],
      profile.causticsColor[2]
    );
    gl.uniform1f(this.uComp.uBloomStrength, profile.bloomStrength);
    gl.uniform1f(this.uComp.uExposure, profile.exposure);
    gl.uniform1f(this.uComp.uSaturation, profile.saturation);
    gl.uniform1f(this.uComp.uIsDaylight, profile.isDaylight ? 1.0 : 0.0);
    gl.uniform1f(this.uComp.uParallax, parallaxNorm);

    const posArr = new Float32Array(MAX_LIGHTS * 2);
    const colArr = new Float32Array(MAX_LIGHTS * 3);
    const paramArr = new Float32Array(MAX_LIGHTS * 2);
    const count = Math.min(MAX_LIGHTS, lights.length);
    for (let i = 0; i < count; i++) {
      const l = lights[i];
      posArr[i * 2] = l.x;
      posArr[i * 2 + 1] = l.y;
      colArr[i * 3] = l.color[0];
      colArr[i * 3 + 1] = l.color[1];
      colArr[i * 3 + 2] = l.color[2];
      paramArr[i * 2] = l.radius;
      paramArr[i * 2 + 1] = l.intensity;
    }
    gl.uniform2fv(this.uComp.uLightPos, posArr);
    gl.uniform3fv(this.uComp.uLightColor, colArr);
    gl.uniform2fv(this.uComp.uLightParams, paramArr);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.uploadedPbrVersion = -1;
    this.noiseUploaded = false;
    this.init();
  };

  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const gl = this.gl;
    if (!gl) return;
    if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
    for (const tex of [
      this.sceneTex,
      this.normalTex,
      this.roughnessTex,
      this.aoTex,
      this.noiseTex,
    ]) {
      if (tex) gl.deleteTexture(tex);
    }
    for (const rt of [this.bloomA, this.bloomB]) {
      if (rt) {
        gl.deleteTexture(rt.tex);
        gl.deleteFramebuffer(rt.fbo);
      }
    }
    for (const p of [this.brightProg, this.blurProg, this.compProg]) {
      if (p) gl.deleteProgram(p);
    }
    this.gl = null;
  }
}
