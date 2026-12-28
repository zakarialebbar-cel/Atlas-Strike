import React, { useState } from 'react';
import { Check, Copy, Download, Share2, Smartphone, X } from 'lucide-react';
import { pickLang } from '../game/i18n';
import { Language } from '../game/types';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  lang: Language;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Automatically suppress once running as an installed standalone/fullscreen app
  if (isInstalled) {
    return null;
  }

  const L = (ar: string, en: string, fr: string) => pickLang(lang, ar, en, fr);
  const isAr = lang === 'ar';
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked inside sandboxed iframe
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={handleClick}
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500/20 to-orange-500/20 hover:from-amber-500/35 hover:to-orange-500/35 border border-amber-400/70 text-amber-200 text-xs font-extrabold transition-all shrink-0 shadow-[0_0_16px_rgba(245,158,11,0.18)]"
        aria-label={L('تثبيت التطبيق على الهاتف', 'Install App', 'Installer l’app')}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        )}
        <span className="whitespace-nowrap">
          {isInstallable
            ? L('ثبّت التطبيق', 'Install App', 'Installer')
            : L('تطبيق الهاتف', 'Phone App', 'App Mobile')}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={L('تثبيت Atlas Strike على هاتفك', 'Install Atlas Strike on your phone', 'Installer Atlas Strike sur votre téléphone')}
            dir={isAr ? 'rtl' : 'ltr'}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0F1420] border border-amber-500/45 p-5 shadow-[0_24px_70px_rgba(0,0,0,0.8)] text-slate-100"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Atlas Strike icon"
                  className="w-12 h-12 rounded-xl border border-amber-400/50 shadow-md shrink-0"
                />
                <div>
                  <h3 className="font-display text-xl font-extrabold tracking-wide text-amber-300 leading-tight">
                    {L('ثبّت Atlas Strike على تلفونك', 'Install Atlas Strike', 'Installer Atlas Strike')}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {L('كتخدم بحال تطبيق حقيقي بملء الشاشة وبأداء سريع', 'Runs fullscreen like a native phone app', 'Fonctionne en plein écran comme une vraie app')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                aria-label={L('إغلاق', 'Close', 'Fermer')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs sm:text-sm">
              {/* Android Chrome Instructions */}
              <div
                className={`rounded-xl border p-3 ${
                  isAndroid || !isIOS
                    ? 'bg-emerald-950/30 border-emerald-500/40'
                    : 'bg-slate-900/60 border-slate-800'
                }`}
              >
                <div className="font-extrabold text-emerald-300 flex items-center gap-1.5 mb-1.5">
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span>{L('هواتف Android (Chrome / Samsung)', 'Android (Chrome / Samsung)', 'Android (Chrome / Samsung)')}</span>
                </div>
                <ol className="space-y-1 text-slate-200 list-decimal list-inside leading-relaxed">
                  <li>{L('افتح رابط اللعبة فـ Chrome بوحدو (ماشي داخل المعاينة).', 'Open the app URL directly in Chrome.', 'Ouvrez le lien directement dans Chrome.')}</li>
                  <li>{L('ضغط على القائمة (⋮) لفوق.', 'Tap the menu icon (⋮) at the top.', 'Appuyez sur le menu (⋮) en haut.')}</li>
                  <li>{L('اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».', 'Tap “Install app” or “Add to Home screen”.', 'Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».')}</li>
                </ol>
              </div>

              {/* iPhone Safari Instructions */}
              <div
                className={`rounded-xl border p-3 ${
                  isIOS
                    ? 'bg-sky-950/35 border-sky-500/45'
                    : 'bg-slate-900/60 border-slate-800'
                }`}
              >
                <div className="font-extrabold text-sky-300 flex items-center gap-1.5 mb-1.5">
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>{L('هواتف iPhone / iPad (Safari)', 'iPhone / iPad (Safari)', 'iPhone / iPad (Safari)')}</span>
                </div>
                <ol className="space-y-1 text-slate-200 list-decimal list-inside leading-relaxed">
                  <li>{L('افتح رابط اللعبة فـ Safari.', 'Open the app URL in Safari.', 'Ouvrez le lien dans Safari.')}</li>
                  <li>{L('ضغط على زر المشاركة (Share) لتحت.', 'Tap the Share button in the toolbar.', 'Appuyez sur le bouton Partager.')}</li>
                  <li>{L('اختار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).', 'Scroll and tap “Add to Home Screen”.', 'Choisissez « Sur l’écran d’accueil ».')}</li>
                </ol>
              </div>

              {appUrl && (
                <div className="flex items-center gap-2 rounded-lg bg-[#090B10] border border-slate-700/80 px-2.5 py-2" dir="ltr">
                  <span className="text-[11px] font-mono text-slate-300 truncate flex-1">{appUrl}</span>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold shrink-0 transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? L('تم النسخ', 'Copied', 'Copié') : L('نسخ', 'Copy', 'Copier')}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition-colors"
            >
              {L('فهمت، إغلاق', 'Got it', 'Compris')}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
