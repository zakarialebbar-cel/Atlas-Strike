import { signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { calculateEloDelta, getRankTier, sortRankings } from './combatEngine';
import {
  ControlConfig,
  CustomCombo,
  OnlineTournamentRecord,
  RankingEntry,
  TournamentEntryRecord,
} from './types';

const LOCAL_RANKING_KEY = 'atlas_local_ranking_v1';

export function loadLocalPlayerRanking(): RankingEntry | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_RANKING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<RankingEntry>;
    const wins = Math.max(0, Math.round(Number(data.wins ?? 0)));
    const losses = Math.max(0, Math.round(Number(data.losses ?? 0)));
    const elo = Math.max(800, Math.round(Number(data.elo ?? 1200)));
    return {
      id: String(data.id ?? 'local-player'),
      ownerId: String(data.ownerId ?? 'local-player'),
      displayName: sanitizeName(data.displayName ?? 'You'),
      elo,
      wins,
      losses,
      tournamentTitles: Math.max(0, Math.round(Number(data.tournamentTitles ?? 0))),
      favoriteFighterId: sanitizeFighterId(String(data.favoriteFighterId ?? 'zahra')),
      rankTier: getRankTier(elo),
      isLocal: true,
    };
  } catch {
    return null;
  }
}

export function recordLocalMatchRanking(opts: {
  displayName?: string | null;
  won: boolean;
  fighterId: string;
  isTournamentTitle?: boolean;
  opponentElo?: number;
}): RankingEntry {
  const cur = loadLocalPlayerRanking() ?? {
    id: 'local-player',
    ownerId: 'local-player',
    displayName: sanitizeName(opts.displayName ?? 'You'),
    elo: 1200,
    wins: 0,
    losses: 0,
    tournamentTitles: 0,
    favoriteFighterId: sanitizeFighterId(opts.fighterId),
    rankTier: 'Silver' as const,
    isLocal: true,
  };

  const oppElo = opts.opponentElo ?? cur.elo;
  const nextElo = Math.max(800, cur.elo + calculateEloDelta(cur.elo, oppElo, opts.won));
  const next: RankingEntry = {
    ...cur,
    displayName: opts.displayName ? sanitizeName(opts.displayName) : cur.displayName,
    elo: nextElo,
    wins: cur.wins + (opts.won ? 1 : 0),
    losses: cur.losses + (opts.won ? 0 : 1),
    tournamentTitles: cur.tournamentTitles + (opts.isTournamentTitle ? 1 : 0),
    favoriteFighterId: sanitizeFighterId(opts.fighterId),
    rankTier: getRankTier(nextElo),
    isLocal: true,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_RANKING_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

// Deterministic Atlas Season leaderboard champions so rankings are rich immediately
export const SEASON_CHAMPION_BENCHMARKS: RankingEntry[] = [
  {
    id: 'season-zakaria',
    ownerId: 'season-zakaria',
    displayName: 'Prof. Zakaria',
    elo: 2180,
    wins: 64,
    losses: 11,
    tournamentTitles: 5,
    favoriteFighterId: 'zakaria',
    rankTier: 'Atlas Legend',
    isSeeded: true,
  },
  {
    id: 'season-zahra',
    ownerId: 'season-zahra',
    displayName: 'Zahra · Phoenix',
    elo: 2045,
    wins: 52,
    losses: 14,
    tournamentTitles: 4,
    favoriteFighterId: 'zahra',
    rankTier: 'Diamond',
    isSeeded: true,
  },
  {
    id: 'season-jaouhara',
    ownerId: 'season-jaouhara',
    displayName: 'SilkShadow_J',
    elo: 1930,
    wins: 47,
    losses: 15,
    tournamentTitles: 3,
    favoriteFighterId: 'jaouhara',
    rankTier: 'Diamond',
    isSeeded: true,
  },
  {
    id: 'season-hamada',
    ownerId: 'season-hamada',
    displayName: 'IronCap_Hamada',
    elo: 1790,
    wins: 39,
    losses: 18,
    tournamentTitles: 2,
    favoriteFighterId: 'hamada',
    rankTier: 'Platinum',
    isSeeded: true,
  },
  {
    id: 'season-mehdi',
    ownerId: 'season-mehdi',
    displayName: 'MonkMehdi_05',
    elo: 1680,
    wins: 34,
    losses: 19,
    tournamentTitles: 2,
    favoriteFighterId: 'mehdi',
    rankTier: 'Platinum',
    isSeeded: true,
  },
  {
    id: 'season-simo',
    ownerId: 'season-simo',
    displayName: 'MysterySimo',
    elo: 1540,
    wins: 28,
    losses: 17,
    tournamentTitles: 1,
    favoriteFighterId: 'simo',
    rankTier: 'Gold',
    isSeeded: true,
  },
  {
    id: 'season-malak',
    ownerId: 'season-malak',
    displayName: 'GhostFloor13',
    elo: 1420,
    wins: 24,
    losses: 18,
    tournamentTitles: 1,
    favoriteFighterId: 'malak',
    rankTier: 'Gold',
    isSeeded: true,
  },
  {
    id: 'season-riyad',
    ownerId: 'season-riyad',
    displayName: 'FireBoy_Riyad',
    elo: 1310,
    wins: 21,
    losses: 16,
    tournamentTitles: 1,
    favoriteFighterId: 'riyad',
    rankTier: 'Silver',
    isSeeded: true,
  },
];

function sanitizeName(raw: string | null | undefined): string {
  const cleaned = (raw ?? 'AtlasFighter').replace(/[^a-zA-Z0-9 _\-\u0600-\u06FF]/g, '').trim();
  const bounded = cleaned.slice(0, 32);
  return bounded.length >= 2 ? bounded : 'AtlasFighter';
}

function sanitizeFighterId(id: string): string {
  return /^[a-z0-9_-]{1,32}$/.test(id) ? id : 'zahra';
}

export async function signInWithGoogle(): Promise<User | null> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function fetchGlobalRankings(currentUserId?: string | null): Promise<RankingEntry[]> {
  const path = 'rankings';
  const localProfile = loadLocalPlayerRanking();
  try {
    const q = query(
      collection(db, path),
      orderBy('elo', 'desc'),
      orderBy(documentId(), 'asc'),
      limit(45)
    );
    const snap = await getDocs(q);
    const liveEntries: RankingEntry[] = snap.docs.map((d) => {
      const data = d.data();
      const elo = Number(data.elo ?? 1200);
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? d.id),
        displayName: String(data.displayName ?? 'Fighter'),
        elo,
        wins: Number(data.wins ?? 0),
        losses: Number(data.losses ?? 0),
        tournamentTitles: Number(data.tournamentTitles ?? 0),
        favoriteFighterId: String(data.favoriteFighterId ?? 'zahra'),
        rankTier: (data.rankTier as RankingEntry['rankTier']) ?? getRankTier(elo),
      };
    });

    const seen = new Set(liveEntries.map((e) => e.id));
    const combined: RankingEntry[] = [...liveEntries];
    if (localProfile && (!currentUserId || !seen.has(currentUserId))) {
      combined.push(localProfile);
      seen.add(localProfile.id);
    }
    for (const bench of SEASON_CHAMPION_BENCHMARKS) {
      if (!seen.has(bench.id)) {
        combined.push(bench);
        seen.add(bench.id);
      }
    }
    return sortRankings(combined, 'wl');
  } catch (error) {
    // If unauthenticated read is restricted or offline, return seasonal benchmarks + local record cleanly
    console.warn('Global rankings fallback to seasonal roster:', error);
    const fallback = localProfile
      ? [localProfile, ...SEASON_CHAMPION_BENCHMARKS]
      : [...SEASON_CHAMPION_BENCHMARKS];
    return sortRankings(fallback, 'wl');
  }
}

export async function recordMatchRanking(opts: {
  user: User;
  won: boolean;
  fighterId: string;
  isTournamentTitle?: boolean;
  opponentElo?: number;
}): Promise<RankingEntry | null> {
  const uid = opts.user.uid;
  const path = `rankings/${uid}`;
  const docRef = doc(db, 'rankings', uid);
  const safeFighter = sanitizeFighterId(opts.fighterId);
  const safeName = sanitizeName(opts.user.displayName);

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      const startElo = 1200 + calculateEloDelta(1200, opts.opponentElo ?? 1200, opts.won);
      const tier = getRankTier(startElo);
      const payload = {
        ownerId: uid,
        displayName: safeName,
        elo: startElo,
        wins: opts.won ? 1 : 0,
        losses: opts.won ? 0 : 1,
        tournamentTitles: opts.isTournamentTitle ? 1 : 0,
        favoriteFighterId: safeFighter,
        rankTier: tier,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      return {
        id: uid,
        ownerId: uid,
        displayName: safeName,
        elo: startElo,
        wins: payload.wins,
        losses: payload.losses,
        tournamentTitles: payload.tournamentTitles,
        favoriteFighterId: safeFighter,
        rankTier: tier,
      };
    }

    const cur = existingSnap.data();
    const curElo = Number(cur.elo ?? 1200);
    const nextElo = Math.max(800, curElo + calculateEloDelta(curElo, opts.opponentElo ?? curElo, opts.won));
    const nextWins = Number(cur.wins ?? 0) + (opts.won ? 1 : 0);
    const nextLosses = Number(cur.losses ?? 0) + (opts.won ? 0 : 1);
    const nextTitles = Number(cur.tournamentTitles ?? 0) + (opts.isTournamentTitle ? 1 : 0);
    const nextTier = getRankTier(nextElo);

    await updateDoc(docRef, {
      displayName: safeName,
      elo: nextElo,
      wins: nextWins,
      losses: nextLosses,
      tournamentTitles: nextTitles,
      favoriteFighterId: safeFighter,
      rankTier: nextTier,
      updatedAt: serverTimestamp(),
    });

    return {
      id: uid,
      ownerId: uid,
      displayName: safeName,
      elo: nextElo,
      wins: nextWins,
      losses: nextLosses,
      tournamentTitles: nextTitles,
      favoriteFighterId: safeFighter,
      rankTier: nextTier,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserCloudConfig(
  user: User,
  controls: ControlConfig,
  combos: CustomCombo[]
): Promise<void> {
  const uid = user.uid;
  const path = `userConfigs/${uid}`;
  const docRef = doc(db, 'userConfigs', uid);
  const boundedCombos = combos.slice(0, 20).map((c) => ({
    id: String(c.id).slice(0, 48),
    fighterId: sanitizeFighterId(c.fighterId),
    name: String(c.name).slice(0, 32),
    sequence: c.sequence.slice(0, 6),
    createdAt: Number(c.createdAt) || Date.now(),
  }));

  try {
    await setDoc(docRef, {
      ownerId: uid,
      controls,
      combos: boundedCombos,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCloudConfig(
  user: User
): Promise<{ controls?: ControlConfig; combos?: CustomCombo[] } | null> {
  const uid = user.uid;
  const path = `userConfigs/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userConfigs', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      controls: data.controls as ControlConfig | undefined,
      combos: Array.isArray(data.combos) ? (data.combos as CustomCombo[]) : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchTournamentEntries(
  tournamentId: string
): Promise<TournamentEntryRecord[]> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(tournamentId)) return [];
  try {
    const q = query(
      collection(db, 'tournaments', tournamentId, 'entries'),
      orderBy('joinedAt', 'asc'),
      orderBy(documentId(), 'asc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        userId: String(data.userId ?? d.id),
        displayName: String(data.displayName ?? 'Fighter'),
        fighterId: sanitizeFighterId(String(data.fighterId ?? 'zahra')),
        joinedAt:
          data.joinedAt && typeof data.joinedAt.toMillis === 'function'
            ? data.joinedAt.toMillis()
            : undefined,
      };
    });
  } catch (error) {
    console.warn('Tournament entries fetch skipped:', error);
    return [];
  }
}

export async function fetchOnlineTournaments(): Promise<OnlineTournamentRecord[]> {
  const path = 'tournaments';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'asc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? 'Atlas Open Cup'),
        hostId: String(data.hostId ?? ''),
        hostName: String(data.hostName ?? 'Host'),
        status: (data.status as OnlineTournamentRecord['status']) ?? 'open',
        maxPlayers: Number(data.maxPlayers ?? 8),
        participantsCount: Number(data.participantsCount ?? 1),
        winnerName: String(data.winnerName ?? ''),
        championFighterId: String(data.championFighterId ?? ''),
      };
    });
  } catch (error) {
    console.warn('Online tournaments fetch skipped:', error);
    return [];
  }
}

export async function createOnlineTournament(opts: {
  user: User;
  title: string;
  fighterId: string;
}): Promise<OnlineTournamentRecord> {
  const uid = opts.user.uid;
  const tid = `cup_${Date.now()}_${uid.slice(0, 6)}`;
  const path = `tournaments/${tid}`;
  const cleanTitle = opts.title.trim().slice(0, 64);
  const hostName = sanitizeName(opts.user.displayName);
  const fighterId = sanitizeFighterId(opts.fighterId);

  try {
    const batch = writeBatch(db);
    const tRef = doc(db, 'tournaments', tid);
    const entryRef = doc(db, 'tournaments', tid, 'entries', uid);

    batch.set(tRef, {
      title: cleanTitle.length >= 3 ? cleanTitle : 'Atlas Grand Cup',
      hostId: uid,
      hostName,
      status: 'open',
      maxPlayers: 8,
      participantsCount: 1,
      winnerName: '',
      championFighterId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(entryRef, {
      userId: uid,
      displayName: hostName,
      fighterId,
      joinedAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: tid,
      title: cleanTitle.length >= 3 ? cleanTitle : 'Atlas Grand Cup',
      hostId: uid,
      hostName,
      status: 'open',
      maxPlayers: 8,
      participantsCount: 1,
      winnerName: '',
      championFighterId: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinOnlineTournament(opts: {
  user: User;
  tournamentId: string;
  fighterId: string;
}): Promise<'joined' | 'already_joined'> {
  const uid = opts.user.uid;
  const path = `tournaments/${opts.tournamentId}/entries/${uid}`;
  try {
    const entryRef = doc(db, 'tournaments', opts.tournamentId, 'entries', uid);
    const existsSnap = await getDoc(entryRef);
    if (existsSnap.exists()) return 'already_joined';

    const batch = writeBatch(db);
    batch.set(entryRef, {
      userId: uid,
      displayName: sanitizeName(opts.user.displayName),
      fighterId: sanitizeFighterId(opts.fighterId),
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tournaments', opts.tournamentId), {
      participantsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return 'joined';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOnlineTournamentStatus(opts: {
  tournamentId: string;
  status: 'active' | 'completed';
  winnerName?: string;
  championFighterId?: string;
}): Promise<void> {
  const path = `tournaments/${opts.tournamentId}`;
  try {
    await updateDoc(doc(db, 'tournaments', opts.tournamentId), {
      status: opts.status,
      winnerName: opts.winnerName ? sanitizeName(opts.winnerName) : '',
      championFighterId: opts.championFighterId ? sanitizeFighterId(opts.championFighterId) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

