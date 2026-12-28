import React, { useEffect, useRef, useState } from 'react';
import { FighterPortrait } from './FighterPortrait';
import {
  ArrowLeft,
  Bluetooth,
  Gamepad2,
  Keyboard,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Vibrate,
} from 'lucide-react';
import { evaluateCustomCombo } from '../game/combatEngine';
import {
  ACTION_META,
  CONTROL_PRESETS,
  DEFAULT_CONTROL_CONFIG,
  formatKeyCode,
} from '../game/controls';
import { FIGHTERS, getFighter } from '../game/fighters';
import {
  ConnectedGamepadInfo,
  DEFAULT_GAMEPAD_BINDINGS,
  DEFAULT_GAMEPAD_CONFIG,
  formatGamepadButton,
  GAMEPAD_ACTION_META,
  GamepadPoller,
  getConnectedGamepads,
  triggerGamepadRumble,
} from '../game/gamepad';
import { t } from '../game/i18n';
import {
  ControlAction,
  ControlConfig,
  CustomCombo,
  GamepadAction,
  GamepadAssignmentMode,
  Language,
  MoveKind,
} from '../game/types';

interface ComboControlsStudioProps {
  lang: Language;
  controls: ControlConfig;
  combos: CustomCombo[];
  activeComboByFighter: Record<string, MoveKind[]>;
  onUpdateControls: (cfg: ControlConfig) => void;
  onSaveCombo: (combo: CustomCombo) => void;
  onDeleteCombo: (id: string) => void;
  onEquipCombo: (fighterId: string, seq: MoveKind[]) => void;
  onTestComboInTraining: (fighterId: string, seq: MoveKind[]) => void;
  onBack: () => void;
}

const MOVE_ORDER: MoveKind[] = ['light', 'heavy', 'special1', 'special2', 'ultimate'];

export const ComboControlsStudio: React.FC<ComboControlsStudioProps> = ({
  lang,
  controls,
  combos,
  activeComboByFighter,
  onUpdateControls,
  onSaveCombo,
  onDeleteCombo,
  onEquipCombo,
  onTestComboInTraining,
  onBack,
}) => {
  const [tab, setTab] = useState<'combos' | 'controls'>('combos');
  const [selectedFighterId, setSelectedFighterId] = useState<string>(FIGHTERS[0].id);
  const [sequence, setSequence] = useState<MoveKind[]>(() => [...FIGHTERS[0].defaultCombo]);
  const [comboName, setComboName] = useState('Atlas Finisher');
  const [saveFeedback, setSaveFeedback] = useState('');

  // Control remapping state (Keyboard + USB/Bluetooth Gamepad)
  const [remapSlot, setRemapSlot] = useState<'p1' | 'p2'>('p1');
  const [listeningAction, setListeningAction] = useState<ControlAction | null>(null);
  const [listeningGamepadAction, setListeningGamepadAction] = useState<GamepadAction | null>(null);
  const [connectedPads, setConnectedPads] = useState<ConnectedGamepadInfo[]>([]);
  const gpPollerRef = useRef<GamepadPoller>(new GamepadPoller());

  const gpConfig = controls.gamepad ?? DEFAULT_GAMEPAD_CONFIG;
  const primaryPadStyle = connectedPads[0]?.style ?? 'generic';
  const fighter = getFighter(selectedFighterId);
  const evaluation = evaluateCustomCombo(fighter, sequence);
  const fighterCombos = combos.filter((c) => c.fighterId === selectedFighterId);
  const isAr = lang === 'ar';
  const isFr = lang === 'fr';
  const tr = (ar: string, en: string, fr: string) => (isAr ? ar : isFr ? fr : en);

  const POWER_PRESETS: Array<{ id: string; label: string; seq: MoveKind[] }> = [
    {
      id: 'starter',
      label: tr('عادي ← خارق', 'Normal → Power', 'Normal → Pouvoir'),
      seq: ['light', 'heavy', 'special1'],
    },
    {
      id: 'rush',
      label: tr('كومبو ← سبيسيال 2', 'Rush → EX Power', 'Rush → Pouvoir EX'),
      seq: ['light', 'heavy', 'special1', 'special2'],
    },
    {
      id: 'super',
      label: tr('سلسلة ← سوبر كامل', 'Full Chain → Super', 'Chaîne → Super'),
      seq: ['light', 'heavy', 'special1', 'ultimate'],
    },
  ];

  const getMoveTierBadge = (mId: MoveKind) => {
    if (mId === 'ultimate') return { label: 'SUPER', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/50' };
    if (mId === 'special1' || mId === 'special2')
      return { label: tr('خارق', 'POWER', 'POUVOIR'), cls: 'bg-purple-500/20 text-purple-300 border-purple-400/50' };
    return { label: tr('عادي', 'NORMAL', 'NORMAL'), cls: 'bg-sky-500/20 text-sky-300 border-sky-400/50' };
  };

  const isCancelLink = (from: MoveKind, to: MoveKind) => {
    const fromNormal = from === 'light' || from === 'heavy';
    const toPower = to === 'special1' || to === 'special2' || to === 'ultimate';
    if (from === 'light' && to === 'heavy') return true;
    if (fromNormal && toPower) return true;
    if ((from === 'special1' || from === 'special2') && to === 'ultimate') return true;
    return false;
  };

  const handleSelectFighter = (id: string) => {
    setSelectedFighterId(id);
    const active = activeComboByFighter[id] ?? getFighter(id).defaultCombo;
    setSequence([...active]);
    setSaveFeedback('');
  };

  const addMove = (m: MoveKind) => {
    if (sequence.length >= 6) return;
    setSequence((prev) => [...prev, m]);
  };

  const removeMoveAt = (idx: number) => {
    setSequence((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = () => {
    if (sequence.length < 2) {
      setSaveFeedback(isAr ? 'أضف حركتين على الأقل لحفظ الكومبو' : 'Add at least 2 moves to save a combo');
      return;
    }
    const cleanName = comboName.trim() || `${fighter.name} Combo`;
    const newCombo: CustomCombo = {
      id: `cmb_${Date.now()}`,
      fighterId: fighter.id,
      name: cleanName.slice(0, 32),
      sequence: [...sequence],
      createdAt: Date.now(),
    };
    onSaveCombo(newCombo);
    onEquipCombo(fighter.id, newCombo.sequence);
    setSaveFeedback(isAr ? 'تم الحفظ والتجهيز بنجاح!' : 'Saved & equipped for battle!');
    window.setTimeout(() => setSaveFeedback(''), 2500);
  };

  // Listen for key press when rebinding a control
  useEffect(() => {
    if (!listeningAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningAction(null);
        return;
      }
      const next: ControlConfig = {
        ...controls,
        [remapSlot]: {
          ...controls[remapSlot],
          [listeningAction]: e.code,
        },
      };
      onUpdateControls(next);
      setListeningAction(null);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [listeningAction, controls, remapSlot, onUpdateControls]);

  // Detect connected USB / Bluetooth gamepads live while Controls tab is open
  useEffect(() => {
    if (tab !== 'controls') return;
    const refreshPads = () => {
      setConnectedPads(getConnectedGamepads(gpConfig.assignment));
    };
    refreshPads();
    window.addEventListener('gamepadconnected', refreshPads);
    window.addEventListener('gamepaddisconnected', refreshPads);
    const interval = window.setInterval(refreshPads, 500);
    return () => {
      window.removeEventListener('gamepadconnected', refreshPads);
      window.removeEventListener('gamepaddisconnected', refreshPads);
      window.clearInterval(interval);
    };
  }, [tab, gpConfig.assignment]);

  // Poll for first button pressed on any connected PC/Bluetooth gamepad when remapping
  useEffect(() => {
    if (!listeningGamepadAction) return;
    let rafId = 0;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setListeningGamepadAction(null);
      }
    };
    window.addEventListener('keydown', onEsc);

    const pollLoop = () => {
      const btn = gpPollerRef.current.pollFirstPressedButton();
      if (btn !== null) {
        onUpdateControls({
          ...controls,
          gamepad: {
            ...gpConfig,
            bindings: {
              ...gpConfig.bindings,
              [listeningGamepadAction]: btn,
            },
          },
        });
        setListeningGamepadAction(null);
        return;
      }
      rafId = window.requestAnimationFrame(pollLoop);
    };
    rafId = window.requestAnimationFrame(pollLoop);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onEsc);
    };
  }, [listeningGamepadAction, controls, gpConfig, onUpdateControls]);

  return (
    <div
      className={`w-full h-full bg-[#090B10] text-slate-100 flex flex-col overflow-hidden ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-800 bg-[#0E121C] shrink-0 gap-4">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] text-sm font-bold text-slate-200 transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>

        {/* Segmented Tab Control */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B10] border border-slate-800">
          <button
            type="button"
            onClick={() => setTab('combos')}
            className={`px-4 py-1.5 rounded-md text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
              tab === 'combos' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{t(lang, 'combosTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`px-4 py-1.5 rounded-md text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
              tab === 'controls' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Keyboard className="w-4 h-4" />
            <span>{t(lang, 'controlsTab')}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onTestComboInTraining(fighter.id, sequence.length ? sequence : fighter.defaultCombo)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4" />
          <span>{t(lang, 'testInArena')}</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto arena-scroll p-5 max-w-6xl w-full mx-auto">
        {tab === 'combos' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Fighter Picker */}
            <div className="lg:col-span-4 bg-[#101521] border border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-lg overflow-hidden border-2 border-amber-400 shrink-0">
                  <FighterPortrait
                    fighter={fighter}
                    alt={fighter.name}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-white leading-none">
                    {fighter.name}
                  </h2>
                  <p className="text-xs text-amber-300 font-semibold mt-0.5">
                    {isAr ? fighter.titleAr : fighter.title}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {isAr ? fighter.archetypeLabelAr : fighter.archetypeLabel}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {FIGHTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleSelectFighter(f.id)}
                    className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                      selectedFighterId === f.id
                        ? 'border-amber-400 ring-2 ring-amber-400/35'
                        : 'border-slate-700 hover:border-slate-400'
                    }`}
                    aria-label={`Customize combos for ${f.name}`}
                  >
                    <FighterPortrait
                      fighter={f}
                      alt={f.name}
                      className="w-full h-full object-cover object-top"
                    />
                  </button>
                ))}
              </div>

              {/* Saved Combos List for this Fighter */}
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  {isAr ? 'الكومبوهات المحفوظة' : 'Saved Combos'} ({fighterCombos.length})
                </div>
                {fighterCombos.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isAr
                      ? 'لم تحفظ أي كومبو مخصص لهذا المقاتل بعد.'
                      : 'No custom combos saved for this fighter yet.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto arena-scroll">
                    {fighterCombos.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 bg-[#161D2E] border border-slate-700/80 rounded-lg px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSequence([...c.sequence]);
                            setComboName(c.name);
                            onEquipCombo(fighter.id, c.sequence);
                          }}
                          className="text-start flex-1 min-w-0"
                        >
                          <div className="text-xs font-bold text-white truncate">{c.name}</div>
                          <div className="text-[11px] text-amber-300 truncate">
                            {c.sequence.map((m) => fighter.moves[m].name).join(' → ')}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCombo(c.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400"
                          aria-label={`Delete combo ${c.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Move Palette & Live Combo Sequence Chain */}
            <div className="lg:col-span-8 space-y-4">
              {/* Available Fighter Moves */}
              <div className="bg-[#101521] border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    {tr(
                      'اربط الضربات العادية بالحركات الخارقة (حتى 6 حركات)',
                      'Link Normal Strikes into Powers (Up to 6 Hits)',
                      'Enchaînez coups normaux et pouvoirs (jusqu’à 6)'
                    )}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {POWER_PRESETS.map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => {
                          setSequence([...pr.seq]);
                          setComboName(`${fighter.name} ${pr.id === 'super' ? 'Super' : pr.id === 'rush' ? 'EX' : 'Chain'}`);
                        }}
                        className="px-2.5 py-1 rounded-md bg-purple-950/70 hover:bg-purple-900/80 border border-purple-500/50 text-[10px] font-bold text-purple-200 transition-colors"
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {MOVE_ORDER.map((mId) => {
                    const m = fighter.moves[mId];
                    const badge = getMoveTierBadge(mId);
                    return (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => addMove(mId)}
                        disabled={sequence.length >= 6}
                        className="text-start p-3 rounded-lg bg-[#161D2E] hover:bg-[#1E2740] border border-slate-700/80 hover:border-amber-400 disabled:opacity-45 transition-all"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-white truncate">
                            {isAr ? m.nameAr : m.name}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-black shrink-0 ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                          {isAr ? m.descriptionAr : m.description}
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          <span dir="ltr" className="text-[11px] font-mono text-amber-300 tabular-nums">
                            {m.damage} DMG · {m.exCost > 0 ? `${m.exCost} EX` : `+${m.exGain} EX`}
                          </span>
                          <Plus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Chain Builder */}
              <div className="bg-[#101521] border border-slate-800 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                      {t(lang, 'comboChain')} ({sequence.length}/6)
                    </span>
                    <span className="font-display text-lg font-extrabold text-amber-400 tracking-wide">
                      {evaluation.rating}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-300">
                    <span>
                      DMG: <strong className="text-amber-300">{evaluation.totalDamage}</strong>
                    </span>
                    <span>
                      EX Cost: <strong className="text-sky-300">{evaluation.totalExCost}</strong>
                    </span>
                    <span>
                      Speed: <strong className="text-emerald-300">{evaluation.duration}s</strong>
                    </span>
                  </div>
                </div>

                {/* Sequence Steps with Power-Cancel Indicators */}
                <div className="min-h-[82px] bg-[#090B10] border border-slate-800 rounded-lg p-3 flex flex-wrap items-center gap-2">
                  {sequence.length === 0 ? (
                    <span className="text-xs text-slate-500">
                      {tr(
                        'اختر حركات من الأعلى لتصميم كومبو مخصص...',
                        'Select moves above to assemble your combo...',
                        'Sélectionnez des coups ci-dessus pour créer un combo...'
                      )}
                    </span>
                  ) : (
                    sequence.map((mId, idx) => {
                      const m = fighter.moves[mId];
                      const badge = getMoveTierBadge(mId);
                      const nextId = sequence[idx + 1];
                      const cancels = nextId ? isCancelLink(mId, nextId) : false;
                      return (
                        <React.Fragment key={`${mId}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => removeMoveAt(idx)}
                            className="px-3 py-2 rounded-lg bg-[#1A2338] hover:bg-rose-950 border border-amber-500/40 hover:border-rose-400 text-xs font-bold text-white transition-colors"
                            title="Click to remove step"
                          >
                            <div className="flex items-center gap-1.5 justify-center">
                              <span>{isAr ? m.nameAr : m.name}</span>
                              <span className={`px-1 rounded border text-[8px] font-black ${badge.cls}`}>{badge.label}</span>
                            </div>
                            <div dir="ltr" className="text-[10px] font-mono text-amber-300">{m.damage} DMG</div>
                          </button>
                          {idx < sequence.length - 1 && (
                            <span
                              className={`font-extrabold text-sm ${cancels ? 'text-amber-400' : 'text-slate-500'}`}
                              title={cancels ? 'Hit-Cancel Link!' : 'Link'}
                              aria-hidden="true"
                            >
                              {cancels ? '⚡' : '→'}
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </div>

                {/* Name + Save + Clear */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <label htmlFor="combo-name-input" className="sr-only">
                    Combo Name
                  </label>
                  <input
                    id="combo-name-input"
                    type="text"
                    value={comboName}
                    maxLength={32}
                    onChange={(e) => setComboName(e.target.value)}
                    placeholder={isAr ? 'اسم الكومبو...' : 'Combo name...'}
                    className="flex-1 min-w-[180px] px-3.5 py-2.5 rounded-lg bg-[#090B10] border border-slate-700 focus:border-amber-400 focus:outline-none text-sm text-white"
                  />

                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-2 transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    <span>{t(lang, 'saveCombo')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSequence([])}
                    className="px-4 py-2.5 rounded-lg bg-[#181F30] hover:bg-[#232D45] border border-slate-700 text-slate-200 font-bold text-sm"
                  >
                    {t(lang, 'clearCombo')}
                  </button>
                </div>

                {saveFeedback && (
                  <p className="text-xs font-bold text-emerald-400">{saveFeedback}</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* CONTROLS REMAPPING TAB */
          <div className="space-y-5">
            <div className="bg-[#101521] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRemapSlot('p1');
                    setListeningAction(null);
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-bold ${
                    remapSlot === 'p1' ? 'bg-amber-500 text-slate-950' : 'bg-[#181F30] text-slate-300'
                  }`}
                >
                  {t(lang, 'player1')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemapSlot('p2');
                    setListeningAction(null);
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-bold ${
                    remapSlot === 'p2' ? 'bg-sky-400 text-slate-950' : 'bg-[#181F30] text-slate-300'
                  }`}
                >
                  {t(lang, 'player2')}
                </button>
              </div>

              {/* Presets for P1 */}
              <div className="flex flex-wrap items-center gap-2">
                {Object.entries(CONTROL_PRESETS).map(([key, preset]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      onUpdateControls({
                        ...controls,
                        p1: { ...preset.p1 },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#161D2E] hover:bg-[#1E2740] border border-slate-700 text-xs font-semibold text-slate-200"
                  >
                    {isAr ? preset.labelAr : preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onUpdateControls(DEFAULT_CONTROL_CONFIG)}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-xs font-bold text-rose-200 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t(lang, 'resetDefaults')}</span>
                </button>
              </div>
            </div>

            {/* Interactive Key Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ACTION_META.map((item) => {
                const isListening = listeningAction === item.action;
                const currentKey = controls[remapSlot][item.action];
                return (
                  <div
                    key={item.action}
                    className="flex items-center justify-between bg-[#101521] border border-slate-800 rounded-xl px-4 py-3"
                  >
                    <span className="text-sm font-bold text-slate-200">
                      {isAr ? item.labelAr : item.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setListeningAction(isListening ? null : item.action)}
                      className={`min-w-[92px] px-3.5 py-2 rounded-lg font-mono text-xs font-extrabold transition-colors ${
                        isListening
                          ? 'bg-amber-500 text-slate-950 animate-pulse'
                          : 'bg-[#182032] hover:bg-[#232F4A] border border-slate-700 text-amber-300'
                      }`}
                    >
                      {isListening ? t(lang, 'pressAnyKey') : formatKeyCode(currentKey)}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* USB & BLUETOOTH GAMEPAD CONTROLLER PANEL (PC + PHONE + LOCAL 2P!) */}
            <div
              data-testid="gamepad-controls-panel"
              className="bg-[#101521] border border-indigo-500/40 rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-lg bg-indigo-500/20 border border-indigo-400/50 flex items-center justify-center text-indigo-300 shrink-0">
                    <Gamepad2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm sm:text-base font-black text-white">
                        {isAr ? 'تحكم المانيطة (PC USB / بلوتوث الهاتف)' : 'USB & Bluetooth Gamepad Controller'}
                      </h3>
                      <Bluetooth className="w-4 h-4 text-sky-400" />
                    </div>
                    <p className="text-xs text-slate-400">
                      {isAr
                        ? 'يدعم PS4 / PS5 / Xbox وأي مانيطة بلوتوث على الهاتف أو الحاسوب — بما فيها قتال 2 لاعبين لوكال!'
                        : 'Works with PS4, PS5, Xbox & Bluetooth phone controllers — supports 1 or 2 controllers in Local 2P!'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-gamepad-test-rumble"
                    onClick={() => triggerGamepadRumble('heavy', gpConfig)}
                    className="px-3 py-1.5 rounded-lg bg-[#161E32] hover:bg-[#1E2A44] border border-indigo-500/50 text-xs font-bold text-indigo-200 flex items-center gap-1.5"
                  >
                    <Vibrate className="w-3.5 h-3.5" />
                    <span>{isAr ? 'اختبار الاهتزاز' : 'Test Rumble'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateControls({
                        ...controls,
                        gamepad: {
                          ...gpConfig,
                          bindings: { ...DEFAULT_GAMEPAD_BINDINGS },
                        },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
                  >
                    {isAr ? 'أزرار افتراضية' : 'Reset Pad'}
                  </button>
                </div>
              </div>

              {/* Connected Controllers Live List */}
              <div className="bg-[#0A0E18] border border-slate-800 rounded-lg p-3">
                {connectedPads.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    {isAr
                      ? 'اربط المانيطة عبر USB أو بلوتوث الهاتف واضغط على أي زر فيها لتتفعل تلقائياً فوراً.'
                      : 'Connect your USB or Bluetooth controller and press any button on it to activate automatically.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {connectedPads.map((pad) => (
                      <div
                        key={pad.index}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-950/70 border border-indigo-400/50 text-xs"
                      >
                        <span
                          className={`px-1.5 py-0.5 rounded font-black text-[10px] ${
                            pad.assignedSlot === 1
                              ? 'bg-amber-400 text-slate-950'
                              : pad.assignedSlot === 2
                                ? 'bg-sky-400 text-slate-950'
                                : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {pad.assignedSlot ? `P${pad.assignedSlot}` : 'IDLE'}
                        </span>
                        <span className="font-bold text-white">{pad.shortName}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Local 2P Controller Assignment Selector */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-300">
                  {isAr ? 'توزيع المانيطة فـ اللعب اللوكال (2P):' : 'Local 2P Controller Assignment:'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'auto' as GamepadAssignmentMode,
                        ar: 'تلقائي (مانيطة 1→P1 · 2→P2)',
                        en: 'Auto (Pad 1→P1 · Pad 2→P2)',
                      },
                      {
                        id: 'p2_only' as GamepadAssignmentMode,
                        ar: 'المانيطة لـ P2 (و P1 كيبورد)',
                        en: 'Pad → P2 (Keyboard P1)',
                      },
                      {
                        id: 'swapped' as GamepadAssignmentMode,
                        ar: 'تبديل المانيطات (P1 ↔ P2)',
                        en: 'Swap Pads (P1 ↔ P2)',
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`gamepad-assign-${opt.id}`}
                      onClick={() =>
                        onUpdateControls({
                          ...controls,
                          gamepad: { ...gpConfig, assignment: opt.id },
                        })
                      }
                      className={`px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                        gpConfig.assignment === opt.id
                          ? 'bg-indigo-500 text-white border-indigo-300'
                          : 'bg-[#0B0F1A] text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {isAr ? opt.ar : opt.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Gamepad Button Remap Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {GAMEPAD_ACTION_META.map((item) => {
                  const isListening = listeningGamepadAction === item.action;
                  const btnIdx = gpConfig.bindings[item.action];
                  return (
                    <div
                      key={item.action}
                      className="flex items-center justify-between bg-[#0B0F1A] border border-slate-800 rounded-lg px-3.5 py-2.5"
                    >
                      <span className="text-xs sm:text-sm font-bold text-slate-200">
                        {isAr ? item.labelAr : item.label}
                      </span>
                      <button
                        type="button"
                        data-testid={`gamepad-bind-${item.action}`}
                        onClick={() => {
                          setListeningAction(null);
                          setListeningGamepadAction(isListening ? null : item.action);
                        }}
                        className={`min-w-[82px] px-3 py-1.5 rounded-lg font-mono text-xs font-extrabold transition-colors ${
                          isListening
                            ? 'bg-indigo-500 text-white animate-pulse'
                            : 'bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-500/50 text-indigo-200'
                        }`}
                      >
                        {isListening
                          ? isAr
                            ? 'اضغط زر...'
                            : 'Press Btn...'
                          : formatGamepadButton(btnIdx, primaryPadStyle)}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Vibration Toggle */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                <div className="text-xs text-slate-300 font-semibold">
                  {isAr ? 'اهتزاز المانيطة عند الضربات القوية' : 'Controller Vibration / Rumble on Hits'}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gpConfig.vibration}
                  onClick={() =>
                    onUpdateControls({
                      ...controls,
                      gamepad: { ...gpConfig, vibration: !gpConfig.vibration },
                    })
                  }
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                    gpConfig.vibration
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {gpConfig.vibration ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* On-screen touch pad toggle */}
            <div className="bg-[#101521] border border-slate-800 rounded-xl p-4 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-white">{t(lang, 'touchControls')}</div>
                <div className="text-xs text-slate-400">
                  {isAr
                    ? 'إظهار أزرار التحكم باللمس داخل الحلبة للهواتف والأجهزة اللوحية'
                    : 'Display interactive arcade buttons on screen for touchscreens & tablets'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={controls.touchControls}
                onClick={() =>
                  onUpdateControls({ ...controls, touchControls: !controls.touchControls })
                }
                className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors ${
                  controls.touchControls
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {controls.touchControls ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
