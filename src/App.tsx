import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import {
  advanceTournamentBracket,
  createTournamentBracket,
} from './game/combatEngine';

const ComboControlsStudio = lazy(() =>
  import('./components/ComboControlsStudio').then((m) => ({ default: m.ComboControlsStudio }))
);
const FighterSelectScreen = lazy(() =>
  import('./components/FighterSelectScreen').then((m) => ({ default: m.FighterSelectScreen }))
);
const FightingArena = lazy(() =>
  import('./components/FightingArena').then((m) => ({ default: m.FightingArena }))
);
const LeaderboardScreen = lazy(() =>
  import('./components/LeaderboardScreen').then((m) => ({ default: m.LeaderboardScreen }))
);
const OnlineLobbyScreen = lazy(() =>
  import('./components/OnlineLobbyScreen').then((m) => ({ default: m.OnlineLobbyScreen }))
);
const TournamentScreen = lazy(() =>
  import('./components/TournamentScreen').then((m) => ({ default: m.TournamentScreen }))
);
const OwnerMonitorModal = lazy(() =>
  import('./components/OwnerMonitorModal').then((m) => ({ default: m.OwnerMonitorModal }))
);
import {
  loadLocalCombos,
  loadLocalControls,
  sanitizeControlConfig,
  sanitizeCustomCombos,
  saveLocalCombos,
  saveLocalControls,
} from './game/controls';
import { FIGHTERS, getFighter } from './game/fighters';
import { OnlineMatchStartPayload } from './game/onlineClient';
import type { OnlineTournamentRoomContext } from './components/OnlineLobbyScreen';
import { STAGES } from './game/stages';
import {
  AppScreen,
  ControlConfig,
  CustomCombo,
  DifficultyLevel,
  GameMode,
  Language,
  MoveKind,
  TournamentMatch,
} from './game/types';

function shouldAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

function getInitialRoomCode(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const code = new URLSearchParams(window.location.search).get('room');
  return code && code.trim().length >= 4 ? code.trim().toUpperCase() : undefined;
}

function formatFighterLogName(fighterId: string): string {
  const def = getFighter(fighterId);
  const full = `${def.name} · ${def.titleAr}`;
  return full.slice(0, 48);
}

export default function App() {
  const [initialRoomCode] = useState<string | undefined>(() => getInitialRoomCode());
  const [lang, setLang] = useState<Language>('ar');
  const [screen, setScreen] = useState<AppScreen>(() =>
    shouldAutostart() ? 'fighting' : initialRoomCode ? 'online_lobby' : 'title'
  );
  const [mode, setMode] = useState<GameMode>(() => (initialRoomCode ? 'online' : 'arcade'));
  const [muted, setMuted] = useState(false);

  // Firebase Auth user
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  // Match setup state
  const [p1FighterId, setP1FighterId] = useState('badr');
  const [p2FighterId, setP2FighterId] = useState('rania');
  const [p1Label, setP1Label] = useState<string | undefined>(undefined);
  const [p2Label, setP2Label] = useState<string | undefined>(undefined);
  const [stageId, setStageId] = useState('marrakech');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('fighter');
  const [maxRounds, setMaxRounds] = useState(3);
  const [onlineLocalSlot, setOnlineLocalSlot] = useState<1 | 2>(1);
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | undefined>(undefined);
  const [onlineIsRanked, setOnlineIsRanked] = useState<boolean>(true);
  const [onlineOpponentElo, setOnlineOpponentElo] = useState<number>(1200);
  const [playerStats, setPlayerStats] = useState<{ elo: number; wins: number; losses: number }>({
    elo: 1200,
    wins: 0,
    losses: 0,
  });
  const [lastMatchRankDelta, setLastMatchRankDelta] = useState<{
    delta: number;
    newElo: number;
    tier: string;
    promoted: boolean;
  } | null>(null);
  const [arcadeWinStreak, setArcadeWinStreak] = useState(0);

  // Persistent Controls & Custom Combos
  const [controls, setControls] = useState<ControlConfig>(() => loadLocalControls());
  const [combos, setCombos] = useState<CustomCombo[]>(() => loadLocalCombos());
  const [activeComboByFighter, setActiveComboByFighter] = useState<Record<string, MoveKind[]>>({});

  // Tournament state
  const [tournamentFighterId, setTournamentFighterId] = useState('zakaria');
  const [bracket, setBracket] = useState<TournamentMatch[]>(() =>
    createTournamentBracket('zakaria', 'You · ZAKARIA')
  );
  const [activeTournamentMatchId, setActiveTournamentMatchId] = useState<string | null>(null);
  const [activeOnlineCupId, setActiveOnlineCupId] = useState<string | null>(null);
  const [onlineTournamentCtx, setOnlineTournamentCtx] =
    useState<OnlineTournamentRoomContext | null>(null);
  const [showOwnerMonitor, setShowOwnerMonitor] = useState(false);

  // Hydrate local player W/L & ELO summary for lobby display
  useEffect(() => {
    import('./game/cloudService')
      .then(({ loadLocalPlayerRanking }) => {
        const local = loadLocalPlayerRanking();
        if (local) {
          setPlayerStats({ elo: local.elo, wins: local.wins, losses: local.losses });
        }
      })
      .catch(() => {});
  }, []);

  // Keyboard shortcut (Ctrl+Shift+O) to open private owner monitor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setShowOwnerMonitor(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Log a single visit event per browser session after Auth resolves (or 4s fallback)
  const visitSentRef = useRef(false);
  const triggerVisitLog = useCallback(
    (resolvedUser: User | null) => {
      if (visitSentRef.current) return;
      visitSentRef.current = true;
      import('./game/activityService')
        .then(({ logGameActivity }) =>
          logGameActivity({
            eventType: 'visit',
            mode: 'title',
            playerName: resolvedUser?.displayName ?? null,
            lang,
          })
        )
        .catch(() => {});
    },
    [lang]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      triggerVisitLog(userRef.current);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [triggerVisitLog]);

  // Sync body state attribute for non-fighting screens
  useEffect(() => {
    if (screen !== 'fighting') {
      document.body.dataset.state = screen === 'title' ? 'title' : screen;
    }
  }, [screen]);

  // Subscribe to Firebase Auth & hydrate cloud configs asynchronously after initial paint
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    (async () => {
      try {
        const [{ onAuthStateChanged }, { auth }, { loadUserCloudConfig }] = await Promise.all([
          import('firebase/auth'),
          import('./firebase'),
          import('./game/cloudService'),
        ]);
        if (!active) return;
        unsub = onAuthStateChanged(auth, async (u) => {
          if (!active) return;
          setUser(u);
          triggerVisitLog(u);
          if (u) {
            try {
              const cloud = await loadUserCloudConfig(u);
              if (!active) return;
              if (cloud?.controls) {
                const safeControls = sanitizeControlConfig(cloud.controls);
                setControls(safeControls);
                saveLocalControls(safeControls);
              }
              if (cloud?.combos && cloud.combos.length > 0) {
                const safeCombos = sanitizeCustomCombos(cloud.combos);
                setCombos(safeCombos);
                saveLocalCombos(safeCombos);
              }
            } catch {
              // keep local configs cleanly
            }
          }
        });
      } catch (err) {
        console.warn('Firebase auth hydration skipped:', err);
      }
    })();

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  }, []);

  const handleSignIn = useCallback(async () => {
    try {
      const { signInWithGoogle } = await import('./game/cloudService');
      await signInWithGoogle();
    } catch (err) {
      console.warn('Google sign-in dismissed or unavailable:', err);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      const { signOutUser } = await import('./game/cloudService');
      await signOutUser();
    } catch {
      // ignore sign-out error
    }
  }, []);

  const handleUpdateControls = useCallback(
    (next: ControlConfig) => {
      setControls(next);
      saveLocalControls(next);
      if (user) {
        import('./game/cloudService')
          .then(({ saveUserCloudConfig }) => saveUserCloudConfig(user, next, combos))
          .catch(() => {});
      }
    },
    [user, combos]
  );

  const handleSaveCombo = useCallback(
    (newCombo: CustomCombo) => {
      setCombos((prev) => {
        const next = [newCombo, ...prev].slice(0, 20);
        saveLocalCombos(next);
        if (user) {
          import('./game/cloudService')
            .then(({ saveUserCloudConfig }) => saveUserCloudConfig(user, controls, next))
            .catch(() => {});
        }
        return next;
      });
    },
    [user, controls]
  );

  const handleDeleteCombo = useCallback(
    (id: string) => {
      setCombos((prev) => {
        const next = prev.filter((c) => c.id !== id);
        saveLocalCombos(next);
        if (user) {
          import('./game/cloudService')
            .then(({ saveUserCloudConfig }) => saveUserCloudConfig(user, controls, next))
            .catch(() => {});
        }
        return next;
      });
    },
    [user, controls]
  );

  const handleEquipCombo = useCallback((fighterId: string, seq: MoveKind[]) => {
    setActiveComboByFighter((prev) => ({ ...prev, [fighterId]: seq }));
  }, []);

  const handleInstantStart = useCallback(() => {
    soundEngine.playUiClick();
    setMode('arcade');
    setP1Label(undefined);
    setP2Label(undefined);
    setActiveTournamentMatchId(null);
    setLastMatchRankDelta(null);
    setScreen('fighting');
    import('./game/activityService')
      .then(({ logGameActivity }) =>
        logGameActivity({
          eventType: 'match_start',
          mode: 'arcade',
          fighterId: p1FighterId,
          fighterName: formatFighterLogName(p1FighterId),
          playerName: user?.displayName ?? null,
          lang,
        })
      )
      .catch(() => {});
  }, [p1FighterId, user, lang]);

  const handleNextChallenger = useCallback(() => {
    soundEngine.playUiClick();
    const rivalPool = FIGHTERS.filter((f) => f.id !== p1FighterId && f.id !== p2FighterId);
    const nextRival =
      rivalPool[Math.floor(Math.random() * rivalPool.length)] ??
      FIGHTERS.find((f) => f.id !== p1FighterId) ??
      FIGHTERS[0];
    const stagePool = STAGES.filter((s) => s.id !== stageId);
    const nextStage = stagePool[Math.floor(Math.random() * stagePool.length)] ?? STAGES[0];
    setP2FighterId(nextRival.id);
    setStageId(nextStage.id);
    setP2Label(undefined);
  }, [p1FighterId, p2FighterId, stageId]);

  const handleStartMode = useCallback((chosenMode: GameMode) => {
    soundEngine.playUiClick();
    setMode(chosenMode);
    setActiveTournamentMatchId(null);
    setScreen('select');
  }, []);

  const handleOnlineLaunch = useCallback(
    (payload: OnlineMatchStartPayload, slot: 1 | 2) => {
      setMode('online');
      setOnlineLocalSlot(slot);
      setOnlineRoomCode(payload.code);
      setOnlineIsRanked(payload.isRanked !== false);
      setOnlineOpponentElo(
        slot === 1 ? (payload.p2Elo ?? 1200) : (payload.p1Elo ?? 1200)
      );
      if (payload.tournamentId) {
        setActiveOnlineCupId(payload.tournamentId);
      }
      setP1FighterId(payload.p1FighterId);
      setP2FighterId(payload.p2FighterId);
      setP1Label(payload.p1Name);
      setP2Label(payload.p2Name);
      setStageId(payload.stageId);
      setMaxRounds(3);
      setActiveTournamentMatchId(null);
      setLastMatchRankDelta(null);
      setScreen('fighting');
      const localName = slot === 2 ? payload.p2Name : payload.p1Name;
      const localFid = slot === 2 ? payload.p2FighterId : payload.p1FighterId;
      import('./game/activityService')
        .then(({ logGameActivity }) =>
          logGameActivity({
            eventType: 'match_start',
            mode: 'online',
            fighterId: localFid,
            fighterName: formatFighterLogName(localFid),
            playerName: localName || user?.displayName || null,
            lang,
          })
        )
        .catch(() => {});
    },
    [user, lang]
  );

  const handleTournamentMatchLaunch = useCallback((match: TournamentMatch) => {
    if (!match.p1FighterId || !match.p2FighterId) return;
    setMode('tournament');
    setActiveTournamentMatchId(match.id);
    const localFid = match.p1IsPlayer ? match.p1FighterId : match.p2FighterId;
    setP1FighterId(localFid);
    setP2FighterId(match.p1IsPlayer ? match.p2FighterId : match.p1FighterId);
    setP1Label(match.p1IsPlayer ? match.p1Name : match.p2Name);
    setP2Label(match.p1IsPlayer ? match.p2Name : match.p1Name);
    const stagePick =
      match.roundIndex === 2
        ? 'marrakech'
        : STAGES[match.matchIndex % STAGES.length].id;
    setStageId(stagePick);
    setDifficulty(match.roundIndex === 2 ? 'champion' : match.roundIndex === 1 ? 'fighter' : 'rookie');
    setMaxRounds(3);
    setLastMatchRankDelta(null);
    setScreen('fighting');
    import('./game/activityService')
      .then(({ logGameActivity }) =>
        logGameActivity({
          eventType: 'match_start',
          mode: 'tournament',
          fighterId: localFid,
          fighterName: formatFighterLogName(localFid),
          playerName: user?.displayName ?? null,
          lang,
        })
      )
      .catch(() => {});
  }, [user, lang]);

  const handleMatchComplete = useCallback(
    (result: {
      winnerSlot: 1 | 2;
      p1RoundsWon: number;
      p2RoundsWon: number;
      maxCombo: number;
      p1FighterId: string;
    }) => {
      const playerWon = mode === 'online' ? result.winnerSlot === onlineLocalSlot : result.winnerSlot === 1;
      const localFighterId = mode === 'online' && onlineLocalSlot === 2 ? p2FighterId : result.p1FighterId;
      let wonTournamentTitle = false;

      if (mode === 'arcade') {
        setArcadeWinStreak((prev) => (playerWon ? prev + 1 : 0));
      }

      if (mode === 'tournament' && activeTournamentMatchId) {
        const target = bracket.find((m) => m.id === activeTournamentMatchId);
        if (target && !target.completed) {
          const winnerInBracket: 1 | 2 = playerWon
            ? target.p1IsPlayer
              ? 1
              : 2
            : target.p1IsPlayer
              ? 2
              : 1;
          if (target.roundIndex === 2 && playerWon) {
            wonTournamentTitle = true;
          }
          const updated = advanceTournamentBracket(bracket, activeTournamentMatchId, winnerInBracket);
          setBracket(updated);

          const doneGf = updated.find((m) => m.id === 'gf-0');
          if (user && activeOnlineCupId && doneGf?.completed && doneGf.winnerFighterId) {
            import('./game/cloudService')
              .then(({ updateOnlineTournamentStatus }) =>
                updateOnlineTournamentStatus({
                  tournamentId: activeOnlineCupId,
                  status: 'completed',
                  winnerName: doneGf.winnerName ?? (user.displayName || 'Champion'),
                  championFighterId: doneGf.winnerFighterId!,
                })
              )
              .catch(() => {});
          }
        }
      }

      const shouldRecordRanking =
        mode !== 'training' &&
        mode !== 'local2p' &&
        !(mode === 'online' && !onlineIsRanked);

      if (shouldRecordRanking) {
        const oppElo =
          mode === 'online'
            ? onlineOpponentElo
            : difficulty === 'champion'
              ? 1650
              : difficulty === 'fighter'
                ? 1350
                : 1150;

        const prevElo = playerStats.elo;
        import('./game/cloudService')
          .then(({ recordLocalMatchRanking, recordMatchRanking }) => {
            const localNext = recordLocalMatchRanking({
              displayName: user?.displayName || 'You',
              won: playerWon,
              fighterId: localFighterId,
              isTournamentTitle: wonTournamentTitle,
              opponentElo: oppElo,
            });
            setPlayerStats({ elo: localNext.elo, wins: localNext.wins, losses: localNext.losses });
            setLastMatchRankDelta({
              delta: localNext.elo - prevElo,
              newElo: localNext.elo,
              tier: localNext.rankTier,
              promoted: localNext.elo > prevElo && Math.floor(localNext.elo / 250) > Math.floor(prevElo / 250),
            });

            if (user) {
              return recordMatchRanking({
                user,
                won: playerWon,
                fighterId: localFighterId,
                isTournamentTitle: wonTournamentTitle,
                opponentElo: oppElo,
              }).then((cloudEntry) => {
                if (cloudEntry) {
                  setPlayerStats({
                    elo: cloudEntry.elo,
                    wins: cloudEntry.wins,
                    losses: cloudEntry.losses,
                  });
                  setLastMatchRankDelta({
                    delta: cloudEntry.elo - prevElo,
                    newElo: cloudEntry.elo,
                    tier: cloudEntry.rankTier,
                    promoted:
                      cloudEntry.elo > prevElo &&
                      Math.floor(cloudEntry.elo / 250) > Math.floor(prevElo / 250),
                  });
                }
              });
            }
            return undefined;
          })
          .catch(() => {});
      }
      import('./game/activityService')
        .then(({ logGameActivity }) =>
          logGameActivity({
            eventType: 'match_end',
            mode,
            fighterId: localFighterId,
            fighterName: formatFighterLogName(localFighterId),
            playerName:
              (mode === 'online'
                ? onlineLocalSlot === 2
                  ? p2Label
                  : p1Label
                : p1Label) ||
              user?.displayName ||
              null,
            lang,
          })
        )
        .catch(() => {});
    },
    [
      mode,
      onlineLocalSlot,
      onlineIsRanked,
      onlineOpponentElo,
      p1Label,
      p2Label,
      p2FighterId,
      bracket,
      activeTournamentMatchId,
      activeOnlineCupId,
      user,
      difficulty,
      lang,
      playerStats.elo,
    ]
  );

  const p1ActiveCombo = activeComboByFighter[p1FighterId] ?? getFighter(p1FighterId).defaultCombo;
  const p2ActiveCombo = activeComboByFighter[p2FighterId] ?? getFighter(p2FighterId).defaultCombo;

  const screenLoader = (
    <div
      style={{ width: '100%', height: '100%', backgroundColor: '#090B10', color: '#f1f5f9' }}
      className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#090B10] text-slate-100"
    >
      <div className="w-8 h-8 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
      <div className="font-display text-xl font-extrabold tracking-widest text-amber-400">
        ATLAS STRIKE
      </div>
      <div className="text-xs text-slate-400">
        {lang === 'ar'
          ? 'جاري فتح الساحة...'
          : lang === 'fr'
            ? "Chargement de l'arène..."
            : 'Loading Arena...'}
      </div>
    </div>
  );

  return (
    <ErrorBoundary>
      <main
        style={{ width: '100%', height: '100%', backgroundColor: '#090B10' }}
        className="w-full h-full overflow-hidden bg-[#090B10]"
      >
        {screen === 'title' && (
          <TitleScreen
            lang={lang}
            muted={muted}
            user={user}
            onToggleLang={() => setLang((l) => (l === 'ar' ? 'fr' : l === 'fr' ? 'en' : 'ar'))}
            onSetLang={(next) => setLang(next)}
            onToggleMute={handleToggleMute}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onStartMode={handleStartMode}
            onNavigate={(dest) => {
              soundEngine.playUiClick();
              setScreen(dest);
            }}
            onInstantStart={handleInstantStart}
            onOpenOwnerMonitor={() => {
              soundEngine.playUiClick();
              setShowOwnerMonitor(true);
            }}
          />
        )}

        <Suspense fallback={screenLoader}>

        {screen === 'select' && (
          <FighterSelectScreen
            lang={lang}
            mode={mode}
            initialP1={p1FighterId}
            initialP2={p2FighterId}
            initialStage={stageId}
            initialDifficulty={difficulty}
            initialRounds={maxRounds}
            onBack={() => setScreen('title')}
            onStartFight={(opts) => {
              soundEngine.playUiClick();
              setP1FighterId(opts.p1FighterId);
              setP2FighterId(opts.p2FighterId);
              setP1Label(opts.p1Label || undefined);
              setP2Label(undefined);
              setStageId(opts.stageId);
              setDifficulty(opts.difficulty);
              setMaxRounds(opts.maxRounds);
              setLastMatchRankDelta(null);
              setScreen('fighting');
              import('./game/activityService')
                .then(({ logGameActivity }) =>
                  logGameActivity({
                    eventType: 'match_start',
                    mode,
                    fighterId: opts.p1FighterId,
                    fighterName: formatFighterLogName(opts.p1FighterId),
                    playerName: opts.p1Label || userRef.current?.displayName || null,
                    lang,
                  })
                )
                .catch(() => {});
            }}
          />
        )}

        {screen === 'fighting' && (
          <FightingArena
            lang={lang}
            mode={mode}
            p1FighterId={p1FighterId}
            p2FighterId={p2FighterId}
            p1Label={p1Label}
            p2Label={p2Label}
            stageId={stageId}
            difficulty={difficulty}
            winStreak={mode === 'arcade' ? arcadeWinStreak : 0}
            maxRounds={maxRounds}
            controls={controls}
            p1CustomCombo={p1ActiveCombo}
            p2CustomCombo={p2ActiveCombo}
            onlineLocalSlot={onlineLocalSlot}
            onlineRoomCode={onlineRoomCode}
            onlineIsRanked={onlineIsRanked}
            rankDelta={lastMatchRankDelta}
            muted={muted}
            onToggleMute={handleToggleMute}
            onChangeDifficulty={(nextDiff) => setDifficulty(nextDiff)}
            onToggleTouchControls={() =>
              handleUpdateControls({
                ...controls,
                touchControls: !controls.touchControls,
              })
            }
            onQuickSwitchFighters={(newP1, newP2) => {
              setP1FighterId(newP1);
              setP2FighterId(newP2);
              setP1Label(undefined);
              setP2Label(undefined);
            }}
            onOpenFighterSelect={() => setScreen('select')}
            onOpenStudio={() => setScreen('combo_studio')}
            onMatchComplete={handleMatchComplete}
            onNextChallenger={mode === 'arcade' ? handleNextChallenger : undefined}
            tournamentNextLabel={
              mode === 'tournament'
                ? lang === 'ar'
                  ? 'العودة لجدول البطولة'
                  : lang === 'fr'
                    ? 'Retour au tableau'
                    : 'Return to Bracket'
                : undefined
            }
            onExit={() => {
              if (mode === 'tournament') {
                setScreen('tournament');
              } else {
                setScreen('title');
              }
            }}
          />
        )}

        {screen === 'combo_studio' && (
          <ComboControlsStudio
            lang={lang}
            controls={controls}
            combos={combos}
            activeComboByFighter={activeComboByFighter}
            onUpdateControls={handleUpdateControls}
            onSaveCombo={handleSaveCombo}
            onDeleteCombo={handleDeleteCombo}
            onEquipCombo={handleEquipCombo}
            onTestComboInTraining={(fid, seq) => {
              handleEquipCombo(fid, seq);
              setMode('training');
              setP1FighterId(fid);
              setP2FighterId(fid === 'hamada' ? 'zahra' : 'hamada');
              setStageId(getFighter(fid).homeStageId);
              setScreen('fighting');
            }}
            onBack={() => setScreen('title')}
          />
        )}

        {screen === 'online_lobby' && (
          <OnlineLobbyScreen
            lang={lang}
            playerName={user?.displayName || 'AtlasChallenger'}
            playerElo={playerStats.elo}
            playerRecord={{ wins: playerStats.wins, losses: playerStats.losses }}
            initialRoomCode={initialRoomCode}
            tournamentContext={onlineTournamentCtx}
            onClearTournamentContext={() => setOnlineTournamentCtx(null)}
            onOpenTournaments={() => setScreen('tournament')}
            onOpenLeaderboard={() => setScreen('leaderboard')}
            onBack={() => setScreen('title')}
            onMatchLaunch={handleOnlineLaunch}
          />
        )}

        {screen === 'tournament' && (
          <TournamentScreen
            lang={lang}
            user={user}
            bracket={bracket}
            playerFighterId={tournamentFighterId}
            activeOnlineCupId={activeOnlineCupId}
            onSelectOnlineCup={(cupId) => setActiveOnlineCupId(cupId)}
            onSelectPlayerFighter={(fid) => setTournamentFighterId(fid)}
            onStartNewBracket={(fid, entries) => {
              const pname = user?.displayName || `You · ${getFighter(fid).name}`;
              setBracket(createTournamentBracket(fid, pname, entries));
            }}
            onLaunchMatch={handleTournamentMatchLaunch}
            onLaunchOnlineCupMatch={(ctx) => {
              setActiveOnlineCupId(ctx.tournamentId);
              setOnlineTournamentCtx(ctx);
              setScreen('online_lobby');
            }}
            onOpenOnlineLobby={() => setScreen('online_lobby')}
            onOpenLeaderboard={() => setScreen('leaderboard')}
            onSignIn={handleSignIn}
            onBack={() => setScreen('title')}
          />
        )}

        {screen === 'leaderboard' && (
          <LeaderboardScreen
            lang={lang}
            user={user}
            onOpenOnlineLobby={() => setScreen('online_lobby')}
            onOpenTournaments={() => setScreen('tournament')}
            onSignIn={handleSignIn}
            onBack={() => setScreen('title')}
          />
        )}

        {showOwnerMonitor && (
          <OwnerMonitorModal
            lang={lang}
            user={user}
            onSignIn={handleSignIn}
            onClose={() => setShowOwnerMonitor(false)}
          />
        )}
        </Suspense>
        <OfflineIndicator lang={lang} />
      </main>
    </ErrorBoundary>
  );
}
