import React, { useEffect, useRef } from 'react';
import type { User } from 'firebase/auth';
import {
  Globe,
  Swords,
  Trophy,
  Sliders,
  Users,
  Volume2,
  VolumeX,
  Award,
  Lock,
  LogIn,
  LogOut,
  Target,
} from 'lucide-react';
import { ARENA_HEIGHT, ARENA_WIDTH, CombatSimulation } from '../game/combatEngine';
import { FIGHTERS } from '../game/fighters';
import { t } from '../game/i18n';
import { renderArenaFrame } from '../game/renderer';
import { getStage } from '../game/stages';
import { AppScreen, GameMode, Language } from '../game/types';
import { FighterPortrait } from './FighterPortrait';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  lang: Language;
  muted: boolean;
  user: User | null;
  onToggleLang: () => void;
  onSetLang?: (lang: Language) => void;
  onToggleMute: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onStartMode: (mode: GameMode) => void;
  onNavigate: (screen: AppScreen) => void;
  onInstantStart: () => void;
  onOpenOwnerMonitor?: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  lang,
  muted,
  user,
  onToggleLang,
  onSetLang,
  onToggleMute,
  onSignIn,
  onSignOut,
  onStartMode,
  onNavigate,
  onInstantStart,
  onOpenOwnerMonitor,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live animated Moroccan Medina 2D cel-shaded attract-mode arena behind the title lockup
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let timerId = 0;
    let disposed = false;

    const sim = new CombatSimulation({
      p1FighterId: 'badr',
      p2FighterId: 'rania',
      isTraining: true,
      difficulty: 'fighter',
    });
    const stage = getStage('marrakech');

    let lastTs = performance.now();
    let elapsed = 0;

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;

      try {
        const ai1 = sim.computeAiInput(sim.p1, sim.p2, dt);
        const ai2 = sim.computeAiInput(sim.p2, sim.p1, dt);
        if (sim.p1.hp < 400) sim.p1.hp = sim.p1.maxHp;
        if (sim.p2.hp < 400) sim.p2.hp = sim.p2.maxHp;
        sim.step(dt, ai1, ai2);
        renderArenaFrame(ctx, sim, stage, elapsed);
      } catch {
        return;
      }
      timerId = window.setTimeout(tick, 42);
    };

    timerId = window.setTimeout(tick, 60);

    return () => {
      disposed = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, []);

  // Bind Enter / Space on Title screen for instant start handshake
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onInstantStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onInstantStart]);

  const isAr = lang === 'ar';

  return (
    <div
      data-testid="title-screen-root"
      className={`relative w-full h-full overflow-y-auto overflow-x-hidden arena-scroll touch-pan-y bg-[#090B10] ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Live Moroccan Medina Fighting Arena Attract Backdrop */}
      <canvas
        ref={canvasRef}
        width={ARENA_WIDTH}
        height={ARENA_HEIGHT}
        className="fixed inset-0 w-full h-full object-cover opacity-75 pointer-events-none"
        aria-label="Live Moroccan arena background showcase"
      />

      {/* Measured contrast scrim so typography and controls remain effortlessly legible */}
      <div className="fixed inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/55 to-[#090B10]/70 pointer-events-none" />

      {/* Top utility corner bar (compact, non-website game shell controls) */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-8 pt-3 sm:pt-5">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            role="group"
            aria-label="Language selector"
            className="flex items-center rounded-lg bg-[#111622] border border-slate-700/80 p-0.5 shrink-0"
          >
            {(
              [
                { id: 'ar', label: 'AR' },
                { id: 'fr', label: 'FR' },
                { id: 'en', label: 'EN' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`lang-btn-${opt.id}`}
                onClick={() => (onSetLang ? onSetLang(opt.id) : onToggleLang())}
                className={`px-2 py-1 rounded-md text-[11px] font-extrabold transition-colors whitespace-nowrap ${
                  lang === opt.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onToggleMute}
            className="p-2 rounded-lg bg-[#111622] border border-slate-700/80 hover:border-amber-400 text-slate-100 transition-colors shrink-0"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
          </button>
          <PWAInstallButton lang={lang} />
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:gap-3 min-w-0">
          {user ? (
            <div className="flex items-center gap-2 sm:gap-3 bg-[#111622] border border-slate-700/80 rounded-lg px-3 py-1.5 min-w-0">
              <span className="text-xs font-semibold text-amber-300 truncate max-w-[140px]">
                {user.displayName || 'Atlas Fighter'}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="text-slate-400 hover:text-white transition-colors shrink-0"
                aria-label={t(lang, 'signOut')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="flex items-center gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg bg-[#111622] border border-amber-500/50 hover:bg-amber-500/15 text-xs font-bold text-amber-300 transition-colors max-w-full overflow-hidden"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span className="truncate">{t(lang, 'signInGoogle')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Centered Emblem, Fighter Strip & Mode Controls */}
      <div className="relative z-10 min-h-[calc(100%-72px)] flex flex-col items-center justify-between gap-3 px-4 sm:px-6 pb-6 pt-2 max-w-6xl mx-auto">
        {/* Bespoke Inline SVG Title Emblem Lockup */}
        <div className="flex flex-col items-center text-center mt-2">
          <div dir="ltr">
          <svg
            viewBox="0 0 640 138"
            className="w-[340px] sm:w-[540px] md:w-[620px] h-auto drop-shadow-[0_10px_28px_rgba(0,0,0,0.9)]"
            role="img"
            aria-label="Atlas Strike 3D Fighting Arena Emblem"
          >
            <defs>
              <linearGradient id="atlasGold" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FEF08A" />
                <stop offset="48%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#B45309" />
              </linearGradient>
              <linearGradient id="atlasCrimson" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#DC2626" />
                <stop offset="50%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#DC2626" />
              </linearGradient>
            </defs>
            {/* Dynamic slash wing behind emblem */}
            <polygon points="40,98 110,24 600,24 530,98" fill="#0B0F1A" stroke="#F59E0B" strokeWidth="3.5" />
            <polygon points="62,92 122,32 578,32 518,92" fill="none" stroke="url(#atlasCrimson)" strokeWidth="2" opacity="0.85" />
            {/* Metallic lightning crest marks */}
            <polygon points="28,60 72,46 58,74" fill="#38BDF8" />
            <polygon points="612,60 568,46 582,74" fill="#F59E0B" />
            {/* Main Title Lettering */}
            <text
              x="320"
              y="81"
              textAnchor="middle"
              fill="url(#atlasGold)"
              stroke="#090B10"
              strokeWidth="8"
              paintOrder="stroke fill"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="800"
              fontStyle="italic"
              fontSize="74"
              letterSpacing="4"
            >
              ATLAS STRIKE
            </text>
            {/* Ribbon Subtitle Plaque */}
            <polygon points="180,104 460,104 446,130 194,130" fill="#DC2626" stroke="#090B10" strokeWidth="3" />
            <text
              x="320"
              y="123"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="700"
              fontSize="18"
              letterSpacing="5"
            >
              12 LEGENDS · MOROCCO 3D ARENA
            </text>
          </svg>
          </div>
          <p className="mt-1 text-sm sm:text-base font-semibold text-slate-200 tracking-wide">
            {t(lang, 'gameSubtitle')}
          </p>
        </div>

        {/* All 12 Custom Fighters Showcase Grid (2 compact rows of 6 on desktop) */}
        <div className="w-full max-w-5xl my-1">
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {FIGHTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onStartMode('arcade')}
                style={{
                  borderColor: `${f.palette.primary}66`,
                  boxShadow: `0 6px 18px -6px ${f.palette.primary}45`,
                }}
                className="group relative h-[96px] sm:h-[114px] rounded-lg overflow-hidden border-2 hover:border-amber-300 bg-[#121622] transition-all duration-150 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                aria-label={`${f.name} — ${f.title}`}
              >
                <FighterPortrait
                  fighter={f}
                  alt={`${f.name} ${f.title}`}
                  decoding="async"
                  className="w-full h-full object-cover object-top group-hover:scale-108 transition-transform duration-200"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/68 to-transparent px-1.5 pb-1 pt-3 text-center">
                  <div className="font-display text-xs sm:text-sm font-extrabold tracking-wide text-white leading-none drop-shadow">
                    {f.name}
                  </div>
                  <div className="text-[9.5px] font-semibold truncate mt-0.5" style={{ color: f.palette.secondary || '#FCD34D' }}>
                    {isAr ? f.titleAr : f.title}
                  </div>
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[2.5px]" style={{ backgroundColor: f.palette.primary }} />
              </button>
            ))}
          </div>
        </div>

        {/* Primary Action + Competitive Modes Dock */}
        <div className="w-full max-w-4xl flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-center justify-center gap-3 w-full">
            <button
              type="button"
              data-start="true"
              onClick={onInstantStart}
              className="px-9 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 font-display text-2xl font-extrabold tracking-wider uppercase shadow-[0_6px_0_#92400E,0_12px_28px_rgba(245,158,11,0.35)] transition-all flex items-center gap-2.5 whitespace-nowrap"
            >
              <Swords className="w-6 h-6" />
              <span>{t(lang, 'startFight')}</span>
            </button>

            <button
              type="button"
              onClick={() => onStartMode('arcade')}
              className="px-5 py-3.5 rounded-lg bg-[#141A29] hover:bg-[#1D253A] border border-slate-600/90 text-slate-100 font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Swords className="w-4 h-4 text-amber-400" />
              <span>{t(lang, 'quickArcade')}</span>
            </button>

            <button
              type="button"
              onClick={() => onStartMode('local2p')}
              className="px-5 py-3.5 rounded-lg bg-[#141A29] hover:bg-[#1D253A] border border-slate-600/90 text-slate-100 font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Users className="w-4 h-4 text-sky-400" />
              <span>{t(lang, 'local2p')}</span>
            </button>

            <button
              type="button"
              data-testid="btn-training-mode"
              onClick={() => onStartMode('training')}
              className="px-5 py-3.5 rounded-lg bg-emerald-950/90 hover:bg-emerald-900/90 border border-emerald-400/80 text-emerald-100 font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap shadow-[0_3px_0_#064E3B]"
            >
              <Target className="w-4 h-4 text-emerald-400" />
              <span>{t(lang, 'training')}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full">
            <button
              type="button"
              onClick={() => onNavigate('online_lobby')}
              className="px-4 py-2.5 rounded-lg bg-[#111622] hover:bg-[#1A2236] border border-slate-700/80 hover:border-sky-400 text-slate-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Globe className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="truncate">{t(lang, 'onlineArena')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('tournament')}
              className="px-4 py-2.5 rounded-lg bg-[#111622] hover:bg-[#1A2236] border border-slate-700/80 hover:border-amber-400 text-slate-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{t(lang, 'tournaments')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('combo_studio')}
              className="px-4 py-2.5 rounded-lg bg-[#111622] hover:bg-[#1A2236] border border-slate-700/80 hover:border-emerald-400 text-slate-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Sliders className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{t(lang, 'comboStudio')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="px-4 py-2.5 rounded-lg bg-[#111622] hover:bg-[#1A2236] border border-slate-700/80 hover:border-rose-400 text-slate-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Award className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate">{t(lang, 'globalRank')}</span>
            </button>
          </div>
        </div>

        {/* Clean single-line bottom control hint + discreet owner monitor lock */}
        <div className="flex items-center justify-center gap-2.5 text-center">
          <p className="text-xs text-slate-400 tracking-wide">
            WASD Move · F Light · G Heavy · H / R Powers · T EX Ultimate · V Custom Combo · Enter Start
          </p>
          {onOpenOwnerMonitor && (
            <button
              type="button"
              data-testid="owner-monitor-trigger"
              onClick={onOpenOwnerMonitor}
              aria-label="Owner Access"
              title="Owner Access"
              className="p-1.5 rounded-md text-slate-600 hover:text-amber-400 hover:bg-[#111622] transition-colors shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
