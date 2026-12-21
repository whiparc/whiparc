'use client';

import { useEffect } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useArenaMe } from './arenaApi';
import { ArenaHandle } from './ArenaHandle';

/** The /arena/handle page: loads the player's Arena profile, then shows the form. */
export function ArenaHandleLoader() {
  const token = useAuthStore((s) => s.token);
  const { loaded, load } = useArenaMe();
  useEffect(() => {
    if (token && !loaded) void load(token);
  }, [token, loaded, load]);
  return <ArenaHandle />;
}
