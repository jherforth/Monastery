import { useCallback } from 'react';
import useSWR, { mutate } from 'swr';
import { fetcher } from '../lib/fetch';

export type ConnectionKind = 'llm' | 'git' | 'hosting';

export interface ConnectionHealth {
  kind: ConnectionKind;
  id: string;
  ok: boolean;
  message: string;
  checked_at: string;
}

const KEY = '/api/connections/health';

/** Re-read remembered health — call after any Validate/Test so every view updates. */
export const refreshConnectionHealth = () => mutate(KEY);

/**
 * The server-remembered result of every connection check (Validate buttons, the background
 * LLM monitor, successful chats), so "validated" survives a reload. Polled once a minute so a
 * model server going down shows up without a click.
 */
export function useConnectionHealth() {
  const { data } = useSWR<ConnectionHealth[]>(KEY, fetcher, { refreshInterval: 60_000 });
  const get = useCallback(
    (kind: ConnectionKind, id: string) => data?.find(h => h.kind === kind && h.id === id),
    [data],
  );
  return { get, loaded: data !== undefined };
}

/** "just now", "4 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86_400);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** The status line for a connection card, or null when it was never checked. */
export function healthLine(h: ConnectionHealth | undefined): { ok: boolean; message: string } | null {
  if (!h) return null;
  return h.ok
    ? { ok: true, message: `✓ ${h.message} · checked ${timeAgo(h.checked_at)}` }
    : { ok: false, message: `✗ ${h.message} · checked ${timeAgo(h.checked_at)}` };
}
