import React, { useCallback, useEffect, useState } from 'react';
import { FighterPortrait } from './FighterPortrait';
import type { User } from 'firebase/auth';
import {
  KeyRound,
  Lock,
  LogIn,
  Monitor,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import {
  OwnerPinSettings,
  PlayLogRecord,
  deleteOwnerPlayLog,
  fetchOwnerPlayLogs,
  getOwnerPinSettings,
  isVerifiedOwnerUser,
  saveOwnerPinSettings,
  verifyOwnerSecretCode,
} from '../game/activityService';
import { formatStoredDeviceLabel } from '../game/deviceInfo';
import { getFighter } from '../game/fighters';
import { Language } from '../game/types';

interface OwnerMonitorModalProps {
  lang: Language;
  user: User | null;
  onSignIn: () => void;
  onClose: () => void;
}

type DeviceFilter = 'all' | 'phone' | 'pc' | 'online';

export const OwnerMonitorModal: React.FC<OwnerMonitorModalProps> = ({
  lang,
  user,
  onSignIn,
  onClose,
}) => {
  const isAr = lang === 'ar';
  const isOwner = isVerifiedOwnerUser(user);

  const [checkingPin, setCheckingPin] = useState(false);
  const [pinSettings, setPinSettings] = useState<OwnerPinSettings | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);
  const [showChangePin, setShowChangePin] = useState(false);

  const [logs, setLogs] = useState<PlayLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!isOwner) {
      setPinSettings(null);
      setUnlocked(false);
      setLogs([]);
      return;
    }
    let active = true;
    setCheckingPin(true);
    setPinError('');
    getOwnerPinSettings()
      .then((settings) => {
        if (!active) return;
        setPinSettings(settings);
      })
      .catch(() => {
        if (!active) return;
        setPinError(
          isAr
            ? 'تعذر تحميل إعدادات القفل، تحقق من الاتصال'
            : 'Could not load lock settings, check connection'
        );
      })
      .finally(() => {
        if (active) setCheckingPin(false);
      });
    return () => {
      active = false;
    };
  }, [isOwner, isAr]);

  const loadLogs = useCallback(async () => {
    if (!isOwner) return;
    setLoadingLogs(true);
    try {
      const items = await fetchOwnerPlayLogs(80);
      setLogs(items);
    } finally {
      setLoadingLogs(false);
    }
  }, [isOwner]);

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isOwner) return;
    const clean = pinInput.trim();
    if (clean.length < 4 || clean.length > 16) {
      setPinError(
        isAr ? 'اختر كود سري بين 4 و 16 رمزاً أو رقماً' : 'Choose a code between 4 and 16 chars'
      );
      return;
    }
    if (clean !== pinConfirm.trim()) {
      setPinError(isAr ? 'الكودان غير متطابقين' : 'Codes do not match');
      return;
    }
    setSavingPin(true);
    setPinError('');
    try {
      const saved = await saveOwnerPinSettings(user, clean);
      setPinSettings(saved);
      setPinInput('');
      setPinConfirm('');
      setShowChangePin(false);
      setUnlocked(true);
      await loadLogs();
    } catch {
      setPinError(isAr ? 'تعذر حفظ الكود السري' : 'Failed to save secret code');
    } finally {
      setSavingPin(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinSettings) return;
    const now = Date.now();
    if (now < lockUntil) {
      const secs = Math.ceil((lockUntil - now) / 1000);
      setPinError(
        isAr ? `تم الإغلاق مؤقتاً، انتظر ${secs} ثانية` : `Locked briefly, wait ${secs}s`
      );
      return;
    }
    const ok = await verifyOwnerSecretCode(pinInput, pinSettings);
    if (!ok) {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      setPinInput('');
      if (nextFails >= 5) {
        setLockUntil(Date.now() + 30_000);
        setFailedAttempts(0);
        setPinError(
          isAr
            ? 'محاولات خاطئة كثيرة — تم الإغلاق 30 ثانية'
            : 'Too many wrong tries — locked for 30s'
        );
      } else {
        setPinError(
          isAr ? `الكود غير صحيح (${nextFails}/5)` : `Wrong code (${nextFails}/5)`
        );
      }
      return;
    }
    setFailedAttempts(0);
    setPinInput('');
    setPinError('');
    setUnlocked(true);
    await loadLogs();
  };

  const handleDeleteLog = async (logId: string) => {
    try {
      await deleteOwnerPlayLog(logId);
      setLogs((prev) => prev.filter((item) => item.id !== logId));
    } catch {
      // ignore failed delete
    }
  };

  const uniqueSessions = new Set(logs.map((l) => l.sessionId)).size;
  const uniqueDevices = new Set(logs.map((l) => `${l.deviceLabel}|${l.screenSize}`)).size;
  const phoneCount = logs.filter((l) => l.deviceType === 'phone').length;
  const pcCount = logs.filter((l) => l.deviceType === 'pc').length;

  const q = searchQuery.trim().toLowerCase();
  const filteredLogs = logs.filter((item) => {
    if (deviceFilter === 'phone' && item.deviceType !== 'phone') return false;
    if (deviceFilter === 'pc' && item.deviceType !== 'pc') return false;
    if (deviceFilter === 'online' && item.mode !== 'online') return false;
    const friendlyDevice = formatStoredDeviceLabel(item.deviceLabel);
    if (
      q &&
      !item.playerName.toLowerCase().includes(q) &&
      !item.deviceLabel.toLowerCase().includes(q) &&
      !friendlyDevice.toLowerCase().includes(q) &&
      !item.os.toLowerCase().includes(q) &&
      !item.browser.toLowerCase().includes(q) &&
      !item.fighterId.toLowerCase().includes(q) &&
      !item.fighterName.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const formatEventLabel = (ev: PlayLogRecord['eventType']) => {
    if (ev === 'match_start') return isAr ? 'بدأ مباراة' : 'Match Start';
    if (ev === 'match_end') return isAr ? 'أنهى مباراة' : 'Match End';
    return isAr ? 'فتح اللعبة' : 'Visit';
  };

  const formatModeLabel = (m: PlayLogRecord['mode']) => {
    if (m === 'arcade') return isAr ? 'فردي' : 'Arcade';
    if (m === 'local2p') return isAr ? 'لاعبين 2P' : 'Local 2P';
    if (m === 'online') return isAr ? 'أونلاين' : 'Online';
    if (m === 'tournament') return isAr ? 'بطولة' : 'Tournament';
    if (m === 'training') return isAr ? 'تدريب' : 'Training';
    return isAr ? 'الرئيسية' : 'Title';
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-5 ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'سجل المالك الخاص' : 'Owner Private Activity Log'}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#0E121C] border border-slate-700 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-[#090C14] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-amber-400 truncate">
              {isAr ? 'لوحة المالك الخاصة' : 'Owner Private Monitor'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unlocked && isOwner && (
              <>
                <button
                  type="button"
                  onClick={() => setShowChangePin((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#161C2B] hover:bg-[#1F273B] border border-slate-700 text-xs font-bold text-sky-300 flex items-center gap-1"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isAr ? 'تغيير الكود' : 'Change Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={loadLogs}
                  disabled={loadingLogs}
                  aria-label={isAr ? 'تحديث السجل' : 'Refresh logs'}
                  className="w-8 h-8 rounded-lg bg-[#161C2B] hover:bg-[#1F273B] border border-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingLogs ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="w-8 h-8 rounded-lg bg-[#161C2B] hover:bg-rose-950 border border-slate-700 text-slate-200 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto arena-scroll p-4 sm:p-5">
          {!user ? (
            /* Gate 1: Must sign in with Google */
            <div className="max-w-md mx-auto py-10 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-center">
                <Lock className="w-7 h-7 text-amber-400" />
              </div>
              <h3 className="text-lg font-extrabold text-white">
                {isAr ? 'هذه الصفحة مخصصة لمالك اللعبة فقط' : 'Owner-Only Private Access'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isAr
                  ? 'سجّل الدخول بحساب Google الخاص بالمالك، ثم أدخل الكود السري لمشاهدة الأجهزة واللاعبين الذين دخلوا اللعبة.'
                  : 'Sign in with the owner Google account, then enter your secret code to view who played.'}
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
              >
                <LogIn className="w-4 h-4" />
                <span>{isAr ? 'تسجيل الدخول بحساب المالك' : 'Sign in as Owner'}</span>
              </button>
            </div>
          ) : !isOwner ? (
            /* Gate 2: Wrong account */
            <div className="max-w-md mx-auto py-10 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/60 flex items-center justify-center">
                <ShieldAlert className="w-7 h-7 text-rose-400" />
              </div>
              <h3 className="text-lg font-extrabold text-rose-300">
                {isAr ? 'غير مصرح لك بالدخول' : 'Access Denied'}
              </h3>
              <p className="text-xs text-slate-400">
                {isAr
                  ? 'هذا الحساب لا يملك صلاحية مشاهدة سجل اللاعبين أو الأجهزة.'
                  : 'This account does not have permission to view private player logs.'}
              </p>
            </div>
          ) : checkingPin ? (
            <div className="py-14 text-center text-sm text-slate-400">
              {isAr ? 'جاري التحقق من الحماية...' : 'Verifying security lock...'}
            </div>
          ) : !unlocked || showChangePin ? (
            /* Gate 3: Secret Code Setup or Unlock */
            <form
              onSubmit={pinSettings && !showChangePin ? handleVerifyPin : handleSetPin}
              className="max-w-sm mx-auto py-8 space-y-4"
            >
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/50 flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6 text-sky-400" />
                </div>
                <h3 className="text-lg font-extrabold text-white">
                  {pinSettings && !showChangePin
                    ? isAr
                      ? 'أدخل الكود السري الخاص بك'
                      : 'Enter Your Secret Code'
                    : isAr
                      ? showChangePin
                        ? 'تعيين كود سري جديد'
                        : 'أنشئ كودك السري لأول مرة'
                      : showChangePin
                        ? 'Set New Secret Code'
                        : 'Create Your Secret Code'}
                </h3>
                <p className="text-xs text-slate-400">
                  {pinSettings && !showChangePin
                    ? isAr
                      ? 'لا يتم تخزين الكود نصياً — فقط بصمة مشفرة لا يعرفها سواك.'
                      : 'Your code is never stored in plain text — only an encrypted hash.'
                    : isAr
                      ? 'اختر كوداً من 4 إلى 16 رقماً أو حرفاً. أنت الوحيد الذي ستعرفه.'
                      : 'Choose a 4–16 character code. Only you will know it.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <input
                  type="password"
                  autoComplete="off"
                  maxLength={16}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder={isAr ? 'الكود السري...' : 'Secret code...'}
                  className="w-full px-4 py-3 rounded-xl bg-[#090B10] border border-slate-700 text-center font-mono text-lg tracking-widest text-white focus:border-amber-400 focus:outline-none"
                />
                {(!pinSettings || showChangePin) && (
                  <input
                    type="password"
                    autoComplete="off"
                    maxLength={16}
                    value={pinConfirm}
                    onChange={(e) => setPinConfirm(e.target.value)}
                    placeholder={isAr ? 'تأكيد الكود السري...' : 'Confirm secret code...'}
                    className="w-full px-4 py-3 rounded-xl bg-[#090B10] border border-slate-700 text-center font-mono text-lg tracking-widest text-white focus:border-amber-400 focus:outline-none"
                  />
                )}
              </div>

              {pinError && (
                <div className="px-3 py-2 rounded-lg bg-rose-950/70 border border-rose-500/60 text-xs font-bold text-rose-200 text-center">
                  {pinError}
                </div>
              )}

              <div className="flex gap-2">
                {showChangePin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowChangePin(false);
                      setPinInput('');
                      setPinConfirm('');
                      setPinError('');
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#161C2B] text-slate-200 font-bold text-sm"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingPin}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm"
                >
                  {pinSettings && !showChangePin
                    ? isAr
                      ? 'فتح السجل'
                      : 'Unlock Logs'
                    : isAr
                      ? 'حفظ وفتح'
                      : 'Save & Unlock'}
                </button>
              </div>
            </form>
          ) : (
            /* Unlocked Private Owner Dashboard */
            <div className="space-y-4">
              {/* Honest privacy/browser note */}
              <div className="text-[11px] text-slate-400 bg-[#121826] border border-slate-800 rounded-lg px-3.5 py-2">
                {isAr
                  ? 'ملاحظة: الهواتف تعرض نوع/موديل الجهاز (أو عائلة iPhone والمعالج عند الإخفاء)، والحواسيب تعرض كارت الشاشة والرام لأن المتصفحات تخفي ماركة اللابتوب (مثل HP/Dell) والاسم الشخصي للجهاز.'
                  : 'Note: Phones show brand/model (or iPhone family/chipset when masked); PCs show GPU & RAM since browsers hide laptop brand names (like HP/Dell) and private device nicknames.'}
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-[#121826] border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] font-bold text-slate-400">{isAr ? 'الجلسات' : 'Sessions'}</div>
                  <div className="font-mono text-2xl font-extrabold text-amber-400 tabular-nums">
                    {uniqueSessions}
                  </div>
                </div>
                <div className="bg-[#121826] border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] font-bold text-slate-400">{isAr ? 'الأجهزة' : 'Devices'}</div>
                  <div className="font-mono text-2xl font-extrabold text-sky-400 tabular-nums">
                    {uniqueDevices}
                  </div>
                </div>
                <div className="bg-[#121826] border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] font-bold text-slate-400">{isAr ? 'هواتف' : 'Phones'}</div>
                  <div className="font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                    {phoneCount}
                  </div>
                </div>
                <div className="bg-[#121826] border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] font-bold text-slate-400">{isAr ? 'حواسيب' : 'PCs'}</div>
                  <div className="font-mono text-2xl font-extrabold text-slate-200 tabular-nums">
                    {pcCount}
                  </div>
                </div>
              </div>

              {/* Filter + Search */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', ar: 'الكل', en: 'All' },
                      { id: 'phone', ar: 'هواتف', en: 'Phones' },
                      { id: 'pc', ar: 'حواسيب', en: 'PCs' },
                      { id: 'online', ar: 'أونلاين', en: 'Online' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDeviceFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                        deviceFilter === tab.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#161C2B] text-slate-300 hover:text-white'
                      }`}
                    >
                      {isAr ? tab.ar : tab.en}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isAr ? 'بحث بالاسم أو الشخصية أو الجهاز...' : 'Search player, fighter, or device...'}
                    className="w-full ps-8 pe-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-700 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Activity List */}
              {loadingLogs ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  {isAr ? 'جاري تحميل السجل...' : 'Loading activity log...'}
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  {isAr ? 'لا توجد سجلات مطابقة حالياً.' : 'No matching activity logs yet.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredLogs.map((item) => {
                    const fighter = item.fighterId ? getFighter(item.fighterId) : null;
                    const fighterDisplay =
                      item.fighterName ||
                      (fighter && item.fighterId
                        ? `${fighter.name} · ${isAr ? fighter.titleAr : fighter.title}`
                        : '');
                    const displayDevice = formatStoredDeviceLabel(item.deviceLabel);
                    const DeviceIcon =
                      item.deviceType === 'phone'
                        ? Smartphone
                        : item.deviceType === 'tablet'
                          ? Tablet
                          : Monitor;
                    const dateLabel = new Date(item.createdAtMs).toLocaleString('en-GB', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 bg-[#131929] border border-slate-800 rounded-xl p-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {fighter && item.fighterId ? (
                            <div className="relative w-11 h-11 rounded-lg overflow-hidden border border-amber-400/50 bg-[#0C101B] shrink-0">
                              <FighterPortrait
                                fighter={fighter}
                                alt={fighter.name}
                                className="w-full h-full object-cover object-top"
                              />
                              <span className="absolute bottom-0 end-0 w-4 h-4 rounded-tl bg-[#090C14]/90 flex items-center justify-center">
                                <DeviceIcon className="w-2.5 h-2.5 text-sky-400" />
                              </span>
                            </div>
                          ) : (
                            <div className="w-11 h-11 rounded-lg bg-[#0C101B] border border-slate-700 flex items-center justify-center shrink-0">
                              <DeviceIcon className="w-5 h-5 text-sky-400" />
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-white">
                              <span className="truncate">{item.playerName}</span>
                              {fighterDisplay && (
                                <span className="text-xs font-extrabold text-amber-300 truncate">
                                  ({fighterDisplay})
                                </span>
                              )}
                              <span className="text-[11px] font-semibold text-emerald-300">
                                {formatEventLabel(item.eventType)} · {formatModeLabel(item.mode)}
                              </span>
                            </div>
                            <div
                              dir="ltr"
                              className="text-xs font-bold text-sky-300 truncate flex items-center gap-1.5 justify-end sm:justify-start"
                              style={{ direction: 'ltr', textAlign: isAr ? 'right' : 'left' }}
                            >
                              <DeviceIcon className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                              <span className="truncate">{displayDevice}</span>
                            </div>
                            <div
                              dir="ltr"
                              className="text-[11px] font-mono text-slate-400 truncate"
                              style={{ textAlign: isAr ? 'right' : 'left' }}
                            >
                              {item.os} · {item.browser} · {item.screenSize}
                            </div>
                            <div
                              dir="ltr"
                              className="text-[10px] font-mono text-slate-500"
                              style={{ textAlign: isAr ? 'right' : 'left' }}
                            >
                              {dateLabel}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(item.id)}
                          aria-label={isAr ? 'حذف السجل' : 'Delete log'}
                          className="w-8 h-8 rounded-lg bg-[#1B2235] hover:bg-rose-950 text-slate-400 hover:text-rose-300 flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
