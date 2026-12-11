import type { Metadata } from 'next';
import { ArenaArchive } from '../../components/arena/ArenaArchive';

export const metadata: Metadata = {
  title: 'The Archive - Whiparc Arena',
};

export default function ArenaArchivePage() {
  return <ArenaArchive />;
}
