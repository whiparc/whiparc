import type { Metadata } from 'next';
import { ArenaCheckout } from '../../../components/arena/ArenaCheckout';

export const metadata: Metadata = {
  title: 'Upgrade to Pro - Whiparc Arena',
};

export default function ArenaCheckoutPage() {
  return <ArenaCheckout />;
}
