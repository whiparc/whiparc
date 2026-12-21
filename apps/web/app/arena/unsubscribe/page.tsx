import type { Metadata } from 'next';
import { ArenaUnsubscribe } from '../../components/arena/ArenaUnsubscribe';

export const metadata: Metadata = {
  title: 'Unsubscribe - Whiparc Arena',
  robots: { index: false },
};

export default function ArenaUnsubscribePage() {
  return <ArenaUnsubscribe />;
}
