import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Shield, Sparkles, Swords, Wind, Zap } from 'lucide-react';
import { pickLang } from '../game/i18n';
import { resolveAnalogStickInput } from '../game/touchStick';
import { Language } from '../game/types';

export type TouchHoldKey = 'left' | 'right' | 'crouch' | 'block';
export type TouchTapAction =
  | 'jump'
  | 'light'
  | 'heavy'
  | 'special1'
  | 'special2'
  | 'ultimate'
  | 'dash'
  | 'customCombo';

interface MobileTouchControllerProps {
  lang: Language;
  exReady: boolean;
  /** Compact sizing for short phone landscape viewports (<= 460px height) */
  compact: boolean;
  /** Ultra-compact sizing for very short browser strips (<= 290px height, e.g. Chrome mobile preview bar open) */
  ultraCompact: boolean;
  /** Folded / narrow portrait phone width (<= 430px) so analog stick + 6 circles never clip horizontally */
  narrowFolded?: boolean;
  onHoldChange: (key: TouchHoldKey, held: boolean) => void;
  onTriggerAction: (action: TouchTapAction) => void;
}

export const MobileTouchController: React.FC<MobileTouchControllerProps> = ({
  lang,
  exReady,
  compact,
  ultraCompact,
  narrowFolded = false,
  onHoldChange,
  onTriggerAction,
}) => {
  const isAr = lang === 'ar';
  const L = (ar: string, en: string, fr: string) => pickLang(lang, ar, en, fr);
  const mini = ultraCompact || narrowFolded;

  // Responsive enlarged analog joystick dimensions
  const baseSize = mini ? 96 : compact ? 120 : 138;
  const knobSize = mini ? 40 : compact ? 48 : 54;
  const maxRadius = Math.round((baseSize - knobSize) * 0.56);

  const stickRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const jumpArmedRef = useRef(true);
  const jumpRearmTimerRef = useRef<number | null>(null);
  const prevDirsRef = useRef({ left: false, right: false, crouch: false });

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);
  const [activeDir, setActiveDir] = useState({ left: false, right: false, crouch: false, up: false });
  const [pressedBtn, setPressedBtn] = useState<string | null>(null);

  const releaseStick = useCallback(() => {
    activePointerIdRef.current = null;
    jumpArmedRef.current = true;
    if (jumpRearmTimerRef.current) {
      window.clearTimeout(jumpRearmTimerRef.current);
      jumpRearmTimerRef.current = null;
    }
    setStickActive(false);
    setKnobOffset({ x: 0, y: 0 });
    setActiveDir({ left: false, right: false, crouch: false, up: false });

    if (prevDirsRef.current.left) onHoldChange('left', false);
    if (prevDirsRef.current.right) onHoldChange('right', false);
    if (prevDirsRef.current.crouch) onHoldChange('crouch', false);
    prevDirsRef.current = { left: false, right: false, crouch: false };
  }, [onHoldChange]);

  // Safety cleanup on unmount
  useEffect(() => {
    return () => {
      if (jumpRearmTimerRef.current) {
        window.clearTimeout(jumpRearmTimerRef.current);
      }
      if (prevDirsRef.current.left) onHoldChange('left', false);
      if (prevDirsRef.current.right) onHoldChange('right', false);
      if (prevDirsRef.current.crouch) onHoldChange('crouch', false);
    };
  }, [onHoldChange]);

  const updateStickFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = stickRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const resolved = resolveAnalogStickInput(clientX - centerX, clientY - centerY, maxRadius);
      setKnobOffset({ x: resolved.knobX, y: resolved.knobY });
      setActiveDir({
        left: resolved.left,
        right: resolved.right,
        crouch: resolved.crouch,
        up: resolved.jumpZone,
      });

      if (resolved.left !== prevDirsRef.current.left) {
        onHoldChange('left', resolved.left);
      }
      if (resolved.right !== prevDirsRef.current.right) {
        onHoldChange('right', resolved.right);
      }
      if (resolved.crouch !== prevDirsRef.current.crouch) {
        onHoldChange('crouch', resolved.crouch);
      }
      prevDirsRef.current = {
        left: resolved.left,
        right: resolved.right,
        crouch: resolved.crouch,
      };

      if (resolved.jumpZone) {
        if (jumpArmedRef.current) {
          onTriggerAction('jump');
          jumpArmedRef.current = false;
          if (jumpRearmTimerRef.current) {
            window.clearTimeout(jumpRearmTimerRef.current);
          }
          jumpRearmTimerRef.current = window.setTimeout(() => {
            jumpArmedRef.current = true;
            jumpRearmTimerRef.current = null;
          }, 440);
        }
      } else {
        jumpArmedRef.current = true;
        if (jumpRearmTimerRef.current) {
          window.clearTimeout(jumpRearmTimerRef.current);
          jumpRearmTimerRef.current = null;
        }
      }
    },
    [maxRadius, onHoldChange, onTriggerAction]
  );

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without capture support
    }
    setStickActive(true);
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    releaseStick();
  };

  const fireTap = (id: string, action: TouchTapAction) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setPressedBtn(id);
    onTriggerAction(action);
  };

  const releaseTap = (id: string) => () => {
    setPressedBtn((prev) => (prev === id ? null : prev));
  };

  // Enlarged circle cluster sizing tuned for folded portrait phones (360px+) and rotated landscape viewports
  const clusterW = mini ? 168 : compact ? 198 : 228;
  const clusterH = mini ? 120 : compact ? 146 : 166;
  const mainBtnCls = mini ? 'w-[52px] h-[52px]' : compact ? 'w-[64px] h-[64px]' : 'w-[76px] h-[76px]';
  const medBtnCls = mini ? 'w-[44px] h-[44px]' : compact ? 'w-[54px] h-[54px]' : 'w-[60px] h-[60px]';
  const sideBtnCls = mini ? 'w-[40px] h-[40px]' : compact ? 'w-[52px] h-[52px]' : 'w-[58px] h-[58px]';

  return (
    <div
      data-testid="arcade-control-deck"
      data-transparent="true"
      data-mode="analog-circles"
      dir="ltr"
      className={`pointer-events-none w-full max-w-[1380px] mx-auto flex items-end justify-between ${
        mini ? 'px-1.5 pb-1' : 'px-2 sm:px-4 pb-1 sm:pb-2'
      } touch-none select-none`}
    >
      {/* LEFT THUMB ZONE: Translucent Virtual Analog Joystick + Circular Dash & Block */}
      <div className={`pointer-events-auto flex items-end ${mini ? 'gap-1' : 'gap-2 sm:gap-2.5'}`}>
        {/* Virtual Analog Stick Base */}
        <div
          ref={stickRef}
          data-testid="analog-stick-base"
          role="application"
          aria-label={isAr ? 'عصا التحكم الأنالوغ للحركة والقفز' : 'Virtual analog movement joystick'}
          onPointerDown={handleStickPointerDown}
          onPointerMove={handleStickPointerMove}
          onPointerUp={handleStickPointerUp}
          onPointerCancel={handleStickPointerUp}
          style={{ width: `${baseSize}px`, height: `${baseSize}px` }}
          className={`relative rounded-full flex items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-colors ${
            stickActive
              ? 'bg-slate-950/32 border-[1.5px] border-amber-300/70 shadow-[0_0_18px_rgba(251,191,36,0.22)]'
              : 'bg-slate-950/20 border-[1.5px] border-white/38'
          }`}
        >
          {/* Inner Guide Ring */}
          <div className="absolute inset-2 rounded-full border border-white/15 pointer-events-none" />

          {/* Subtle Cardinal Direction Arrows */}
          <span
            className={`absolute top-1.5 text-[9px] font-black pointer-events-none transition-colors ${
              activeDir.up ? 'text-amber-300' : 'text-white/45'
            }`}
          >
            ▲
          </span>
          <span
            className={`absolute bottom-1.5 text-[9px] font-black pointer-events-none transition-colors ${
              activeDir.crouch ? 'text-amber-300' : 'text-white/45'
            }`}
          >
            ▼
          </span>
          <span
            className={`absolute left-2 text-[9px] font-black pointer-events-none transition-colors ${
              activeDir.left ? 'text-amber-300' : 'text-white/45'
            }`}
          >
            ◀
          </span>
          <span
            className={`absolute right-2 text-[9px] font-black pointer-events-none transition-colors ${
              activeDir.right ? 'text-amber-300' : 'text-white/45'
            }`}
          >
            ▶
          </span>

          {/* Draggable Analog Thumb Knob */}
          <div
            data-testid="analog-stick-knob"
            style={{
              width: `${knobSize}px`,
              height: `${knobSize}px`,
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
            className={`rounded-full pointer-events-none flex items-center justify-center border-[1.5px] shadow-[0_2px_10px_rgba(0,0,0,0.45)] ${
              stickActive
                ? 'bg-amber-300/50 border-white/90'
                : 'bg-white/26 border-white/65'
            }`}
          >
            <div className="w-2.5 h-2.5 rounded-full bg-white/80" />
          </div>
        </div>

        {/* Circular Utility Stack: Dash (top) + Block (bottom) */}
        <div className={`flex flex-col ${mini ? 'gap-1.5' : 'gap-2'} pb-0.5`}>
          <button
            type="button"
            tabIndex={-1}
            data-testid="touch-btn-dash"
            aria-label={isAr ? 'اندفاع' : 'Dash'}
            onPointerDown={fireTap('dash', 'dash')}
            onPointerUp={releaseTap('dash')}
            onPointerLeave={releaseTap('dash')}
            onPointerCancel={releaseTap('dash')}
            className={`${sideBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center transition-transform ${
              pressedBtn === 'dash'
                ? 'scale-90 bg-cyan-400/55 border-white text-white'
                : 'bg-cyan-950/28 border-cyan-200/60 text-cyan-100'
            }`}
          >
            <Wind className={`${mini ? 'w-3.5 h-3.5' : compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} drop-shadow`} />
            {!mini && (
              <span className={`${compact ? 'text-[8.5px]' : 'text-[9.5px]'} font-black leading-none mt-0.5 drop-shadow`}>
                {L('اندفاع', 'DASH', 'ESQ')}
              </span>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="touch-btn-block"
            aria-label={isAr ? 'دفاع' : 'Block'}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setPressedBtn('block');
              onHoldChange('block', true);
            }}
            onPointerUp={() => {
              setPressedBtn((p) => (p === 'block' ? null : p));
              onHoldChange('block', false);
            }}
            onPointerLeave={() => {
              setPressedBtn((p) => (p === 'block' ? null : p));
              onHoldChange('block', false);
            }}
            onPointerCancel={() => {
              setPressedBtn((p) => (p === 'block' ? null : p));
              onHoldChange('block', false);
            }}
            className={`${sideBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center transition-transform ${
              pressedBtn === 'block'
                ? 'scale-90 bg-sky-400/55 border-white text-white'
                : 'bg-sky-950/30 border-sky-200/60 text-sky-100'
            }`}
          >
            <Shield className={`${mini ? 'w-3.5 h-3.5' : compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} drop-shadow`} />
            {!mini && (
              <span className={`${compact ? 'text-[8.5px]' : 'text-[9.5px]'} font-black leading-none mt-0.5 drop-shadow`}>
                {L('دفاع', 'GUARD', 'GARDE')}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* RIGHT THUMB ZONE: Ergonomic Mobile Game Circular Action Arc */}
      <div
        data-testid="circular-action-pad"
        style={{ width: `${clusterW}px`, height: `${clusterH}px` }}
        className="pointer-events-auto relative shrink-0"
      >
        {/* 1. Primary Big Circle (Bottom-Right): PUNCH */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-punch"
          aria-label={isAr ? 'لكمة يد' : 'Punch'}
          onPointerDown={fireTap('punch', 'light')}
          onPointerUp={releaseTap('punch')}
          onPointerLeave={releaseTap('punch')}
          onPointerCancel={releaseTap('punch')}
          className={`absolute right-0 bottom-0 ${mainBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center text-white transition-transform shadow-[0_2px_10px_rgba(0,0,0,0.3)] ${
            pressedBtn === 'punch'
              ? 'scale-90 bg-white/45 border-white'
              : 'bg-slate-950/28 border-white/65'
          }`}
        >
          <Swords className={`${mini ? 'w-4 h-4' : compact ? 'w-[18px] h-[18px]' : 'w-5 h-5'} drop-shadow`} />
          <span className={`${mini ? 'text-[8.5px]' : compact ? 'text-[10px]' : 'text-[11px]'} font-black leading-none mt-0.5 drop-shadow`}>
            {L('لكمة', 'PUNCH', 'POING')}
          </span>
        </button>

        {/* 2. Lower-Left of Punch: KICK */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-kick"
          aria-label={isAr ? 'ركلة رجل' : 'Kick'}
          onPointerDown={fireTap('kick', 'heavy')}
          onPointerUp={releaseTap('kick')}
          onPointerLeave={releaseTap('kick')}
          onPointerCancel={releaseTap('kick')}
          className={`absolute ${mini ? 'right-[58px] bottom-[2px]' : compact ? 'right-[72px] bottom-[3px]' : 'right-[84px] bottom-[4px]'} ${medBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center text-white transition-transform ${
            pressedBtn === 'kick'
              ? 'scale-90 bg-orange-400/65 border-white'
              : 'bg-orange-600/28 border-amber-200/70'
          }`}
        >
          <Flame className={`${mini ? 'w-3.5 h-3.5' : compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} text-amber-200 drop-shadow`} />
          <span className={`${mini ? 'text-[8px]' : compact ? 'text-[9px]' : 'text-[10px]'} font-black leading-none mt-0.5 drop-shadow`}>
            {L('ركلة', 'KICK', 'PIED')}
          </span>
        </button>

        {/* 3. Far Bottom-Left: COMBO */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-combo"
          aria-label={isAr ? 'كومبو' : 'Combo'}
          onPointerDown={fireTap('combo', 'customCombo')}
          onPointerUp={releaseTap('combo')}
          onPointerLeave={releaseTap('combo')}
          onPointerCancel={releaseTap('combo')}
          className={`absolute ${mini ? 'left-0 bottom-[4px]' : compact ? 'left-0 bottom-[6px]' : 'left-[4px] bottom-[8px]'} ${medBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center text-white transition-transform ${
            pressedBtn === 'combo'
              ? 'scale-90 bg-emerald-400/65 border-white'
              : 'bg-emerald-600/26 border-emerald-200/65'
          }`}
        >
          <span className={`${mini ? 'text-[8px]' : compact ? 'text-[9.5px]' : 'text-[10.5px]'} font-black leading-none drop-shadow`}>
            {isAr ? 'كومبو' : 'COMBO'}
          </span>
        </button>

        {/* 4. Top-Right (Above Punch): HADOUKEN (1s Power) */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-hadouken"
          aria-label={isAr ? 'هادوغان' : 'Hadouken'}
          onPointerDown={fireTap('hadouken', 'special1')}
          onPointerUp={releaseTap('hadouken')}
          onPointerLeave={releaseTap('hadouken')}
          onPointerCancel={releaseTap('hadouken')}
          className={`absolute ${mini ? 'right-[4px] bottom-[58px]' : compact ? 'right-[4px] bottom-[72px]' : 'right-[6px] bottom-[84px]'} ${medBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center text-white transition-transform ${
            pressedBtn === 'hadouken'
              ? 'scale-90 bg-sky-400/70 border-white'
              : 'bg-sky-500/30 border-cyan-200/75'
          }`}
        >
          <Zap className={`${mini ? 'w-3.5 h-3.5' : compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} text-cyan-200 drop-shadow`} />
          <span className={`${mini ? 'text-[7.5px]' : compact ? 'text-[8.5px]' : 'text-[9.5px]'} font-black leading-none mt-0.5 drop-shadow`}>
            {isAr ? 'هادو' : 'PWR'}
          </span>
        </button>

        {/* 5. Top-Middle Arc: SPECIAL (4s) */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-special"
          aria-label={isAr ? 'سبيسيال' : 'Special'}
          onPointerDown={fireTap('special', 'special2')}
          onPointerUp={releaseTap('special')}
          onPointerLeave={releaseTap('special')}
          onPointerCancel={releaseTap('special')}
          className={`absolute ${mini ? 'right-[56px] bottom-[54px]' : compact ? 'right-[68px] bottom-[68px]' : 'right-[80px] bottom-[78px]'} ${medBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center text-white transition-transform ${
            pressedBtn === 'special'
              ? 'scale-90 bg-rose-400/70 border-white'
              : 'bg-rose-600/30 border-rose-200/75'
          }`}
        >
          <Sparkles className={`${mini ? 'w-3.5 h-3.5' : compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} text-rose-200 drop-shadow`} />
          <span className={`${mini ? 'text-[7.5px]' : compact ? 'text-[8.5px]' : 'text-[9.5px]'} font-black leading-none mt-0.5 drop-shadow`}>
            {L('سبيس', 'SPEC', 'SPEC')}
          </span>
        </button>

        {/* 6. Top-Left Arc: EX SUPER (Glows bright gold when ready!) */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="touch-btn-ex"
          aria-label={isAr ? 'سوبر EX' : 'EX Super'}
          onPointerDown={fireTap('ex', 'ultimate')}
          onPointerUp={releaseTap('ex')}
          onPointerLeave={releaseTap('ex')}
          onPointerCancel={releaseTap('ex')}
          className={`absolute ${mini ? 'left-[2px] bottom-[54px]' : compact ? 'left-[2px] bottom-[66px]' : 'left-[4px] bottom-[76px]'} ${medBtnCls} rounded-full border-[1.5px] flex flex-col items-center justify-center transition-transform ${
            pressedBtn === 'ex'
              ? 'scale-90 bg-amber-300/80 border-white text-slate-950'
              : exReady
                ? 'bg-amber-400/58 border-white text-white shadow-[0_0_18px_rgba(245,158,11,0.9)]'
                : 'bg-amber-900/28 border-amber-300/55 text-amber-100/95'
          }`}
        >
          <span className={`${mini ? 'text-[10px]' : compact ? 'text-[11px]' : 'text-[12px]'} font-display italic font-black leading-none drop-shadow`}>
            EX
          </span>
          <span className={`${mini ? 'text-[7px]' : compact ? 'text-[8px]' : 'text-[9px]'} font-black leading-none mt-0.5 drop-shadow`}>
            {isAr ? 'سوبر' : 'SUPER'}
          </span>
        </button>
      </div>
    </div>
  );
};
