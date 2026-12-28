import React from 'react';
import { getFighter } from '../game/fighters';
import { FighterDef } from '../game/types';

interface FighterPortraitProps {
  fighter?: FighterDef;
  fighterId?: string;
  alt?: string;
  className?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'async' | 'sync' | 'auto';
}

/**
 * Displays the fighter's crisp original high-resolution illustrated portrait.
 */
export const FighterPortrait: React.FC<FighterPortraitProps> = ({
  fighter,
  fighterId,
  alt,
  className = 'w-full h-full object-cover object-top',
  loading = 'eager',
  decoding = 'async',
}) => {
  const def = fighter ?? getFighter(fighterId || 'badr');

  return (
    <img
      src={def.portraitUrl}
      alt={alt || `${def.name} ${def.title}`}
      loading={loading}
      decoding={decoding}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
};
