// Community cases and submissions (apps/api/arena_community.go).

import { arena } from './arenaClient';
import type { CommunityDifficulty, SubmissionStatus } from './arenaSample';

export interface CommunityCaseFile {
  slug: string;
  title: string;
  category: string;
  difficulty: CommunityDifficulty;
  author?: string;
  hook?: string;
  story?: string;
}

export interface CommunityDraft {
  title: string;
  hook: string;
  story: string;
  category: string;
  difficulty: CommunityDifficulty;
  seed_canvas?: unknown;
  files: { checks?: string; solution?: string; hints?: string };
}

export interface TestResult {
  ok: boolean;
  rows: Array<{ ok: boolean; title: string; detail: string }>;
}

export interface ApiSubmission {
  id: string;
  slug?: string;
  status: SubmissionStatus;
  draft?: CommunityDraft;
  title: string;
  category: string;
  difficulty: CommunityDifficulty;
  author?: string;
  reviewer_note?: string;
  test?: TestResult;
  updated_at: string;
  sent_at?: string;
}

const CASES = '/api/arena/community/cases';
const SUBMISSIONS = '/api/arena/community/submissions';
const one = (id: string, tail = '') => `${SUBMISSIONS}/${encodeURIComponent(id)}${tail}`;

export const listCommunity = () => arena<{ cases: CommunityCaseFile[] }>(CASES);
export const getCommunityCase = (slug: string) => arena<CommunityCaseFile>(`${CASES}/${encodeURIComponent(slug)}`);
export const mySubmissions = (token: string) =>
  arena<{ submissions: ApiSubmission[]; reviewer: boolean }>(`${SUBMISSIONS}/mine`, { token });
export const reviewQueue = (token: string) => arena<{ submissions: ApiSubmission[] }>(`${SUBMISSIONS}/review`, { token });
export const getSubmission = (token: string, id: string) => arena<ApiSubmission>(one(id), { token });
export const createSubmission = (token: string, body: CommunityDraft) =>
  arena<{ id: string }>(SUBMISSIONS, { token, method: 'POST', body });
export const saveSubmission = (token: string, id: string, body: CommunityDraft) =>
  arena(one(id), { token, method: 'PATCH', body });
export const testSubmission = (token: string, id: string) => arena<TestResult>(one(id, '/test'), { token, method: 'POST' });
export const sendSubmission = (token: string, id: string) => arena(one(id, '/send'), { token, method: 'POST' });
export const withdrawSubmission = (token: string, id: string) => arena(one(id, '/withdraw'), { token, method: 'POST' });
export const decideSubmission = (token: string, id: string, action: 'accept' | 'changes' | 'publish', note: string) =>
  arena(one(id, '/decide'), { token, method: 'POST', body: { action, note } });
