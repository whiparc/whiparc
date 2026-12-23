import type { Metadata } from 'next';
import { ArenaCommunityCase } from '../../../components/arena/ArenaCommunityCase';

type Props = { params: Promise<{ slug: string }> };

export const metadata: Metadata = { title: 'Community case - Whiparc Arena' };

export default async function ArenaCommunityCasePage({ params }: Props) {
  return <ArenaCommunityCase slug={(await params).slug} />;
}
