import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DeviceType,
  detectCurrentDevice,
  generateSaltHex,
  hashSecretCode,
  sanitizeText,
  timingSafeHexEqual,
} from './deviceInfo';
import type { GameMode, Language } from './types';

export const GAME_OWNER_EMAIL = 'zakarialebbar@gmail.com';
const SESSION_KEY = 'atlas_activity_session_id_v1';
const VISIT_FLAG_KEY = 'atlas_activity_visit_logged_v1';

export type PlayLogEventType = 'visit' | 'match_start' | 'match_end';

export interface PlayLogRecord {
  id: string;
  sessionId: string;
  playerName: string;
  deviceLabel: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  screenSize: string;
  mode: GameMode | 'title';
  fighterId: string;
  fighterName: string;
  eventType: PlayLogEventType;
  lang: Language;
  createdAtMs: number;
}

export interface OwnerPinSettings {
  ownerId: string;
  pinSalt: string;
  pinHash: string;
}

export function isVerifiedOwnerUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return (
    user.emailVerified === true &&
    typeof user.email === 'string' &&
    user.email.toLowerCase() === GAME_OWNER_EMAIL
  );
}

function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'sess_server';
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,48}$/.test(existing)) return existing;
    const fresh = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function readSavedNickname(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem('atlas_online_nick_v1');
    return raw ? raw.trim().slice(0, 32) : '';
  } catch {
    return '';
  }
}

function makeLogId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `lg_${Date.now()}_${rand}`;
}

export async function logGameActivity(params: {
  eventType: PlayLogEventType;
  mode: GameMode | 'title';
  fighterId?: string;
  fighterName?: string;
  playerName?: string | null;
  lang: Language;
}): Promise<void> {
  if (typeof window === 'undefined') return;

  // Log 'visit' at most once per tab session to keep Firestore write quota clean
  if (params.eventType === 'visit') {
    try {
      if (window.sessionStorage.getItem(VISIT_FLAG_KEY) === '1') return;
      window.sessionStorage.setItem(VISIT_FLAG_KEY, '1');
    } catch {
      // continue if sessionStorage unavailable
    }
  }

  try {
    const device = await detectCurrentDevice();
    const sessionId = getOrCreateSessionId();
    const rawName = params.playerName?.trim() || readSavedNickname() || 'Guest';
    const playerName = sanitizeText(rawName, 32, 'Guest');
    const fighterId =
      params.fighterId && /^[a-z0-9_-]{0,32}$/.test(params.fighterId)
        ? params.fighterId
        : '';
    const fighterName = params.fighterName
      ? sanitizeText(params.fighterName, 48, '')
      : '';

    const payload: Record<string, unknown> = {
      sessionId,
      playerName,
      deviceLabel: device.deviceLabel,
      deviceType: device.deviceType,
      os: device.os,
      browser: device.browser,
      screenSize: device.screenSize,
      mode: params.mode,
      fighterId,
      eventType: params.eventType,
      lang: params.lang,
      createdAt: serverTimestamp(),
    };
    if (fighterName) {
      payload.fighterName = fighterName;
    }

    const logId = makeLogId();
    await setDoc(doc(db, 'playLogs', logId), payload);
  } catch {
    // Logging must never interrupt gameplay
  }
}

export async function getOwnerPinSettings(): Promise<OwnerPinSettings | null> {
  const path = 'ownerSettings/access';
  try {
    const snap = await getDoc(doc(db, 'ownerSettings', 'access'));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      typeof data.pinSalt !== 'string' ||
      typeof data.pinHash !== 'string' ||
      data.pinHash.length !== 64
    ) {
      return null;
    }
    return {
      ownerId: String(data.ownerId ?? ''),
      pinSalt: data.pinSalt,
      pinHash: data.pinHash,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveOwnerPinSettings(user: User, secretCode: string): Promise<OwnerPinSettings> {
  const path = 'ownerSettings/access';
  const pinSalt = generateSaltHex(16);
  const pinHash = await hashSecretCode(secretCode, pinSalt);
  try {
    await setDoc(doc(db, 'ownerSettings', 'access'), {
      ownerId: user.uid,
      pinSalt,
      pinHash,
      updatedAt: serverTimestamp(),
    });
    return { ownerId: user.uid, pinSalt, pinHash };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function verifyOwnerSecretCode(
  code: string,
  settings: OwnerPinSettings
): Promise<boolean> {
  const computed = await hashSecretCode(code, settings.pinSalt);
  return timingSafeHexEqual(computed, settings.pinHash);
}

export async function fetchOwnerPlayLogs(maxItems = 80): Promise<PlayLogRecord[]> {
  const path = 'playLogs';
  const safeLimit = Math.max(1, Math.min(100, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'asc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rawType = String(data.deviceType ?? 'pc');
      const deviceType: DeviceType =
        rawType === 'phone' || rawType === 'tablet' ? rawType : 'pc';
      const rawEvent = String(data.eventType ?? 'visit');
      const eventType: PlayLogEventType =
        rawEvent === 'match_start' || rawEvent === 'match_end' ? rawEvent : 'visit';
      const rawMode = String(data.mode ?? 'title');
      const mode: GameMode | 'title' =
        rawMode === 'arcade' ||
        rawMode === 'local2p' ||
        rawMode === 'online' ||
        rawMode === 'tournament' ||
        rawMode === 'training'
          ? rawMode
          : 'title';
      return {
        id: d.id,
        sessionId: String(data.sessionId ?? ''),
        playerName: String(data.playerName ?? 'Guest'),
        deviceLabel: String(data.deviceLabel ?? 'Unknown'),
        deviceType,
        os: String(data.os ?? ''),
        browser: String(data.browser ?? ''),
        screenSize: String(data.screenSize ?? ''),
        mode,
        fighterId: String(data.fighterId ?? ''),
        fighterName: String(data.fighterName ?? ''),
        eventType,
        lang: data.lang === 'fr' ? 'fr' : data.lang === 'en' ? 'en' : 'ar',
        createdAtMs:
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteOwnerPlayLog(logId: string): Promise<void> {
  const path = `playLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'playLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
