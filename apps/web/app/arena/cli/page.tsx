import type { Metadata } from 'next';
import { ArenaCli } from '../../components/arena/ArenaCli';

export const metadata: Metadata = {
  title: 'Install the CLI - Whiparc Arena',
};

export default function ArenaCliPage() {
  return <ArenaCli />;
}
