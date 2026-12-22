import type { Metadata } from 'next';
import { ArenaCommunity } from '../../components/arena/ArenaCommunity';

export const metadata: Metadata = {
  title: 'Community cases - Whiparc Arena',
};

export default function ArenaCommunityPage() {
  return <ArenaCommunity />;
}
