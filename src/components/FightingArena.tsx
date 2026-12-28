import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Eye,
  Flame,
  Gamepad2,
  Home,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Target,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { soundEngine } from '../game/audio';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CombatSimulation,
  computeMatchGrade,
  createEmptyInput,
} from '../game/combatEngine';
import { formatKeyCode } from '../game/controls';
import { FIGHTERS, getFighter } from '../game/fighters';
import {
  DEFAULT_GAMEPAD_CONFIG,
  formatGamepadButton,
  GamepadPoller,
  mergeInputFrames,
  triggerGamepadRumble,
} from '../game/gamepad';
import { t } from '../game/i18n';
import { onlineClient } from '../game/onlineClient';
import { getStageFramePostData, renderArenaFrame } from '../game/renderer';
import { RollbackNetcodeEngine } from '../game/rollbackNetcode';
import { getStage } from '../game/stages';
import { createStage25D, Stage25DController } from '../game/three/stage25D';
import { WebGLPostProcessor } from '../game/webglPostProcess';
import { FighterPortrait } from './FighterPortrait';
import { MobileTouchController, TouchHoldKey, TouchTapAction } from './MobileTouchController';
import {
  ControlConfig,
  DifficultyLevel,
  GameMode,
  InputFrame,
  Language,
  MoveKind,
  TrainingDummyMode,
} from '../game/types';

interface FightingArenaProps {
  lang: Language;
  mode: GameMode;
  p1FighterId: string;
  p2FighterId: string;
  p1Label?: string;
  p2Label?: string;
  stageId: string;
  difficulty: DifficultyLevel;
  winStreak?: number;
  maxRounds: number;
  controls: ControlConfig;
  p1CustomCombo: MoveKind[];
  p2CustomCombo: MoveKind[];
  onlineLocalSlot?: 1 | 2;
  onlineRoomCode?: string;
  onlineIsRanked?: boolean;
  rankDelta?: { delta: number; newElo: number; tier: string; promoted: boolean } | null;
  muted: boolean;
  onToggleMute: () => void;
  onChangeDifficulty?: (diff: DifficultyLevel) => void;
  onToggleTouchControls?: () => void;
  onQuickSwitchFighters?: (p1Id: string, p2Id: string) => void;
  onOpenFighterSelect?: () => void;
  onOpenStudio: () => void;
  onExit: () => void;
  onMatchComplete?: (result: {
    winnerSlot: 1 | 2;
    p1RoundsWon: number;
    p2RoundsWon: number;
    maxCombo: number;
    p1FighterId: string;
  }) => void;
  onNextChallenger?: () => void;
  tournamentNextLabel?: string;
}

export const FightingArena: React.FC<FightingArenaProps> = ({
  lang,
  mode,
  p1FighterId,
  p2FighterId,
  p1Label,
  p2Label,
  stageId,
  difficulty,
  winStreak = 0,
  maxRounds,
  controls,
  p1CustomCombo,
  p2CustomCombo,
  onlineLocalSlot = 1,
  onlineRoomCode,
  onlineIsRanked = true,
  rankDelta,
  muted,
  onToggleMute,
  onChangeDifficulty,
  onToggleTouchControls,
  onQuickSwitchFighters,
  onOpenFighterSelect,
  onOpenStudio,
  onExit,
  onMatchComplete,
  onNextChallenger,
  tournamentNextLabel,
}) => {
  const arenaContainerRef = useRef<HTMLDivElement | null>(null);
  const threeMountRef = useRef<HTMLDivElement | null>(null);
  const arena3dRef = useRef<Stage25DController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<CombatSimulation | null>(null);

  // Direct DOM refs for 60fps bar updates without triggering React reconciliation
  const p1HpFillRef = useRef<HTMLDivElement | null>(null);
  const p1TrailFillRef = useRef<HTMLDivElement | null>(null);
  const p1ExFillRef = useRef<HTMLDivElement | null>(null);
  const p1BottomExRef = useRef<HTMLDivElement | null>(null);
  const p2HpFillRef = useRef<HTMLDivElement | null>(null);
  const p2TrailFillRef = useRef<HTMLDivElement | null>(null);
  const p2ExFillRef = useRef<HTMLDivElement | null>(null);
  const p2BottomExRef = useRef<HTMLDivElement | null>(null);

  // Discrete React HUD state (only updates on integer/phase transitions)
  const [hud, setHud] = useState({
    timer: 99,
    round: 1,
    p1RoundsWon: 0,
    p2RoundsWon: 0,
    p1Combo: 0,
    p1ComboDmg: 0,
    p2Combo: 0,
    p2ComboDmg: 0,
    p1ExReady: false,
    p2ExReady: false,
    p1Fury: false,
    p2Fury: false,
    p1Parries: 0,
    p2Parries: 0,
    matchGrade: 'A' as 'S+' | 'S' | 'A' | 'B',
    bannerText: 'ROUND 1',
    phase: 'intro' as 'intro' | 'fight' | 'ko' | 'match_over',
    winnerSlot: 0 as 0 | 1 | 2,
  });
  const [paused, setPaused] = useState(false);
  const [showMoveList, setShowMoveList] = useState(false);
  const [showFighterSwitch, setShowFighterSwitch] = useState(false);
  const [switchSlot, setSwitchSlot] = useState<1 | 2>(1);
  const [dummyMode, setDummyMode] = useState<TrainingDummyMode>('stand');
  const [infiniteEx, setInfiniteEx] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [showMobileDojoBar, setShowMobileDojoBar] = useState(false);
  const [manualTransparent, setManualTransparent] = useState<boolean | null>(null);
  const [onlinePeerLeft, setOnlinePeerLeft] = useState(false);
  const [onlinePing, setOnlinePing] = useState<number | null>(onlineClient.lastPingMs);
  const [useFallback2d, setUseFallback2d] = useState(false);
  const [rollbackStats, setRollbackStats] = useState<{ delay: number; rollbacks: number }>({
    delay: 2,
    rollbacks: 0,
  });
  const rollbackRef = useRef<RollbackNetcodeEngine>(new RollbackNetcodeEngine(10, 120, 2));
  const [onlineRematchVotes, setOnlineRematchVotes] = useState<{
    votes: number;
    needed: number;
    sent: boolean;
  }>({ votes: 0, needed: 2, sent: false });
  const dummyModeRef = useRef<TrainingDummyMode>('stand');
  dummyModeRef.current = dummyMode;
  const infiniteExRef = useRef(true);
  infiniteExRef.current = infiniteEx;
  const pausedRef = useRef(false);
  const maxComboRef = useRef(0);
  const matchReportedRef = useRef(false);

  const isLandscapeMobile = viewport.width > viewport.height && viewport.height <= 560;
  const isNarrowFolded = viewport.width <= 430;
  const isCompactHud = isLandscapeMobile || isNarrowFolded;
  const isUltraShortLandscape = viewport.width > viewport.height && viewport.height <= 310;
  const isMobileTouchViewport = Math.min(viewport.width, viewport.height) <= 560;
  const viewportAspect = viewport.width / Math.max(1, viewport.height);
  const useCoverCanvas = isLandscapeMobile && viewportAspect <= 2.95;
  const transparentPad = manualTransparent ?? (isFullscreen || isMobileTouchViewport);

  // Detect phone landscape orientation & fullscreen state automatically so touch controls turn transparent!
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const checkViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      checkViewport();
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const el = arenaContainerRef.current ?? document.documentElement;
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        }
        // Try locking phone screen to landscape for wide Street Fighter view (safe ignore on desktop/iOS)
        const orient = screen.orientation as unknown as { lock?: (o: string) => Promise<void> };
        await orient?.lock?.('landscape').catch(() => {});
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Browser/iframe sandbox blocked native fullscreen — toggle transparent wide-view mode instead
      setManualTransparent((prev) => !(prev ?? (isFullscreen || isMobileTouchViewport)));
    }
  }, [isFullscreen, isMobileTouchViewport]);

  // Key tracking refs
  const heldKeysRef = useRef<Set<string>>(new Set());
  const justPressedRef = useRef<Set<string>>(new Set());
  const touchInputRef = useRef<InputFrame>(createEmptyInput());
  const remoteHeldRef = useRef({ left: false, right: false, crouch: false, block: false });
  const remoteEdgeLatchRef = useRef({
    jump: false,
    dash: false,
    light: false,
    heavy: false,
    special1: false,
    special2: false,
    ultimate: false,
    customCombo: false,
  });
  const gamepadPollerRef = useRef<GamepadPoller>(new GamepadPoller());

  // Latest props in refs so RAF never tears down on prop updates
  const controlsRef = useRef(controls);
  controlsRef.current = controls;
  const onMatchCompleteRef = useRef(onMatchComplete);
  onMatchCompleteRef.current = onMatchComplete;

  const p1Def = getFighter(p1FighterId);
  const p2Def = getFighter(p2FighterId);
  const stageDef = getStage(stageId);
  const roundsNeeded = Math.ceil(maxRounds / 2);

  // Mirror playing / paused / gameover state to document.body.dataset.state
  useEffect(() => {
    if (hud.phase === 'match_over') {
      document.body.dataset.state = 'gameover';
    } else if (paused || showMoveList) {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [paused, showMoveList, hud.phase]);

  const keepPauseSwitcherRef = useRef(false);

  const initSimulation = useCallback(() => {
    const sim = new CombatSimulation({
      p1FighterId,
      p2FighterId,
      maxRounds,
      isTraining: mode === 'training',
      enableArenaOrbs: mode !== 'training' && mode !== 'online',
      difficulty,
      p1CustomCombo,
      p2CustomCombo,
      events: {
        onHit: (w) => {
          soundEngine.playHit(w);
          triggerGamepadRumble(w, controlsRef.current.gamepad ?? DEFAULT_GAMEPAD_CONFIG);
        },
        onSwing: (w) => soundEngine.playSwing(w),
        onPower: (el, sup, fid) => soundEngine.playPower(el, sup, fid),
        onPowerImpact: (fid, el, sup) => {
          soundEngine.playPowerImpact(fid, el, sup);
          triggerGamepadRumble(sup ? 'super' : 'heavy', controlsRef.current.gamepad ?? DEFAULT_GAMEPAD_CONFIG);
        },
        onClash: () => {
          soundEngine.playClash();
          triggerGamepadRumble('heavy', controlsRef.current.gamepad ?? DEFAULT_GAMEPAD_CONFIG);
        },
        onParry: () => {
          soundEngine.playParry();
          triggerGamepadRumble('heavy', controlsRef.current.gamepad ?? DEFAULT_GAMEPAD_CONFIG);
        },
        onOrbPickup: (orbType) => {
          soundEngine.playOrbPickup(orbType);
        },
        onDash: () => soundEngine.playDash(),
        onGong: (k) => soundEngine.playRoundGong(k),
      },
    });
    simRef.current = sim;
    rollbackRef.current.reset();
    maxComboRef.current = 0;
    matchReportedRef.current = false;
    const preserveSwitcher = keepPauseSwitcherRef.current;
    keepPauseSwitcherRef.current = false;
    pausedRef.current = preserveSwitcher;
    setPaused(preserveSwitcher);
    setShowMoveList(false);
    setShowFighterSwitch(preserveSwitcher);
    heldKeysRef.current.clear();
    justPressedRef.current.clear();
    setHud({
      timer: 99,
      round: 1,
      p1RoundsWon: 0,
      p2RoundsWon: 0,
      p1Combo: 0,
      p1ComboDmg: 0,
      p2Combo: 0,
      p2ComboDmg: 0,
      p1ExReady: mode === 'training',
      p2ExReady: false,
      p1Fury: false,
      p2Fury: false,
      p1Parries: 0,
      p2Parries: 0,
      matchGrade: 'A',
      bannerText: mode === 'training' ? '' : 'ROUND 1',
      phase: mode === 'training' ? 'fight' : 'intro',
      winnerSlot: 0,
    });
  }, [p1FighterId, p2FighterId, stageId, maxRounds, mode, difficulty, p1CustomCombo, p2CustomCombo]);

  useEffect(() => {
    initSimulation();
  }, [initSimulation]);

  // Swap active 3D fighter rigs or stage immediately if match changes without remounting WebGL context
  useEffect(() => {
    arena3dRef.current?.setMatch(p1FighterId, p2FighterId, stageDef);
  }, [p1FighterId, p2FighterId, stageDef]);

  // Subscribe to live WebSocket inputs & authoritative host snapshots without dropping the active room
  useEffect(() => {
    if (mode !== 'online') return;
    setOnlinePeerLeft(false);
    remoteHeldRef.current = { left: false, right: false, crouch: false, block: false };
    remoteEdgeLatchRef.current = {
      jump: false,
      dash: false,
      light: false,
      heavy: false,
      special1: false,
      special2: false,
      ultimate: false,
      customCombo: false,
    };
    onlineClient.subscribeMatch({
      onPing: (ms) => {
        setOnlinePing(ms);
        rollbackRef.current.setRttMs(ms);
      },
      onRemoteInput: (inp, _fromSlot, frame) => {
        if (typeof frame === 'number') {
          rollbackRef.current.receiveRemoteInput(frame, inp);
        }
        remoteHeldRef.current = {
          left: Boolean(inp.left),
          right: Boolean(inp.right),
          crouch: Boolean(inp.crouch),
          block: Boolean(inp.block),
        };
        const latch = remoteEdgeLatchRef.current;
        latch.jump = latch.jump || Boolean(inp.jump);
        latch.dash = latch.dash || Boolean(inp.dash);
        latch.light = latch.light || Boolean(inp.light);
        latch.heavy = latch.heavy || Boolean(inp.heavy);
        latch.special1 = latch.special1 || Boolean(inp.special1);
        latch.special2 = latch.special2 || Boolean(inp.special2);
        latch.ultimate = latch.ultimate || Boolean(inp.ultimate);
        latch.customCombo = latch.customCombo || Boolean(inp.customCombo);
      },
      onCombatSync: (syncState) => {
        if (onlineLocalSlot === 2 && simRef.current) {
          simRef.current.applyOnlineState(syncState);
        }
      },
      onRematchVote: (votes, needed) => {
        setOnlineRematchVotes((prev) => ({ ...prev, votes, needed }));
      },
      onMatchResult: (res) => {
        if (!matchReportedRef.current && simRef.current) {
          simRef.current.phase = 'match_over';
          simRef.current.winnerSlot = res.winnerSlot;
          simRef.current.p1RoundsWon = res.p1RoundsWon;
          simRef.current.p2RoundsWon = res.p2RoundsWon;
        }
      },
      onRematch: () => {
        remoteHeldRef.current = { left: false, right: false, crouch: false, block: false };
        remoteEdgeLatchRef.current = {
          jump: false,
          dash: false,
          light: false,
          heavy: false,
          special1: false,
          special2: false,
          ultimate: false,
          customCombo: false,
        };
        setOnlineRematchVotes({ votes: 0, needed: 2, sent: false });
        initSimulation();
      },
      onPeerLeft: () => {
        setOnlinePeerLeft(true);
      },
    });
    return () => {
      onlineClient.leaveRoom();
    };
  }, [mode, onlineLocalSlot, initSimulation]);

  // Unified keyboard listener with edge triggers & focus-loss release
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (simRef.current?.phase !== 'match_over') {
          if (showMoveList) {
            setShowMoveList(false);
            pausedRef.current = false;
            setPaused(false);
          } else {
            pausedRef.current = !pausedRef.current;
            setPaused(pausedRef.current);
          }
          heldKeysRef.current.clear();
        }
        return;
      }
      if (e.code === 'KeyM') {
        onToggleMute();
        return;
      }
      if (e.code === 'KeyR' && pausedRef.current && !showMoveList) {
        initSimulation();
        return;
      }
      if (!heldKeysRef.current.has(e.code)) {
        justPressedRef.current.add(e.code);
      }
      heldKeysRef.current.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeysRef.current.delete(e.code);
    };

    const clearKeys = () => {
      heldKeysRef.current.clear();
      justPressedRef.current.clear();
      touchInputRef.current.left = false;
      touchInputRef.current.right = false;
      touchInputRef.current.block = false;
      touchInputRef.current.crouch = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
    };
  }, [initSimulation, onToggleMute, showMoveList]);

  // Main 60Hz Simulation + Live 3D Cartoon Three.js Arena Loop (with automatic 2D Canvas fallback)
  useEffect(() => {
    let controller: Stage25DController | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let sceneCanvas: HTMLCanvasElement | null = null;
    let sceneCtx: CanvasRenderingContext2D | null = null;
    let postProcessor: WebGLPostProcessor | null = null;
    let ro: ResizeObserver | null = null;

    if (!useFallback2d) {
      const mountEl = threeMountRef.current;
      if (!mountEl) return;
      try {
        controller = createStage25D(mountEl, p1FighterId, p2FighterId, stageDef);
        arena3dRef.current = controller;
        controller.resize(mountEl.clientWidth || window.innerWidth, mountEl.clientHeight || window.innerHeight);
        ro = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry || !controller) return;
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) controller.resize(width, height);
        });
        ro.observe(mountEl);
      } catch {
        controller?.dispose();
        controller = null;
        arena3dRef.current = null;
        setUseFallback2d(true);
        return;
      }
    } else {
      const displayCanvas = canvasRef.current;
      if (!displayCanvas) return;
      try {
        const pp = new WebGLPostProcessor(displayCanvas, ARENA_WIDTH, ARENA_HEIGHT);
        if (pp.isReady()) {
          const off = document.createElement('canvas');
          off.width = ARENA_WIDTH;
          off.height = ARENA_HEIGHT;
          const octx = off.getContext('2d');
          if (octx) {
            postProcessor = pp;
            sceneCanvas = off;
            sceneCtx = octx;
          } else {
            pp.dispose();
          }
        } else {
          pp.dispose();
        }
      } catch {
        postProcessor?.dispose();
        postProcessor = null;
      }
      if (!postProcessor) {
        ctx = displayCanvas.getContext('2d');
        if (!ctx) return;
      }
    }

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let elapsed = 0;
    let lastHudSignature = '';
    let renderedPausedFrame = false;
    let onlineInputAccum = 0;
    let onlineSyncAccum = 0;
    let rollbackUiTimer = 0;
    let syncSeq = 1;
    let prevSentInputSig = '';

    const presentFrame = (sim: CombatSimulation, dt: number) => {
      if (controller) {
        controller.renderFrame(sim, dt, elapsed);
      } else if (postProcessor && sceneCanvas && sceneCtx) {
        renderArenaFrame(sceneCtx, sim, stageDef, elapsed);
        const post = getStageFramePostData(sim, stageDef);
        postProcessor.render(
          sceneCanvas,
          post.profile,
          post.pbr,
          post.lights,
          elapsed,
          post.parallaxNorm
        );
      } else if (ctx) {
        renderArenaFrame(ctx, sim, stageDef, elapsed);
      }
    };

    const readPlayerInput = (slot: 1 | 2, gpInput: InputFrame): InputFrame => {
      const bind = slot === 1 ? controlsRef.current.p1 : controlsRef.current.p2;
      const held = heldKeysRef.current;
      const edge = justPressedRef.current;
      const touch = slot === 1 ? touchInputRef.current : createEmptyInput();
      const kbTouch: InputFrame = {
        left: held.has(bind.left) || touch.left,
        right: held.has(bind.right) || touch.right,
        jump: edge.has(bind.jump) || touch.jump,
        crouch: held.has(bind.crouch) || touch.crouch,
        block: held.has(bind.block) || touch.block,
        dash: edge.has(bind.dash) || touch.dash,
        light: edge.has(bind.light) || touch.light,
        heavy: edge.has(bind.heavy) || touch.heavy,
        special1: edge.has(bind.special1) || touch.special1,
        special2: edge.has(bind.special2) || touch.special2,
        ultimate: edge.has(bind.ultimate) || touch.ultimate,
        customCombo: edge.has(bind.customCombo) || touch.customCombo,
      };
      return mergeInputFrames(kbTouch, gpInput);
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const sim = simRef.current;

      // Poll USB / Bluetooth controllers every frame (supports Start/Options pause & P1/P2 Local 2P!)
      const gpConfig = controlsRef.current.gamepad ?? DEFAULT_GAMEPAD_CONFIG;
      const gp = gamepadPollerRef.current.poll(gpConfig);

      if (sim && gp.pausePressed && sim.phase !== 'match_over') {
        pausedRef.current = !pausedRef.current;
        setPaused(pausedRef.current);
        setShowMoveList(false);
        heldKeysRef.current.clear();
      }

      if (sim) {
        if (!pausedRef.current || mode === 'online') {
          renderedPausedFrame = false;
          elapsed += dt;
          let p1In = readPlayerInput(1, gp.p1);
          let p2In = createEmptyInput();

          if (mode === 'local2p') {
            p2In = readPlayerInput(2, gp.p2);
          } else if (mode === 'online') {
            const rb = rollbackRef.current;
            const localIn = pausedRef.current ? createEmptyInput() : readPlayerInput(1, gp.p1);
            const { frame: taggedFrame, input: taggedLocal } = rb.recordLocalInput(localIn);
            onlineInputAccum += dt;
            const inputSig = `${Number(localIn.left)}${Number(localIn.right)}${Number(localIn.crouch)}${Number(localIn.block)}`;
            const hasEdge =
              localIn.jump ||
              localIn.dash ||
              localIn.light ||
              localIn.heavy ||
              localIn.special1 ||
              localIn.special2 ||
              localIn.ultimate ||
              localIn.customCombo;
            if (hasEdge || inputSig !== prevSentInputSig || onlineInputAccum >= 0.032) {
              onlineClient.sendCombatInput(taggedLocal, taggedFrame, rb.getStats().confirmedRemoteFrame);
              prevSentInputSig = inputSig;
              onlineInputAccum = 0;
            }

            // Rewind & resimulate if a late confirmed remote input differed from prediction!
            const rollbackPlan = rb.consumeRollbackPlan();
            if (rollbackPlan) {
              sim.applyOnlineState(rollbackPlan.snapshot);
              for (const rf of rollbackPlan.resimFrames) {
                const locF = rb.getLocalInputForFrame(rf);
                const remF = rb.getRemoteInputForFrame(rf);
                sim.step(1 / 60, onlineLocalSlot === 1 ? locF : remF, onlineLocalSlot === 1 ? remF : locF);
                rb.saveSnapshot(rf + 1, sim.exportOnlineState(rf + 1));
              }
            }

            const curFrame = rb.getCurrentFrame();
            rb.saveSnapshot(curFrame, sim.exportOnlineState(curFrame));
            const remoteIn: InputFrame = {
              ...rb.getRemoteInputForFrame(curFrame),
              ...remoteEdgeLatchRef.current,
            };
            remoteEdgeLatchRef.current = {
              jump: false,
              dash: false,
              light: false,
              heavy: false,
              special1: false,
              special2: false,
              ultimate: false,
              customCombo: false,
            };

            const simLocal = rb.getLocalInputForFrame(curFrame);
            if (onlineLocalSlot === 1) {
              p1In = hasEdge ? localIn : simLocal;
              p2In = remoteIn;
            } else {
              p1In = remoteIn;
              p2In = hasEdge ? localIn : simLocal;
            }
            rb.advanceFrame();

            rollbackUiTimer += dt;
            if (rollbackUiTimer >= 0.5) {
              rollbackUiTimer = 0;
              const st = rb.getStats();
              setRollbackStats({ delay: st.inputDelayFrames, rollbacks: st.rollbackCount });
            }
          } else if (mode === 'training') {
            sim.trainingInfiniteEx = infiniteExRef.current;
            p2In = sim.computeTrainingDummyInput(dummyModeRef.current, dt);
          } else {
            p2In = sim.computeAiInput(sim.p2, sim.p1, dt);
          }

          const prevPhase = sim.phase;
          const prevHitstop = sim.hitstopTimer;
          sim.step(dt, p1In, p2In);
          if (mode === 'online' && onlineLocalSlot === 1) {
            onlineSyncAccum += dt;
            const urgentSync = sim.phase !== prevPhase || (sim.hitstopTimer > prevHitstop && sim.hitstopTimer > 0);
            if (urgentSync || onlineSyncAccum >= 0.045) {
              onlineSyncAccum = 0;
              onlineClient.sendCombatSync(sim.exportOnlineState(syncSeq++));
            }
          }
          justPressedRef.current.clear();
          touchInputRef.current.jump = false;
          touchInputRef.current.dash = false;
          touchInputRef.current.light = false;
          touchInputRef.current.heavy = false;
          touchInputRef.current.special1 = false;
          touchInputRef.current.special2 = false;
          touchInputRef.current.ultimate = false;
          touchInputRef.current.customCombo = false;

          const localFighter = mode === 'online' && onlineLocalSlot === 2 ? sim.p2 : sim.p1;
          if (localFighter.comboCount > maxComboRef.current) {
            maxComboRef.current = localFighter.comboCount;
          }
          presentFrame(sim, dt);
        } else if (!renderedPausedFrame) {
          renderedPausedFrame = true;
          presentFrame(sim, dt);
        }

        // High-frequency DOM ref updates only when values change (zero wasted layout recalcs)
        const snap = sim.getSnapshot();
        const p1HpPct = `${Math.max(0, (snap.p1Hp / snap.p1MaxHp) * 100).toFixed(2)}%`;
        const p1TrailPct = `${Math.max(0, (snap.p1TrailHp / snap.p1MaxHp) * 100).toFixed(2)}%`;
        const p1ExPct = `${snap.p1Ex.toFixed(1)}%`;
        const p2HpPct = `${Math.max(0, (snap.p2Hp / snap.p2MaxHp) * 100).toFixed(2)}%`;
        const p2TrailPct = `${Math.max(0, (snap.p2TrailHp / snap.p2MaxHp) * 100).toFixed(2)}%`;
        const p2ExPct = `${snap.p2Ex.toFixed(1)}%`;

        if (p1HpFillRef.current && p1HpFillRef.current.style.width !== p1HpPct) {
          p1HpFillRef.current.style.width = p1HpPct;
        }
        if (p1TrailFillRef.current && p1TrailFillRef.current.style.width !== p1TrailPct) {
          p1TrailFillRef.current.style.width = p1TrailPct;
        }
        if (p1ExFillRef.current && p1ExFillRef.current.style.width !== p1ExPct) {
          p1ExFillRef.current.style.width = p1ExPct;
        }
        if (p1BottomExRef.current && p1BottomExRef.current.style.width !== p1ExPct) {
          p1BottomExRef.current.style.width = p1ExPct;
        }
        if (p2HpFillRef.current && p2HpFillRef.current.style.width !== p2HpPct) {
          p2HpFillRef.current.style.width = p2HpPct;
        }
        if (p2TrailFillRef.current && p2TrailFillRef.current.style.width !== p2TrailPct) {
          p2TrailFillRef.current.style.width = p2TrailPct;
        }
        if (p2ExFillRef.current && p2ExFillRef.current.style.width !== p2ExPct) {
          p2ExFillRef.current.style.width = p2ExPct;
        }
        if (p2BottomExRef.current && p2BottomExRef.current.style.width !== p2ExPct) {
          p2BottomExRef.current.style.width = p2ExPct;
        }

        const sig = `${snap.timer}|${snap.round}|${snap.p1RoundsWon}|${snap.p2RoundsWon}|${snap.p1Combo}|${snap.p2Combo}|${snap.p1Ex >= 100}|${snap.p2Ex >= 100}|${snap.p1Fury}|${snap.p2Fury}|${snap.p1Parries}|${snap.p2Parries}|${snap.bannerText}|${snap.phase}|${snap.winnerSlot}`;
        if (sig !== lastHudSignature) {
          lastHudSignature = sig;
          const localIsP2 = mode === 'online' && onlineLocalSlot === 2;
          const playerWon = localIsP2 ? snap.winnerSlot === 2 : snap.winnerSlot === 1;
          const matchGrade =
            snap.phase === 'match_over'
              ? computeMatchGrade({
                  won: playerWon,
                  roundsWon: localIsP2 ? snap.p2RoundsWon : snap.p1RoundsWon,
                  roundsLost: localIsP2 ? snap.p1RoundsWon : snap.p2RoundsWon,
                  maxCombo: maxComboRef.current,
                  parries: localIsP2 ? snap.p2Parries : snap.p1Parries,
                  remainingHpRatio: localIsP2
                    ? snap.p2Hp / Math.max(1, snap.p2MaxHp)
                    : snap.p1Hp / Math.max(1, snap.p1MaxHp),
                })
              : 'A';
          setHud({
            timer: snap.timer,
            round: snap.round,
            p1RoundsWon: snap.p1RoundsWon,
            p2RoundsWon: snap.p2RoundsWon,
            p1Combo: snap.p1Combo,
            p1ComboDmg: snap.p1ComboDmg,
            p2Combo: snap.p2Combo,
            p2ComboDmg: snap.p2ComboDmg,
            p1ExReady: snap.p1Ex >= 100,
            p2ExReady: snap.p2Ex >= 100,
            p1Fury: snap.p1Fury,
            p2Fury: snap.p2Fury,
            p1Parries: snap.p1Parries,
            p2Parries: snap.p2Parries,
            matchGrade,
            bannerText: snap.bannerText,
            phase: snap.phase,
            winnerSlot: snap.winnerSlot,
          });
        }

        if (snap.phase === 'match_over' && !matchReportedRef.current && snap.winnerSlot !== 0) {
          matchReportedRef.current = true;
          if (mode === 'online' && onlineLocalSlot === 1) {
            onlineClient.sendMatchResult(snap.winnerSlot, snap.p1RoundsWon, snap.p2RoundsWon);
          }
          onMatchCompleteRef.current?.({
            winnerSlot: snap.winnerSlot,
            p1RoundsWon: snap.p1RoundsWon,
            p2RoundsWon: snap.p2RoundsWon,
            maxCombo: maxComboRef.current,
            p1FighterId,
          });
        }
      }

      if (disposed) return;
      if (controller?.isSoftwareGl) {
        timerId = controller.afterDraw(() => frame(performance.now()));
      } else {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
      ro?.disconnect();
      if (arena3dRef.current === controller) {
        arena3dRef.current = null;
      }
      controller?.dispose();
      postProcessor?.dispose();
      postProcessor = null;
    };
    // Match fighter changes are handled live by setMatch() without tearing down WebGL context
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, onlineLocalSlot, stageDef, useFallback2d]);

  const setTouchHold = useCallback((key: TouchHoldKey, val: boolean) => {
    touchInputRef.current[key] = val;
  }, []);
  const triggerTouchAction = useCallback((key: TouchTapAction) => {
    touchInputRef.current[key] = true;
  }, []);

  const openMoveGuide = () => {
    pausedRef.current = true;
    setShowMoveList(true);
  };

  const closeMoveGuide = () => {
    setShowMoveList(false);
    if (!paused) pausedRef.current = false;
  };

  const p1B = controls.p1;
  const isAr = lang === 'ar';

  return (
    <div
      ref={arenaContainerRef}
      data-transparent-pad={transparentPad ? 'true' : 'false'}
      className="relative w-full h-full flex items-center justify-center overflow-hidden select-none"
      style={{
        background: `linear-gradient(180deg, ${stageDef.skyTop} 0%, ${stageDef.skyMid} 52%, ${stageDef.floorBottom} 100%)`,
      }}
    >
      {/* Live 3D Cartoon Fighting Arena (auto-fallback to 2D Canvas if WebGL unavailable) */}
      {useFallback2d ? (
        <canvas
          ref={canvasRef}
          width={ARENA_WIDTH}
          height={ARENA_HEIGHT}
          className={`relative z-10 block w-full h-full max-w-full max-h-full ${
            useCoverCanvas ? 'object-cover object-[50%_76%]' : 'object-contain'
          }`}
        />
      ) : (
        <div
          ref={threeMountRef}
          className="absolute inset-0 z-10 w-full h-full"
        />
      )}

      {/* World-Matched Street Fighter Arcade HUD Overlay */}
      <div
        className={`absolute inset-0 z-20 pointer-events-none flex flex-col justify-between ${
          isUltraShortLandscape
            ? 'px-2 pt-[max(0.125rem,env(safe-area-inset-top))] pb-[max(0.125rem,env(safe-area-inset-bottom))]'
            : isCompactHud
              ? 'px-2 pt-[max(0.45rem,env(safe-area-inset-top))] pb-[max(0.45rem,env(safe-area-inset-bottom))]'
              : 'p-2.5 sm:p-4'
        }`}
      >
        {/* TOP HUD: P1 Vitality | Round Timer | P2 Vitality + Controls/Pause */}
        <div className={`w-full max-w-[1380px] mx-auto flex flex-col ${isCompactHud ? 'gap-0.5' : 'gap-1'}`}>
          <div className={`flex items-start ${isCompactHud ? 'gap-1.5' : 'gap-2 sm:gap-3'}`} dir="ltr">
            {/* P1 Portrait + Twin-Wing Vitality + Round Orbs + Segmented EX */}
            <div className={`flex-1 flex items-center ${isCompactHud ? 'gap-1.5' : 'gap-2 sm:gap-3'}`}>
              <div
                className={`${
                  isUltraShortLandscape
                    ? 'w-8 h-8'
                    : isCompactHud
                      ? 'w-10 h-10'
                      : 'w-14 h-14 sm:w-[70px] sm:h-[70px]'
                } rounded-sm overflow-hidden border-2 shrink-0 relative bg-[#0B0F1A]`}
                style={{
                  borderColor: p1Def.palette.primary,
                  boxShadow: `0 0 14px ${p1Def.palette.primary}66, inset 0 0 0 1px rgba(255,255,255,0.22), 0 3px 0 #090B10`,
                }}
              >
                <FighterPortrait
                  fighter={p1Def}
                  alt={p1Def.name}
                  className="w-full h-full object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2 bg-gradient-to-t from-black/65 to-transparent" />
              </div>

              <div className="flex-1 min-w-0">
                <div className={`flex items-baseline justify-between ${isCompactHud ? 'mb-0.5' : 'mb-1'}`}>
                  <div className="flex items-baseline gap-1.5 truncate">
                    <span
                      className={`font-display italic font-black uppercase text-white hud-stroke-sm tracking-wider leading-none ${
                        isUltraShortLandscape
                          ? 'text-xs'
                          : isCompactHud
                            ? 'text-sm'
                            : 'text-lg sm:text-2xl'
                      }`}
                    >
                      {p1Label || p1Def.name}
                    </span>
                    {!isLandscapeMobile && (
                      <span className="hidden md:inline text-[11px] font-extrabold uppercase tracking-wide text-amber-300 hud-stroke-sm">
                        {isAr ? p1Def.titleAr : p1Def.title}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {Array.from({ length: roundsNeeded }).map((_, i) => (
                      <span
                        key={i}
                        className={`${
                          isCompactHud ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'
                        } rotate-45 border-[1.5px] border-[#090B10] ${
                          i < hud.p1RoundsWon
                            ? 'bg-gradient-to-br from-yellow-200 via-amber-400 to-orange-500 shadow-[0_0_10px_#F59E0B]'
                            : 'bg-slate-900/90'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Street Fighter Skewed Metallic Vitality Bar (slants inward toward timer) */}
                <div
                  className={`${
                    isUltraShortLandscape
                      ? 'h-2.5 border'
                      : isCompactHud
                        ? 'h-3.5 border-[1.5px]'
                        : 'h-5 sm:h-[26px] border-[2.5px]'
                  } bg-[#111520]/90 border-[#090B10] ${
                    hud.p1Fury
                      ? 'ring-2 ring-orange-400 shadow-[0_0_16px_rgba(249,115,22,0.85),0_3px_0_#090B10]'
                      : 'ring-1 ring-amber-400/75 shadow-[0_3px_0_#090B10]'
                  } -skew-x-12 overflow-hidden relative`}
                >
                  <div
                    ref={p1TrailFillRef}
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-700 to-rose-500 transition-none"
                    style={{ width: '100%' }}
                  />
                  <div
                    ref={p1HpFillRef}
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-amber-500 via-yellow-400 to-lime-400"
                    style={{ width: '100%' }}
                  />
                  <div className="absolute inset-x-0 top-0 h-[36%] bg-white/30 pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-[18%] bg-black/25 pointer-events-none" />
                </div>

                {/* Player Tag + Segmented EX Gauge */}
                <div className={`${isCompactHud ? 'mt-0.5 gap-1' : 'mt-1 gap-2'} flex items-center`}>
                  <span
                    className={`font-display italic font-black tracking-wider leading-none shrink-0 hud-stroke-sm ${
                      isUltraShortLandscape ? 'text-[9px]' : isCompactHud ? 'text-[10px]' : 'text-xs sm:text-sm'
                    } text-sky-300`}
                  >
                    {isCompactHud ? 'P1' : 'PLAYER 1'}
                  </span>
                  <div
                    className={`flex-1 ${
                      isCompactHud ? 'h-1.5' : 'h-2.5'
                    } bg-[#0B0F1A]/90 border border-[#090B10] ring-1 ring-sky-400/45 -skew-x-12 overflow-hidden relative`}
                  >
                    <div
                      ref={p1ExFillRef}
                      className={`h-full ${
                        hud.p1ExReady
                          ? 'bg-gradient-to-r from-amber-400 via-yellow-200 to-amber-400'
                          : 'bg-gradient-to-r from-sky-600 via-cyan-400 to-cyan-200'
                      }`}
                      style={{ width: '30%' }}
                    />
                    <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                      <div className="border-r border-[#090B10]/85" />
                      <div className="border-r border-[#090B10]/85" />
                      <div className="border-r border-[#090B10]/85" />
                      <div />
                    </div>
                  </div>
                  <span
                    className={`font-display italic ${
                      isCompactHud ? 'text-[9px]' : 'text-xs'
                    } font-black tracking-wider hud-stroke-sm leading-none shrink-0 ${
                      hud.p1ExReady ? 'text-amber-300' : 'text-cyan-300'
                    }`}
                  >
                    {hud.p1ExReady ? (isCompactHud ? 'MAX' : 'SUPER!') : 'EX'}
                  </span>
                </div>
              </div>
            </div>

            {/* CENTER METALLIC STREET FIGHTER TIMER */}
            <div className="flex flex-col items-center shrink-0 px-0.5 sm:px-1.5">
                <div
                  className={`${
                    isUltraShortLandscape
                      ? 'px-2 py-0.5 min-w-[38px] border'
                      : isCompactHud
                        ? 'px-2 py-0.5 min-w-[44px] border-[1.5px]'
                        : 'px-3.5 py-1 min-w-[70px] border-2'
                  } bg-gradient-to-b from-[#1A2236] to-[#080B13] border-amber-400 rounded-md shadow-[0_3px_0_#090B10,0_0_14px_rgba(245,158,11,0.35)] text-center`}
                >
                  <div
                    className={`font-display italic ${
                      isUltraShortLandscape
                        ? 'text-base'
                        : isCompactHud
                          ? 'text-xl'
                          : 'text-3xl sm:text-4xl'
                    } font-black text-amber-300 hud-stroke-sm tabular-nums leading-none`}
                  >
                    {mode === 'training' ? '∞' : String(hud.timer).padStart(2, '0')}
                  </div>
                </div>
              {(!isNarrowFolded || isLandscapeMobile) && (
                <div className="flex items-center gap-1 mt-0.5">
                  <span
                    className={`font-display italic ${
                      isUltraShortLandscape ? 'text-[8px]' : 'text-[10px] sm:text-xs'
                    } font-extrabold tracking-widest text-white hud-stroke-sm leading-none`}
                  >
                    {mode === 'training' ? 'TRAINING' : `ROUND ${hud.round}`}
                  </span>
                  {mode === 'arcade' && (
                    <span
                      className={`px-1 py-0.2 rounded text-[8px] sm:text-[9px] font-black uppercase border ${
                        difficulty === 'champion'
                          ? 'bg-rose-600/85 border-rose-300 text-white'
                          : difficulty === 'fighter'
                            ? 'bg-amber-500/85 border-amber-200 text-slate-950'
                            : 'bg-emerald-500/85 border-emerald-200 text-slate-950'
                      }`}
                    >
                      {t(lang, difficulty)}
                    </span>
                  )}
                  {winStreak >= 1 && mode === 'arcade' && (
                    <span className="px-1 py-0.2 rounded bg-orange-600/85 border border-amber-300 text-[8px] sm:text-[9px] font-black text-white flex items-center gap-0.5 tabular-nums">
                      <Flame className="w-2.5 h-2.5 text-yellow-300" />
                      {winStreak}
                    </span>
                  )}
                  {mode === 'online' && (
                    <span
                      data-testid="online-live-badge"
                      className={`px-1.5 py-0.2 rounded border text-[8px] sm:text-[9px] font-black flex items-center gap-1 tabular-nums ${
                        onlineIsRanked
                          ? 'bg-amber-950/90 border-amber-400/80 text-amber-300'
                          : 'bg-emerald-950/90 border-emerald-400/70 text-emerald-300'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          onlineIsRanked ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                      />
                      <span>
                        {onlineIsRanked ? 'RANKED' : 'CASUAL'} ·{' '}
                        {onlineRoomCode || onlineClient.activeRoomCode || 'LIVE'} ·{' '}
                        {isAr ? `أنت P${onlineLocalSlot}` : lang === 'fr' ? `VOUS J${onlineLocalSlot}` : `YOU P${onlineLocalSlot}`}
                        {onlinePing !== null ? ` · ${onlinePing}ms` : ''}
                        {` · RB:${rollbackStats.delay}f`}
                        {rollbackStats.rollbacks > 0 ? ` (${rollbackStats.rollbacks})` : ''}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* P2 Portrait + Twin-Wing Vitality + Round Orbs + Segmented EX */}
            <div className={`flex-1 flex items-center ${isLandscapeMobile ? 'gap-1.5' : 'gap-2 sm:gap-3'} flex-row-reverse`}>
              <div
                className={`${
                  isUltraShortLandscape
                    ? 'w-8 h-8'
                    : isCompactHud
                      ? 'w-10 h-10'
                      : 'w-14 h-14 sm:w-[70px] sm:h-[70px]'
                } rounded-sm overflow-hidden border-2 shrink-0 relative bg-[#0B0F1A]`}
                style={{
                  borderColor: p2Def.palette.primary,
                  boxShadow: `0 0 14px ${p2Def.palette.primary}66, inset 0 0 0 1px rgba(255,255,255,0.22), 0 3px 0 #090B10`,
                }}
              >
                <FighterPortrait
                  fighter={p2Def}
                  alt={p2Def.name}
                  className="w-full h-full object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2 bg-gradient-to-t from-black/65 to-transparent" />
              </div>

              <div className="flex-1 min-w-0">
                <div className={`flex items-baseline justify-between ${isLandscapeMobile ? 'mb-0.5' : 'mb-1'} flex-row-reverse`}>
                  <div className="flex items-baseline gap-1.5 truncate flex-row-reverse">
                    <span
                      className={`font-display italic font-black uppercase text-white hud-stroke-sm tracking-wider leading-none ${
                        isUltraShortLandscape
                          ? 'text-xs'
                          : isLandscapeMobile
                            ? 'text-sm'
                            : 'text-lg sm:text-2xl'
                      }`}
                    >
                      {p2Label || p2Def.name}
                    </span>
                    {!isLandscapeMobile && (
                      <span className="hidden md:inline text-[11px] font-extrabold uppercase tracking-wide text-sky-300 hud-stroke-sm">
                        {isAr ? p2Def.titleAr : p2Def.title}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {Array.from({ length: roundsNeeded }).map((_, i) => (
                      <span
                        key={i}
                        className={`${
                          isCompactHud ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'
                        } rotate-45 border-[1.5px] border-[#090B10] ${
                          i < hud.p2RoundsWon
                            ? 'bg-gradient-to-br from-yellow-200 via-amber-400 to-orange-500 shadow-[0_0_10px_#F59E0B]'
                            : 'bg-slate-900/90'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Street Fighter Skewed Metallic Vitality Bar (slants inward opposite P1) */}
                <div
                  className={`${
                    isUltraShortLandscape
                      ? 'h-2.5 border'
                      : isCompactHud
                        ? 'h-3.5 border-[1.5px]'
                        : 'h-5 sm:h-[26px] border-[2.5px]'
                  } bg-[#111520]/90 border-[#090B10] ${
                    hud.p2Fury
                      ? 'ring-2 ring-orange-400 shadow-[0_0_16px_rgba(249,115,22,0.85),0_3px_0_#090B10]'
                      : 'ring-1 ring-amber-400/75 shadow-[0_3px_0_#090B10]'
                  } skew-x-12 overflow-hidden relative`}
                >
                  <div
                    ref={p2TrailFillRef}
                    className="absolute inset-y-0 right-0 bg-gradient-to-l from-red-700 to-rose-500 transition-none"
                    style={{ width: '100%' }}
                  />
                  <div
                    ref={p2HpFillRef}
                    className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-500 via-yellow-400 to-lime-400"
                    style={{ width: '100%' }}
                  />
                  <div className="absolute inset-x-0 top-0 h-[36%] bg-white/30 pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-[18%] bg-black/25 pointer-events-none" />
                </div>

                <div className={`${isCompactHud ? 'mt-0.5 gap-1' : 'mt-1 gap-2'} flex items-center flex-row-reverse`}>
                  <span
                    className={`font-display italic font-black tracking-wider leading-none shrink-0 hud-stroke-sm ${
                      isUltraShortLandscape ? 'text-[9px]' : isCompactHud ? 'text-[10px]' : 'text-xs sm:text-sm'
                    } text-rose-400`}
                  >
                    {mode === 'local2p' || mode === 'online'
                      ? isCompactHud
                        ? 'P2'
                        : 'PLAYER 2'
                      : mode === 'training'
                        ? 'DUMMY'
                        : 'CPU'}
                  </span>
                  <div
                    className={`flex-1 ${
                      isCompactHud ? 'h-1.5' : 'h-2.5'
                    } bg-[#0B0F1A]/90 border border-[#090B10] ring-1 ring-sky-400/45 skew-x-12 overflow-hidden flex justify-end relative`}
                  >
                    <div
                      ref={p2ExFillRef}
                      className={`h-full ${
                        hud.p2ExReady
                          ? 'bg-gradient-to-l from-amber-400 via-yellow-200 to-amber-400'
                          : 'bg-gradient-to-l from-sky-600 via-cyan-400 to-cyan-200'
                      }`}
                      style={{ width: '30%' }}
                    />
                    <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                      <div className="border-r border-[#090B10]/85" />
                      <div className="border-r border-[#090B10]/85" />
                      <div className="border-r border-[#090B10]/85" />
                      <div />
                    </div>
                  </div>
                  <span
                    className={`font-display italic ${
                      isCompactHud ? 'text-[9px]' : 'text-xs'
                    } font-black tracking-wider hud-stroke-sm leading-none shrink-0 ${
                      hud.p2ExReady ? 'text-amber-300' : 'text-cyan-300'
                    }`}
                  >
                    {hud.p2ExReady ? (isCompactHud ? 'MAX' : 'SUPER!') : 'EX'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Narrow portrait round & difficulty strip directly beneath the top bars */}
          {isNarrowFolded && !isLandscapeMobile && (
            <div className="flex items-center justify-center gap-1.5 py-0.5" dir="ltr">
              <span className="font-display italic text-[10px] font-extrabold tracking-widest text-white hud-stroke-sm leading-none">
                {mode === 'training' ? 'TRAINING' : `ROUND ${hud.round}`}
              </span>
              {mode === 'arcade' && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase border ${
                    difficulty === 'champion'
                      ? 'bg-rose-600/85 border-rose-300 text-white'
                      : difficulty === 'fighter'
                        ? 'bg-amber-500/85 border-amber-200 text-slate-950'
                        : 'bg-emerald-500/85 border-emerald-200 text-slate-950'
                  }`}
                >
                  {t(lang, difficulty)}
                </span>
              )}
              {winStreak >= 1 && mode === 'arcade' && (
                <span className="px-1.5 py-0.2 rounded bg-orange-600/85 border border-amber-300 text-[9px] font-black text-white flex items-center gap-0.5 tabular-nums">
                  <Flame className="w-2.5 h-2.5 text-yellow-300" />
                  {winStreak}
                </span>
              )}
              {mode === 'online' && (
                <span
                  className={`px-1.5 py-0.2 rounded border text-[9px] font-black flex items-center gap-1 tabular-nums ${
                    onlineIsRanked
                      ? 'bg-amber-950/90 border-amber-400/80 text-amber-300'
                      : 'bg-emerald-950/90 border-emerald-400/70 text-emerald-300'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      onlineIsRanked ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                  <span>
                    {onlineIsRanked ? 'RANKED' : 'CASUAL'} ·{' '}
                    {onlineRoomCode || onlineClient.activeRoomCode || 'LIVE'} · P{onlineLocalSlot}
                    {onlinePing !== null ? ` · ${onlinePing}ms` : ''}
                  </span>
                </span>
              )}
            </div>
          )}

          {/* CLEAR ARENA UTILITY TOOLBAR: Compact Translucent Circles on Mobile Landscape, Full Bar on Desktop */}
          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-1 sm:gap-2">
            {mode === 'training' ? (
              isLandscapeMobile && !showMobileDojoBar ? (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="dojo-mobile-toggle"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowMobileDojoBar(true);
                  }}
                  className="h-6 px-2.5 rounded-full bg-emerald-950/55 border border-emerald-400/55 text-[10px] font-extrabold text-emerald-200 flex items-center gap-1"
                >
                  <Target className="w-3 h-3" />
                  <span>{isAr ? 'الدمية' : 'Dummy'}</span>
                </button>
              ) : (
                <div
                  data-testid="training-dojo-bar"
                  dir={isAr ? 'rtl' : 'ltr'}
                  className={`flex flex-wrap items-center gap-1 rounded-full sm:rounded-lg px-2 py-0.5 sm:py-1 ${
                    isLandscapeMobile
                      ? 'bg-[#090F18]/68 border border-emerald-400/50'
                      : 'bg-[#090F18]/92 border border-emerald-500/60 shadow-[0_2px_0_#05070C]'
                  }`}
                >
                  <span className="text-[10px] sm:text-[11px] font-extrabold text-emerald-300 flex items-center gap-1 px-1">
                    <Target className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>{isAr ? 'الدمية:' : 'Dummy:'}</span>
                  </span>
                  {(
                    [
                      { id: 'stand', ar: 'ساكن', en: 'Stand' },
                      { id: 'block', ar: 'دفاع', en: 'Guard' },
                      { id: 'jump', ar: 'قفز', en: 'Jump' },
                      { id: 'cpu', ar: 'يحارب', en: 'CPU' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      tabIndex={-1}
                      data-testid={`dojo-dummy-${opt.id}`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setDummyMode(opt.id);
                      }}
                      className={`px-1.5 sm:px-2 py-0.5 rounded-full sm:rounded text-[10px] sm:text-[11px] font-bold transition-colors ${
                        dummyMode === opt.id
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800/80 text-slate-200 hover:text-white'
                      }`}
                    >
                      {isAr ? opt.ar : opt.en}
                    </button>
                  ))}

                  <span className="w-px h-3.5 bg-slate-700 mx-0.5" />

                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="dojo-toggle-ex"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setInfiniteEx((v) => !v);
                    }}
                    className={`px-1.5 sm:px-2 py-0.5 rounded-full sm:rounded text-[10px] sm:text-[11px] font-bold transition-colors ${
                      infiniteEx
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800/80 text-slate-200 hover:text-white'
                    }`}
                  >
                    {isAr ? 'سوبر ∞' : 'EX ∞'}
                  </button>

                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="dojo-reset-pos"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      simRef.current?.resetTrainingPositions();
                    }}
                    className="px-1.5 sm:px-2 py-0.5 rounded-full sm:rounded bg-sky-600/85 hover:bg-sky-500 text-white text-[10px] sm:text-[11px] font-bold flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {!isLandscapeMobile && <span>{isAr ? 'إعادة تموضع' : 'Reset'}</span>}
                  </button>

                  {isLandscapeMobile && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Close dummy bar"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setShowMobileDojoBar(false);
                      }}
                      className="w-5 h-5 rounded-full bg-slate-800/80 text-slate-300 flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-1 sm:gap-1.5">
              {onToggleTouchControls && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="btn-toggle-pad"
                  aria-label={controls.touchControls ? (isAr ? 'إخفاء الأزرار' : 'Hide Pad') : (isAr ? 'إظهار الأزرار' : 'Show Pad')}
                  title={controls.touchControls ? (isAr ? 'إخفاء الأزرار' : 'Hide Pad') : (isAr ? 'إظهار الأزرار' : 'Show Pad')}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleTouchControls();
                  }}
                  className={
                    isLandscapeMobile
                      ? `w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                          controls.touchControls
                            ? 'bg-amber-400/35 border-amber-200/70 text-amber-100'
                            : 'bg-slate-950/35 border-white/30 text-slate-200'
                        }`
                      : `px-2 sm:px-2.5 h-7 sm:h-8 rounded-lg border text-[11px] sm:text-xs font-bold flex items-center gap-1 shadow-[0_2px_0_#090B10] transition-colors ${
                          controls.touchControls
                            ? 'bg-amber-500/90 border-amber-200 text-slate-950'
                            : 'bg-[#0D121D]/90 border-slate-600 hover:border-amber-400 text-slate-100'
                        }`
                  }
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  {!isLandscapeMobile && (
                    <span className="hidden sm:inline">
                      {isAr
                        ? controls.touchControls
                          ? 'إخفاء الأزرار'
                          : 'إظهار الأزرار'
                        : controls.touchControls
                          ? 'Hide Pad'
                          : 'Show Pad'}
                    </span>
                  )}
                </button>
              )}

              {controls.touchControls && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="btn-transparent-pad"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setManualTransparent((prev) => !(prev ?? (isFullscreen || isMobileTouchViewport)));
                  }}
                  className={
                    isLandscapeMobile
                      ? `w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                          transparentPad
                            ? 'bg-cyan-400/35 border-cyan-200/75 text-cyan-100'
                            : 'bg-slate-950/35 border-white/30 text-slate-200'
                        }`
                      : `px-2 sm:px-2.5 h-7 sm:h-8 rounded-lg border text-[11px] sm:text-xs font-bold flex items-center gap-1 shadow-[0_2px_0_#090B10] transition-colors ${
                          transparentPad
                            ? 'bg-cyan-500/85 border-cyan-200 text-slate-950'
                            : 'bg-[#0D121D]/90 border-slate-600 hover:border-cyan-400 text-slate-100'
                        }`
                  }
                  aria-label={isAr ? 'شفافية أزرار التحكم (أنالوغ ودوائر)' : 'Toggle transparent analog & circular controls'}
                  title={isAr ? 'شفاف / أنالوغ ودوائر' : 'Transparent Analog Pad'}
                >
                  <Eye className="w-3.5 h-3.5" />
                  {!isLandscapeMobile && <span className="hidden md:inline">{isAr ? 'شفاف · أنالوغ' : 'Analog Ghost'}</span>}
                </button>
              )}

              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-fullscreen"
                onClick={(e) => {
                  e.currentTarget.blur();
                  void handleToggleFullscreen();
                }}
                className={
                  isLandscapeMobile
                    ? `w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                        isFullscreen
                          ? 'bg-emerald-400/45 border-emerald-200 text-white'
                          : 'bg-slate-950/35 border-white/35 text-slate-100'
                      }`
                    : `px-2 sm:px-2.5 h-7 sm:h-8 rounded-lg border text-[11px] sm:text-xs font-bold flex items-center gap-1 shadow-[0_2px_0_#090B10] transition-colors ${
                        isFullscreen
                          ? 'bg-emerald-500 border-emerald-200 text-slate-950'
                          : 'bg-[#0D121D]/90 border-slate-600 hover:border-amber-400 text-slate-100'
                      }`
                }
                aria-label={isAr ? 'ملء الشاشة' : 'Toggle Fullscreen'}
                title={isAr ? 'ملء الشاشة (Plein Écran)' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {!isLandscapeMobile && <span className="hidden md:inline">{isAr ? 'ملء الشاشة' : 'Fullscreen'}</span>}
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-move-guide"
                aria-label={isAr ? 'دليل الحركات' : 'Moves'}
                title={isAr ? 'دليل الحركات' : 'Moves'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  openMoveGuide();
                }}
                className={
                  isLandscapeMobile
                    ? 'w-6 h-6 rounded-full bg-slate-950/35 border border-sky-300/45 text-sky-200 flex items-center justify-center'
                    : 'px-2 sm:px-2.5 h-7 sm:h-8 rounded-lg bg-[#0D121D]/90 border border-sky-500/70 hover:border-sky-300 text-sky-200 text-[11px] sm:text-xs font-bold flex items-center gap-1 shadow-[0_2px_0_#090B10]'
                }
              >
                <BookOpen className="w-3.5 h-3.5" />
                {!isLandscapeMobile && <span className="hidden sm:inline">{isAr ? 'الحركات' : 'Moves'}</span>}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className={
                  isLandscapeMobile
                    ? 'w-6 h-6 rounded-full bg-slate-950/35 border border-white/30 flex items-center justify-center text-slate-200'
                    : 'w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#0D121D]/90 border border-slate-700 hover:border-amber-400 flex items-center justify-center text-slate-200 shadow-[0_2px_0_#090B10]'
                }
                aria-label={muted ? 'Unmute [M]' : 'Mute [M]'}
                title="Mute [M]"
              >
                {muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                )}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  pausedRef.current = !pausedRef.current;
                  setPaused(pausedRef.current);
                }}
                className={
                  isLandscapeMobile
                    ? 'w-6 h-6 rounded-full bg-slate-950/35 border border-white/30 flex items-center justify-center text-slate-200'
                    : 'w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#0D121D]/90 border border-slate-700 hover:border-amber-400 flex items-center justify-center text-slate-200 shadow-[0_2px_0_#090B10]'
                }
                aria-label="Pause [P]"
                title="Pause [P]"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* MID-SIDE DYNAMIC COMBO COUNTERS & ROUND BANNER */}
        <div className="relative flex-1 flex items-center justify-center">
          {mode === 'online' && onlinePeerLeft && (
            <div
              data-testid="online-peer-left-banner"
              className="pointer-events-auto absolute top-3 px-4 py-2 rounded-xl bg-rose-950/90 border border-rose-400 text-xs sm:text-sm font-bold text-rose-100 flex items-center gap-3 shadow-lg"
            >
              <span>{isAr ? 'انقطع اتصال الخصم من الغرفة' : 'Opponent left the online room'}</span>
              <button
                type="button"
                onClick={onExit}
                className="px-2.5 py-1 rounded bg-rose-500 text-white font-black text-xs"
              >
                {t(lang, 'exitToMenu')}
              </button>
            </div>
          )}

          {hud.p1Combo >= 2 && (
            <div className="absolute left-3 sm:left-8 top-6 text-left -rotate-6 -skew-x-12" dir="ltr">
              <div className="px-3 py-0.5 bg-[#090B10]/85 border-l-4 border-amber-400 shadow-[0_4px_0_#05070C]">
                <div className="font-display italic text-4xl sm:text-6xl font-black text-amber-400 hud-stroke leading-none tabular-nums">
                  {hud.p1Combo} HIT!
                </div>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="inline-block px-2 py-0.5 bg-amber-500 text-slate-950 font-mono text-xs sm:text-sm font-black tabular-nums">
                  {hud.p1ComboDmg} DMG
                </span>
                <span
                  data-testid="p1-combo-rank"
                  className={`inline-block px-2 py-0.5 text-[10px] sm:text-xs font-black tracking-wider uppercase ${
                    hud.p1Combo >= 8
                      ? 'bg-gradient-to-r from-amber-300 via-yellow-400 to-rose-400 text-slate-950'
                      : hud.p1Combo >= 6
                        ? 'bg-rose-500 text-white'
                        : hud.p1Combo >= 4
                          ? 'bg-orange-400 text-slate-950'
                          : 'bg-slate-900/90 text-amber-300 border border-amber-400/60'
                  }`}
                >
                  {hud.p1Combo >= 8
                    ? 'ATLAS GOD!'
                    : hud.p1Combo >= 6
                      ? 'SUPERB!'
                      : hud.p1Combo >= 4
                        ? 'GREAT!'
                        : 'GOOD!'}
                </span>
              </div>
            </div>
          )}

          {hud.p2Combo >= 2 && (
            <div className="absolute right-3 sm:right-8 top-6 text-right rotate-6 skew-x-12" dir="ltr">
              <div className="px-3 py-0.5 bg-[#090B10]/85 border-r-4 border-sky-400 shadow-[0_4px_0_#05070C]">
                <div className="font-display italic text-4xl sm:text-6xl font-black text-sky-400 hud-stroke leading-none tabular-nums">
                  {hud.p2Combo} HIT!
                </div>
              </div>
              <div className="mt-1 flex items-center justify-end gap-1.5">
                <span
                  data-testid="p2-combo-rank"
                  className={`inline-block px-2 py-0.5 text-[10px] sm:text-xs font-black tracking-wider uppercase ${
                    hud.p2Combo >= 8
                      ? 'bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 text-slate-950'
                      : hud.p2Combo >= 6
                        ? 'bg-violet-500 text-white'
                        : hud.p2Combo >= 4
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-slate-900/90 text-sky-300 border border-sky-400/60'
                  }`}
                >
                  {hud.p2Combo >= 8
                    ? 'ATLAS GOD!'
                    : hud.p2Combo >= 6
                      ? 'SUPERB!'
                      : hud.p2Combo >= 4
                        ? 'GREAT!'
                        : 'GOOD!'}
                </span>
                <span className="inline-block px-2 py-0.5 bg-sky-400 text-slate-950 font-mono text-xs sm:text-sm font-black tabular-nums">
                  {hud.p2ComboDmg} DMG
                </span>
              </div>
            </div>
          )}

          {hud.bannerText && hud.phase !== 'match_over' && (
            <div
              className={`font-display italic font-black tracking-wider text-amber-400 hud-stroke select-none -skew-x-6 ${
                isLandscapeMobile ? 'text-4xl sm:text-5xl' : 'text-5xl sm:text-8xl'
              }`}
            >
              {hud.bannerText}
            </div>
          )}
        </div>

        {/* BOTTOM PRO MOBILE ANALOG+CIRCLES (TRANSPARENT) OR CLASSIC DESKTOP ARCADE DECK */}
        {controls.touchControls ? (
          transparentPad ? (
            <MobileTouchController
              lang={lang}
              exReady={mode === 'online' && onlineLocalSlot === 2 ? hud.p2ExReady : hud.p1ExReady}
              compact={isCompactHud}
              ultraCompact={isUltraShortLandscape}
              narrowFolded={isNarrowFolded}
              onHoldChange={setTouchHold}
              onTriggerAction={triggerTouchAction}
            />
          ) : (
          <div
            data-testid="arcade-control-deck"
            data-transparent="false"
            data-mode="classic-deck"
            dir="ltr"
            className="pointer-events-none w-full max-w-[1380px] mx-auto flex items-end justify-between gap-2 pb-0.5 touch-none"
          >
            {/* LEFT SIDE: Movement D-Pad + Block + Dash */}
            <div
              className={`pointer-events-auto flex items-end gap-1.5 sm:gap-2 transition-all ${
                transparentPad
                  ? 'bg-transparent border-0 p-0 shadow-none opacity-68'
                  : 'bg-[#090D16]/88 border-2 border-slate-700/90 rounded-2xl p-2 sm:p-2.5 shadow-[0_6px_0_#05070C]'
              }`}
            >
              <div className={`grid grid-cols-3 ${transparentPad ? 'gap-1' : 'gap-1.5'}`}>
                <div />
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('jump');
                  }}
                  className={
                    transparentPad
                      ? 'w-12 h-11 sm:w-14 sm:h-12 rounded-xl bg-slate-950/25 active:bg-amber-400/75 border border-white/40 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'w-14 h-12 sm:w-16 sm:h-14 rounded-xl bg-[#182134] hover:bg-[#23304A] active:bg-amber-500 active:text-slate-950 border-2 border-slate-500 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-lg font-black leading-none">↑</span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-amber-300 leading-none mt-0.5">
                      {formatKeyCode(p1B.jump)}
                    </span>
                  )}
                </button>
                <div />

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setTouchHold('left', true);
                  }}
                  onPointerUp={() => setTouchHold('left', false)}
                  onPointerLeave={() => setTouchHold('left', false)}
                  onPointerCancel={() => setTouchHold('left', false)}
                  className={
                    transparentPad
                      ? 'w-12 h-11 sm:w-14 sm:h-12 rounded-xl bg-slate-950/25 active:bg-amber-400/75 border border-white/40 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'w-14 h-12 sm:w-16 sm:h-14 rounded-xl bg-[#182134] hover:bg-[#23304A] active:bg-amber-500 active:text-slate-950 border-2 border-slate-500 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-lg font-black leading-none">←</span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-amber-300 leading-none mt-0.5">
                      {formatKeyCode(p1B.left)}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setTouchHold('crouch', true);
                  }}
                  onPointerUp={() => setTouchHold('crouch', false)}
                  onPointerLeave={() => setTouchHold('crouch', false)}
                  onPointerCancel={() => setTouchHold('crouch', false)}
                  className={
                    transparentPad
                      ? 'w-12 h-11 sm:w-14 sm:h-12 rounded-xl bg-slate-950/25 active:bg-amber-400/75 border border-white/40 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'w-14 h-12 sm:w-16 sm:h-14 rounded-xl bg-[#182134] hover:bg-[#23304A] active:bg-amber-500 active:text-slate-950 border-2 border-slate-500 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-lg font-black leading-none">↓</span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-amber-300 leading-none mt-0.5">
                      {formatKeyCode(p1B.crouch)}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setTouchHold('right', true);
                  }}
                  onPointerUp={() => setTouchHold('right', false)}
                  onPointerLeave={() => setTouchHold('right', false)}
                  onPointerCancel={() => setTouchHold('right', false)}
                  className={
                    transparentPad
                      ? 'w-12 h-11 sm:w-14 sm:h-12 rounded-xl bg-slate-950/25 active:bg-amber-400/75 border border-white/40 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'w-14 h-12 sm:w-16 sm:h-14 rounded-xl bg-[#182134] hover:bg-[#23304A] active:bg-amber-500 active:text-slate-950 border-2 border-slate-500 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-lg font-black leading-none">→</span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-amber-300 leading-none mt-0.5">
                      {formatKeyCode(p1B.right)}
                    </span>
                  )}
                </button>
              </div>

              {/* Guard & Dash Tactile Side Buttons */}
              <div className={`flex flex-col ${transparentPad ? 'gap-1' : 'gap-1.5'}`}>
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('dash');
                  }}
                  className={
                    transparentPad
                      ? 'px-2 h-9 sm:h-10 rounded-xl bg-slate-950/25 active:bg-sky-400/70 border border-sky-300/55 flex flex-col items-center justify-center text-sky-100 drop-shadow'
                      : 'px-2.5 h-11 sm:h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-sky-400/70 flex flex-col items-center justify-center text-sky-200 shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-[10px] sm:text-[11px] font-black leading-none">
                    {isAr ? 'اندفاع' : 'DASH'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-slate-300 leading-none mt-0.5">
                      {formatKeyCode(p1B.dash)}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setTouchHold('block', true);
                  }}
                  onPointerUp={() => setTouchHold('block', false)}
                  onPointerLeave={() => setTouchHold('block', false)}
                  onPointerCancel={() => setTouchHold('block', false)}
                  className={
                    transparentPad
                      ? 'px-2 h-9 sm:h-10 rounded-xl bg-sky-900/30 active:bg-sky-400/75 border border-sky-300/65 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'px-2.5 h-11 sm:h-12 rounded-xl bg-sky-900 hover:bg-sky-800 active:bg-sky-500 border-2 border-sky-300 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-[10px] sm:text-[11px] font-black leading-none flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    {isAr ? 'دفاع' : 'GUARD'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[9px] font-mono text-sky-200 leading-none mt-0.5">
                      {formatKeyCode(p1B.block)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* RIGHT SIDE: Classic Street Fighter 6-Button Action Deck */}
            <div
              className={`pointer-events-auto transition-all ${
                transparentPad
                  ? 'bg-transparent border-0 p-0 shadow-none opacity-70'
                  : 'bg-[#090D16]/88 border-2 border-slate-700/90 rounded-2xl p-2 sm:p-2.5 shadow-[0_6px_0_#05070C]'
              }`}
            >
              <div className={`grid grid-cols-3 ${transparentPad ? 'gap-1.5' : 'gap-2'}`}>
                {/* Row 1: Light | Heavy | Power 1 */}
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('light');
                  }}
                  className={
                    transparentPad
                      ? 'min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl bg-slate-950/25 active:bg-white/40 border border-white/45 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-400 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-xs font-black leading-none">
                    {isAr ? 'لكمة يد' : 'PUNCH'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[10px] font-mono text-amber-300 leading-none mt-1">
                      [{formatKeyCode(p1B.light)}]
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('heavy');
                  }}
                  className={
                    transparentPad
                      ? 'min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl bg-orange-600/30 active:bg-orange-500/75 border border-amber-300/65 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-95 border-2 border-amber-300 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-xs font-black leading-none">
                    {isAr ? 'ركلة رجل' : 'KICK'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[10px] font-mono text-amber-100 leading-none mt-1">
                      [{formatKeyCode(p1B.heavy)}]
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('special1');
                  }}
                  className={
                    transparentPad
                      ? 'min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl bg-sky-600/30 active:bg-sky-500/75 border border-cyan-200/65 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-95 border-2 border-cyan-200 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-[11px] sm:text-xs font-black leading-none flex items-center gap-0.5">
                    <Zap className="w-3.5 h-3.5" />
                    {isAr ? 'هادوغان' : 'HADOUK'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[10px] font-mono text-cyan-100 leading-none mt-1">
                      [{formatKeyCode(p1B.special1)}]
                    </span>
                  )}
                </button>

                {/* Row 2: Power 2 (4s) | Custom Combo | EX Super Art (4s) */}
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('special2');
                  }}
                  className={
                    transparentPad
                      ? 'min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl bg-rose-600/30 active:bg-rose-500/75 border border-rose-200/65 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 border-2 border-rose-200 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-[11px] sm:text-xs font-black leading-none flex items-center gap-0.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    {isAr ? 'سبيسيال' : 'SPECIAL'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[10px] font-mono text-rose-100 leading-none mt-1">
                      [{formatKeyCode(p1B.special2)}]
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('customCombo');
                  }}
                  className={
                    transparentPad
                      ? 'min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl bg-emerald-600/30 active:bg-emerald-500/75 border border-emerald-200/65 flex flex-col items-center justify-center text-white drop-shadow'
                      : 'min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 border-2 border-emerald-200 flex flex-col items-center justify-center text-white shadow-[0_3px_0_#05070C]'
                  }
                >
                  <span className="text-[11px] sm:text-xs font-black leading-none">
                    {isAr ? 'كومبو' : 'COMBO'}
                  </span>
                  {!isLandscapeMobile && (
                    <span className="text-[10px] font-mono text-emerald-100 leading-none mt-1">
                      [{formatKeyCode(p1B.customCombo)}]
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerTouchAction('ultimate');
                  }}
                  className={
                    transparentPad
                      ? `min-w-[66px] sm:min-w-[78px] h-11 sm:h-12 px-2 rounded-xl active:scale-95 border flex flex-col items-center justify-center transition-all ${
                          hud.p1ExReady
                            ? 'bg-amber-400/55 border-white text-white shadow-[0_0_14px_#F59E0B]'
                            : 'bg-amber-950/30 border-amber-400/50 text-amber-200'
                        }`
                      : `min-w-[78px] sm:min-w-[94px] h-12 sm:h-14 px-2.5 rounded-xl active:scale-95 border-2 flex flex-col items-center justify-center shadow-[0_3px_0_#05070C] transition-all ${
                          hud.p1ExReady
                            ? 'bg-gradient-to-b from-yellow-300 to-amber-500 border-white text-slate-950 shadow-[0_0_16px_#F59E0B]'
                            : 'bg-amber-950/90 border-amber-600/70 text-amber-300'
                        }`
                  }
                >
                  <span className="text-[11px] sm:text-xs font-black leading-none">
                    {isAr ? 'سوبر EX' : 'EX SUPER'}
                  </span>
                  {!isLandscapeMobile && (
                    <span
                      className={`text-[10px] font-mono leading-none mt-1 ${
                        hud.p1ExReady && !transparentPad ? 'text-slate-950 font-bold' : 'text-amber-100'
                      }`}
                    >
                      [{formatKeyCode(p1B.ultimate)}]
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
          )
        ) : (
          <div dir="ltr" className="pointer-events-none w-full max-w-[1380px] mx-auto flex items-end justify-between gap-4 pb-1">
            {/* P1 Bottom SUPER Segmented Gauge */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-display italic text-lg font-black tracking-wider text-amber-400 hud-stroke leading-none">
                SUPER
              </span>
              <div className="w-44 h-4 bg-[#0B0F1A]/90 border-2 border-[#090B10] ring-1 ring-cyan-300/60 -skew-x-12 overflow-hidden relative shadow-[0_3px_0_#090B10]">
                <div
                  ref={p1BottomExRef}
                  className={`h-full ${
                    hud.p1ExReady
                      ? 'bg-gradient-to-r from-amber-400 via-yellow-200 to-amber-400'
                      : 'bg-gradient-to-r from-sky-600 via-cyan-400 to-cyan-200'
                  }`}
                  style={{ width: '30%' }}
                />
                <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                  <div className="border-r border-[#090B10]/85" />
                  <div className="border-r border-[#090B10]/85" />
                  <div className="border-r border-[#090B10]/85" />
                  <div />
                </div>
              </div>
            </div>

            <div className="pointer-events-auto mx-auto bg-[#090D16]/90 border border-slate-700/90 rounded-lg px-3 py-1 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11px] font-bold text-slate-100 shadow-[0_4px_0_#05070C]">
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 font-mono text-amber-300">
                  {formatKeyCode(p1B.left)}/{formatKeyCode(p1B.right)}
                </kbd>{' '}
                {isAr ? 'حركة' : 'Move'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 font-mono text-amber-300">
                  {formatKeyCode(p1B.jump)}
                </kbd>{' '}
                {isAr ? 'قفز' : 'Jump'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 font-mono text-sky-300">
                  {formatKeyCode(p1B.block)}
                </kbd>{' '}
                {isAr ? 'دفاع' : 'Block'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 font-mono text-white">
                  {formatKeyCode(p1B.light)}/{formatKeyCode(p1B.heavy)}
                </kbd>{' '}
                {isAr ? 'ضربات' : 'Strikes'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-sky-900 border border-sky-400 font-mono text-cyan-200">
                  {formatKeyCode(p1B.special1)}/{formatKeyCode(p1B.special2)}
                </kbd>{' '}
                {isAr ? 'القوى الخاصة' : 'Powers'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono font-black">
                  {formatKeyCode(p1B.ultimate)}
                </kbd>{' '}
                {isAr ? 'سوبر EX' : 'EX Super'}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-emerald-700 border border-emerald-400 font-mono text-white">
                  {formatKeyCode(p1B.customCombo)}
                </kbd>{' '}
                {isAr ? 'كومبو' : 'Combo'}
              </span>
            </div>

            {/* P2 Bottom SUPER Segmented Gauge */}
            <div className="flex items-center gap-2 shrink-0 flex-row-reverse">
              <span className="font-display italic text-lg font-black tracking-wider text-amber-400 hud-stroke leading-none">
                SUPER
              </span>
              <div className="w-44 h-4 bg-[#0B0F1A]/90 border-2 border-[#090B10] ring-1 ring-cyan-300/60 skew-x-12 overflow-hidden flex justify-end relative shadow-[0_3px_0_#090B10]">
                <div
                  ref={p2BottomExRef}
                  className={`h-full ${
                    hud.p2ExReady
                      ? 'bg-gradient-to-l from-amber-400 via-yellow-200 to-amber-400'
                      : 'bg-gradient-to-l from-sky-600 via-cyan-400 to-cyan-200'
                  }`}
                  style={{ width: '30%' }}
                />
                <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                  <div className="border-r border-[#090B10]/85" />
                  <div className="border-r border-[#090B10]/85" />
                  <div className="border-r border-[#090B10]/85" />
                  <div />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* IN-MATCH STREET FIGHTER COMMAND LIST & CONTROLS GUIDE MODAL */}
      {showMoveList && hud.phase !== 'match_over' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Controls and Move List"
        >
          <div
            dir={isAr ? 'rtl' : 'ltr'}
            className="w-full max-w-xl bg-[#101624] border-2 border-amber-400 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 bg-[#0B0F1A]"
                  style={{ borderColor: p1Def.palette.primary }}
                >
                  <FighterPortrait
                    fighter={p1Def}
                    alt={p1Def.name}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-black text-amber-400 uppercase leading-none">
                    {isAr ? `أدوات التحكم وحركات ${p1Def.name}` : `${p1Def.name} — Controls & Moves`}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {isAr
                      ? 'يمكنك اللعب بالأزرار، لوحة المفاتيح، أو المانيطة (USB / بلوتوث الهاتف) بما فيها اللوكال 2P'
                      : 'Play with on-screen buttons, keyboard, or PC USB / Phone Bluetooth gamepads (including Local 2P)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeMoveGuide}
                className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Fighter Signature Specialty Highlight */}
            <div
              className="rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-3"
              style={{
                backgroundColor: `${p1Def.specialtyEffect.color}18`,
                borderColor: `${p1Def.specialtyEffect.color}88`,
              }}
            >
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider" style={{ color: p1Def.specialtyEffect.color }}>
                  {isAr ? `الميزة الخاصة (هادوغان 1ث / سبيسيال 4ث): ${p1Def.specialtyEffect.nameAr}` : `Signature Specialty: ${p1Def.specialtyEffect.name}`}
                </div>
                <p className="text-xs text-slate-200 mt-0.5">
                  {isAr ? p1Def.specialtyEffect.descriptionAr : p1Def.specialtyEffect.description}
                </p>
              </div>
              <span className="font-mono text-xs font-black px-2 py-1 rounded bg-slate-950/80 border border-slate-700 text-amber-300 shrink-0">
                1s / 4s
              </span>
            </div>

            {/* Fighter 5 Signature Moves Table (Keyboard + Gamepad Buttons!) */}
            <div className="space-y-2">
              {(
                [
                  { move: p1Def.moves.light, keyCode: p1B.light, gpBtn: (controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.light, badge: isAr ? 'لكمة يد' : 'PUNCH', color: 'border-slate-500 text-slate-200' },
                  { move: p1Def.moves.heavy, keyCode: p1B.heavy, gpBtn: (controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.heavy, badge: isAr ? 'ركلة رجل' : 'KICK', color: 'border-orange-400 text-orange-300' },
                  { move: p1Def.moves.special1, keyCode: p1B.special1, gpBtn: (controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.special1, badge: isAr ? 'هادوغان 1ث' : 'HADOUKEN 1s', color: 'border-sky-400 text-sky-300' },
                  { move: p1Def.moves.special2, keyCode: p1B.special2, gpBtn: (controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.special2, badge: isAr ? 'سبيسيال 4ث' : 'SPECIAL 4s', color: 'border-rose-400 text-rose-300' },
                  { move: p1Def.moves.ultimate, keyCode: p1B.ultimate, gpBtn: (controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.ultimate, badge: 'EX SUPER', color: 'border-amber-400 text-amber-300' },
                ] as const
              ).map(({ move, keyCode, gpBtn, badge, color }) => (
                <div
                  key={move.id}
                  className="bg-[#0A0E18] border border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded border ${color}`}>
                        {badge}
                      </span>
                      <span className="font-bold text-sm text-white truncate">
                        {isAr ? move.nameAr : move.name}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isAr ? move.descriptionAr : move.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono text-xs font-bold text-rose-400 tabular-nums">
                      {move.damage} DMG
                    </span>
                    <kbd className="min-w-[34px] text-center px-2 py-1 rounded-lg bg-slate-800 border border-slate-600 font-mono text-[11px] font-black text-amber-300">
                      {formatKeyCode(keyCode)}
                    </kbd>
                    <kbd className="min-w-[46px] text-center px-2 py-1 rounded-lg bg-indigo-950/90 border border-indigo-500/60 font-mono text-[11px] font-black text-indigo-200">
                      {formatGamepadButton(gpBtn)}
                    </kbd>
                  </div>
                </div>
              ))}
            </div>

            {/* Movement & Defense Summary (Keyboard + Gamepad) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-2">
                <div className="text-slate-400">{isAr ? 'الحركة' : 'Move'}</div>
                <div className="font-mono font-bold text-amber-300 mt-0.5">
                  {formatKeyCode(p1B.left)} / {formatKeyCode(p1B.right)}
                </div>
                <div className="font-mono text-[10px] text-indigo-300">Stick / D-Pad</div>
              </div>
              <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-2">
                <div className="text-slate-400">{isAr ? 'قفز / انحناء' : 'Jump / Crouch'}</div>
                <div className="font-mono font-bold text-amber-300 mt-0.5">
                  {formatKeyCode(p1B.jump)} / {formatKeyCode(p1B.crouch)}
                </div>
                <div className="font-mono text-[10px] text-indigo-300">↑ / ↓</div>
              </div>
              <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-2">
                <div className="text-slate-400">{isAr ? 'دفاع / اندفاع' : 'Block / Dash'}</div>
                <div className="font-mono font-bold text-sky-300 mt-0.5">
                  {formatKeyCode(p1B.block)} / {formatKeyCode(p1B.dash)}
                </div>
                <div className="font-mono text-[10px] text-indigo-300">
                  {formatGamepadButton((controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.block)} /{' '}
                  {formatGamepadButton((controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.dash)}
                </div>
              </div>
              <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-2">
                <div className="text-slate-400">{isAr ? 'كومبو / إيقاف' : 'Combo / Pause'}</div>
                <div className="font-mono font-bold text-emerald-300 mt-0.5">
                  {formatKeyCode(p1B.customCombo)} / Esc
                </div>
                <div className="font-mono text-[10px] text-indigo-300">
                  {formatGamepadButton((controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.customCombo)} /{' '}
                  {formatGamepadButton((controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG).bindings.pause)}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={closeMoveGuide}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>{isAr ? 'متابعة القتال' : 'Back to Fight'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoveList(false);
                  pausedRef.current = false;
                  onOpenStudio();
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#1A2236] hover:bg-[#232F4A] border border-emerald-500/60 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2"
              >
                <Sliders className="w-4 h-4" />
                <span>{isAr ? 'تخصيص الأزرار والكومبو' : 'Customize Keys & Combos'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE FOCUSED PAUSE MODAL (WITH INLINE SWITCH FIGHTERS FOR TRAINING & VERSUS!) */}
      {paused && !showMoveList && hud.phase !== 'match_over' && (
        <div
          className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
          data-testid="pause-modal"
        >
          <div
            dir={isAr ? 'rtl' : 'ltr'}
            className={`w-full ${
              showFighterSwitch ? 'max-w-lg' : 'max-w-sm'
            } bg-[#111622] border-2 border-amber-500/70 rounded-xl p-5 sm:p-6 text-center space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto arena-scroll transition-all`}
          >
            <div>
              <h2 className="font-display text-4xl font-extrabold tracking-wider text-amber-400 uppercase">
                {t(lang, 'pause')}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {p1Def.name} vs {p2Def.name} · {isAr ? stageDef.nameAr : stageDef.name}
              </p>
            </div>

            {showFighterSwitch && onQuickSwitchFighters && (mode === 'training' || mode === 'arcade' || mode === 'local2p') ? (
              <div data-testid="pause-fighter-switcher" className="space-y-3 text-start">
                {/* P1 / P2 Slot Selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="pause-slot-p1"
                    onClick={() => setSwitchSlot(1)}
                    className={`flex items-center gap-2 p-2 rounded-lg border-2 transition-colors ${
                      switchSlot === 1
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-[#0B0F1A] border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="w-9 h-9 rounded overflow-hidden border border-amber-400/70 shrink-0 bg-[#0B0F1A]">
                      <FighterPortrait
                        fighter={p1Def}
                        alt={p1Def.name}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-black uppercase text-amber-400">
                        {isAr ? 'اللاعب 1' : 'Player 1'}
                      </div>
                      <div className="text-xs font-extrabold text-white truncate">{p1Def.name}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="pause-slot-p2"
                    onClick={() => setSwitchSlot(2)}
                    className={`flex items-center gap-2 p-2 rounded-lg border-2 transition-colors ${
                      switchSlot === 2
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-[#0B0F1A] border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="w-9 h-9 rounded overflow-hidden border border-sky-400/70 shrink-0 bg-[#0B0F1A]">
                      <FighterPortrait
                        fighter={p2Def}
                        alt={p2Def.name}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-black uppercase text-sky-400">
                        {mode === 'training'
                          ? isAr
                            ? 'دمية التدريب'
                            : 'Dummy'
                          : isAr
                            ? 'الخصم / P2'
                            : 'Player 2 / CPU'}
                      </div>
                      <div className="text-xs font-extrabold text-white truncate">{p2Def.name}</div>
                    </div>
                  </button>
                </div>

                {/* All 12 Fighters Quick Portrait Grid */}
                <div className="grid grid-cols-4 gap-1.5">
                  {FIGHTERS.map((f) => {
                    const isSelected = switchSlot === 1 ? p1FighterId === f.id : p2FighterId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`pause-pick-${f.id}`}
                        onClick={() => {
                          soundEngine.playUiClick();
                          keepPauseSwitcherRef.current = true;
                          if (switchSlot === 1) {
                            onQuickSwitchFighters(f.id, p2FighterId);
                          } else {
                            onQuickSwitchFighters(p1FighterId, f.id);
                          }
                        }}
                        className={`relative h-16 rounded-lg overflow-hidden border-2 transition-all ${
                          isSelected
                            ? switchSlot === 1
                              ? 'border-amber-400 ring-2 ring-amber-400/50'
                              : 'border-sky-400 ring-2 ring-sky-400/50'
                            : 'border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <FighterPortrait
                          fighter={f}
                          alt={f.name}
                          className="w-full h-full object-cover object-top"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 to-transparent px-1 py-0.5 text-center">
                          <span className="font-display text-[11px] font-extrabold text-white leading-none">
                            {f.name}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="btn-pause-apply-resume"
                    onClick={() => {
                      soundEngine.playUiClick();
                      pausedRef.current = false;
                      setPaused(false);
                      setShowFighterSwitch(false);
                    }}
                    className="flex-1 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
                  >
                    {isAr ? 'متابعة القتال ▶' : 'Resume Fight ▶'}
                  </button>
                  {onOpenFighterSelect && (
                    <button
                      type="button"
                      data-testid="btn-pause-full-select"
                      onClick={() => {
                        pausedRef.current = false;
                        setPaused(false);
                        setShowFighterSwitch(false);
                        onOpenFighterSelect();
                      }}
                      className="flex-1 py-2.5 rounded-lg bg-[#1A2133] hover:bg-[#232D44] border border-amber-500/60 text-amber-200 font-bold text-xs"
                    >
                      {isAr ? 'تغيير الحلبة والمدن' : 'Change Stage'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowFighterSwitch(false)}
                    className="px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs"
                  >
                    {isAr ? 'رجوع' : 'Back'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    pausedRef.current = false;
                    setPaused(false);
                  }}
                  className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  <span>{t(lang, 'resume')}</span>
                </button>

                {mode === 'arcade' && onChangeDifficulty && (
                  <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-2 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-400">
                      {t(lang, 'difficulty')}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['rookie', 'fighter', 'champion'] as DifficultyLevel[]).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          data-testid={`pause-diff-${lvl}`}
                          onClick={() => {
                            soundEngine.playUiClick();
                            if (simRef.current) simRef.current.difficulty = lvl;
                            onChangeDifficulty(lvl);
                          }}
                          className={`py-1.5 rounded text-xs font-extrabold transition-colors ${
                            difficulty === lvl
                              ? lvl === 'champion'
                                ? 'bg-rose-500 text-white'
                                : lvl === 'fighter'
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-emerald-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {t(lang, lvl)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onQuickSwitchFighters && (mode === 'training' || mode === 'arcade' || mode === 'local2p') && (
                  <button
                    type="button"
                    data-testid="btn-pause-switch-fighters"
                    onClick={() => setShowFighterSwitch(true)}
                    className="w-full py-2.5 rounded-lg bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-400/70 text-emerald-200 font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Users className="w-4 h-4 text-emerald-400" />
                    <span>{isAr ? 'تبديل اللاعبين' : 'Switch Fighters'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={initSimulation}
                  className="w-full py-2.5 rounded-lg bg-[#1A2133] hover:bg-[#232D44] border border-slate-700 text-slate-100 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4 text-sky-400" />
                  <span>{t(lang, 'restart')}</span>
                </button>

                <button
                  type="button"
                  onClick={openMoveGuide}
                  className="w-full py-2.5 rounded-lg bg-[#1A2133] hover:bg-[#232D44] border border-sky-500/60 text-sky-200 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <BookOpen className="w-4 h-4 text-sky-400" />
                  <span>{isAr ? 'دليل التحكم والحركات' : 'Controls & Move List'}</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="w-full py-2.5 rounded-lg bg-[#1A2133] hover:bg-[#232D44] border border-slate-700 text-slate-100 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Sliders className="w-4 h-4 text-emerald-400" />
                  <span>{t(lang, 'comboStudio')}</span>
                </button>

                <button
                  type="button"
                  onClick={onExit}
                  className="w-full py-2.5 rounded-lg bg-transparent hover:bg-rose-500/15 border border-slate-700 text-slate-300 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Home className="w-4 h-4 text-rose-400" />
                  <span>{t(lang, 'exitToMenu')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SINGLE FOCUSED VICTORY / GAME OVER MODAL */}
      {hud.phase === 'match_over' && (
        <div
          className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Match Result"
          data-testid="match-over-modal"
        >
          <div className="w-full max-w-md bg-[#111622] border-2 border-amber-400 rounded-xl p-6 text-center space-y-5 shadow-2xl">
            <div className="flex justify-center">
              <div className="relative w-24 h-24 rounded-xl overflow-hidden border-2 border-amber-400 shadow-lg">
                <FighterPortrait
                  fighter={hud.winnerSlot === 1 ? p1Def : p2Def}
                  alt="Match Winner"
                  className="w-full h-full object-cover object-top"
                />
                <div
                  data-testid="match-grade-badge"
                  className="absolute bottom-1 right-1 px-2 py-0.5 rounded bg-[#090B10]/95 border border-amber-400 font-display italic text-lg font-black text-amber-300 leading-none"
                >
                  {hud.matchGrade}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-widest mb-1">
                <Trophy className="w-4 h-4" />
                <span>
                  {(mode === 'online' ? hud.winnerSlot === onlineLocalSlot : hud.winnerSlot === 1)
                    ? t(lang, 'victory')
                    : t(lang, 'defeat')}
                </span>
                {mode === 'arcade' && winStreak >= 1 && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-600/90 border border-amber-300 text-[10px] font-black text-white tabular-nums">
                    <Flame className="w-3 h-3 text-yellow-300" />
                    {winStreak}
                  </span>
                )}
              </div>
              <h2 className="font-display text-4xl font-extrabold text-white tracking-wide uppercase">
                {(hud.winnerSlot === 1 ? p1Def : p2Def).name} WINS!
              </h2>
              {rankDelta && mode !== 'training' && mode !== 'local2p' && !(mode === 'online' && !onlineIsRanked) && (
                <div
                  data-testid="match-elo-delta"
                  dir="ltr"
                  className={`inline-flex items-center gap-2 mt-2 px-3 py-1 rounded-full border text-xs font-mono font-black ${
                    rankDelta.delta >= 0
                      ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-400/70 text-rose-300'
                  }`}
                >
                  <span>{rankDelta.delta >= 0 ? `+${rankDelta.delta}` : rankDelta.delta} ELO</span>
                  <span className="text-slate-400">→</span>
                  <span className="text-amber-300">{rankDelta.newElo}</span>
                  <span className="text-sky-300 uppercase">{rankDelta.tier}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-[#0B0F1A] border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase font-bold">{t(lang, 'rounds')}</div>
                <div className="font-mono text-lg font-extrabold text-amber-300 tabular-nums mt-0.5">
                  {hud.p1RoundsWon} - {hud.p2RoundsWon}
                </div>
              </div>
              <div className="bg-[#0B0F1A] border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Combo</div>
                <div className="font-mono text-lg font-extrabold text-sky-300 tabular-nums mt-0.5">
                  {maxComboRef.current}
                </div>
              </div>
              <div className="bg-[#0B0F1A] border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Parries</div>
                <div className="font-mono text-lg font-extrabold text-yellow-300 tabular-nums mt-0.5">
                  {mode === 'online' && onlineLocalSlot === 2 ? hud.p2Parries : hud.p1Parries}
                </div>
              </div>
              <div className="bg-[#0B0F1A] border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Stage</div>
                <div className="text-[11px] font-bold text-slate-200 truncate mt-1.5">
                  {isAr ? stageDef.nameAr : stageDef.name}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {tournamentNextLabel ? (
                <button
                  type="button"
                  data-start="true"
                  onClick={onExit}
                  className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider"
                >
                  {tournamentNextLabel}
                </button>
              ) : mode === 'arcade' && hud.winnerSlot === 1 && onNextChallenger ? (
                <button
                  type="button"
                  data-start="true"
                  data-testid="btn-next-challenger"
                  onClick={onNextChallenger}
                  className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider"
                >
                  {isAr ? 'الخصم التالي 🔥' : 'Next Challenger 🔥'}
                </button>
              ) : (
                <button
                  type="button"
                  data-start="true"
                  disabled={mode === 'online' && (onlinePeerLeft || onlineRematchVotes.sent)}
                  onClick={() => {
                    if (mode === 'online') {
                      setOnlineRematchVotes((prev) => ({
                        ...prev,
                        sent: true,
                        votes: Math.max(prev.votes, 1),
                      }));
                      onlineClient.sendRematch();
                    } else {
                      initSimulation();
                    }
                  }}
                  className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider"
                >
                  {mode === 'online'
                    ? onlineRematchVotes.sent
                      ? isAr
                        ? `في انتظار الخصم (${onlineRematchVotes.votes}/${onlineRematchVotes.needed})`
                        : `Waiting (${onlineRematchVotes.votes}/${onlineRematchVotes.needed})`
                      : onlineRematchVotes.votes > 0
                        ? isAr
                          ? `قبول الإعادة (${onlineRematchVotes.votes}/${onlineRematchVotes.needed})`
                          : `Accept Rematch (${onlineRematchVotes.votes}/${onlineRematchVotes.needed})`
                        : isAr
                          ? 'مباراة أخرى'
                          : 'Rematch'
                    : t(lang, 'playAgain')}
                </button>
              )}
              {mode === 'arcade' && hud.winnerSlot === 1 && onNextChallenger && (
                <button
                  type="button"
                  onClick={initSimulation}
                  className="px-4 py-3 rounded-lg bg-[#1B2235] hover:bg-[#242E47] border border-slate-700 text-slate-100 font-bold text-sm"
                >
                  {t(lang, 'playAgain')}
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="flex-1 py-3 rounded-lg bg-[#1B2235] hover:bg-[#242E47] border border-slate-700 text-slate-100 font-bold text-sm"
              >
                {t(lang, 'exitToMenu')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
