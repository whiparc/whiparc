import type { Metadata } from 'next';
import { ArenaPlansLoader } from '../../components/arena/ArenaPlansLoader';

export const metadata: Metadata = {
  title: 'Plans - Whiparc Arena',
};

export default function ArenaPlansPage() {
  return <ArenaPlansLoader />;
}
