import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArenaCommunityCase } from '../../../components/arena/ArenaCommunityCase';
import { COMMUNITY_CASES } from '../../../components/arena/arenaSample';
import { findCommunityCase } from '../../../components/arena/communityLogic';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return COMMUNITY_CASES.map((c) => ({ slug: c.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = findCommunityCase((await params).slug);
  return { title: `${found?.title ?? 'Community case'} - Whiparc Arena` };
}

export default async function ArenaCommunityCasePage({ params }: Props) {
  const found = findCommunityCase((await params).slug);
  if (!found) notFound();
  return <ArenaCommunityCase slug={found.slug} />;
}
