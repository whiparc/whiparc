'use client';

import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { findCommunityCase } from './communityLogic';

/** The top of a community case file: who wrote it, before the story. */
export function ArenaCommunityCase({ slug }: { slug: string }) {
  const signedIn = !!useAuthStore((s) => s.token);
  const found = findCommunityCase(slug);
  if (!found) return null;

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · CASE FILE">
      <ArenaNav active="challenges" variant={signedIn ? 'player' : 'landing'} />
      <CommunityTabs active="community" />
      <div className="ar-pad ar-com-file">
        <div className="ar-com-file-top">
          <span className="ar-kick">* COMMUNITY CASE *</span>
          <CreditChip author={found.author} />
        </div>
        <h1>{found.title}</h1>
        <p className="ar-note">
          Written by {found.author}, reviewed by the Arena team. Community cases sit outside the Archive story and don’t
          unseal Case Files.
        </p>
      </div>
    </ArenaFrame>
  );
}
