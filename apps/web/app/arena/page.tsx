import type { Metadata } from 'next';
import { ArenaLanding } from '../components/arena/ArenaLanding';

export const metadata: Metadata = {
  title: 'Whiparc Arena - Debug real infra',
  description: 'Fix broken Terraform and Ansible in a live sandbox. A real validator checks the deployed resources.',
};

export default function ArenaPage() {
  return <ArenaLanding />;
}
