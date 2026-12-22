import type { Metadata } from 'next';
import { ArenaConsole } from '../../../../components/arena/ArenaConsole';

type Props = { params: Promise<{ caseId: string }> };

export const metadata: Metadata = { title: 'Console - Whiparc Arena' };

export default async function ArenaConsolePage({ params }: Props) {
  const { caseId } = await params;
  return <ArenaConsole slug={caseId} />;
}
