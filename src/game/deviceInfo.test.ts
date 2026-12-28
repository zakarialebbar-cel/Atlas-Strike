import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStoredDeviceLabel,
  generateSaltHex,
  hashSecretCode,
  parseDeviceInfo,
  resolveAndroidModelName,
  timingSafeHexEqual,
} from './deviceInfo';

test('parseDeviceInfo detects friendly phone models, iPhone families, Mac chips, and PC GPU/RAM', () => {
  const androidA53 = parseDeviceInfo(
    'Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36',
    390,
    844
  );
  assert.equal(androidA53.deviceType, 'phone');
  assert.equal(androidA53.browser, 'Chrome');
  assert.equal(androidA53.os, 'Android 13');
  assert.equal(androidA53.deviceLabel, 'Samsung Galaxy A53');
  assert.equal(androidA53.screenSize, '390x844');

  assert.equal(resolveAndroidModelName('SM-A546B'), 'Samsung Galaxy A54');
  assert.equal(resolveAndroidModelName('SM-A566B'), 'Samsung Galaxy A56');
  assert.equal(resolveAndroidModelName('SM-S918B'), 'Samsung Galaxy S23 Ultra');
  assert.equal(resolveAndroidModelName('22101316G'), 'Redmi Note 12 Pro');
  assert.equal(resolveAndroidModelName('24117RN76G'), 'Xiaomi Redmi Note 14');
  assert.equal(resolveAndroidModelName('CPH2557'), 'OPPO (CPH2557)');
  assert.equal(
    formatStoredDeviceLabel('24117RN76G · Android 16 · Chrome'),
    'Xiaomi Redmi Note 14'
  );

  const androidMaskedWithGpu = parseDeviceInfo(
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    412,
    915,
    { platform: 'Android', platformVersion: '14.0.0', gpuRenderer: 'Qualcomm Adreno (TM) 650', ramGb: 8 }
  );
  assert.equal(androidMaskedWithGpu.deviceType, 'phone');
  assert.equal(androidMaskedWithGpu.os, 'Android 14');
  assert.equal(androidMaskedWithGpu.deviceLabel, 'Phone (Adreno 650 · 8GB)');

  const iphone = parseDeviceInfo(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    393,
    852,
    { dpr: 3 }
  );
  assert.equal(iphone.deviceType, 'phone');
  assert.equal(iphone.browser, 'Safari');
  assert.equal(iphone.os, 'iOS 18');
  assert.equal(iphone.deviceLabel, 'iPhone 14 Pro / 15 / 16');

  const mac = parseDeviceInfo(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    1512,
    982,
    { gpuRenderer: 'Apple M2', ramGb: 8 }
  );
  assert.equal(mac.deviceType, 'pc');
  assert.equal(mac.os, 'macOS');
  assert.equal(mac.deviceLabel, 'Mac (Apple M2 · 8GB)');

  const windows = parseDeviceInfo(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0',
    1920,
    1080,
    {
      platform: 'Windows',
      platformVersion: '15.0.0',
      gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)',
      ramGb: 16,
    }
  );
  assert.equal(windows.deviceType, 'pc');
  assert.equal(windows.browser, 'Edge');
  assert.equal(windows.os, 'Windows 11');
  assert.equal(windows.deviceLabel, 'PC · NVIDIA RTX 3060 · 16GB');
  assert.equal(windows.screenSize, '1920x1080');
});

test('secret code salted SHA-256 hashing matches valid code and rejects wrong code', async () => {
  const salt = generateSaltHex(16);
  assert.equal(salt.length, 32);
  const hash = await hashSecretCode('202699', salt);
  assert.equal(hash.length, 64);

  const goodCheck = await hashSecretCode('202699', salt);
  const badCheck = await hashSecretCode('111111', salt);

  assert.equal(timingSafeHexEqual(hash, goodCheck), true);
  assert.equal(timingSafeHexEqual(hash, badCheck), false);
  assert.equal(timingSafeHexEqual(hash, 'short'), false);
});
