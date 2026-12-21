import type { Metadata } from 'next';
import { ArenaBillingManage } from '../../components/arena/ArenaBillingManage';

export const metadata: Metadata = {
  title: 'Manage billing - Whiparc Arena',
};

export default function ArenaBillingPage() {
  return <ArenaBillingManage />;
}
