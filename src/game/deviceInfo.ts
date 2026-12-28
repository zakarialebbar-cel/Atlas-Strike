export type DeviceType = 'phone' | 'tablet' | 'pc';

export interface ParsedDeviceInfo {
  deviceLabel: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  screenSize: string;
}

export interface DeviceHints {
  model?: string;
  platform?: string;
  platformVersion?: string;
  dpr?: number;
  gpuRenderer?: string;
  ramGb?: number;
  cores?: number;
}

export function sanitizeText(raw: string | null | undefined, maxLen: number, fallback = 'Unknown'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

const KNOWN_MODEL_PREFIXES: Array<[string, string]> = [
  // Samsung Galaxy S / Z / Note
  ['SM-S928', 'Samsung Galaxy S24 Ultra'],
  ['SM-S926', 'Samsung Galaxy S24+'],
  ['SM-S921', 'Samsung Galaxy S24'],
  ['SM-S918', 'Samsung Galaxy S23 Ultra'],
  ['SM-S916', 'Samsung Galaxy S23+'],
  ['SM-S911', 'Samsung Galaxy S23'],
  ['SM-S908', 'Samsung Galaxy S22 Ultra'],
  ['SM-S906', 'Samsung Galaxy S22+'],
  ['SM-S901', 'Samsung Galaxy S22'],
  ['SM-S711', 'Samsung Galaxy S23 FE'],
  ['SM-S721', 'Samsung Galaxy S24 FE'],
  ['SM-G998', 'Samsung Galaxy S21 Ultra'],
  ['SM-G996', 'Samsung Galaxy S21+'],
  ['SM-G991', 'Samsung Galaxy S21'],
  ['SM-G990', 'Samsung Galaxy S21 FE'],
  ['SM-G988', 'Samsung Galaxy S20 Ultra'],
  ['SM-G981', 'Samsung Galaxy S20'],
  ['SM-G781', 'Samsung Galaxy S20 FE'],
  ['SM-G780', 'Samsung Galaxy S20 FE'],
  ['SM-F956', 'Samsung Galaxy Z Fold6'],
  ['SM-F946', 'Samsung Galaxy Z Fold5'],
  ['SM-F936', 'Samsung Galaxy Z Fold4'],
  ['SM-F741', 'Samsung Galaxy Z Flip6'],
  ['SM-F731', 'Samsung Galaxy Z Flip5'],
  ['SM-N986', 'Samsung Galaxy Note 20 Ultra'],
  ['SM-N980', 'Samsung Galaxy Note 20'],
  // Samsung Galaxy A / M / Tab
  ['SM-A556', 'Samsung Galaxy A55'],
  ['SM-A546', 'Samsung Galaxy A54'],
  ['SM-A536', 'Samsung Galaxy A53'],
  ['SM-A528', 'Samsung Galaxy A52s'],
  ['SM-A525', 'Samsung Galaxy A52'],
  ['SM-A515', 'Samsung Galaxy A51'],
  ['SM-A356', 'Samsung Galaxy A35'],
  ['SM-A346', 'Samsung Galaxy A34'],
  ['SM-A336', 'Samsung Galaxy A33'],
  ['SM-A325', 'Samsung Galaxy A32'],
  ['SM-A256', 'Samsung Galaxy A25'],
  ['SM-A245', 'Samsung Galaxy A24'],
  ['SM-A235', 'Samsung Galaxy A23'],
  ['SM-A156', 'Samsung Galaxy A15 5G'],
  ['SM-A155', 'Samsung Galaxy A15'],
  ['SM-A146', 'Samsung Galaxy A14 5G'],
  ['SM-A145', 'Samsung Galaxy A14'],
  ['SM-A135', 'Samsung Galaxy A13'],
  ['SM-A125', 'Samsung Galaxy A12'],
  ['SM-A057', 'Samsung Galaxy A05s'],
  ['SM-A055', 'Samsung Galaxy A05'],
  ['SM-A047', 'Samsung Galaxy A04s'],
  ['SM-A045', 'Samsung Galaxy A04'],
  ['SM-A037', 'Samsung Galaxy A03s'],
  ['SM-A035', 'Samsung Galaxy A03'],
  ['SM-S938', 'Samsung Galaxy S25 Ultra'],
  ['SM-S936', 'Samsung Galaxy S25+'],
  ['SM-S931', 'Samsung Galaxy S25'],
  ['SM-A566', 'Samsung Galaxy A56'],
  ['SM-A366', 'Samsung Galaxy A36'],
  ['SM-A266', 'Samsung Galaxy A26'],
  ['SM-A166', 'Samsung Galaxy A16 5G'],
  ['SM-A165', 'Samsung Galaxy A16'],
  ['SM-A065', 'Samsung Galaxy A06'],
  // Xiaomi / Redmi / POCO
  ['24117RN', 'Xiaomi Redmi Note 14'],
  ['24115RA', 'Xiaomi Redmi Note 14 Pro'],
  ['24090RA', 'Xiaomi Redmi Note 14 Pro+'],
  ['24094RA', 'Xiaomi Redmi Note 14 5G'],
  ['2409BRN', 'Xiaomi Redmi 14C'],
  ['24116RAC', 'Xiaomi Redmi Note 14'],
  ['2412DPC', 'POCO X7 Pro'],
  ['2411DRK', 'POCO X7'],
  ['23127PN', 'Xiaomi 14'],
  ['2211133', 'Xiaomi 13'],
  ['22081212', 'Xiaomi 12T'],
  ['21081111', 'Xiaomi 11T'],
  ['2312DRA', 'Redmi Note 13'],
  ['23090RA', 'Redmi Note 13 Pro'],
  ['23124RA', 'Redmi Note 13'],
  ['23021RAA', 'Redmi Note 12'],
  ['23028RA', 'Redmi Note 12'],
  ['22101316', 'Redmi Note 12 Pro'],
  ['2201117', 'Redmi Note 11'],
  ['2201116', 'POCO X4 Pro'],
  ['23117RA', 'Redmi 13C'],
  ['23106RN', 'Redmi 13C'],
  ['23053RN', 'Redmi 12'],
  ['22120RN', 'Redmi 12C'],
  ['220333Q', 'Redmi 10C'],
  ['21061119', 'Redmi 10'],
  ['M2101K6', 'Redmi Note 10 Pro'],
  ['M2101K7', 'Redmi Note 10'],
  ['M2003J15', 'Redmi Note 9'],
  ['24069PC', 'POCO F6'],
  ['23049PC', 'POCO F5'],
  ['2311DRK', 'POCO X6 Pro'],
  ['23122PC', 'POCO X6'],
  ['22101320', 'POCO X5 Pro'],
  ['22041216', 'POCO X4 GT'],
  ['M2102J20', 'POCO X3 Pro'],
  ['M2007J20', 'POCO X3'],
  ['2310FPCA', 'POCO C65'],
];

export function resolveAndroidModelName(rawModel: string): string {
  const trimmed = rawModel.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();

  // Already a friendly marketing name (e.g. "Redmi Note 12", "Pixel 8", "Galaxy S23")
  if (/(GALAXY|REDMI|POCO|XIAOMI|IPHONE|IPAD|PIXEL|OPPO|REALME|ONEPLUS|INFINIX|TECNO|HUAWEI|HONOR|MOTOROLA|NOKIA)/i.test(trimmed)) {
    return trimmed;
  }

  for (const [prefix, friendly] of KNOWN_MODEL_PREFIXES) {
    if (upper.startsWith(prefix.toUpperCase())) {
      return friendly;
    }
  }

  // Brand-family fallbacks for unknown exact model numbers
  if (/^SM-[TX]/i.test(upper)) return `Samsung Galaxy Tab (${trimmed})`;
  if (/^SM-M/i.test(upper)) return `Samsung Galaxy M (${trimmed})`;
  if (/^SM-A/i.test(upper)) return `Samsung Galaxy A (${trimmed})`;
  if (/^SM-S/i.test(upper)) return `Samsung Galaxy S (${trimmed})`;
  if (/^SM-/i.test(upper)) return `Samsung Galaxy (${trimmed})`;
  if (/^CPH\d/i.test(upper)) return `OPPO (${trimmed})`;
  if (/^RMX\d/i.test(upper)) return `Realme (${trimmed})`;
  if (/^(LE2|IN2|KB2|NE2|PGZ)/i.test(upper)) return `OnePlus (${trimmed})`;
  if (/^X6[5-9]\d/i.test(upper)) return `Infinix (${trimmed})`;
  if (/^(CK|KI|LH|LG|KG|BF)\d/i.test(upper)) return `Tecno (${trimmed})`;
  if (/^(STK|MAR|VOG|ELE|JNY|NOH|ALT|LNA|BKL|CLT|LYA)/i.test(upper)) return `Huawei (${trimmed})`;
  if (/^(ALI|REA|WDY|ELN|RMO|CRT|ANY)/i.test(upper)) return `Honor (${trimmed})`;
  if (/^MOTO /i.test(upper)) return `Motorola ${trimmed.slice(5)}`;
  return trimmed;
}

export function formatStoredDeviceLabel(rawLabel: string): string {
  const firstSegment = String(rawLabel ?? '').split('·')[0]?.trim() || '';
  if (!firstSegment) return rawLabel;
  const resolved = resolveAndroidModelName(firstSegment);
  if (resolved !== firstSegment) return resolved;
  return firstSegment;
}

function guessAppleModel(
  kind: 'iphone' | 'ipad',
  screenW: number,
  screenH: number,
  dpr?: number
): string {
  const shortSide = Math.min(screenW, screenH);
  const longSide = Math.max(screenW, screenH);
  const ratio = Math.round(dpr || 0);

  if (kind === 'ipad') {
    if (shortSide === 1032 && longSide === 1376) return 'iPad Pro 13"';
    if (shortSide === 1024 && longSide === 1366) return 'iPad Pro 12.9"';
    if (shortSide === 834 && longSide === 1210) return 'iPad Pro 11"';
    if (shortSide === 834 && longSide === 1194) return 'iPad Pro 11"';
    if (shortSide === 820 && longSide === 1180) return 'iPad Air / iPad 10';
    if (shortSide === 810 && longSide === 1080) return 'iPad 7/8/9';
    if (shortSide === 744 && longSide === 1133) return 'iPad mini 6';
    return 'iPad';
  }

  // iPhone screen-dimension mapping
  if (shortSide === 440 && longSide === 956) return 'iPhone 16 Pro Max';
  if (shortSide === 402 && longSide === 874) return 'iPhone 16 Pro';
  if (shortSide === 430 && longSide === 932) return 'iPhone 14/15/16 Pro Max / Plus';
  if (shortSide === 393 && longSide === 852) return 'iPhone 14 Pro / 15 / 16';
  if (shortSide === 428 && longSide === 926) return 'iPhone 12/13 Pro Max / 14 Plus';
  if (shortSide === 390 && longSide === 844) return 'iPhone 12 / 13 / 14';
  if (shortSide === 414 && longSide === 896) {
    return ratio >= 3 ? 'iPhone XS Max / 11 Pro Max' : 'iPhone XR / 11';
  }
  if (shortSide === 375 && longSide === 812) return 'iPhone X / XS / 11 Pro / mini';
  if (shortSide === 414 && longSide === 736) return 'iPhone 8 Plus / 7 Plus';
  if (shortSide === 375 && longSide === 667) return 'iPhone SE / 8 / 7';
  return 'iPhone';
}

function cleanGpuLabel(rawGpu: string | undefined): string {
  if (!rawGpu) return '';
  let g = rawGpu
    .replace(/^ANGLE\s*\([^,]*,\s*/i, '')
    .replace(/Direct3D.*$/i, '')
    .replace(/\s*OpenGL.*$/i, '')
    .replace(/\s*\(0x[0-9a-fA-F]+\)/g, '')
    .replace(/\(R\)|\(TM\)|®|™/g, '')
    .replace(/vs_\d_\d\s+ps_\d_\d/gi, '')
    .replace(/\s+GPU$/i, '')
    .replace(/,?\s*or similar.*$/i, '')
    .trim();

  // Shorten noisy vendor prefixes nicely
  g = g
    .replace(/^NVIDIA\s+GeForce\s+/i, 'NVIDIA ')
    .replace(/^AMD\s+Radeon\s+/i, 'AMD Radeon ')
    .replace(/^Intel\s+/i, 'Intel ')
    .replace(/^Qualcomm\s+/i, '')
    .replace(/^ARM\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/,\s*$/, '')
    .trim();

  // Drop generic software renderers
  if (!g || /SwiftShader|llvmpipe|Software|Basic Render/i.test(g)) return '';
  return g.slice(0, 34);
}

export function parseDeviceInfo(
  userAgent: string,
  screenW: number,
  screenH: number,
  hints?: DeviceHints
): ParsedDeviceInfo {
  const ua = userAgent || '';
  const w = Math.max(0, Math.round(screenW || 0));
  const h = Math.max(0, Math.round(screenH || 0));
  const screenSize = w > 0 && h > 0 ? `${w}x${h}`.slice(0, 20) : '0x0';

  // Browser detection
  let browser = 'Browser';
  if (/EdgA?\//i.test(ua)) browser = 'Edge';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const gpu = cleanGpuLabel(hints?.gpuRenderer);
  const memPart =
    typeof hints?.ramGb === 'number' && hints.ramGb > 0 ? `${Math.round(hints.ramGb)}GB` : '';
  const corePart =
    typeof hints?.cores === 'number' && hints.cores > 0 ? `${Math.round(hints.cores)}c` : '';

  // OS & hardware detection
  let os = hints?.platform?.trim() || 'Unknown';
  let deviceType: DeviceType = 'pc';
  let hardwareName = '';
  const hintModel = hints?.model?.trim() || '';

  const isIpad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua));
  const isIphone = /iPhone/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIpad;
  const isCrOS = /CrOS/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  if (isIphone) {
    deviceType = 'phone';
    const verMatch = ua.match(/OS (\d+[_\d]*)/i);
    const ver = verMatch ? verMatch[1].replace(/_/g, '.').split('.')[0] : '';
    os = ver ? `iOS ${ver}` : 'iOS';
    hardwareName = hintModel || guessAppleModel('iphone', w, h, hints?.dpr);
  } else if (isIpad) {
    deviceType = 'tablet';
    const verMatch = ua.match(/OS (\d+[_\d]*)/i);
    const ver = verMatch ? verMatch[1].replace(/_/g, '.').split('.')[0] : '';
    os = ver ? `iPadOS ${ver}` : 'iPadOS';
    hardwareName = hintModel || guessAppleModel('ipad', w, h, hints?.dpr);
  } else if (isAndroid) {
    const isMobile = /Mobile/i.test(ua);
    deviceType = isMobile ? 'phone' : 'tablet';
    const verMatch = ua.match(/Android (\d+(?:\.\d+)?)/i);
    const ver = hints?.platformVersion
      ? hints.platformVersion.split('.')[0]
      : verMatch
        ? verMatch[1].split('.')[0]
        : '';
    os = ver ? `Android ${ver}` : 'Android';

    let rawModel = hintModel;
    if (!rawModel) {
      const buildMatch = ua.match(/Android[^;)]*;\s*([^;)]+?)\s+Build\//i);
      if (buildMatch && buildMatch[1]) {
        const candidate = buildMatch[1].trim();
        if (candidate.toLowerCase() !== 'k' && candidate.toLowerCase() !== 'wv') {
          rawModel = candidate;
        }
      }
    }
    if (rawModel) {
      hardwareName = resolveAndroidModelName(rawModel);
    } else if (gpu) {
      // Browser hid model string; surface real mobile GPU chipset hint (Adreno / Mali / etc.)
      hardwareName = `${deviceType === 'phone' ? 'Phone' : 'Tablet'} (${gpu}${memPart ? ` · ${memPart}` : ''})`;
    } else {
      hardwareName = deviceType === 'phone' ? 'Smartphone' : 'Tablet';
    }
  } else if (isMac) {
    deviceType = 'pc';
    os = 'macOS';
    const macSpec = [gpu, memPart].filter(Boolean).join(' · ');
    hardwareName = macSpec ? `Mac (${macSpec})` : 'Mac / MacBook';
  } else if (isWindows) {
    deviceType = 'pc';
    if (hints?.platformVersion) {
      const major = parseInt(hints.platformVersion.split('.')[0], 10);
      os = major >= 13 ? 'Windows 11' : 'Windows 10';
    } else {
      os = 'Windows';
    }
    const pcSpec = [gpu, memPart || corePart].filter(Boolean).join(' · ');
    hardwareName = pcSpec ? `PC · ${pcSpec}` : 'Desktop / Laptop PC';
  } else if (isCrOS) {
    deviceType = 'pc';
    os = 'ChromeOS';
    hardwareName = gpu ? `Chromebook (${gpu})` : 'Chromebook';
  } else if (isLinux) {
    deviceType = 'pc';
    os = 'Linux';
    const linSpec = [gpu, memPart || corePart].filter(Boolean).join(' · ');
    hardwareName = linSpec ? `PC · ${linSpec}` : 'Linux PC';
  } else if (Math.min(w, h) > 0 && Math.min(w, h) <= 600) {
    deviceType = 'phone';
    hardwareName = gpu ? `Phone (${gpu})` : 'Smartphone';
  } else {
    hardwareName = gpu ? `PC · ${gpu}` : 'Computer';
  }

  return {
    deviceLabel: sanitizeText(hardwareName, 80, 'Unknown Device'),
    deviceType,
    os: sanitizeText(os, 32, 'Unknown'),
    browser: sanitizeText(browser, 32, 'Browser'),
    screenSize,
  };
}

function readWebGlRenderer(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return undefined;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const val = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof val === 'string' && val.trim().length > 0) return val;
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return typeof fallback === 'string' ? fallback : undefined;
  } catch {
    return undefined;
  }
}

export async function detectCurrentDevice(): Promise<ParsedDeviceInfo> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceLabel: 'Unknown Device',
      deviceType: 'pc',
      os: 'Unknown',
      browser: 'Browser',
      screenSize: '0x0',
    };
  }

  let hints: DeviceHints = {
    dpr: window.devicePixelRatio || 1,
    gpuRenderer: readWebGlRenderer(),
    cores: navigator.hardwareConcurrency || undefined,
    ramGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory || undefined,
  };

  try {
    const navWithHints = navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues?: (
          keys: string[]
        ) => Promise<{ model?: string; platform?: string; platformVersion?: string }>;
      };
    };
    if (navWithHints.userAgentData?.getHighEntropyValues) {
      const uaHints = await navWithHints.userAgentData.getHighEntropyValues([
        'model',
        'platform',
        'platformVersion',
      ]);
      hints = { ...hints, ...uaHints };
    }
  } catch {
    // keep collected WebGL/memory hints
  }

  return parseDeviceInfo(
    navigator.userAgent || '',
    window.screen?.width || window.innerWidth || 0,
    window.screen?.height || window.innerHeight || 0,
    hints
  );
}

export function generateSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashSecretCode(code: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder().encode(`${saltHex}:${code.trim()}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
