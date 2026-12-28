import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { pickLang } from '../game/i18n';
import { Language } from '../game/types';

export const OfflineIndicator: React.FC<{ lang: Language }> = ({ lang }) => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      data-testid="offline-indicator"
      className="fixed bottom-3 left-3 z-50 flex items-center gap-2 rounded-lg bg-amber-500/95 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow-lg border border-amber-200/70"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {pickLang(
          lang,
          'وضع بدون إنترنت — يتم استعمال الملفات المحفوظة',
          'Offline Mode — Playing from cache',
          'Mode hors ligne — Cache local actif'
        )}
      </span>
    </div>
  );
};
