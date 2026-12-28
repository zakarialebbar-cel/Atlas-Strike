import React, { useCallback, useEffect, useState } from 'react';
import { FighterPortrait } from './FighterPortrait';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Crown,
  Globe,
  Plus,
  RefreshCw,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import {
  createOnlineTournament,
  fetchOnlineTournaments,
  fetchTournamentEntries,
  joinOnlineTournament,
  updateOnlineTournamentStatus,
} from '../game/cloudService';
import { FIGHTERS, getFighter } from '../game/fighters';
import { pickLang, t } from '../game/i18n';
import {
  Language,
  OnlineTournamentRecord,
  TournamentEntryRecord,
  TournamentMatch,
} from '../game/types';
import type { OnlineTournamentRoomContext } from './OnlineLobbyScreen';

interface TournamentScreenProps {
  lang: Language;
  user: User | null;
  bracket: TournamentMatch[];
  playerFighterId: string;
  activeOnlineCupId?: string | null;
  onSelectOnlineCup?: (cupId: string | null) => void;
  onSelectPlayerFighter: (fighterId: string) => void;
  onStartNewBracket: (fighterId: string, entries?: TournamentEntryRecord[]) => void;
  onLaunchMatch: (match: TournamentMatch) => void;
  onLaunchOnlineCupMatch?: (ctx: OnlineTournamentRoomContext) => void;
  onSignIn: () => void;
  onOpenOnlineLobby?: () => void;
  onOpenLeaderboard?: () => void;
  onBack: () => void;
}

export const TournamentScreen: React.FC<TournamentScreenProps> = ({
  lang,
  user,
  bracket,
  playerFighterId,
  activeOnlineCupId,
  onSelectOnlineCup,
  onSelectPlayerFighter,
  onStartNewBracket,
  onLaunchMatch,
  onLaunchOnlineCupMatch,
  onSignIn,
  onOpenOnlineLobby,
  onOpenLeaderboard,
  onBack,
}) => {
  const [onlineCups, setOnlineCups] = useState<OnlineTournamentRecord[]>([]);
  const [entriesByCup, setEntriesByCup] = useState<Record<string, TournamentEntryRecord[]>>({});
  const [expandedCupId, setExpandedCupId] = useState<string | null>(null);
  const [loadingCups, setLoadingCups] = useState(false);
  const [newCupTitle, setNewCupTitle] = useState('');
  const [cupStatus, setCupStatus] = useState('');

  const isAr = lang === 'ar';
  const tr = (ar: string, en: string, fr: string) => pickLang(lang, ar, en, fr);

  const loadCups = useCallback(async () => {
    setLoadingCups(true);
    try {
      const cups = await fetchOnlineTournaments();
      setOnlineCups(cups);
      const entryPairs = await Promise.all(
        cups.slice(0, 6).map(async (c) => [c.id, await fetchTournamentEntries(c.id)] as const)
      );
      setEntriesByCup((prev) => {
        const next = { ...prev };
        for (const [id, list] of entryPairs) {
          next[id] = list;
        }
        return next;
      });
    } finally {
      setLoadingCups(false);
    }
  }, []);

  useEffect(() => {
    loadCups();
  }, [loadCups]);

  const toggleExpandCup = async (cupId: string) => {
    if (expandedCupId === cupId) {
      setExpandedCupId(null);
      return;
    }
    setExpandedCupId(cupId);
    if (!entriesByCup[cupId]) {
      const entries = await fetchTournamentEntries(cupId);
      setEntriesByCup((prev) => ({ ...prev, [cupId]: entries }));
    }
  };

  const nextPlayerMatch = bracket.find(
    (m) =>
      !m.completed &&
      (m.p1IsPlayer || m.p2IsPlayer) &&
      m.p1FighterId !== null &&
      m.p2FighterId !== null
  );
  const grandFinal = bracket.find((m) => m.id === 'gf-0');
  const tournamentDone = Boolean(grandFinal?.completed);

  const handleHostCup = async () => {
    if (!user) {
      onSignIn();
      return;
    }
    if (newCupTitle.trim().length < 3) {
      setCupStatus(
        tr(
          'اكتب اسماً للبطولة (3 أحرف على الأقل)',
          'Enter a tournament name (min 3 chars)',
          'Entrez un nom de tournoi (3 caractères min.)'
        )
      );
      return;
    }
    try {
      const created = await createOnlineTournament({
        user,
        title: newCupTitle,
        fighterId: playerFighterId,
      });
      setOnlineCups((prev) => [created, ...prev]);
      setEntriesByCup((prev) => ({
        ...prev,
        [created.id]: [
          {
            userId: user.uid,
            displayName: user.displayName || created.hostName,
            fighterId: playerFighterId,
          },
        ],
      }));
      onSelectOnlineCup?.(created.id);
      setNewCupTitle('');
      setCupStatus(
        tr(
          'تم إنشاء البطولة أونلاين وربطها بالجدول!',
          'Online tournament created & linked!',
          'Tournoi en ligne créé et lié !'
        )
      );
    } catch {
      setCupStatus(
        tr(
          'تعذر إنشاء البطولة، تحقق من الاتصال',
          'Could not create tournament right now',
          'Impossible de créer le tournoi pour le moment'
        )
      );
    }
  };

  const handleJoinCup = async (cupId: string) => {
    if (!user) {
      onSignIn();
      return;
    }
    try {
      const res = await joinOnlineTournament({ user, tournamentId: cupId, fighterId: playerFighterId });
      await loadCups();
      setCupStatus(
        res === 'already_joined'
          ? tr(
              'أنت مسجل بالفعل في هذه البطولة ✓',
              'You are already registered in this cup ✓',
              'Vous êtes déjà inscrit à ce tournoi ✓'
            )
          : tr(
              'تم تسجيلك في البطولة بنجاح!',
              'Registered in online tournament!',
              'Inscription au tournoi confirmée !'
            )
      );
    } catch {
      setCupStatus(
        tr(
          'أنت مسجل بالفعل أو البطولة ممتلئة',
          'Already registered or cup full',
          'Déjà inscrit ou tournoi complet'
        )
      );
    }
  };

  const qf = bracket.filter((m) => m.roundIndex === 0);
  const sf = bracket.filter((m) => m.roundIndex === 1);

  return (
    <div
      className={`w-full h-full bg-[#090B10] text-slate-100 flex flex-col overflow-hidden ${isAr ? 'font-arabic' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-800 bg-[#0E121C] shrink-0 gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] text-xs sm:text-sm font-bold text-slate-200 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>

        <h1 className="font-display text-lg sm:text-3xl font-extrabold tracking-wider text-amber-400 uppercase flex items-center gap-1.5 sm:gap-2 truncate">
          <Trophy className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
          <span>{t(lang, 'tournamentTitle')}</span>
        </h1>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenOnlineLobby && (
            <button
              type="button"
              data-testid="tournament-to-online"
              onClick={onOpenOnlineLobby}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-sky-500/40 text-sky-300 text-xs font-bold whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{tr('أونلاين', 'Online', 'En ligne')}</span>
            </button>
          )}
          {onOpenLeaderboard && (
            <button
              type="button"
              data-testid="tournament-to-leaderboard"
              onClick={onOpenLeaderboard}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-emerald-500/40 text-emerald-300 text-xs font-bold whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{tr('التصنيف', 'Ranks', 'Classement')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onStartNewBracket(playerFighterId)}
            className="px-3 sm:px-4 py-2 rounded-lg bg-[#1A2236] hover:bg-[#25304B] border border-amber-500/50 text-xs font-bold text-amber-300 whitespace-nowrap"
          >
            {t(lang, 'startTournament')}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto arena-scroll p-4 sm:p-5 max-w-7xl w-full mx-auto space-y-6">
        {/* Fighter Picker + Primary Next Match CTA */}
        <div className="bg-[#101521] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {FIGHTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  onSelectPlayerFighter(f.id);
                  onStartNewBracket(f.id);
                }}
                className={`w-12 h-14 rounded-lg overflow-hidden border-2 shrink-0 transition-transform ${
                  playerFighterId === f.id
                    ? 'border-amber-400 scale-105'
                    : 'border-slate-700 opacity-75 hover:opacity-100'
                }`}
                title={`Enter tournament as ${f.name}`}
              >
                <FighterPortrait
                  fighter={f}
                  alt={f.name}
                  className="w-full h-full object-cover object-top"
                />
              </button>
            ))}
          </div>

          {tournamentDone && grandFinal?.winnerFighterId ? (
            <div className="flex items-center gap-3 bg-amber-500/15 border border-amber-400 rounded-lg px-4 py-2.5">
              <Crown className="w-6 h-6 text-amber-400" />
              <div>
                <div className="text-xs font-bold text-amber-300 uppercase">
                  {t(lang, 'championCrowned')}
                </div>
                <div className="font-display text-2xl font-extrabold text-white leading-none">
                  {grandFinal.winnerName}
                </div>
              </div>
            </div>
          ) : nextPlayerMatch ? (
            <button
              type="button"
              onClick={() => onLaunchMatch(nextPlayerMatch)}
              className="px-7 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider shadow-[0_4px_0_#92400E] flex items-center gap-2 whitespace-nowrap"
            >
              <Swords className="w-5 h-5" />
              <span>{t(lang, 'playNextRound')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStartNewBracket(playerFighterId)}
              className="px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold uppercase"
            >
              {t(lang, 'startTournament')}
            </button>
          )}
        </div>

        {/* 8-Fighter Knockout Bracket Tree */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Quarterfinals */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest">
              {t(lang, 'quarterfinals')}
            </h2>
            {qf.map((m) => (
              <BracketCard key={m.id} match={m} isNext={nextPlayerMatch?.id === m.id} />
            ))}
          </div>

          {/* Semifinals */}
          <div className="space-y-3 lg:pt-12">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest">
              {t(lang, 'semifinals')}
            </h2>
            <div className="space-y-10">
              {sf.map((m) => (
                <BracketCard key={m.id} match={m} isNext={nextPlayerMatch?.id === m.id} />
              ))}
            </div>
          </div>

          {/* Grand Final */}
          <div className="space-y-3 lg:pt-28">
            <h2 className="text-xs font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
              <Crown className="w-4 h-4" />
              <span>{t(lang, 'grandFinal')}</span>
            </h2>
            {grandFinal && (
              <BracketCard
                match={grandFinal}
                isNext={nextPlayerMatch?.id === grandFinal.id}
                highlight
              />
            )}
          </div>
        </div>

        {/* Online Community Tournaments (Firestore + Live WebSocket Match Rooms) */}
        <div className="bg-[#101521] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-2xl font-extrabold text-sky-400 uppercase flex items-center gap-2">
                <Users className="w-5 h-5" />
                <span>{t(lang, 'onlineTournaments')}</span>
              </h2>
              <button
                type="button"
                onClick={loadCups}
                disabled={loadingCups}
                aria-label={tr('تحديث البطولات', 'Refresh tournaments', 'Actualiser les tournois')}
                className="w-8 h-8 rounded-lg bg-[#161C2B] hover:bg-[#1E263B] border border-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingCups ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="new-cup-input" className="sr-only">
                New Tournament Name
              </label>
              <input
                id="new-cup-input"
                type="text"
                maxLength={48}
                value={newCupTitle}
                onChange={(e) => setNewCupTitle(e.target.value)}
                placeholder={tr('اسم البطولة الجديدة...', 'New tournament title...', 'Nom du nouveau tournoi...')}
                className="px-3.5 py-2 rounded-lg bg-[#090B10] border border-slate-700 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleHostCup}
                className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'createOnlineTournament')}</span>
              </button>
            </div>
          </div>

          {cupStatus && <p className="text-xs font-bold text-emerald-400">{cupStatus}</p>}

          {onlineCups.length === 0 ? (
            <p className="text-xs text-slate-400">
              {tr(
                'لا توجد بطولات أونلاين مسجلة حالياً — كن أول من ينشئ بطولة للمجتمع!',
                'No community tournaments yet — host the first championship cup!',
                'Aucun tournoi en ligne — créez le premier championnat !'
              )}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {onlineCups.map((cup) => {
                const isHost = Boolean(user && cup.hostId === user.uid);
                const isLinked = activeOnlineCupId === cup.id;
                const champ = cup.championFighterId ? getFighter(cup.championFighterId) : null;
                const cupEntries = entriesByCup[cup.id] ?? [];
                const alreadyJoined = Boolean(
                  user && (isHost || cupEntries.some((en) => en.userId === user.uid))
                );
                const isExpanded = expandedCupId === cup.id;

                return (
                  <div
                    key={cup.id}
                    className={`bg-[#161D2E] border rounded-lg p-3.5 flex flex-col gap-3 ${
                      isLinked ? 'border-amber-400' : 'border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{cup.title}</div>
                        <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                          {cup.hostName} · {cup.participantsCount}/{cup.maxPlayers} ·{' '}
                          <span
                            className={
                              cup.status === 'open'
                                ? 'text-emerald-400 font-bold'
                                : cup.status === 'active'
                                  ? 'text-amber-300 font-bold'
                                  : 'text-slate-400'
                            }
                          >
                            {cup.status === 'open'
                              ? tr('مفتوحة', 'Open', 'Ouvert')
                              : cup.status === 'active'
                                ? tr('جارية', 'Active', 'En cours')
                                : tr('منتهية', 'Ended', 'Terminé')}
                          </span>
                        </div>
                        {cup.status === 'completed' && cup.winnerName && (
                          <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-300">
                            <Crown className="w-3.5 h-3.5" />
                            <span>
                              {cup.winnerName}
                              {champ ? ` (${champ.name})` : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpandCup(cup.id)}
                        className="text-[11px] font-bold text-sky-300 hover:text-white shrink-0"
                      >
                        {isExpanded
                          ? tr('إخفاء', 'Hide', 'Masquer')
                          : tr('المشاركون', 'Roster', 'Inscrits')}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="bg-[#0E1422] border border-slate-700/70 rounded-lg p-2.5 space-y-1.5">
                        {cupEntries.length === 0 ? (
                          <div className="text-[11px] text-slate-400">
                            {tr(
                              'جاري تحميل قائمة المشاركين...',
                              'Loading registered players...',
                              'Chargement des inscrits...'
                            )}
                          </div>
                        ) : (
                          cupEntries.map((entry) => {
                            const ef = getFighter(entry.fighterId);
                            return (
                              <div key={entry.userId} className="flex items-center gap-2 text-xs">
                                <FighterPortrait
                                  fighter={ef}
                                  alt={ef.name}
                                  className="w-6 h-6 rounded object-cover object-top border border-slate-600 shrink-0"
                                />
                                <span className="text-slate-200 font-semibold truncate flex-1">
                                  {entry.displayName}
                                </span>
                                <span className="text-[10px] font-bold text-amber-300">{ef.name}</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {isHost && cup.status !== 'completed' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            onSelectOnlineCup?.(cup.id);
                            if (cup.status === 'open') {
                              await updateOnlineTournamentStatus({
                                tournamentId: cup.id,
                                status: 'active',
                              }).catch(() => {});
                              setOnlineCups((prev) =>
                                prev.map((c) => (c.id === cup.id ? { ...c, status: 'active' } : c))
                              );
                            }
                            onStartNewBracket(playerFighterId, cupEntries);
                            setCupStatus(
                              tr(
                                'تم ربط البطولة بالجدول — العب المباريات لتتويج البطل!',
                                'Cup linked to bracket — win the Final to crown champion!',
                                'Tournoi lié au tableau — gagnez la finale !'
                              )
                            );
                          }}
                          className={`flex-1 px-3 py-1.5 rounded-lg font-extrabold text-xs ${
                            isLinked
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                          }`}
                        >
                          {isLinked
                            ? tr('مرتبطة ✓', 'Linked ✓', 'Lié ✓')
                            : tr('ابدأ الكأس', 'Start Cup', 'Lancer')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            cup.status !== 'open' ||
                            cup.participantsCount >= cup.maxPlayers ||
                            alreadyJoined
                          }
                          onClick={() => handleJoinCup(cup.id)}
                          className="flex-1 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-extrabold text-xs"
                        >
                          {cup.status === 'completed'
                            ? tr('منتهية', 'Ended', 'Terminé')
                            : alreadyJoined
                              ? tr('مسجل ✓', 'Joined ✓', 'Inscrit ✓')
                              : tr('انضمام', 'Join', 'Rejoindre')}
                        </button>
                      )}

                      {onLaunchOnlineCupMatch && cup.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchOnlineCupMatch({
                              tournamentId: cup.id,
                              tournamentTitle: cup.title,
                              roundLabel: cup.status === 'active' ? 'LIVE' : 'CUP',
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-[#0D1322] hover:bg-[#1E2A45] border border-sky-500/60 text-sky-300 font-bold text-xs flex items-center gap-1.5 shrink-0"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>{tr('غرفة أونلاين', 'Online Room', 'Salon en ligne')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const BracketCard: React.FC<{ match: TournamentMatch; isNext: boolean; highlight?: boolean }> = ({
  match,
  isNext,
  highlight,
}) => {
  const f1 = match.p1FighterId ? getFighter(match.p1FighterId) : null;
  const f2 = match.p2FighterId ? getFighter(match.p2FighterId) : null;

  return (
    <div
      className={`rounded-xl bg-[#101521] border-2 overflow-hidden ${
        isNext
          ? 'border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.2)]'
          : highlight
            ? 'border-amber-500/60'
            : 'border-slate-800'
      }`}
    >
      <div
        className={`flex items-center justify-between px-3 py-2 border-b border-slate-800 ${
          match.completed && match.winnerFighterId === match.p1FighterId ? 'bg-emerald-950/40' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {f1 ? (
            <FighterPortrait
              fighter={f1}
              alt={f1.name}
              className="w-8 h-8 rounded object-cover object-top border border-slate-600 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded bg-slate-800 shrink-0" />
          )}
          <span
            className={`text-xs font-bold truncate ${
              match.p1IsPlayer ? 'text-amber-300' : 'text-slate-200'
            }`}
          >
            {match.p1Name}
          </span>
        </div>
        {match.completed && match.winnerFighterId === match.p1FighterId && (
          <span className="text-[11px] font-extrabold text-emerald-400">WIN</span>
        )}
      </div>

      <div
        className={`flex items-center justify-between px-3 py-2 ${
          match.completed && match.winnerFighterId === match.p2FighterId ? 'bg-emerald-950/40' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {f2 ? (
            <FighterPortrait
              fighter={f2}
              alt={f2.name}
              className="w-8 h-8 rounded object-cover object-top border border-slate-600 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded bg-slate-800 shrink-0" />
          )}
          <span
            className={`text-xs font-bold truncate ${
              match.p2IsPlayer ? 'text-amber-300' : 'text-slate-200'
            }`}
          >
            {match.p2Name}
          </span>
        </div>
        {match.completed && match.winnerFighterId === match.p2FighterId && (
          <span className="text-[11px] font-extrabold text-emerald-400">WIN</span>
        )}
      </div>
    </div>
  );
};
