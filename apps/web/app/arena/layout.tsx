import type { ReactNode } from 'react';
import { ArenaGate } from '../components/arena/ArenaGate';

// Every /arena screen needs a session. New screens under this folder are
// covered without doing anything.
export default function ArenaLayout({ children }: { children: ReactNode }) {
  return <ArenaGate>{children}</ArenaGate>;
}
