import React, { useState } from 'react';
import { ArrowLeft, Flame, Grid2X2, Map as MapIcon, Shield, Sparkles, Swords, Zap } from 'lucide-react';
import { FIGHTERS, getFighter } from '../game/fighters';
import { pickLang, t } from '../game/i18n';
import { ALL_STAGES, BONUS_STAGES } from '../game/stages';
import { DifficultyLevel, GameMode, Language } from '../game/types';
import { FighterPortrait } from './FighterPortrait';
import { MoroccoStageMap } from './MoroccoStageMap';

interface FighterSelectScreenProps {
  lang: Language;
  mode: GameMode;
  initialP1: string;
  initialP2: string;
  initialStage: string;
  initialDifficulty: DifficultyLevel;
  initialRounds: number;
  onBack: () => void;
  onStartFight: (opts: {
    p1FighterId: string;
    p2FighterId: string;
    stageId: string;
    difficulty: DifficultyLevel;
    maxRounds: number;
    p1Label?: string;
  }) => void;
}

export const FighterSelectScreen: React.FC<FighterSelectScreenProps> = ({
  lang,
  mode,
  initialP1,
  initialP2,
  initialStage,
  initialDifficulty,
  initialRounds,
  onBack,
  onStartFight,
}) => {
  const [p1Id, setP1Id] = useState(initialP1);
  const [p2Id, setP2Id] = useState(initialP2);
  const [activeSlot, setActiveSlot] = useState<1 | 2>(1);
  const [stageId, setStageId] = useState(initialStage);
  const [stageView, setStageView] = useState<'map' | 'grid'>('map');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(initialDifficulty);
  const [maxRounds, setMaxRounds] = useState<number>(initialRounds);
  const [customName, setCustomName] = useState<string>(() => {
    try {
      return window.localStorage.getItem('atlas_online_nick_v1') || '';
    } catch {
      return '';
    }
  });

  const handleCustomNameChange = (value: string) => {
    const clipped = value.slice(0, 24);
    setCustomName(clipped);
    try {
      const trimmed = clipped.trim();
      if (trimmed) {
        window.localStorage.setItem('atlas_online_nick_v1', trimmed);
      } else {
        window.localStorage.removeItem('atlas_online_nick_v1');
      }
    } catch {
      // ignore storage errors
    }
  };

  const p1 = getFighter(p1Id);
  const p2 = getFighter(p2Id);
  const isAr = lang === 'ar';
  const L = (ar: string, en: string, fr: string) => pickLang(lang, ar, en, fr);

  const handlePickFighter = (id: string) => {
    if (activeSlot === 1) {
      setP1Id(id);
      setActiveSlot(2);
    } else {
      setP2Id(id);
    }
  };

  return (
    <div
      className={`w-full h-full bg-[#090B10] text-slate-100 flex flex-col overflow-hidden ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Action Bar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-800 bg-[#0E121C] shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] text-xs sm:text-sm font-bold text-slate-200 transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>

        <div className="text-center min-w-0">
          <h1 className="font-display text-lg sm:text-3xl font-extrabold tracking-wider text-amber-400 uppercase leading-none truncate">
            {t(lang, 'selectFighters')}
          </h1>
          <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5 truncate">
            {mode === 'local2p' ? t(lang, 'local2p') : mode === 'training' ? t(lang, 'training') : t(lang, 'quickArcade')}
          </p>
        </div>

        <button
          type="button"
          data-testid="btn-launch-match"
          onClick={() => {
            const cleanLabel = customName.trim().slice(0, 24);
            onStartFight({
              p1FighterId: p1Id,
              p2FighterId: p2Id,
              stageId,
              difficulty,
              maxRounds,
              p1Label: cleanLabel || undefined,
            });
          }}
          className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-6 py-2 sm:py-2.5 rounded-lg font-display text-sm sm:text-xl font-extrabold tracking-wider uppercase transition-all whitespace-nowrap shrink-0 ${
            mode === 'training'
              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-[0_4px_0_#065F46]'
              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-[0_4px_0_#92400E]'
          }`}
        >
          <Swords className="w-4 h-4 sm:w-5 sm:h-5" />
          <span>
            {mode === 'training'
              ? L('ابدأ التدريب', 'Start Training', 'Entraînement')
              : t(lang, 'launchMatch')}
          </span>
        </button>
      </div>

      {/* Scrollable Body — independent from inner grid so panels NEVER compress or overlap */}
      <div className="flex-1 min-h-0 overflow-y-auto arena-scroll">
        <div className="w-full max-w-[1440px] mx-auto grid grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4 p-3 sm:p-4 items-start">
          {/* Player 1 Spotlight (side-by-side with P2 on <lg, left column on >=lg) */}
          <div
            data-testid="p1-spotlight"
            className={`col-span-1 lg:col-span-3 lg:order-1 rounded-xl bg-[#101521] border-2 ${
              activeSlot === 1 ? 'border-amber-400' : 'border-slate-800'
            } p-3 flex flex-col gap-2.5`}
          >
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => setActiveSlot(1)}
                className={`px-2.5 py-1 rounded text-xs font-extrabold uppercase tracking-wider shrink-0 ${
                  activeSlot === 1 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {t(lang, 'player1')}
              </button>
              <span className="text-[11px] font-semibold text-slate-400 truncate">
                {isAr ? p1.archetypeLabelAr : p1.archetypeLabel}
              </span>
            </div>

            <div
              style={{
                borderColor: `${p1.palette.primary}AA`,
                boxShadow: `0 10px 30px -10px ${p1.palette.primary}80`,
              }}
              className="relative h-44 sm:h-52 lg:h-64 rounded-lg overflow-hidden border-2 shrink-0"
            >
              <FighterPortrait
                fighter={p1}
                alt={`${p1.name} ${p1.title}`}
                className="w-full h-full object-cover object-top"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent p-2.5">
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-none drop-shadow">{p1.name}</div>
                <div className="text-xs font-bold mt-0.5 truncate" style={{ color: p1.palette.secondary || '#FCD34D' }}>
                  {isAr ? p1.titleAr : p1.title}
                </div>
              </div>
              <div className="absolute inset-x-0 bottom-0 h-[3px]" style={{ backgroundColor: p1.palette.primary }} />
            </div>

            {/* Optional Player / Fighter Custom Name */}
            <input
              type="text"
              data-testid="p1-custom-name-input"
              maxLength={24}
              value={customName}
              onChange={(e) => handleCustomNameChange(e.target.value)}
              placeholder={L('اسمك / اسم الشخصية (اختياري)', 'Your / fighter name (optional)', 'Votre nom / combattant (optionnel)')}
              aria-label={L('اسمك أو اسم الشخصية', 'Player or fighter name', 'Nom du joueur ou combattant')}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-700/80 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />

            {/* Stats & Powers */}
            <div className="space-y-1.5">
              <StatBar label={t(lang, 'power')} value={p1.stats.power} color="#F59E0B" icon={<Flame className="w-3 h-3" />} />
              <StatBar label={t(lang, 'speed')} value={p1.stats.speed} color="#38BDF8" icon={<Zap className="w-3 h-3" />} />
              <StatBar label={t(lang, 'defense')} value={p1.stats.defense} color="#10B981" icon={<Shield className="w-3 h-3" />} />
              <StatBar label={t(lang, 'magic')} value={p1.stats.magic} color="#F43F5E" icon={<Sparkles className="w-3 h-3" />} />
              <div className="pt-2 border-t border-slate-800 text-[11px] sm:text-xs text-slate-300 space-y-1">
                <div className="truncate font-bold" style={{ color: p1.specialtyEffect.color }}>
                  ★ {isAr ? p1.specialtyEffect.nameAr : p1.specialtyEffect.name}
                </div>
                <div className="truncate">
                  <span className="text-amber-400 font-bold">H:</span> {isAr ? p1.moves.special1.nameAr : p1.moves.special1.name}
                </div>
                <div className="truncate">
                  <span className="text-rose-400 font-bold">EX:</span> {isAr ? p1.moves.ultimate.nameAr : p1.moves.ultimate.name}
                </div>
              </div>
            </div>
          </div>

          {/* Player 2 / CPU Spotlight (side-by-side with P1 on <lg, right column on >=lg) */}
          <div
            data-testid="p2-spotlight"
            className={`col-span-1 lg:col-span-3 lg:order-3 rounded-xl bg-[#101521] border-2 ${
              activeSlot === 2 ? 'border-sky-400' : 'border-slate-800'
            } p-3 flex flex-col gap-2.5`}
          >
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => setActiveSlot(2)}
                className={`px-2.5 py-1 rounded text-xs font-extrabold uppercase tracking-wider shrink-0 ${
                  activeSlot === 2 ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {mode === 'local2p'
                  ? t(lang, 'player2')
                  : mode === 'training'
                    ? isAr
                      ? 'دمية التدريب'
                      : 'Training Dummy'
                    : t(lang, 'aiOpponent')}
              </button>
              <span className="text-[11px] font-semibold text-slate-400 truncate">
                {isAr ? p2.archetypeLabelAr : p2.archetypeLabel}
              </span>
            </div>

            <div
              style={{
                borderColor: `${p2.palette.primary}AA`,
                boxShadow: `0 10px 30px -10px ${p2.palette.primary}80`,
              }}
              className="relative h-44 sm:h-52 lg:h-64 rounded-lg overflow-hidden border-2 shrink-0"
            >
              <FighterPortrait
                fighter={p2}
                alt={`${p2.name} ${p2.title}`}
                className="w-full h-full object-cover object-top"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent p-2.5">
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-none drop-shadow">{p2.name}</div>
                <div className="text-xs font-bold mt-0.5 truncate" style={{ color: p2.palette.secondary || '#7DD3FC' }}>
                  {isAr ? p2.titleAr : p2.title}
                </div>
              </div>
              <div className="absolute inset-x-0 bottom-0 h-[3px]" style={{ backgroundColor: p2.palette.primary }} />
            </div>

            <div className="space-y-1.5">
              <StatBar label={t(lang, 'power')} value={p2.stats.power} color="#F59E0B" icon={<Flame className="w-3 h-3" />} />
              <StatBar label={t(lang, 'speed')} value={p2.stats.speed} color="#38BDF8" icon={<Zap className="w-3 h-3" />} />
              <StatBar label={t(lang, 'defense')} value={p2.stats.defense} color="#10B981" icon={<Shield className="w-3 h-3" />} />
              <StatBar label={t(lang, 'magic')} value={p2.stats.magic} color="#F43F5E" icon={<Sparkles className="w-3 h-3" />} />
              <div className="pt-2 border-t border-slate-800 text-[11px] sm:text-xs text-slate-300 space-y-1">
                <div className="truncate font-bold" style={{ color: p2.specialtyEffect.color }}>
                  ★ {isAr ? p2.specialtyEffect.nameAr : p2.specialtyEffect.name}
                </div>
                <div className="truncate">
                  <span className="text-amber-400 font-bold">H:</span> {isAr ? p2.moves.special1.nameAr : p2.moves.special1.name}
                </div>
                <div className="truncate">
                  <span className="text-rose-400 font-bold">EX:</span> {isAr ? p2.moves.ultimate.nameAr : p2.moves.ultimate.name}
                </div>
              </div>
            </div>
          </div>

          {/* Center: 8-Fighter Grid + 6 Battle Stages + Match Settings */}
          <div className="col-span-2 lg:col-span-6 lg:order-2 flex flex-col gap-3.5">
            {/* Roster Grid */}
            <div className="bg-[#101521] border border-slate-800 rounded-xl p-3.5">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  {activeSlot === 1
                    ? isAr
                      ? 'جاري اختيار مقاتل اللاعب 1'
                      : 'Selecting Fighter for Player 1'
                    : mode === 'training'
                      ? isAr
                        ? 'جاري اختيار دمية التدريب'
                        : 'Selecting Training Dummy'
                      : isAr
                        ? 'جاري اختيار الخصم / اللاعب 2'
                        : 'Selecting Fighter for Player 2 / CPU'}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveSlot(1)}
                    className={`px-2.5 py-1 rounded text-xs font-bold ${
                      activeSlot === 1 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    P1
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSlot(2)}
                    className={`px-2.5 py-1 rounded text-xs font-bold ${
                      activeSlot === 2 ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    P2
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {FIGHTERS.map((f) => {
                  const isP1 = p1Id === f.id;
                  const isP2 = p2Id === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handlePickFighter(f.id)}
                      className={`group relative aspect-[4/3.6] rounded-lg overflow-hidden border-2 transition-all ${
                        isP1 && isP2
                          ? 'border-emerald-400 ring-2 ring-emerald-400/40'
                          : isP1
                            ? 'border-amber-400 ring-2 ring-amber-400/40'
                            : isP2
                              ? 'border-sky-400 ring-2 ring-sky-400/40'
                              : 'border-slate-700/80 hover:border-slate-400'
                      }`}
                      aria-label={`Select ${f.name}`}
                    >
                      <FighterPortrait
                        fighter={f}
                        alt={f.name}
                        decoding="async"
                        className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-1.5 py-1 text-center">
                        <div className="font-display text-sm sm:text-base font-extrabold text-white leading-none">{f.name}</div>
                      </div>
                      {(isP1 || isP2) && (
                        <div className="absolute top-1 left-1 flex gap-1">
                          {isP1 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-extrabold text-[10px]">
                              P1
                            </span>
                          )}
                          {isP2 && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-400 text-slate-950 font-extrabold text-[10px]">
                              P2
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Morocco Map & 14 Arenas Selector */}
            <div data-testid="stage-selector-panel" className="bg-[#101521] border border-slate-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'خريطة المغرب · اختر مدينة المواجهة' : 'Morocco Map · Choose Battle City'}
                  </span>
                </div>

                <div className="flex bg-[#090B10] p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    data-testid="stage-view-map"
                    onClick={() => setStageView('map')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 transition-colors ${
                      stageView === 'map'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <MapIcon className="w-3 h-3" />
                    <span>{isAr ? 'خريطة المغرب' : 'Morocco Map'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="stage-view-grid"
                    onClick={() => setStageView('grid')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 transition-colors ${
                      stageView === 'grid'
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Grid2X2 className="w-3 h-3" />
                    <span>{isAr ? `كل الحلبات (${ALL_STAGES.length})` : `All Arenas (${ALL_STAGES.length})`}</span>
                  </button>
                </div>
              </div>

              {stageView === 'map' ? (
                <div className="space-y-2.5">
                  <MoroccoStageMap
                    lang={lang}
                    selectedStageId={stageId}
                    onSelectStage={setStageId}
                  />
                  {/* Featured Anime Sky Bonus Arena */}
                  <div className="grid grid-cols-1 gap-2">
                    {BONUS_STAGES.map((st) => {
                      const selected = stageId === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          data-testid={`stage-btn-${st.id}`}
                          onClick={() => setStageId(st.id)}
                          className={`group relative h-[68px] rounded-xl text-start border-2 transition-all overflow-hidden flex items-center justify-between px-3.5 ${
                            selected
                              ? 'border-emerald-300 ring-2 ring-emerald-400/50 scale-[1.01]'
                              : 'border-emerald-500/40 hover:border-emerald-300'
                          }`}
                        >
                          {st.backgroundUrl && (
                            <img
                              src={st.backgroundUrl}
                              alt={isAr ? st.nameAr : st.name}
                              className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                            />
                          )}
                          <div
                            className={`absolute inset-0 ${
                              isAr
                                ? 'bg-gradient-to-l from-[#071A12]/90 via-[#071A12]/48 to-transparent'
                                : 'bg-gradient-to-r from-[#071A12]/90 via-[#071A12]/48 to-transparent'
                            }`}
                          />
                          <div className="relative z-10 flex flex-col">
                            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                              <Sparkles className="w-3 h-3" />
                              {isAr ? 'حلبة الأنمي الخاصة' : 'Bonus Anime Arena'}
                            </span>
                            <span className="text-sm font-extrabold text-white drop-shadow">
                              {isAr ? st.nameAr : st.name}
                            </span>
                          </div>
                          <span
                            className={`relative z-10 px-2.5 py-1 rounded-lg text-[10px] font-black ${
                              selected
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-black/60 text-emerald-200 border border-emerald-400/40'
                            }`}
                          >
                            {selected ? (isAr ? 'مختارة' : 'SELECTED') : (isAr ? 'اختيار' : 'SELECT')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_STAGES.map((st) => {
                    const selected = stageId === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`stage-btn-${st.id}`}
                        onClick={() => setStageId(st.id)}
                        className={`group relative h-[74px] rounded-lg text-start border transition-all overflow-hidden flex flex-col justify-end p-2 ${
                          selected
                            ? 'border-amber-400 ring-2 ring-amber-400/50 scale-[1.01]'
                            : 'border-slate-800 hover:border-slate-500'
                        }`}
                      >
                        {st.backgroundUrl ? (
                          <img
                            src={st.backgroundUrl}
                            alt={isAr ? st.nameAr : st.name}
                            className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div
                            className="absolute inset-0"
                            style={{
                              background: `linear-gradient(135deg, ${st.skyTop}, ${st.accentColor}, ${st.ambientColor})`,
                            }}
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#080B12]/95 via-[#080B12]/45 to-transparent" />
                        <div className="relative z-10 text-xs font-extrabold text-white truncate drop-shadow">
                          {isAr ? st.nameAr : st.name}
                        </div>
                        <div className="relative z-10 text-[10px] font-semibold text-slate-300 truncate">
                          {isAr ? st.locationAr : st.location}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Challenge Difficulty (Easy / Medium / Hard) & Match Rules */}
            {mode === 'training' ? (
              <div className="bg-emerald-950/50 border border-emerald-500/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200 font-bold">
                <span>
                  {isAr
                    ? 'وضع التدريب الحر: طاقة سوبر لا نهائية ∞ · شفاء تلقائي · تحكم كامل في دمية التدريب'
                    : 'Free Training Dojo: Infinite EX ∞ · Auto-Heal · Full Dummy Behavior Controls'}
                </span>
              </div>
            ) : (
              <div className="bg-[#101521] border border-slate-800 rounded-xl p-3 space-y-2.5">
                {mode !== 'local2p' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-300 uppercase tracking-wider">
                        {t(lang, 'difficulty')}
                      </span>
                      <span className="text-[11px] font-bold text-slate-400">
                        {difficulty === 'rookie'
                          ? isAr
                            ? 'خصم هادئ · مثالي للتعلم والتدريب'
                            : 'Relaxed AI · Forgiving openings'
                          : difficulty === 'fighter'
                            ? isAr
                              ? 'تحدي متوازن · هجوم ودفاع ذكي'
                              : 'Balanced tactical AI · Smart combos'
                            : isAr
                              ? 'تحدي شرس · دفاع سريع وكومبوهات وسوبر!'
                              : 'Relentless AI · Anti-airs, blocks & EX supers!'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          {
                            id: 'rookie' as DifficultyLevel,
                            arSub: 'سهل · مريح',
                            enSub: 'Easy · Casual',
                            activeCls: 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_3px_0_#065F46]',
                          },
                          {
                            id: 'fighter' as DifficultyLevel,
                            arSub: 'متوسط · متوازن',
                            enSub: 'Medium · Balanced',
                            activeCls: 'bg-amber-500 text-slate-950 border-amber-300 shadow-[0_3px_0_#92400E]',
                          },
                          {
                            id: 'champion' as DifficultyLevel,
                            arSub: 'صعب · أسطوري',
                            enSub: 'Hard · Fierce',
                            activeCls: 'bg-rose-500 text-white border-rose-300 shadow-[0_3px_0_#881337]',
                          },
                        ] as const
                      ).map((lvl) => {
                        const isSel = difficulty === lvl.id;
                        return (
                          <button
                            key={lvl.id}
                            type="button"
                            data-testid={`diff-${lvl.id}`}
                            onClick={() => setDifficulty(lvl.id)}
                            className={`px-2.5 py-2 rounded-lg border text-center ${
                              isSel
                                ? lvl.activeCls
                                : 'bg-[#090B10] border-slate-800 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            <div className="font-display text-base font-extrabold leading-none">
                              {t(lang, lvl.id)}
                            </div>
                            <div className={`text-[10px] font-bold mt-0.5 ${isSel ? 'opacity-90' : 'text-slate-500'}`}>
                              {isAr ? lvl.arSub : lvl.enSub}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                  <span className="text-xs font-bold text-slate-400">{t(lang, 'rounds')}:</span>
                  <div className="flex bg-[#090B10] p-1 rounded-lg border border-slate-800">
                    {[3, 5].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setMaxRounds(r)}
                        className={`px-3 py-1 rounded text-xs font-bold tabular-nums transition-colors ${
                          maxRounds === r ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        BO{r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const StatBar: React.FC<{ label: string; value: number; color: string; icon: React.ReactNode }> = ({
  label,
  value,
  color,
  icon,
}) => (
  <div className="flex items-center gap-2 text-xs">
    <span className="text-slate-400 flex items-center gap-1 w-20 shrink-0">
      {icon}
      <span className="truncate">{label}</span>
    </span>
    <div className="flex-1 h-2 bg-slate-800 rounded-sm overflow-hidden">
      <div className="h-full transition-all duration-200" style={{ width: `${value}%`, backgroundColor: color }} />
    </div>
    <span className="font-mono text-[11px] font-bold text-slate-300 w-7 text-end tabular-nums">{value}</span>
  </div>
);
