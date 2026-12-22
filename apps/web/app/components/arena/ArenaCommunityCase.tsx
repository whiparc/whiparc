'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { getCommunityCase, type CommunityCaseFile } from './arenaCommunityApi';

/** The top of a community case file: who wrote it, before the story. */
export function ArenaCommunityCase({ slug }: { slug: string }) {
  const signedIn = !!useAuthStore((s) => s.token);
  const [found, setFound] = useState<CommunityCaseFile | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    void getCommunityCase(slug).then((res) => (res.ok ? setFound(res.data) : setMissing(true)));
  }, [slug]);

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · CASE FILE">
      <ArenaNav active="challenges" variant={signedIn ? 'player' : 'landing'} />
      <CommunityTabs active="community" />
      {!found ? (
        <p className="ar-pad ar-note" role="status">
          {missing ? 'There is no community case here.' : 'Loading the case…'}
        </p>
      ) : (
      <div className="ar-pad ar-com-file">
        <div className="ar-com-file-top">
          <span className="ar-kick">* COMMUNITY CASE *</span>
          <CreditChip author={found.author ?? 'anonymous'} />
        </div>
        <h1>{found.title}</h1>
        <p className="ar-note">
          Written by {found.author ?? 'a player'}, reviewed by the Arena team. Community cases sit outside the Archive story and don’t
          unseal Case Files.
        </p>
        <p>{found.hook}</p>
        <p style={{ whiteSpace: 'pre-wrap' }}>{found.story}</p>
      </div>
      )}
    </ArenaFrame>
  );
}
