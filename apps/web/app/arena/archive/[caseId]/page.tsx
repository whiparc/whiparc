import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArenaCaseIntro } from '../../../components/arena/ArenaCaseIntro';
import { CASES, caseNumber, findCase } from '../../../components/arena/arenaData';

type Props = { params: Promise<{ caseId: string }> };

export function generateStaticParams() {
  return CASES.map((c) => ({ caseId: c.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { caseId } = await params;
  const c = findCase(caseId);
  return { title: c ? `Case File ${caseNumber(c.num)}: ${c.title} - Whiparc Arena` : 'Whiparc Arena' };
}

export default async function ArenaCasePage({ params }: Props) {
  const { caseId } = await params;
  const c = findCase(caseId);
  if (!c) notFound();
  return <ArenaCaseIntro arenaCase={c} />;
}
