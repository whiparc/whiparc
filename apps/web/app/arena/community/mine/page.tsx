import type { Metadata } from 'next';
import { ArenaMyCases } from '../../../components/arena/ArenaMyCases';

export const metadata: Metadata = {
  title: 'My cases - Whiparc Arena',
};

export default function ArenaMyCasesPage() {
  return <ArenaMyCases />;
}
