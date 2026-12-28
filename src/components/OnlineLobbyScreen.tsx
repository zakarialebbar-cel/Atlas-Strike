import React, { useEffect, useRef, useState } from 'react';
import { FighterPortrait } from './FighterPortrait';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Plus,
  RefreshCw,
  Swords,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { getRankTier } from '../game/combatEngine';
import { FIGHTERS, getFighter } from '../game/fighters';
import { t } from '../game/i18n';
import {
  onlineClient,
  OnlineMatchStartPayload,
  PublicRoomInfo,
  RoomStatePayload,
} from '../game/onlineClient';
import { ALL_STAGES } from '../game/stages';
import { Language } from '../game/types';

export interface OnlineTournamentRoomContext {
  tournamentId: string;
  tournamentTitle: string;
  roundLabel?: string;
}

interface OnlineLobbyScreenProps {
  lang: Language;
  playerName: string;
  playerElo?: number;
  playerRecord?: { wins: number; losses: number };
  initialRoomCode?: string;
  tournamentContext?: OnlineTournamentRoomContext | null;
  onClearTournamentContext?: () => void;
  onBack: () => void;
  onOpenTournaments?: () => void;
  onOpenLeaderboard?: () => void;
  onMatchLaunch: (payload: OnlineMatchStartPayload, localSlot: 1 | 2) => void;
}

const NICK_STORAGE_KEY = 'atlas_online_nick_v1';

function pickLangRef(l: Language, ar: string, en: string, fr: string): string {
  return l === 'ar' ? ar : l === 'fr' ? fr : en;
}

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  lang,
  playerName,
  playerElo = 1200,
  playerRecord,
  initialRoomCode,
  tournamentContext,
  onClearTournamentContext,
  onBack,
  onOpenTournaments,
  onOpenLeaderboard,
  onMatchLaunch,
}) => {
  const [connected, setConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(onlineClient.onlineCount);
  const [pingMs, setPingMs] = useState<number | null>(onlineClient.lastPingMs);
  const [rooms, setRooms] = useState<PublicRoomInfo[]>([]);
  const [nickname, setNickname] = useState(() => {
    if (typeof window === 'undefined') return playerName;
    try {
      const saved = window.localStorage.getItem(NICK_STORAGE_KEY);
      if (saved && saved.trim().length >= 2) return saved.trim().slice(0, 24);
    } catch {
      // ignore storage errors
    }
    return playerName;
  });
  const [selectedFighterId, setSelectedFighterId] = useState<string>('zahra');
  const [selectedStageId, setSelectedStageId] = useState<string>('marrakech');
  const [joinCode, setJoinCode] = useState(() => (initialRoomCode ?? '').toUpperCase());
  const [localSlot, setLocalSlot] = useState<1 | 2 | null>(null);
  const [activeRoom, setActiveRoom] = useState<RoomStatePayload | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [isRankedMode, setIsRankedMode] = useState<boolean>(true);
  const [roomFilter, setRoomFilter] = useState<'all' | 'ranked' | 'casual'>('all');

  const isAr = lang === 'ar';
  const isFr = lang === 'fr';
  const tr = (ar: string, en: string, fr: string) => (isAr ? ar : isFr ? fr : en);
  const rankTier = getRankTier(playerElo);
  const launchingMatchRef = useRef(false);
  const autoJoinedInitialRef = useRef(false);
  const onMatchLaunchRef = useRef(onMatchLaunch);
  onMatchLaunchRef.current = onMatchLaunch;
  const langRef = useRef(lang);
  langRef.current = lang;

  const effectiveName = nickname.trim().slice(0, 24) || playerName || 'AtlasChallenger';

  useEffect(() => {
    if (playerName && playerName !== 'AtlasChallenger') {
      setNickname(playerName.slice(0, 24));
    }
  }, [playerName]);

  useEffect(() => {
    launchingMatchRef.current = false;
    let slotRef: 1 | 2 = 1;
    onlineClient.connect({
      onStatusChange: (ok) => {
        setConnected(ok);
        if (ok && initialRoomCode && initialRoomCode.trim().length >= 4 && !autoJoinedInitialRef.current) {
          autoJoinedInitialRef.current = true;
          onlineClient.joinRoom(
            initialRoomCode.trim().toUpperCase(),
            effectiveName,
            selectedFighterId,
            playerElo
          );
        }
      },
      onOnlineCount: (cnt) => setOnlineCount(cnt),
      onPing: (ms) => setPingMs(ms),
      onRoomsList: (list, cnt) => {
        setRooms(list);
        if (typeof cnt === 'number') setOnlineCount(cnt);
      },
      onJoined: (_code, slot) => {
        slotRef = slot;
        setLocalSlot(slot);
        setErrorMsg('');
      },
      onRejoined: (_code, slot) => {
        slotRef = slot;
        setLocalSlot(slot);
        setErrorMsg('');
      },
      onRoomState: (state) => setActiveRoom(state),
      onMatchStart: (payload) => {
        launchingMatchRef.current = true;
        onMatchLaunchRef.current(payload, slotRef);
      },
      onPeerLeft: () => {
        setErrorMsg(
          pickLangRef(langRef.current, 'غادر الخصم الغرفة', 'Opponent left the room', "L'adversaire a quitté le salon")
        );
      },
      onError: (msg) => setErrorMsg(msg),
    });

    return () => {
      if (!launchingMatchRef.current) {
        onlineClient.leaveRoom();
      }
    };
  }, []);

  const persistNickname = (val: string) => {
    const clean = val.slice(0, 24);
    setNickname(clean);
    try {
      if (clean.trim().length >= 2) {
        window.localStorage.setItem(NICK_STORAGE_KEY, clean.trim());
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleCreate = () => {
    setErrorMsg('');
    onlineClient.createRoom(effectiveName, selectedFighterId, selectedStageId, {
      elo: playerElo,
      isRanked: Boolean(tournamentContext) || isRankedMode,
      ...(tournamentContext
        ? {
            tournamentId: tournamentContext.tournamentId,
            tournamentTitle: tournamentContext.tournamentTitle,
            roundLabel: tournamentContext.roundLabel,
          }
        : {}),
    });
  };

  const handleQuickMatch = () => {
    setErrorMsg('');
    onlineClient.quickMatch(effectiveName, selectedFighterId, selectedStageId, {
      elo: playerElo,
      isRanked: Boolean(tournamentContext) || isRankedMode,
      ...(tournamentContext ? { tournamentId: tournamentContext.tournamentId } : {}),
    });
  };

  const handleJoin = (codeToJoin?: string) => {
    const clean = (codeToJoin ?? joinCode).trim().toUpperCase();
    if (clean.length < 4) {
      setErrorMsg(tr('أدخل كود غرفة صحيح', 'Enter a valid room code', 'Entrez un code de salon valide'));
      return;
    }
    setErrorMsg('');
    onlineClient.joinRoom(clean, effectiveName, selectedFighterId, playerElo);
  };

  const myPlayer = activeRoom?.players.find((p) => p.slot === localSlot);
  const isReady = Boolean(myPlayer?.ready);

  const copyCode = () => {
    if (!activeRoom) return;
    navigator.clipboard?.writeText(activeRoom.code).catch(() => {});
    setCopied('code');
    window.setTimeout(() => setCopied(null), 1800);
  };

  const copyInviteLink = () => {
    if (!activeRoom || typeof window === 'undefined') return;
    const url = `${window.location.origin}?room=${activeRoom.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied('link');
    window.setTimeout(() => setCopied(null), 1800);
  };

  const activeStage = ALL_STAGES.find((s) => s.id === (activeRoom?.stageId ?? selectedStageId));

  return (
    <div
      className={`w-full h-full bg-[#090B10] text-slate-100 flex flex-col overflow-hidden ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-800 bg-[#0E121C] shrink-0">
        <button
          type="button"
          onClick={() => {
            onlineClient.leaveRoom();
            onBack();
          }}
          className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] text-xs sm:text-sm font-bold text-slate-200 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>

        <h1 className="font-display text-lg sm:text-3xl font-extrabold tracking-wider text-sky-400 uppercase flex items-center gap-1.5 sm:gap-2 truncate">
          <Globe className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
          <span className="truncate">{t(lang, 'onlineTitle')}</span>
        </h1>

        <div className="flex items-center gap-1.5 sm:gap-2 text-xs font-mono tabular-nums shrink-0">
          {onOpenTournaments && (
            <button
              type="button"
              data-testid="lobby-to-tournaments"
              onClick={() => {
                onlineClient.leaveRoom();
                onOpenTournaments();
              }}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-amber-500/40 text-amber-300 font-sans font-bold text-xs"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>{tr('البطولات', 'Cups', 'Tournois')}</span>
            </button>
          )}
          {onOpenLeaderboard && (
            <button
              type="button"
              data-testid="lobby-to-leaderboard"
              onClick={() => {
                onlineClient.leaveRoom();
                onOpenLeaderboard();
              }}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-sky-500/40 text-sky-300 font-sans font-bold text-xs"
            >
              <Users className="w-3.5 h-3.5" />
              <span>{tr('التصنيف', 'Ranks', 'Classement')}</span>
            </button>
          )}
          <span
            data-testid="online-player-count"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#161C2B] border border-slate-700 text-sky-300 font-bold"
          >
            <Users className="w-3.5 h-3.5" />
            <span>{onlineCount}</span>
          </span>
          {connected ? (
            <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <Wifi className="w-4 h-4" />
              <span>{pingMs !== null ? `${pingMs}ms` : t(lang, 'connected')}</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-amber-400 font-bold">
              <WifiOff className="w-4 h-4" />
              <span>{t(lang, 'connecting')}</span>
            </span>
          )}
        </div>
      </div>

      {/* Main Lobby or Active Battle Room */}
      <div className="flex-1 overflow-y-auto arena-scroll p-4 sm:p-5 max-w-6xl w-full mx-auto space-y-4">
        {tournamentContext && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/70">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-200">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {tr(
                  `وضع البطولة المباشرة: ${tournamentContext.tournamentTitle}`,
                  `Live Tournament Match: ${tournamentContext.tournamentTitle}`,
                  `Match de tournoi : ${tournamentContext.tournamentTitle}`
                )}
              </span>
            </div>
            {onClearTournamentContext && (
              <button
                type="button"
                onClick={onClearTournamentContext}
                className="text-xs font-bold text-amber-300 hover:text-white underline shrink-0"
              >
                {tr('إلغاء الربط', 'Clear', 'Effacer')}
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="px-4 py-2.5 rounded-lg bg-rose-950/70 border border-rose-500/60 text-xs font-bold text-rose-200">
            {errorMsg}
          </div>
        )}

        {activeRoom ? (
          /* ACTIVE ROOM STAGING SCREEN */
          <div className="space-y-4">
            <div className="bg-[#101521] border-2 border-sky-500/60 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider flex flex-wrap items-center gap-2">
                  <span>
                    {tr(
                      'كود غرفة القتال — شاركه مع صديقك',
                      'Battle Room Code — Share with your rival',
                      'Code du salon — Partagez avec votre rival'
                    )}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-black ${
                      activeRoom.isRanked !== false
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-300'
                        : 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                    }`}
                  >
                    {activeRoom.isRanked !== false
                      ? tr('مصنفة (RANKED)', 'RANKED MATCH', 'CLASSÉ')
                      : tr('ودية (CASUAL)', 'CASUAL MATCH', 'AMICAL')}
                  </span>
                  {activeRoom.tournamentTitle && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[10px]">
                      {activeRoom.tournamentTitle}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5 mt-1">
                  <span
                    data-testid="active-room-code"
                    className="font-mono text-3xl sm:text-4xl font-extrabold tracking-widest text-amber-400"
                  >
                    {activeRoom.code}
                  </span>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="px-3 py-1.5 rounded-lg bg-[#1A2236] hover:bg-[#24304C] border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5"
                  >
                    {copied === 'code' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copied === 'code'
                        ? tr('تم النسخ', 'Copied', 'Copié')
                        : tr('نسخ الكود', 'Copy Code', 'Copier le code')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="px-3 py-1.5 rounded-lg bg-sky-950/70 hover:bg-sky-900/70 border border-sky-500/60 text-xs font-bold text-sky-200 flex items-center gap-1.5"
                  >
                    {copied === 'link' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Globe className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copied === 'link'
                        ? tr('تم نسخ الرابط', 'Link Copied', 'Lien copié')
                        : tr('رابط الدعوة', 'Invite Link', "Lien d'invitation")}
                    </span>
                  </button>
                </div>
                {activeStage && (
                  <div className="mt-2 text-xs text-slate-400">
                    {tr('الحلبة:', 'Arena:', 'Arène :')}{' '}
                    <span className="font-bold text-slate-200">
                      {isAr ? activeStage.nameAr : activeStage.name}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-testid="room-ready-btn"
                  onClick={() => onlineClient.updateRoom({ ready: !isReady })}
                  disabled={activeRoom.players.length < 2}
                  className={`px-6 py-3 rounded-lg font-display text-xl font-extrabold uppercase tracking-wider transition-all flex items-center gap-2 ${
                    isReady
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-45'
                  }`}
                >
                  <Swords className="w-5 h-5" />
                  <span>{isReady ? tr('جاهز ✓', 'READY ✓', 'PRÊT ✓') : t(lang, 'readyFight')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onlineClient.leaveRoom();
                    setActiveRoom(null);
                    setLocalSlot(null);
                  }}
                  className="px-4 py-3 rounded-lg bg-[#1A2236] hover:bg-rose-950 border border-slate-700 text-xs font-bold text-slate-200"
                >
                  {tr('مغادرة', 'Leave', 'Quitter')}
                </button>
              </div>
            </div>

            {/* P1 vs P2 Slots */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2].map((slotNum) => {
                const pl = activeRoom.players.find((p) => p.slot === slotNum);
                const fDef = pl ? getFighter(pl.fighterId) : null;
                return (
                  <div
                    key={slotNum}
                    className={`rounded-xl p-4 border-2 bg-[#101521] flex items-center gap-4 ${
                      pl?.ready ? 'border-emerald-400' : 'border-slate-800'
                    }`}
                  >
                    {pl && fDef ? (
                      <>
                        <div className="w-24 h-28 rounded-lg overflow-hidden border border-slate-700 shrink-0">
                          <FighterPortrait
                            fighter={fDef}
                            alt={fDef.name}
                            className="w-full h-full object-cover object-top"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs font-bold text-amber-400 uppercase">
                            <span>
                              {tr(`اللاعب ${slotNum}`, `Player ${slotNum}`, `Joueur ${slotNum}`)}{' '}
                              {slotNum === localSlot ? tr('(أنت)', '(You)', '(Vous)') : ''}
                            </span>
                            {typeof pl.elo === 'number' && (
                              <span className="font-mono text-sky-300">{pl.elo} ELO</span>
                            )}
                          </div>
                          <div className="font-display text-3xl font-extrabold text-white truncate">
                            {pl.name}
                          </div>
                          <div className="text-xs text-slate-300">
                            {fDef.name} · {isAr ? fDef.titleAr : fDef.title}
                          </div>
                          <div className="mt-2 text-xs font-extrabold uppercase">
                            {pl.ready ? (
                              <span className="text-emerald-400">
                                {tr('جاهز للقتال ✓', 'READY FOR COMBAT', 'PRÊT AU COMBAT')}
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                {tr('يختار المقاتل...', 'Choosing fighter...', 'Choix du combattant...')}
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="w-full py-8 text-center text-slate-400 text-sm font-semibold">
                        {t(lang, 'waitingOpponent')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Host Stage Switch & Quick Fighter Switch Inside Room */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8 bg-[#101521] border border-slate-800 rounded-xl p-4">
                <div className="text-xs font-bold text-slate-400 uppercase mb-2.5">
                  {tr('اختر مقاتلك', 'Switch Your Fighter', 'Changer de combattant')}
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {FIGHTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSelectedFighterId(f.id);
                        onlineClient.updateRoom({ fighterId: f.id });
                      }}
                      className={`relative aspect-[3/4] rounded-lg overflow-hidden border-2 ${
                        selectedFighterId === f.id ? 'border-amber-400' : 'border-slate-700'
                      }`}
                    >
                      <FighterPortrait
                        fighter={f}
                        alt={f.name}
                        className="w-full h-full object-cover object-top"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-black/80 text-[10px] font-bold text-white text-center py-0.5 truncate">
                        {f.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 bg-[#101521] border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-bold text-slate-400 uppercase">
                  {t(lang, 'chooseStage')}
                </div>
                <select
                  value={activeRoom.stageId}
                  disabled={localSlot !== 1}
                  onChange={(e) => {
                    setSelectedStageId(e.target.value);
                    onlineClient.updateRoom({ stageId: e.target.value });
                  }}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-700 text-sm text-white disabled:opacity-60"
                >
                  {ALL_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {isAr ? st.nameAr : st.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400">
                  {localSlot === 1
                    ? tr(
                        'بصفتك مضيف الغرفة، يمكنك تغيير الحلبة قبل بدء القتال.',
                        'As room host, you can change the arena before both ready up.',
                        "En tant qu'hôte, vous pouvez changer l'arène avant le début."
                      )
                    : tr(
                        'مضيف الغرفة يتحكم في اختيار الحلبة.',
                        'The room host controls the arena selection.',
                        "L'hôte du salon contrôle le choix de l'arène."
                      )}
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* ROOM BROWSER & CREATE / JOIN */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Profile + Create / Join Panel */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#101521] border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-2xl font-extrabold text-amber-400 uppercase">
                    {t(lang, 'createRoom')}
                  </h2>
                  <div className="text-end">
                    <div dir="ltr" className="text-xs font-mono font-extrabold text-sky-300 tabular-nums">
                      {playerElo} ELO
                      {playerRecord ? ` · ${playerRecord.wins}W/${playerRecord.losses}L` : ''}
                    </div>
                    <div className="text-[10px] font-bold text-amber-300 uppercase">{rankTier}</div>
                  </div>
                </div>

                {/* Ranked vs Casual Mode Switch */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#090B10] border border-slate-800">
                  <button
                    type="button"
                    data-testid="online-mode-ranked"
                    onClick={() => setIsRankedMode(true)}
                    className={`py-2 rounded-md text-xs font-extrabold uppercase flex items-center justify-center gap-1.5 transition-colors ${
                      isRankedMode
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>{tr('مصنفة (Ranked)', 'Ranked', 'Classé')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="online-mode-casual"
                    onClick={() => setIsRankedMode(false)}
                    className={`py-2 rounded-md text-xs font-extrabold uppercase flex items-center justify-center gap-1.5 transition-colors ${
                      !isRankedMode
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{tr('ودية (Casual)', 'Casual', 'Amical')}</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="online-nickname-input" className="block text-xs font-bold text-slate-400 mb-1.5">
                    {tr('اسمك في الساحة', 'Your Arena Name', 'Votre nom')}
                  </label>
                  <input
                    id="online-nickname-input"
                    type="text"
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => persistNickname(e.target.value)}
                    placeholder={tr('اكتب اسمك...', 'Enter display name...', 'Entrez votre pseudo...')}
                    className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-700 text-sm text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="text-xs font-bold text-slate-400 mb-2">
                    {tr('مقاتلك المختار', 'Your Fighter', 'Votre combattant')}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {FIGHTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSelectedFighterId(f.id)}
                        className={`relative aspect-[3/4] rounded-lg overflow-hidden border-2 ${
                          selectedFighterId === f.id ? 'border-amber-400' : 'border-slate-700'
                        }`}
                      >
                        <FighterPortrait
                          fighter={f}
                          alt={f.name}
                          className="w-full h-full object-cover object-top"
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-black/80 text-[10px] font-bold text-white text-center py-0.5 truncate">
                          {f.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="online-stage-select" className="block text-xs font-bold text-slate-400 mb-1.5">
                    {t(lang, 'chooseStage')}
                  </label>
                  <select
                    id="online-stage-select"
                    value={selectedStageId}
                    onChange={(e) => setSelectedStageId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-700 text-sm text-white"
                  >
                    {ALL_STAGES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {isAr ? st.nameAr : st.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    data-testid="online-quickmatch-btn"
                    onClick={handleQuickMatch}
                    disabled={!connected}
                    className="flex-1 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider flex items-center justify-center gap-2"
                  >
                    <Zap className="w-5 h-5" />
                    <span>{tr('مباراة سريعة', 'Quick Match', 'Match rapide')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="online-create-btn"
                    onClick={handleCreate}
                    disabled={!connected}
                    className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider flex items-center justify-center gap-2"
                  >
                    <Plus className="w-5 h-5" />
                    <span>{t(lang, 'createRoom')}</span>
                  </button>
                </div>
              </div>

              {/* Join by Room Code */}
              <div className="bg-[#101521] border border-slate-800 rounded-xl p-5 space-y-3">
                <label
                  htmlFor="join-code-input"
                  className="block font-display text-xl font-extrabold text-sky-400 uppercase"
                >
                  {t(lang, 'joinRoom')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="join-code-input"
                    type="text"
                    value={joinCode}
                    maxLength={8}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder={t(lang, 'roomCodePlaceholder')}
                    className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#090B10] border border-slate-700 font-mono text-sm uppercase tracking-wider text-white focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleJoin()}
                    disabled={!connected}
                    className="px-5 py-2.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm"
                  >
                    {tr('انضمام', 'Join', 'Rejoindre')}
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Live Open Rooms List */}
            <div className="lg:col-span-7 bg-[#101521] border border-slate-800 rounded-xl p-5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h2 className="font-display text-2xl font-extrabold text-white uppercase">
                  {t(lang, 'openRooms')}
                </h2>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: tr('الكل', 'All', 'Tous') },
                      { id: 'ranked', label: tr('مصنفة', 'Ranked', 'Classé') },
                      { id: 'casual', label: tr('ودية', 'Casual', 'Amical') },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRoomFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        roomFilter === f.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#161C2B] text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onlineClient.send({ type: 'rooms:request' })}
                    aria-label={tr('تحديث الغرف', 'Refresh rooms', 'Actualiser')}
                    className="w-8 h-8 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-slate-700 text-slate-200 flex items-center justify-center"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {rooms.filter((rm) =>
                roomFilter === 'all' ? true : roomFilter === 'ranked' ? rm.isRanked !== false : rm.isRanked === false
              ).length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-14 text-slate-400 space-y-2">
                  <Globe className="w-10 h-10 text-slate-600" />
                  <p className="text-sm font-semibold">{t(lang, 'noOpenRooms')}</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {rooms
                    .filter((rm) =>
                      roomFilter === 'all'
                        ? true
                        : roomFilter === 'ranked'
                          ? rm.isRanked !== false
                          : rm.isRanked === false
                    )
                    .map((rm) => {
                    const hostFighter = getFighter(rm.hostFighterId);
                    const rmStage = ALL_STAGES.find((s) => s.id === rm.stageId);
                    return (
                      <div
                        key={rm.code}
                        className={`flex items-center justify-between gap-3 bg-[#161D2E] border rounded-lg p-3 ${
                          rm.tournamentId ? 'border-amber-500/60' : 'border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <FighterPortrait
                            fighter={hostFighter}
                            alt={hostFighter.name}
                            className="w-12 h-12 rounded-lg object-cover object-top border border-slate-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-white">
                              <span className="truncate">{rm.hostName}</span>
                              <span className="font-mono text-amber-300 text-xs">{rm.code}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                  rm.isRanked !== false
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                                    : 'bg-sky-500/15 text-sky-300 border border-sky-400/40'
                                }`}
                              >
                                {rm.isRanked !== false
                                  ? tr('مصنفة', 'RANKED', 'CLASSÉ')
                                  : tr('ودية', 'CASUAL', 'AMICAL')}
                              </span>
                              {rm.tournamentTitle && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-extrabold">
                                  <Trophy className="w-3 h-3" />
                                  {rm.tournamentTitle}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400 mt-0.5">
                              {hostFighter.name}
                              {typeof rm.hostElo === 'number' ? ` · ${rm.hostElo} ELO` : ''} ·{' '}
                              {rmStage ? (isAr ? rmStage.nameAr : rmStage.name) : rm.stageId} ·{' '}
                              {rm.playersCount}/2 ·{' '}
                              <span
                                className={
                                  rm.status === 'fighting' ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'
                                }
                              >
                                {rm.status === 'fighting'
                                  ? tr('جارية', 'Fighting', 'En cours')
                                  : tr('مفتوحة', 'Open', 'Ouvert')}
                              </span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={rm.playersCount >= 2 || rm.status === 'fighting'}
                          onClick={() => handleJoin(rm.code)}
                          className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-extrabold text-xs uppercase shrink-0"
                        >
                          {rm.playersCount >= 2
                            ? tr('ممتلئة', 'Full', 'Complet')
                            : tr('دخول', 'Join', 'Rejoindre')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
