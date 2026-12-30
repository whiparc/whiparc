import type { Metadata } from 'next';
import { StoryLoader } from '../../components/arena/story/StoryLoader';

export const metadata: Metadata = { title: 'Case office - Whiparc Arena' };

export default function ArenaStoryPage() {
  return <StoryLoader />;
}
