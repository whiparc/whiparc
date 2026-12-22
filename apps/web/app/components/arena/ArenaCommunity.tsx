'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { difficultyLabel } from './communityLogic';
import { listCommunity, type CommunityCaseFile } from './arenaCommunityApi';

/** The Community cases list: a card per published case, credited to its author. */
export function ArenaCommunity() {
  const signedIn = !!useAuthStore((s) => s.token);
  const [cases, setCases] = useState<CommunityCaseFile[] | null>(null);
  useEffect(() => {
    void listCommunity().then((res) => setCases(res.ok ? res.data.cases : []));
  }, []);
  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · CASES">
      <ArenaNav active="challenges" variant={signedIn ? 'player' : 'landing'} />
      <CommunityTabs active="community" />
      <h1 className="ar-sr-only">Community cases</h1>
      <ul className="ar-pad ar-com-cards">
        {cases?.length === 0 && <li className="ar-note">No community cases are published yet. Yours could be the first.</li>}
        {cases?.map((c) => (
          <li key={c.slug}>
            <Link href={`/arena/community/${c.slug}`} className="ar-card ar-com-card">
              <span className={`ar-mono ar-com-diff ar-com-${c.difficulty.toLowerCase()}`}>
                {difficultyLabel(c.difficulty).toUpperCase()} · COMMUNITY
              </span>
              <span className="ar-com-card-title">{c.title}</span>
              <CreditChip author={c.author ?? 'anonymous'} />
            </Link>
          </li>
        ))}
      </ul>
    </ArenaFrame>
  );
}
