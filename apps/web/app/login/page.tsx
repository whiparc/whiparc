'use client';

import { Suspense } from 'react';
import { AccessStatusScreen } from '../components/arena/ArenaAccess';
import { LoginPageV2 } from './LoginPageV2';

export default function LoginPage() {
  return (
    <Suspense fallback={<AccessStatusScreen state="loading" />}>
      <LoginPageV2 />
    </Suspense>
  );
}
