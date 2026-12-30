'use client';

// The 3D world needs the browser, and its code should only load on this route.

import dynamic from 'next/dynamic';

const StoryWorld = dynamic(() => import('./StoryWorld').then((m) => m.StoryWorld), {
  ssr: false,
  loading: () => (
    <p role="status" style={{ padding: 24 }}>
      Opening the case office…
    </p>
  ),
});

export function StoryLoader() {
  return <StoryWorld />;
}
