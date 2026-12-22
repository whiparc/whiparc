'use client';

import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { difficultyLabel } from './communityLogic';
import { COMMUNITY_CASES } from './arenaSample';

/** The Community cases list: a card per published case, credited to its author. */
export function ArenaCommunity() {
  const signedIn = !!useAuthStore((s) => s.token);
  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · CASES">
      <ArenaNav active="challenges" variant={signedIn ? 'player' : 'landing'} />
      <CommunityTabs active="community" />
      <h1 className="ar-sr-only">Community cases</h1>
      <ul className="ar-pad ar-com-cards">
        {COMMUNITY_CASES.map((c) => (
          <li key={c.slug}>
            <Link href={`/arena/community/${c.slug}`} className="ar-card ar-com-card">
              <span className={`ar-mono ar-com-diff ar-com-${c.difficulty.toLowerCase()}`}>
                {difficultyLabel(c.difficulty).toUpperCase()} · COMMUNITY
              </span>
              <span className="ar-com-card-title">{c.title}</span>
              <CreditChip author={c.author} />
            </Link>
          </li>
        ))}
      </ul>
    </ArenaFrame>
  );
}
