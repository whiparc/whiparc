import type { Metadata } from 'next';
import { ArenaHandleLoader } from '../../components/arena/ArenaHandleLoader';

export const metadata: Metadata = {
  title: 'Pick your handle - Whiparc Arena',
};

export default function ArenaHandlePage() {
  return <ArenaHandleLoader />;
}
