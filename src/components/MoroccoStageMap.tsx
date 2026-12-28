import React from 'react';
import { Compass, MapPin, Sparkles } from 'lucide-react';
import { getStage, STAGES } from '../game/stages';
import { Language } from '../game/types';

interface MoroccoStageMapProps {
  lang: Language;
  selectedStageId: string;
  onSelectStage: (stageId: string) => void;
}

const WEATHER_LABELS: Record<string, { ar: string; en: string }> = {
  snow: { ar: 'ثلوج الأطلس', en: 'Atlas Snow' },
  sparks: { ar: 'شرارات ليلية', en: 'Night Sparks' },
  mist: { ar: 'نسيم البحر', en: 'Ocean Mist' },
  neon_rain: { ar: 'مطر نيون', en: 'Neon Rain' },
  ectoplasm: { ar: 'ضباب شبح', en: 'Spectral Fog' },
  golden_dust: { ar: 'شمس ذهبية', en: 'Golden Dusk' },
  sandstorm: { ar: 'رمال الصحراء', en: 'Sahara Breeze' },
};

export const MoroccoStageMap: React.FC<MoroccoStageMapProps> = ({
  lang,
  selectedStageId,
  onSelectStage,
}) => {
  const isAr = lang === 'ar';
  const mapStages = STAGES.filter((s) => Boolean(s.mapCoords));
  const selected = getStage(selectedStageId);
  const weatherMeta = WEATHER_LABELS[selected.weather] ?? { ar: 'معتدل', en: 'Clear' };

  return (
    <div data-testid="morocco-stage-map" className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
      {/* Interactive SVG Map of the Unified Kingdom of Morocco (Tangier -> Dakhla) */}
      <div className="md:col-span-7 relative rounded-xl bg-gradient-to-br from-[#071526] via-[#0A1E36] to-[#081320] border border-sky-500/35 overflow-hidden p-2 min-h-[290px] flex items-center justify-center">
        {/* Subtle nautical compass watermarks */}
        <div
          className="absolute top-2.5 left-2.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-sky-300/80 pointer-events-none"
          dir="ltr"
        >
          <Compass className="w-3.5 h-3.5 text-amber-400" />
          <span>{isAr ? `المملكة المغربية · ${mapStages.length} مدينة` : `KINGDOM OF MOROCCO · ${mapStages.length} CITIES`}</span>
        </div>

        <svg
          viewBox="0 0 420 460"
          className="w-full h-full max-h-[340px] select-none"
          role="img"
          aria-label={isAr ? 'خريطة المغرب التفاعلية لاختيار مدينة المواجهة' : 'Interactive Map of Morocco Stage Selector'}
        >
          <defs>
            <linearGradient id="moroccoLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1E3A5F" />
              <stop offset="48%" stopColor="#263B59" />
              <stop offset="78%" stopColor="#4A3628" />
              <stop offset="100%" stopColor="#5C3B24" />
            </linearGradient>
            <linearGradient id="moroccoStrokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#FBBF24" />
            </linearGradient>
            <filter id="pinGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle Ocean Latitude / Longitude Tactical Grid */}
          <g stroke="rgba(56,189,248,0.08)" strokeWidth="1">
            {[70, 140, 210, 280, 350, 420].map((y) => (
              <line key={`h-${y}`} x1="0" y1={y} x2="420" y2={y} />
            ))}
            {[60, 120, 180, 240, 300, 360].map((x) => (
              <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="460" />
            ))}
          </g>

          {/* Ocean Labels */}
          <text
            x="96"
            y="206"
            direction="ltr"
            textAnchor="middle"
            fill="rgba(125,211,252,0.32)"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="2"
            transform="rotate(-38 96 206)"
          >
            ATLANTIC OCEAN
          </text>
          <text
            x="358"
            y="22"
            direction="ltr"
            textAnchor="middle"
            fill="rgba(125,211,252,0.34)"
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="1.5"
          >
            MEDITERRANEAN
          </text>

          {/* Complete Unified Silhouette of Morocco (Tangier & Rif -> Oriental -> Atlas -> Merzouga -> Draa -> Laayoune -> Dakhla -> Lagouira) */}
          <path
            d="M 278 28
               L 304 31
               L 334 45
               L 365 56
               L 392 64
               L 400 84
               L 392 124
               L 382 152
               L 368 176
               L 354 198
               L 320 218
               L 276 234
               L 246 254
               L 216 266
               L 208 292
               L 192 310
               L 186 346
               L 156 368
               L 132 406
               L 100 434
               L 52 444
               L 36 444
               L 46 410
               L 58 386
               L 68 366
               L 82 342
               L 98 312
               L 124 282
               L 152 252
               L 176 226
               L 186 196
               L 196 164
               L 212 134
               L 232 108
               L 254 84
               L 268 58
               Z"
            fill="url(#moroccoLandGrad)"
            stroke="url(#moroccoStrokeGrad)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Stylized High & Middle Atlas Mountain Ridge Lines */}
          <path
            d="M 218 204 Q 262 178 304 142 Q 332 118 358 96"
            fill="none"
            stroke="rgba(251,191,36,0.28)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="6 6"
          />
          <path
            d="M 232 214 Q 278 190 326 168"
            fill="none"
            stroke="rgba(251,191,36,0.18)"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Subtle Travel Route Connecting North -> Oriental -> Atlas -> Sahara -> Laayoune -> Dakhla */}
          <path
            d="M 274 34 L 248 84 L 222 112 L 184 174 L 236 174 L 190 218 Q 152 264 124 306 L 68 382"
            fill="none"
            stroke="rgba(245,158,11,0.32)"
            strokeWidth="1.6"
            strokeDasharray="3 4"
          />

          {/* Interactive City Pins */}
          {mapStages.map((st) => {
            const c = st.mapCoords!;
            const isSelected = st.id === selectedStageId;
            const label = isAr ? c.shortNameAr : c.shortName;
            const side = c.labelSide ?? 'right';
            const labelX = side === 'left' ? c.x - 12 : c.x + 12;
            const anchor = side === 'left' ? 'end' : 'start';

            return (
              <g
                key={st.id}
                role="button"
                tabIndex={0}
                data-testid={`map-pin-${st.id}`}
                aria-label={`${isAr ? st.nameAr : st.name}`}
                aria-pressed={isSelected}
                onClick={() => onSelectStage(st.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectStage(st.id);
                  }
                }}
                className="cursor-pointer outline-none group"
              >
                {/* Invisible generous hit target for easy touch & mouse clicks */}
                <circle cx={c.x} cy={c.y} r="15" fill="transparent" />

                {/* Animated selection beacon ring */}
                {isSelected && (
                  <>
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r="14"
                      fill="none"
                      stroke="#FACC15"
                      strokeWidth="2"
                      opacity="0.7"
                    >
                      <animate attributeName="r" values="9;18;9" dur="1.6s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.9;0.1;0.9" dur="1.6s" repeatCount="indefinite" />
                    </circle>
                    <circle cx={c.x} cy={c.y} r="9" fill="rgba(250,204,21,0.28)" />
                  </>
                )}

                {/* Pin core dot */}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? 6.5 : 4.8}
                  fill={isSelected ? '#FACC15' : st.accentColor}
                  stroke="#090B10"
                  strokeWidth="2"
                  filter={isSelected ? 'url(#pinGlow)' : undefined}
                />

                {/* City Name Label with dark outline halo for instant readability */}
                <text
                  x={labelX}
                  y={c.y + 4}
                  textAnchor={anchor}
                  fontSize={isSelected ? '12.5' : '10.8'}
                  fontWeight={isSelected ? '900' : '700'}
                  fill={isSelected ? '#FEF08A' : '#E2E8F0'}
                  stroke="#060B14"
                  strokeWidth="3.6"
                  paintOrder="stroke"
                  style={{ fontFamily: isAr ? '"Cairo", sans-serif' : '"Barlow Condensed", sans-serif' }}
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Arena Live Preview Card + Bonus Stages */}
      <div className="md:col-span-5 flex flex-col gap-2.5">
        <div className="relative flex-1 min-h-[185px] rounded-xl overflow-hidden border-2 border-amber-400/80 shadow-[0_4px_18px_rgba(245,158,11,0.18)] flex flex-col justify-end">
          {selected.backgroundUrl ? (
            <img
              src={selected.backgroundUrl}
              alt={isAr ? selected.nameAr : selected.name}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div
              className="absolute inset-0"
              style={{ background: `linear-gradient(135deg, ${selected.skyTop}, ${selected.accentColor})` }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#060911] via-[#060911]/55 to-transparent" />

          {/* Top region & weather strip */}
          <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1.5 z-10">
            <span className="px-2 py-0.5 rounded bg-black/75 border border-amber-400/50 text-[10px] font-extrabold text-amber-300 flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              {selected.mapCoords
                ? isAr
                  ? selected.mapCoords.regionAr
                  : selected.mapCoords.region
                : isAr
                  ? 'حلبة خاصة'
                  : 'Bonus Stage'}
            </span>
            <span className="px-2 py-0.5 rounded bg-black/75 border border-sky-400/40 text-[10px] font-bold text-sky-200">
              {isAr ? weatherMeta.ar : weatherMeta.en}
            </span>
          </div>

          <div className="relative z-10 p-3">
            <div className="font-display text-lg sm:text-xl font-extrabold text-white leading-tight drop-shadow">
              {isAr ? selected.nameAr : selected.name}
            </div>
            <div className="text-[11px] font-semibold text-slate-300 mt-0.5">
              {isAr ? selected.locationAr : selected.location}
            </div>
          </div>
        </div>

        {/* Quick Select Strip for Featured Moroccan Cities */}
        <div className="bg-[#0B101B] border border-slate-800 rounded-xl p-2 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-amber-300 uppercase tracking-wider px-0.5">
            <Sparkles className="w-3 h-3" />
            <span>{isAr ? 'مدن مغربية جديدة ومميزة' : 'Featured Moroccan Cities'}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {STAGES.filter((s) =>
              ['essaouira', 'meknes', 'oujda', 'laayoune', 'merzouga', 'dakhla'].includes(s.id)
            ).map((st) => {
              const active = selectedStageId === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  data-testid={`quick-stage-${st.id}`}
                  onClick={() => onSelectStage(st.id)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold text-start truncate border transition-colors ${
                    active
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : 'bg-[#12192A] text-slate-200 border-slate-700/80 hover:border-amber-400/60'
                  }`}
                >
                  {st.mapCoords
                    ? isAr
                      ? st.mapCoords.shortNameAr
                      : st.mapCoords.shortName
                    : isAr
                      ? st.nameAr
                      : st.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
