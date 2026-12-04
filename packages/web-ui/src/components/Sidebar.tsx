import { Folder, FileCode, ChevronRight, ChevronDown, Plus, Trash2, FilePlus, FolderPlus, Upload, RefreshCw } from 'lucide-react';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { FileNode } from '../types';
import { useAppStore } from '../store/useAppStore';
import { useGitForge, GitChangeKind } from '../hooks/useGitForge';
import { useDialogs } from './ui/dialogs';
import { GitChangesBar } from './GitChangesBar';

/** Uncommitted changes, keyed by path, plus every folder that contains one. */
interface TreeChanges {
  files: Map<string, GitChangeKind>;
  dirs: Set<string>;
}

// VS Code-style markers: a letter after the name and the name tinted to match.
const CHANGE_MARK: Record<GitChangeKind, { letter: string; color: string; label: string }> = {
  modified: { letter: 'M', color: 'text-amber-400', label: 'Modified — not committed yet' },
  untracked: { letter: 'U', color: 'text-green-400', label: 'New file — not committed yet' },
  added: { letter: 'A', color: 'text-green-400', label: 'New file (staged) — not committed yet' },
  renamed: { letter: 'R', color: 'text-green-400', label: 'Renamed — not committed yet' },
  deleted: { letter: 'D', color: 'text-red-400', label: 'Deleted — not committed yet' },
};

interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  node: FileNode;
}

interface FileTreeItemProps {
  node: FileNode;
  depth: number;
  onSelectFile: (path: string) => void;
  onDeleteFile?: (path: string) => void;
  onCreateFile?: (parentPath: string) => void;
  onCreateDirectory?: (parentPath: string) => void;
  onDeleteDirectory?: (path: string) => void;
  onMoveFile?: (sourcePath: string, targetDirPath: string) => void;
  changes: TreeChanges;
}

function FileTreeItem({ node, depth, onSelectFile, onDeleteFile, onCreateFile, onCreateDirectory, onDeleteDirectory, onMoveFile, changes }: FileTreeItemProps) {
  const nodePath = node.path.replace(/\\/g, '/');
  const change = node.type === 'file' ? changes.files.get(nodePath) : undefined;
  const mark = change ? CHANGE_MARK[change] : undefined;
  const dirChanged = node.type === 'directory' && changes.dirs.has(nodePath);
  const [isExpanded, setIsExpanded] = useState(true);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({ visible: false, x: 0, y: 0, node: node });
  const [isDragOver, setIsDragOver] = useState(false);
  const isDirectory = node.type === 'directory';

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, node });
  }, [node]);

  const closeContextMenu = useCallback(() => {
    setContextMenu(prev => ({ ...prev, visible: false }));
  }, []);

  // Close context menu on any click outside
  useEffect(() => {
    if (!contextMenu.visible) return;
    const handler = () => closeContextMenu();
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [contextMenu.visible, closeContextMenu]);

  // --- Drag and Drop handlers ---
  const handleDragStart = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', node.path);
    e.dataTransfer.effectAllowed = 'move';
  }, [node.path]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (!isDirectory) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setIsDragOver(true);
  }, [isDirectory]);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!isDirectory) return;

    const sourcePath = e.dataTransfer.getData('text/plain');
    if (!sourcePath || sourcePath === node.path) return; // Can't drop on self

    // Prevent dropping a directory into one of its own descendants
    if (node.path.startsWith(sourcePath + '/')) return;

    onMoveFile?.(sourcePath, node.path);
  }, [isDirectory, node.path, onMoveFile]);

  return (
    <div>
      <button
        draggable
        onClick={() => isDirectory ? setIsExpanded(!isExpanded) : onSelectFile(node.path)}
        onContextMenu={handleContextMenu}
        onDragStart={handleDragStart}
        onDragOver={isDirectory ? handleDragOver : undefined}
        onDragLeave={isDirectory ? handleDragLeave : undefined}
        onDrop={isDirectory ? handleDrop : undefined}
        className={`w-full flex items-center gap-1.5 px-2 py-1 hover:bg-monastery-dark-tertiary rounded-md transition-colors text-sm ${
          isDragOver ? 'bg-monastery-pine/20 ring-1 ring-monastery-pine' : ''
        }`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        {isDirectory && (
          <span className="text-monastery-text-muted">
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        )}
        
        {isDirectory ? (
          <Folder size={14} className="text-monastery-pine" />
        ) : (
          <FileCode size={14} className="text-monastery-text-secondary" />
        )}
        
        <span className={`truncate ${mark ? mark.color : dirChanged ? 'text-amber-300' : ''}`} title={mark?.label}>
          {node.name}
        </span>

        {mark && (
          <span className={`ml-auto pl-1 text-[10px] font-semibold ${mark.color}`} title={mark.label}>
            {mark.letter}
          </span>
        )}
        {dirChanged && (
          <span className="ml-auto w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="Contains changes that aren't committed yet" />
        )}
      </button>
      
      {/* Context Menu */}
      {contextMenu.visible && contextMenu.node.path === node.path && (
        <div
          className="fixed z-50 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl py-1 min-w-[160px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {isDirectory ? (
            <>
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-colors"
                onClick={() => { onCreateDirectory?.(node.path); closeContextMenu(); }}
              >
                <FolderPlus size={14} className="text-monastery-pine" />
                New Directory
              </button>
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-colors"
                onClick={() => { onCreateFile?.(node.path); closeContextMenu(); }}
              >
                <FilePlus size={14} className="text-monastery-lantern" />
                New File
              </button>
              <div className="border-t border-monastery-dark-border my-0.5" />
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 transition-colors"
                onClick={() => { onDeleteDirectory?.(node.path); closeContextMenu(); }}
              >
                <Trash2 size={14} />
                Delete Directory
              </button>
            </>
          ) : (
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 transition-colors"
              onClick={() => { onDeleteFile?.(node.path); closeContextMenu(); }}
            >
              <Trash2 size={14} />
              Delete File
            </button>
          )}
        </div>
      )}
      
      {isDirectory && isExpanded && node.children && (
        <div>
          {node.children.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              onSelectFile={onSelectFile}
              onDeleteFile={onDeleteFile}
              onCreateFile={onCreateFile}
              onCreateDirectory={onCreateDirectory}
              onDeleteDirectory={onDeleteDirectory}
              onMoveFile={onMoveFile}
              changes={changes}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface SidebarProps {
  files?: FileNode[];
  onSelectFile: (path: string) => void;
  // File operations (user-initiated, no LLM)
  onDeleteFile?: (path: string) => void;
  onCreateFile?: (parentPath: string) => void;
  onCreateDirectory?: (parentPath: string) => void;
  onDeleteDirectory?: (path: string) => void;
  onUploadFile?: (parentPath: string, file: File) => void;
  onMoveFile?: (sourcePath: string, targetDirPath: string) => void;
  /** Re-read the project files from disk (surfaces changes made outside Monastery, e.g. by another tool).. */
  onRefreshFiles?: () => void;
  /** After a commit from the Commit bar — the same callback the History & Ship drawer uses. */
  onCommitComplete?: (message: string, snapshotId?: string, wasRestore?: boolean) => void;
}

export function Sidebar({
  files = [],
  onSelectFile,
  onDeleteFile,
  onCreateFile,
  onCreateDirectory,
  onDeleteDirectory,
  onUploadFile,
  onMoveFile,
  onRefreshFiles,
  onCommitComplete,
}: SidebarProps) {
  const projectId = useAppStore(s => s.currentProject?.id);
  const { gitStatus, changes, commitAndPush, refreshStatus } = useGitForge(projectId);
  const { notice } = useDialogs();

  const treeChanges = useMemo<TreeChanges>(() => {
    const tree: TreeChanges = { files: new Map(), dirs: new Set() };
    for (const c of changes) {
      tree.files.set(c.path, c.kind);
      const parts = c.path.split('/');
      for (let i = 1; i < parts.length; i++) tree.dirs.add(parts.slice(0, i).join('/'));
    }
    return tree;
  }, [changes]);

  // The tree was re-read (create, delete, move, upload, refresh): re-read git status with it.
  useEffect(() => { if (projectId) refreshStatus(); }, [files, projectId, refreshStatus]);

  const handleCommit = useCallback(async (message?: string) => {
    try {
      const r = await commitAndPush(message);
      onCommitComplete?.(r.message, r.snapshot_id, r.wasRestore);
    } catch (e: any) {
      notice({ title: 'Commit & Push failed', message: String(e?.message || 'Unknown error') });
    }
  }, [commitAndPush, onCommitComplete, notice]);

  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);

  // Close the create dropdown when clicking outside
  useEffect(() => {
    if (!showCreateMenu) return;
    const handler = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setShowCreateMenu(false);
      }
    };
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [showCreateMenu]);

  return (
    // A rounded card on the page gradient (App wraps it) — surface tone, no borders.
    <aside className="w-64 bg-monastery-dark-surface flex flex-col shrink-0 h-full">
      {/* The sidebar is the file tree — sessions live in the chat header, agent roles in the
          composer, and connections in Settings. */}
      <div className="flex-1 overflow-y-auto py-2">
        {(
          <div>
            {/* Files Toolbar */}
            {/* No rule under the toolbar — the label + spacing is the header; one soft line
                per major boundary, none inside a pane. */}
            <div className="flex items-center gap-1 px-3 py-1.5 mb-1">
              <span className="text-xs text-monastery-text-muted flex-1">Files</span>

              {/* Refresh from disk — surfaces files written outside Monastery (e.g. by another tool) */}
              {onRefreshFiles && (
                <button
                  onClick={onRefreshFiles}
                  className="p-1 hover:bg-monastery-dark-tertiary rounded transition-colors text-monastery-text-secondary hover:text-monastery-text-primary"
                  title="Refresh files from disk (picks up changes made outside Monastery)"
                >
                  <RefreshCw size={14} />
                </button>
              )}

              {/* Upload button */}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-1 hover:bg-monastery-dark-tertiary rounded transition-colors text-monastery-text-secondary hover:text-monastery-text-primary"
                title="Upload file to project"
              >
                <Upload size={14} />
              </button>

              {/* Create dropdown */}
              <div className="relative" ref={createMenuRef}>
                <button
                  onClick={(e) => { e.stopPropagation(); setShowCreateMenu(!showCreateMenu); }}
                  className="p-1 hover:bg-monastery-dark-tertiary rounded transition-colors text-monastery-text-secondary hover:text-monastery-text-primary"
                  title="Create file or directory"
                >
                  <Plus size={14} />
                </button>
                {showCreateMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl py-1 min-w-[140px] z-50">
                    <button
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-colors"
                      onClick={() => { onCreateFile?.(''); setShowCreateMenu(false); }}
                    >
                      <FilePlus size={14} className="text-monastery-lantern" />
                      New File
                    </button>
                    <button
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-colors"
                      onClick={() => { onCreateDirectory?.(''); setShowCreateMenu(false); }}
                    >
                      <FolderPlus size={14} className="text-monastery-pine" />
                      New Directory
                    </button>
                  </div>
                )}
              </div>

              {/* Hidden file input for uploads */}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && onUploadFile) {
                    onUploadFile('', file);
                  }
                  // Reset so the same file can be re-uploaded
                  e.target.value = '';
                }}
              />
            </div>
            {/* Shows up only when there's something to commit or push. */}
            <GitChangesBar status={gitStatus} changes={changes} commitAndPush={handleCommit} />
            {files.length > 0 ? (
              files.map((node) => (
                <FileTreeItem
                  key={node.path}
                  node={node}
                  depth={0}
                  onSelectFile={onSelectFile}
                  onDeleteFile={onDeleteFile}
                  onCreateFile={onCreateFile}
                  onCreateDirectory={onCreateDirectory}
                  onDeleteDirectory={onDeleteDirectory}
                  onMoveFile={onMoveFile}
                  changes={treeChanges}
                />
              ))
            ) : (
              <div className="px-4 py-8 text-center text-monastery-text-muted text-sm">
                No files yet. Start a new project or open an existing one.
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
