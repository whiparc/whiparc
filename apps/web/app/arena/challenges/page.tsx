import type { Metadata } from 'next';
import { ArenaChallenges } from '../../components/arena/ArenaChallenges';

export const metadata: Metadata = {
  title: 'Challenges - Whiparc Arena',
};

export default function ArenaChallengesPage() {
  return <ArenaChallenges />;
}
