import type { Metadata } from 'next';
import { ArenaProfile } from '../../components/arena/ArenaProfile';

export const metadata: Metadata = {
  title: 'Profile and leaderboard - Whiparc Arena',
};

export default function ArenaProfilePage() {
  return <ArenaProfile />;
}
