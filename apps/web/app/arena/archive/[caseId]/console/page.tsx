import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArenaWorkspace } from '../../../../components/arena/ArenaWorkspace';
import { CASES, CASE_WORKSPACES, caseNumber, findCase } from '../../../../components/arena/arenaData';

type Props = { params: Promise<{ caseId: string }> };

// Only cases with a console in the sample data get a page.
export function generateStaticParams() {
  return CASES.filter((c) => CASE_WORKSPACES[c.num]).map((c) => ({ caseId: c.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { caseId } = await params;
  const c = findCase(caseId);
  return { title: c ? `Console: Case ${caseNumber(c.num)} ${c.title} - Whiparc Arena` : 'Whiparc Arena' };
}

export default async function ArenaConsolePage({ params }: Props) {
  const { caseId } = await params;
  const c = findCase(caseId);
  const workspace = c ? CASE_WORKSPACES[c.num] : undefined;
  if (!c || !workspace) notFound();
  return <ArenaWorkspace arenaCase={c} workspace={workspace} />;
}
