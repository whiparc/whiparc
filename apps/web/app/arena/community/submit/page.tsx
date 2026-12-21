import type { Metadata } from 'next';
import { ArenaCommunitySubmit } from '../../../components/arena/ArenaCommunitySubmit';

export const metadata: Metadata = {
  title: 'Submit a case - Whiparc Arena',
};

export default function ArenaCommunitySubmitPage() {
  return <ArenaCommunitySubmit />;
}
