import { useState } from 'react';
import { Upload, FolderGit2 } from 'lucide-react';
import type { GitFileChange } from '../hooks/useGitForge';

interface GitChangesBarProps {
  status: { branch: string; ahead: number; has_remote: boolean } | null;
  changes: GitFileChange[];
  commitAndPush: (message?: string) => Promise<void>;
}

const baseName = (p: string) => p.split('/').pop() || p;

/** "Update index.html, styles.css and 3 more" — the message used when the field is left empty. */
function defaultCommitMessage(changes: GitFileChange[]): string {
  const names = changes.map(c => baseName(c.path));
  const shown = names.slice(0, 2).join(', ');
  return names.length > 2 ? `Update ${shown} and ${names.length - 2} more` : `Update ${shown}`;
}

/**
 * Sits above the file tree whenever there's something to ship: uncommitted changes get a
 * message field and Commit & Push; commits that never made it to the remote get Push. Without a
 * remote it points to Git Forges, which creates the repo and pushes in one step.
 */
export function GitChangesBar({ status, changes, commitAndPush }: GitChangesBarProps) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!status) return null;
  const unpushed = status.has_remote ? status.ahead : 0;
  if (changes.length === 0 && unpushed === 0) return null;

  const deleted = changes.filter(c => c.kind === 'deleted');
  const summary = changes.length > 0
    ? `${changes.length} uncommitted change${changes.length === 1 ? '' : 's'}`
    : `${unpushed} commit${unpushed === 1 ? '' : 's'} not pushed`;
  const placeholder = changes.length > 0 ? defaultCommitMessage(changes) : '';

  const run = async () => {
    setBusy(true);
    try {
      await commitAndPush(message.trim() || placeholder);
      setMessage('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-2 mb-2 p-2 rounded-lg border border-amber-400/30 bg-amber-400/5">
      <div
        className="flex items-center gap-1.5 text-xs text-amber-300 mb-1.5"
        title={deleted.length > 0 ? `Deleted: ${deleted.map(c => c.path).join(', ')}` : undefined}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
        <span className="flex-1 truncate">
          {summary}
          {deleted.length > 0 && <span className="text-red-400"> · {deleted.length} deleted</span>}
        </span>
        <span className="text-monastery-text-muted truncate max-w-[6rem]" title={`Branch ${status.branch}`}>{status.branch}</span>
      </div>

      {!status.has_remote ? (
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'git' } }))}
          className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md border border-monastery-dark-border text-monastery-text-secondary hover:border-monastery-pine hover:text-monastery-text-primary transition-colors"
          title="No remote yet. In Git Forges, the push action on your connection creates the repo and pushes this project."
        >
          <FolderGit2 size={12} className="text-monastery-lantern" /> Create repo &amp; push
        </button>
      ) : (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => { e.preventDefault(); if (!busy) run(); }}
        >
          {changes.length > 0 && (
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={placeholder}
              disabled={busy}
              className="w-full bg-monastery-dark-bg border border-monastery-dark-border rounded-md px-2 py-1 text-xs placeholder:text-monastery-text-muted focus:outline-none focus:border-monastery-pine"
              aria-label="Commit message"
            />
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md bg-monastery-pine hover:bg-monastery-forest text-white font-medium transition-colors disabled:opacity-60"
            title={changes.length > 0
              ? `Commit all changes and push to origin/${status.branch} (a snapshot is taken first)`
              : `Push ${unpushed} local commit(s) to origin/${status.branch}`}
          >
            {busy
              ? <span className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
              : <Upload size={12} />}
            {busy ? 'Pushing…' : changes.length > 0 ? 'Commit & Push' : `Push ${unpushed}`}
          </button>
        </form>
      )}
    </div>
  );
}
