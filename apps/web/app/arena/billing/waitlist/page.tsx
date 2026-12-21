import type { Metadata } from 'next';
import { ArenaWaitlist } from '../../../components/arena/ArenaWaitlist';

export const metadata: Metadata = {
  title: 'Team waitlist - Whiparc Arena',
};

export default function ArenaWaitlistPage() {
  return <ArenaWaitlist />;
}
