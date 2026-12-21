import type { Metadata } from 'next';
import { ArenaCliBoard } from '../../components/arena/ArenaCliBoard';

export const metadata: Metadata = {
  title: 'Leaderboard - Whiparc Arena',
};

export default function ArenaLeaderboardPage() {
  return <ArenaCliBoard />;
}
