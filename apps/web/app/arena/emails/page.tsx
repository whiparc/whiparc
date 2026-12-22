import type { Metadata } from 'next';
import { ArenaEmails } from '../../components/arena/ArenaEmails';

export const metadata: Metadata = {
  title: 'Email previews - Whiparc Arena',
};

export default function ArenaEmailsPage() {
  return <ArenaEmails />;
}
