'use client';

import Link from 'next/link';
import { ArenaLink } from './ArenaAccountLinks';
import './arenaScreens.css';
import './communityScreens.css';

export type CommunityTab = 'official' | 'community' | 'mine' | 'submit';

const TABS: Array<{ id: CommunityTab; label: string; href: string; gated: boolean }> = [
  { id: 'official', label: 'Official cases', href: '/arena/challenges', gated: true },
  { id: 'community', label: 'Community cases', href: '/arena/community', gated: false },
  { id: 'mine', label: 'My cases', href: '/arena/community/mine', gated: true },
  // Open to everyone: signed out, the page itself asks them to sign in.
  { id: 'submit', label: 'Submit a case', href: '/arena/community/submit', gated: false },
];

/** The row of tabs under the top bar on Challenges and the community screens. */
export function CommunityTabs({ active }: { active: CommunityTab }) {
  return (
    <nav aria-label="Cases" className="ar-subtabs">
      {TABS.map((tab) => {
        const TabLink = tab.gated ? ArenaLink : Link;
        return (
          <TabLink key={tab.id} href={tab.href} aria-current={tab.id === active ? 'page' : undefined}>
            {tab.label}
          </TabLink>
        );
      })}
    </nav>
  );
}

/** "CASE BY handle", shown wherever a community case is. */
export function CreditChip({ author }: { author: string }) {
  return (
    <span className="ar-mono ar-credit">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 21a8 8 0 10-16 0M12 11a4 4 0 100-8 4 4 0 000 8z" />
      </svg>
      CASE BY {author}
    </span>
  );
}
