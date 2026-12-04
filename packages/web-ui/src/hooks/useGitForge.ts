import { useCallback, useEffect } from 'react';
import useSWR from 'swr';
import { fetcher, apiPost, apiDelete } from '../lib/fetch';
import { useAppStore } from '../store/useAppStore';
import { refreshConnectionHealth } from './useConnectionHealth';

export type GitForgeType = 'github' | 'gitlab' | 'forgejo' | 'gitea';

export interface GitConnection {
  id: string;
  name: string;
  forge_type: GitForgeType;
  base_url: string;
  api_token: string;
  username: string | null;
  email: string | null;
  is_default: boolean;
  created_at: string;
  last_synced_at: string | null;
}

export interface GitRepo {
  id: number;
  name: string;
  full_name: string;
  clone_url: string;
  html_url: string;
  description: string | null;
  private: boolean;
  default_branch: string;
}

export interface GitBranchInfo {
  name: string;
  is_default: boolean;
}

export type GitChangeKind = 'modified' | 'untracked' | 'added' | 'deleted' | 'renamed';

export interface GitFileChange {
  /** Relative to the project directory (the same paths the file tree uses). */
  path: string;
  kind: GitChangeKind;
}

interface GitStatus {
  branch: string;
  is_clean: boolean;
  ahead: number;
  behind: number;
  changed_files: string[];
  /** Older servers don't send this; fall back to changed_files. */
  changes?: GitFileChange[];
  has_remote: boolean;
  remote_url: string | null;
}

interface CommitResult {
  message: string;
  snapshot_id?: string;
  /** The commit records a snapshot restore (the History drawer's "Revert"). */
  wasRestore: boolean;
}

export interface ConnectForgeRequest {
  name: string;
  forge_type: GitForgeType;
  base_url?: string;
  api_token: string;
  email?: string;
}

interface GitPushRequest {
  connection_id: string;
  /** The project to push — required by the backend. */
  project_id: string;
  repo_name: string;
  repo_description?: string;
  private: boolean;
  branch?: string;
  commit_message?: string;
}

interface GitCloneRequest {
  connection_id: string;
  repo_full_name: string;
  project_name?: string;
  branch?: string;
}

let statusRefreshTimer: ReturnType<typeof setTimeout> | undefined;

export function useGitForge(projectId?: string | null) {
  const { data: connections, error, mutate } = useSWR<GitConnection[]>(
    '/api/git/connections',
    fetcher,
    { refreshInterval: 30000 }
  );

  const statusUrl = projectId ? `/api/git/status?project_id=${encodeURIComponent(projectId)}` : null;
  const { data: gitStatus, mutate: mutateStatus } = useSWR<GitStatus>(
    statusUrl,
    fetcher,
    { refreshInterval: 15000 }
  );

  // Separately, on a slower cadence and on window focus, hit the status endpoint with
  // fetch=true so it refreshes the remote-tracking ref. The plain poll above is local-only and
  // can't see commits another contributor pushed; this is what makes the "behind" badge real.
  // Its result is written back into the main status cache via onSuccess.
  useSWR<GitStatus>(
    projectId ? `/api/git/status?project_id=${encodeURIComponent(projectId)}&fetch=true` : null,
    fetcher,
    {
      refreshInterval: 120000,
      revalidateOnFocus: true,
      onSuccess: (data) => { mutateStatus(data, { revalidate: false }); },
    }
  );

  // Re-read status as soon as files change (AI writes, saves, pulls, restores) rather than
  // waiting for the next poll, so the file tree's change markers and Commit bar keep up.
  // One shared debounce: several mounted copies of this hook, and a burst of writes in one AI
  // turn, still make a single status request.
  useEffect(() => {
    if (!projectId) return;
    const refresh = () => {
      clearTimeout(statusRefreshTimer);
      statusRefreshTimer = setTimeout(() => { mutateStatus(); }, 400);
    };
    window.addEventListener('monastery:files-written', refresh);
    return () => window.removeEventListener('monastery:files-written', refresh);
  }, [projectId, mutateStatus]);

  /** Commit everything and push (the server snapshots first and rebases in remote commits). */
  const commitAndPush = useCallback(async (message?: string): Promise<CommitResult> => {
    if (!projectId) throw new Error('No project selected');
    const { lastRestoredSnapshotId, setLastRestoredSnapshotId } = useAppStore.getState();
    const wasRestore = !!lastRestoredSnapshotId;
    const res = await fetch(`/api/git/commit-push?project_id=${encodeURIComponent(projectId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message?.trim() || (wasRestore ? 'Restore from snapshot' : 'Update from Monastery') }),
    });
    const data = await res.json().catch(() => ({}));
    await mutateStatus();
    // Surface the real reason — e.g. a diverged remote that needs a Pull first.
    if (!res.ok) throw new Error(String(data.error || 'Commit & Push failed'));
    setLastRestoredSnapshotId(null);
    return { message: data.message || 'Committed', snapshot_id: data.snapshot_id || undefined, wasRestore };
  }, [projectId, mutateStatus]);

  const connectForge = useCallback(async (req: ConnectForgeRequest) => {
    const result = await apiPost('/api/git/connections', req, 'Failed to connect');
    await mutate();
    return result;
  }, [mutate]);

  const deleteConnection = useCallback(async (id: string) => {
    await apiDelete(`/api/git/connections/${id}`, 'Failed to delete');
    await mutate();
  }, [mutate]);

  const testConnection = useCallback(async (id: string) => {
    const res = await fetch(`/api/git/connections/${id}/test`, {
      method: 'POST',
    });
    const result = await res.json();
    refreshConnectionHealth();
    return result;
  }, []);

  const listRepos = useCallback(async (connectionId: string): Promise<GitRepo[]> => {
    const res = await fetch(`/api/git/connections/${connectionId}/repos`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Failed to list repos' }));
      throw new Error(err.error || 'Failed to list repos');
    }
    return res.json();
  }, []);

  const pushProject = useCallback(async (req: GitPushRequest) => {
    const res = await fetch('/api/git/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Push failed' }));
      throw new Error(err.error || 'Push failed');
    }
    await mutateStatus();
    return res.json();
  }, [mutateStatus]);

  const pullProject = useCallback(async (): Promise<{ message: string; snapshot_id?: string | null }> => {
    if (!projectId) throw new Error('No project selected');
    const res = await fetch(`/api/git/pull?project_id=${encodeURIComponent(projectId)}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Pull failed');
    await mutateStatus();
    return data;
  }, [projectId, mutateStatus]);

  const cloneRepo = useCallback(async (req: GitCloneRequest) => {
    const res = await fetch('/api/git/clone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Clone failed' }));
      throw new Error(err.error || 'Clone failed');
    }
    return res.json();
  }, []);

  const listBranches = useCallback(async (connectionId: string, repoFullName: string): Promise<GitBranchInfo[]> => {
    const res = await fetch(`/api/git/connections/${connectionId}/branches?repo_full_name=${encodeURIComponent(repoFullName)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Failed to list branches' }));
      throw new Error(err.error || 'Failed to list branches');
    }
    return res.json();
  }, []);

  return {
    connections: connections || [],
    gitStatus: gitStatus || null,
    isLoading: !error && !connections,
    error,
    connectForge,
    deleteConnection,
    testConnection,
    listRepos,
    listBranches,
    pushProject,
    pullProject,
    commitAndPush,
    cloneRepo,
    refreshConnections: mutate,
    /** Status as one entry per changed path, from `changes` or (older servers) `changed_files`. */
    changes: gitStatus ? (gitStatus.changes ?? gitStatus.changed_files.map(path => ({ path, kind: 'modified' as const }))) : [],
    refreshStatus: mutateStatus,
  };
}
