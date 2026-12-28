import React, { useCallback, useEffect, useState } from 'react';
import { FighterPortrait } from './FighterPortrait';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Award,
  Crown,
  Globe,
  LogIn,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { fetchGlobalRankings } from '../game/cloudService';
import {
  RANK_TIER_THRESHOLDS,
  computeWinLossDiff,
  computeWinRate,
  sortRankings,
} from '../game/combatEngine';
import { FIGHTERS, getFighter } from '../game/fighters';
import { pickLang, t } from '../game/i18n';
import { Language, RankingEntry, RankingSortKey } from '../game/types';

function getTierBadgeClass(tier: RankingEntry['rankTier']): string {
  switch (tier) {
    case 'Atlas Legend':
      return 'bg-amber-500/20 border-amber-400 text-amber-300';
    case 'Diamond':
      return 'bg-cyan-500/20 border-cyan-400 text-cyan-200';
    case 'Platinum':
      return 'bg-teal-500/20 border-teal-400 text-teal-200';
    case 'Gold':
      return 'bg-yellow-500/20 border-yellow-400/80 text-yellow-200';
    case 'Silver':
      return 'bg-slate-400/20 border-slate-300/70 text-slate-200';
    default:
      return 'bg-orange-900/35 border-orange-600/60 text-orange-300';
  }
}

interface LeaderboardScreenProps {
  lang: Language;
  user: User | null;
  onSignIn: () => void;
  onOpenOnlineLobby?: () => void;
  onOpenTournaments?: () => void;
  onBack: () => void;
}

export const LeaderboardScreen: React.FC<LeaderboardScreenProps> = ({
  lang,
  user,
  onSignIn,
  onOpenOnlineLobby,
  onOpenTournaments,
  onBack,
}) => {
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterFighter, setFilterFighter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<RankingSortKey>('wl');

  const isAr = lang === 'ar';
  const tr = (ar: string, en: string, fr: string) => pickLang(lang, ar, en, fr);

  const loadRankings = useCallback(() => {
    setLoading(true);
    fetchGlobalRankings(user?.uid)
      .then((list) => setRankings(list))
      .finally(() => setLoading(false));
  }, [user?.uid]);

  useEffect(() => {
    loadRankings();
  }, [loadRankings]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const sortedAll = sortRankings(rankings, sortBy);
  const filtered = sortedAll.filter((r) => {
    if (filterFighter !== 'all' && r.favoriteFighterId !== filterFighter) return false;
    if (trimmedQuery && !r.displayName.toLowerCase().includes(trimmedQuery)) return false;
    return true;
  });

  const myIndex = sortedAll.findIndex(
    (entry) => (user && entry.ownerId === user.uid) || (!user && entry.isLocal)
  );
  const myEntry = myIndex >= 0 ? sortedAll[myIndex] : null;
  const top3 = filtered.slice(0, 3);

  const formatPrimaryStat = (entry: RankingEntry) => {
    const diff = computeWinLossDiff(entry.wins, entry.losses);
    const rate = computeWinRate(entry.wins, entry.losses);
    if (sortBy === 'wl') {
      return `${entry.wins}W - ${entry.losses}L (${diff >= 0 ? `+${diff}` : diff})`;
    }
    if (sortBy === 'winRate') {
      return `${rate}% (${entry.wins}W/${entry.losses}L)`;
    }
    if (sortBy === 'titles') {
      return `${entry.tournamentTitles} ${t(lang, 'titles')}`;
    }
    return `${entry.elo} ELO`;
  };

  return (
    <div
      className={`w-full h-full bg-[#090B10] text-slate-100 flex flex-col overflow-hidden ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 border-b border-slate-800 bg-[#0E121C] shrink-0 gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] text-xs sm:text-sm font-bold text-slate-200 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>

        <h1 className="font-display text-xl sm:text-3xl font-extrabold tracking-wider text-amber-400 uppercase flex items-center gap-2 truncate">
          <Award className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
          <span className="truncate">{t(lang, 'leaderboardTitle')}</span>
        </h1>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenOnlineLobby && (
            <button
              type="button"
              data-testid="leaderboard-to-online"
              onClick={onOpenOnlineLobby}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-sky-500/40 text-sky-300 text-xs font-bold whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{tr('أونلاين', 'Online', 'En ligne')}</span>
            </button>
          )}
          {onOpenTournaments && (
            <button
              type="button"
              data-testid="leaderboard-to-tournaments"
              onClick={onOpenTournaments}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-amber-500/40 text-amber-300 text-xs font-bold whitespace-nowrap"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>{tr('البطولات', 'Cups', 'Tournois')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadRankings}
            disabled={loading}
            aria-label={tr('تحديث التصنيف', 'Refresh standings', 'Actualiser le classement')}
            title={tr('تحديث', 'Refresh', 'Actualiser')}
            className="w-8 h-8 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {!user ? (
            <button
              type="button"
              onClick={onSignIn}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              <span>{t(lang, 'signInGoogle')}</span>
            </button>
          ) : (
            <div className="text-xs font-bold text-emerald-400 truncate max-w-[140px]">
              {user.displayName}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto arena-scroll p-4 sm:p-5 max-w-6xl w-full mx-auto space-y-4">
        {/* Current Player Standing Summary */}
        {myEntry && (
          <div className="bg-amber-500/10 border border-amber-400/70 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <FighterPortrait
                fighterId={myEntry.favoriteFighterId}
                alt={myEntry.displayName}
                className="w-12 h-14 rounded-lg object-cover object-top border border-amber-400 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-300 uppercase flex flex-wrap items-center gap-2">
                  <span>
                    {tr(
                      `مركزك الحالي #${myIndex + 1}`,
                      `Your Standing #${myIndex + 1}`,
                      `Votre rang #${myIndex + 1}`
                    )}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-black tracking-wide ${getTierBadgeClass(myEntry.rankTier)}`}
                  >
                    {myEntry.rankTier}
                  </span>
                  {myEntry.isLocal && !user && (
                    <span className="text-[11px] font-semibold text-sky-300">
                      {tr(
                        '(محلي — سجل الدخول للنشر عالمياً)',
                        '(Local — sign in to publish globally)',
                        '(Local — connectez-vous pour publier)'
                      )}
                    </span>
                  )}
                </div>
                <div className="text-base font-extrabold text-white truncate">{myEntry.displayName}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
              <div>
                <div className="text-slate-400">{tr('فوز', 'Wins', 'Victoires')}</div>
                <div className="text-base font-extrabold text-emerald-400">{myEntry.wins}</div>
              </div>
              <div>
                <div className="text-slate-400">{tr('خسارة', 'Losses', 'Défaites')}</div>
                <div className="text-base font-extrabold text-rose-400">{myEntry.losses}</div>
              </div>
              <div>
                <div className="text-slate-400">{tr('الفارق', 'Diff', 'Diff.')}</div>
                <div className="text-base font-extrabold text-sky-300">
                  {computeWinLossDiff(myEntry.wins, myEntry.losses) >= 0 ? '+' : ''}
                  {computeWinLossDiff(myEntry.wins, myEntry.losses)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">{tr('النسبة', 'Win %', '% Vict.')}</div>
                <div className="text-base font-extrabold text-amber-300">
                  {computeWinRate(myEntry.wins, myEntry.losses)}%
                </div>
              </div>
              <div>
                <div className="text-slate-400">ELO</div>
                <div className="text-base font-extrabold text-white">{myEntry.elo}</div>
              </div>
            </div>
          </div>
        )}

        {/* Sort + Search + Rank Tiers Info */}
        <div className="flex flex-col gap-3 bg-[#101521] border border-slate-800 rounded-xl px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-400 me-1">
                {tr('الترتيب حسب:', 'Rank by:', 'Trier par :')}
              </span>
              {(
                [
                  { id: 'wl', ar: 'الانتصارات والهزائم (W-L)', en: 'Wins & Losses', fr: 'Victoires & Défaites' },
                  { id: 'winRate', ar: 'نسبة الفوز %', en: 'Win Rate %', fr: 'Taux de victoires %' },
                  { id: 'elo', ar: 'التقييم (ELO)', en: 'Skill (ELO)', fr: 'Niveau (ELO)' },
                  { id: 'titles', ar: 'ألقاب البطولة', en: 'Cup Titles', fr: 'Titres' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`leaderboard-sort-${opt.id}`}
                  onClick={() => setSortBy(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    sortBy === opt.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-[#171E2E] text-slate-300 hover:text-white'
                  }`}
                >
                  {tr(opt.ar, opt.en, opt.fr)}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr('ابحث عن لاعب...', 'Search player...', 'Rechercher un joueur...')}
                className="w-full ps-8 pe-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-700 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="text-[11px] text-slate-400 font-semibold">
            {tr('الرتب: ', 'Tiers: ', 'Paliers : ')}
            <span dir="ltr" className="inline-block">
              {RANK_TIER_THRESHOLDS.map((th, i) =>
                `${th.tier} ${i === 0 ? `<${RANK_TIER_THRESHOLDS[1].minElo}` : `${th.minElo}+`}`
              ).join(' · ')}
            </span>
          </div>
        </div>

        {/* Fighter Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFilterFighter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              filterFighter === 'all'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#121724] text-slate-300 hover:text-white'
            }`}
          >
            {tr('كل المقاتلين', 'All Fighters', 'Tous les combattants')}
          </button>
          {FIGHTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterFighter(f.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                filterFighter === f.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#121724] text-slate-300 hover:text-white'
              }`}
            >
              {f.name}
            </button>
          ))}
        </div>

        {/* Top 3 Global Podium */}
        {!loading && top3.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {top3.map((entry, idx) => {
              const f = getFighter(entry.favoriteFighterId);
              const border =
                idx === 0 ? 'border-amber-400' : idx === 1 ? 'border-slate-300' : 'border-amber-700';
              const rankColor =
                idx === 0 ? 'text-amber-400' : idx === 1 ? 'text-slate-200' : 'text-amber-500';
              return (
                <div
                  key={entry.id}
                  className={`bg-[#101521] border-2 ${border} rounded-xl p-4 flex items-center gap-4`}
                >
                  <div className="relative w-16 h-20 rounded-lg overflow-hidden border border-slate-700 shrink-0">
                    <FighterPortrait
                      fighter={f}
                      alt={f.name}
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`flex flex-wrap items-center gap-1.5 font-display text-lg font-extrabold ${rankColor}`}>
                      <Crown className="w-4 h-4 shrink-0" />
                      <span>#{idx + 1}</span>
                      <span
                        className={`px-2 py-0.5 rounded border font-sans text-[10px] font-black tracking-wide ${getTierBadgeClass(entry.rankTier)}`}
                      >
                        {entry.rankTier}
                      </span>
                    </div>
                    <div className="text-base font-extrabold text-white truncate">
                      {entry.displayName}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {f.name} · {entry.elo} ELO
                    </div>
                    <div className="font-mono text-base font-extrabold text-amber-300 tabular-nums mt-1">
                      {formatPrimaryStat(entry)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Full Global Rankings Table */}
        <div className="bg-[#101521] border border-slate-800 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">
              {tr(
                'جاري تحميل لوحة الصدارة العالمية...',
                'Loading global standings...',
                'Chargement du classement mondial...'
              )}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              {tr(
                'لا يوجد لاعبون مطابقون للبحث.',
                'No players match your search.',
                'Aucun joueur ne correspond à votre recherche.'
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0D111B] text-xs font-bold text-slate-400 uppercase">
                    <th className="py-3 px-4 text-start">{t(lang, 'rank')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'player')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'mainFighter')}</th>
                    <th className="py-3 px-3 text-end">{tr('فوز', 'W', 'V')}</th>
                    <th className="py-3 px-3 text-end">{tr('خسارة', 'L', 'D')}</th>
                    <th className="py-3 px-3 text-end">{tr('الفارق', '±', '±')}</th>
                    <th className="py-3 px-3 text-end">{tr('النسبة', 'Win %', '% V')}</th>
                    <th className="py-3 px-3 text-end">{t(lang, 'elo')}</th>
                    <th className="py-3 px-3 text-start">{t(lang, 'tier')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'titles')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-sm">
                  {filtered.map((entry, idx) => {
                    const f = getFighter(entry.favoriteFighterId);
                    const winRate = computeWinRate(entry.wins, entry.losses);
                    const diff = computeWinLossDiff(entry.wins, entry.losses);
                    const isCurrentUser =
                      (user && entry.ownerId === user.uid) || (!user && entry.isLocal);
                    return (
                      <tr
                        key={entry.id}
                        className={`${
                          isCurrentUser ? 'bg-amber-500/10' : 'hover:bg-[#151B2B]'
                        } transition-colors`}
                      >
                        <td className="py-3 px-4 font-mono font-extrabold text-amber-300 tabular-nums">
                          #{idx + 1}
                        </td>
                        <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                          {entry.displayName}
                          {isCurrentUser && (
                            <span className="ms-2 text-xs font-semibold text-amber-400">
                              {tr('(أنت)', '(You)', '(Vous)')}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <FighterPortrait
                              fighter={f}
                              alt={f.name}
                              className="w-8 h-8 rounded object-cover object-top border border-slate-700 shrink-0"
                            />
                            <span className="text-xs font-bold text-slate-200">{f.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-end font-mono font-extrabold text-emerald-400 tabular-nums">
                          {entry.wins}
                        </td>
                        <td className="py-3 px-3 text-end font-mono font-extrabold text-rose-400 tabular-nums">
                          {entry.losses}
                        </td>
                        <td
                          className={`py-3 px-3 text-end font-mono font-bold tabular-nums ${
                            diff > 0
                              ? 'text-emerald-300'
                              : diff < 0
                                ? 'text-rose-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                        <td className="py-3 px-3 text-end font-mono text-xs font-bold text-sky-300 tabular-nums">
                          {winRate}%
                        </td>
                        <td className="py-3 px-3 text-end font-mono font-extrabold text-amber-300 tabular-nums">
                          {entry.elo}
                        </td>
                        <td className="py-3 px-3 text-xs font-bold whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-black tracking-wide ${getTierBadgeClass(entry.rankTier)}`}
                          >
                            {entry.rankTier}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-end font-mono font-bold text-amber-400 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Trophy className="w-3.5 h-3.5" />
                            {entry.tournamentTitles}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
