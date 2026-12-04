import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { useState, useEffect, useCallback } from 'react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { ChatPane, type ComposerToggle } from './components/ChatPane';
import { SKILLS } from './lib/skills';
import { EditorPane } from './components/EditorPane';
import { useEditorTabs, isImagePath } from './hooks/useEditorTabs';
import { PreviewPane, previewErrorsPrompt } from './components/PreviewPane';
import { SelfHostWizard } from './components/SelfHostWizard';
import { useAppStore } from './store/useAppStore';
import { useSessions } from './hooks/useSessions';
import { useEndpoints } from './hooks/useEndpoints';
import { useConnectionHealth } from './hooks/useConnectionHealth';
import { useHostingServices } from './hooks/useHostingServices';
import { useChatOrchestrator } from './hooks/useChatOrchestrator';
import { useDialogs } from './components/ui/dialogs';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { Message, FileNode } from './types';
import { THEMES, isDarkTheme } from './lib/themes';

// Flatten the file tree into plain file paths for the command palette's quick-open.
const flattenFiles = (nodes: FileNode[]): string[] =>
  nodes.flatMap(n => n.type === 'directory' ? flattenFiles(n.children || []) : [n.path]);

export default function App() {
  const {
    sidebarCollapsed, previewCollapsed, editorCollapsed, paneLayout, updatePaneLayout,
    theme, setTheme, toggleThemeMode, toggleSidebar, togglePreview, toggleEditor, currentProject, setCurrentProject,
  } = useAppStore();
  const { confirm, promptText } = useDialogs();

  // Multi-tab editor state (open files, active buffer)
  const {
    openTabs,
    setOpenTabs,
    activeTabIndex,
    setActiveTabIndex,
    activeTab,
    currentFile,
    editorContent,
    resetTabs,
    openFileInTab,
    closeTab,
    updateTabContent,
    markTabSaved,
    updateTabContentByPath,
  } = useEditorTabs(currentProject?.id);

  const [projectFiles, setProjectFiles] = useState<any[]>([]);
  const [availableProjects, setAvailableProjects] = useState<any[]>([]);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [availableModels, setAvailableModels] = useState<Array<{ id: string; name?: string }>>([]);
  const activeEndpoint = useAppStore(s => s.activeEndpoint);
  const leanContext = useAppStore(s => s.leanContext);
  const setLeanContext = useAppStore(s => s.setLeanContext);

  // Endpoints for LLM selector in TopBar
  const { endpoints, isLoading: endpointsLoading } = useEndpoints();
  const llmHealth = useConnectionHealth();

  // Keep a usable LLM selected without anyone pressing Validate: the saved choice if it still
  // exists, else the first endpoint known to be up, else the first one. (It used to be set
  // only by Validate or the top-bar picker, and was lost on every reload.)
  useEffect(() => {
    if (endpointsLoading || !llmHealth.loaded) return;
    const { activeEndpoint: current, setActiveEndpoint } = useAppStore.getState();
    if (current && endpoints.some(e => e.id === current.id)) return;
    const pick = endpoints.find(e => llmHealth.get('llm', e.id)?.ok) ?? endpoints[0];
    setActiveEndpoint(pick ? { id: pick.id, name: pick.name } : null);
  }, [endpoints, endpointsLoading, llmHealth]);
  // Pocketbase: a configured connection enables the "Pocketbase backend" toggle + its URL is
  // injected into the LLM context and into deploys.
  const { connections: hostingConns } = useHostingServices();
  const pocketbaseConn = hostingConns.find((c: any) => c.service_type === 'pocketbase');

  // Fetch the ACTIVE endpoint's models whenever endpoints or the selection change. Always
  // replace the list (an empty result must clear stale models from a previous endpoint) —
  // sending a model the endpoint doesn't serve is how hardcoded-fallback 400s happened.
  useEffect(() => {
    if (endpoints.length === 0) { setAvailableModels([]); return; }
    const params = activeEndpoint?.id ? `?endpoint_id=${encodeURIComponent(activeEndpoint.id)}` : '';
    fetch(`/api/models${params}`)
      .then(r => r.ok ? r.json() : [])
      .then((m: Array<{ id: string; name?: string }>) => setAvailableModels(m))
      .catch(() => setAvailableModels([]));
  }, [endpoints, activeEndpoint?.id]);

  // Session management
  const {
    sessions,
    currentSession,
    fetchSessions,
    createSession,
    getSession,
    deleteSession,
    addMessage,
  } = useSessions(currentProject?.id ?? null);

  // Everything about talking to the model — streaming, auto-continue, @read/@search rounds,
  // applying code blocks to disk, edit recovery, Build/Discuss — lives in the orchestrator hook.
  const {
    messages,
    setMessages,
    isGenerating,
    chatMode,
    setChatMode,
    activeSkillIds,
    toggleSkill,
    handleSendMessage,
    handleContinueGeneration,
    handleStopGeneration,
    handleFixBuildError,
    buildPlan,
    runShellCommand,
  } = useChatOrchestrator({
    currentProject,
    currentSession,
    createSession,
    addMessage,
    availableModels,
    pocketbaseBaseUrl: pocketbaseConn?.base_url,
    setProjectFiles,
    currentFile,
    activeTab,
    isImagePath,
    updateTabContentByPath,
  });

  // Composer "Context" options: the built-in Lean context switch, then every available toggle
  // skill from the registry — a new skill in lib/skills.ts shows up here with zero UI changes.
  const contextToggles: ComposerToggle[] = [
    {
      id: 'lean-context',
      label: 'Lean context',
      description: "Don't send harness notes (wrote / edit failed / errors) to the model — saves context on small local models.",
      active: leanContext,
      onToggle: setLeanContext,
    },
    ...SKILLS
      .filter(s => s.trigger === 'toggle' && (!s.available || s.available({ pocketbaseUrl: pocketbaseConn?.base_url })))
      .map(s => ({
        id: s.id,
        label: s.label,
        description: s.description,
        active: activeSkillIds.includes(s.id),
        onToggle: (on: boolean) => toggleSkill(s.id, on),
      })),
  ];

  // Sync persisted theme with the HTML data-theme attribute on load
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Keyboard shortcut: Ctrl+Shift+D opens Self-Host Wizard
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'D') {
        e.preventDefault();
        setIsWizardOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // On startup, fetch existing projects and auto-select if none active
  const refreshProjects = useCallback(() => {
    fetch('/api/projects')
      .then(r => r.json())
      .then((projects: any[]) => {
        setAvailableProjects(projects);
        if (projects.length > 0 && !useAppStore.getState().currentProject) {
          const recent = projects[0];
          setCurrentProject({
            id: recent.id,
            name: recent.name,
            path: '',
            lastOpened: Date.now(),
            files: [],
          });
        }
      })
      .catch(() => {});
  }, [setCurrentProject]);

  useEffect(() => {
    refreshProjects();
  }, []); // Run once on mount

  // Fetch project files when currentProject changes
  useEffect(() => {
    // Clear tabs when switching projects
    resetTabs();

    if (!currentProject?.id) {
      setProjectFiles([]);
      return;
    }
    fetch(`/api/projects/${currentProject.id}/files`)
      .then(r => r.json())
      .then(files => setProjectFiles(files))
      .catch(() => setProjectFiles([]));
  }, [currentProject?.id]);

  // Fetch sessions when project changes
  useEffect(() => {
    if (currentProject?.id) {
      fetchSessions();
    }
  }, [currentProject?.id, fetchSessions]);

  // Create a new session
  const handleCreateSession = useCallback(async () => {
    const session = await createSession();
    if (session) {
      setMessages([]);
    }
  }, [createSession, setMessages]);

  // Select an existing session and load its messages
  const handleSelectSession = useCallback(async (sessionId: string) => {
    const session = await getSession(sessionId);
    if (session) {
      const msgs: Message[] = session.messages.map(m => ({
        id: m.id,
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
        timestamp: new Date(m.created_at).getTime(),
        model: m.model ?? undefined,
      }));
      setMessages(msgs);
    }
  }, [getSession, setMessages]);

  // Delete a session
  const handleDeleteSession = useCallback(async (sessionId: string) => {
    await deleteSession(sessionId);
    if (currentSession?.id === sessionId) {
      setMessages([]);
    }
  }, [deleteSession, currentSession, setMessages]);

  // Refresh the file tree after file operations
  const refreshFileTree = useCallback(() => {
    if (!currentProject?.id) return;
    fetch(`/api/projects/${currentProject.id}/files`)
      .then(r => r.json())
      .then(files => setProjectFiles(files))
      .catch(() => {});
  }, [currentProject?.id]);

  // Reload files + tabs after events that rewrite the working tree (snapshot restore, git pull,
  // in-chat revert). The chat needs nothing here — every turn reads the project from disk.
  const reloadProjectState = useCallback(() => {
    resetTabs();
    if (!currentProject?.id) return;
    fetch(`/api/projects/${currentProject.id}/files`)
      .then(r => r.json()).then(f => setProjectFiles(f)).catch(() => {});
    window.dispatchEvent(new CustomEvent('monastery:files-written'));
  }, [currentProject?.id, resetTabs]);

  // When the window regains focus, do a lightweight re-read of the file tree so files written
  // outside Monastery (e.g. by an external tool on a shared folder) show up without a manual refresh.
  useEffect(() => {
    const pid = currentProject?.id;
    if (!pid) return;
    const onFocus = () => {
      fetch(`/api/projects/${pid}/files`)
        .then(r => r.json())
        .then(files => setProjectFiles(files))
        .catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [currentProject?.id]);

  // Shared delete-with-confirmation helper
  const deleteWithConfirm = useCallback(async (
    title: string,
    endpoint: string,
    confirmMsg: string,
    onSuccess?: () => void,
  ) => {
    if (!currentProject?.id) return;
    if (!await confirm({ title, message: confirmMsg, danger: true, confirmLabel: 'Delete' })) return;
    try {
      const res = await fetch(endpoint, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error('Delete failed:', data.error || res.statusText);
        return;
      }
      onSuccess?.();
      refreshFileTree();
    } catch (e) {
      console.error('Delete error:', e);
    }
  }, [currentProject?.id, refreshFileTree]);

  // Delete a file (user-initiated, no LLM)
  const handleDeleteFile = useCallback(async (path: string) => {
    const name = path.split('/').pop() || path;
    await deleteWithConfirm(
      'Delete file?',
      `/api/projects/${currentProject!.id}/files?path=${encodeURIComponent(path)}`,
      `Delete "${name}"? This cannot be undone.`,
      () => setOpenTabs(prev => prev.filter(t => t.path !== path)),
    );
  }, [deleteWithConfirm, setOpenTabs]);

  // Create a new directory (user-initiated, no LLM)
  const handleCreateDirectory = useCallback(async (parentPath: string) => {
    if (!currentProject?.id) return;
    const name = await promptText({ title: 'New directory', label: 'Directory name', placeholder: 'components' });
    if (!name || !name.trim()) return;
    const dirPath = parentPath ? `${parentPath}/${name.trim()}` : name.trim();
    try {
      const res = await fetch(`/api/projects/${currentProject.id}/files/dir?path=${encodeURIComponent(dirPath)}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error('Create directory failed:', data.error || res.statusText);
        return;
      }
      refreshFileTree();
    } catch (e) {
      console.error('Create directory error:', e);
    }
  }, [currentProject?.id, refreshFileTree]);

  // Delete a directory (user-initiated, no LLM)
  const handleDeleteDirectory = useCallback(async (path: string) => {
    const name = path.split('/').pop() || path;
    await deleteWithConfirm(
      'Delete directory?',
      `/api/projects/${currentProject!.id}/files/dir?path=${encodeURIComponent(path)}`,
      `Delete directory "${name}" and ALL its contents? This cannot be undone.`,
      () => setOpenTabs(prev => prev.filter(t => !t.path.startsWith(path + '/'))),
    );
  }, [deleteWithConfirm, setOpenTabs]);

  // Create a new file (user-initiated, no LLM)
  const handleCreateFile = useCallback(async (parentPath: string) => {
    if (!currentProject?.id) return;
    const name = await promptText({ title: 'New file', label: 'File name', placeholder: 'index.ts' });
    if (!name || !name.trim()) return;
    const filePath = parentPath ? `${parentPath}/${name.trim()}` : name.trim();
    try {
      const res = await fetch(`/api/projects/${currentProject.id}/files/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, content: '' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error('Create file failed:', data.error || res.statusText);
        return;
      }
      refreshFileTree();
    } catch (e) {
      console.error('Create file error:', e);
    }
  }, [currentProject?.id, refreshFileTree]);

  // Upload a file to the project (user-initiated, no LLM)
  const handleUploadFile = useCallback(async (parentPath: string, file: File) => {
    if (!currentProject?.id) return;
    const filePath = parentPath ? `${parentPath}/${file.name}` : file.name;

    // Determine if this is a text-based file (should NOT be base64-encoded)
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const textExtensions = ['svg', 'html', 'htm', 'css', 'js', 'ts', 'tsx', 'jsx', 'json', 'xml', 'md', 'txt', 'yaml', 'yml', 'toml', 'env', 'gitignore', 'dockerfile', 'editorconfig', 'sh', 'bash', 'zsh', 'py', 'rb', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'hpp', 'vue', 'svelte', 'astro', 'graphql', 'sql', 'prisma', 'proto'];
    const isText = textExtensions.includes(ext) || file.type.startsWith('text/') || file.type === 'image/svg+xml';

    const reader = new FileReader();
    reader.onload = async (event) => {
      let content = event.target?.result as string;
      if (!content) return;
      // Binary uploads (images etc.): FileReader gives a data URL — strip the
      // "data:<mime>;base64," prefix and tell the backend to decode, so real bytes
      // land on disk instead of the data-URL text (which broke previews).
      const encoding = isText ? undefined : 'base64';
      if (!isText) {
        const comma = content.indexOf(',');
        content = comma >= 0 ? content.slice(comma + 1) : content;
      } else {
        // Normalize Windows line endings on text uploads. CRLF otherwise flows into the
        // LLM context, gets echoed back by the model, and a raw \r in an SSE data field
        // panics axum's encoder (the server runs Linux; LF is right on disk anyway).
        content = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      }
      try {
        const res = await fetch(`/api/projects/${currentProject.id}/files/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: filePath, content, ...(encoding ? { encoding } : {}) }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          console.error('Upload failed:', data.error || res.statusText);
          return;
        }
        refreshFileTree();
      } catch (e) {
        console.error('Upload write error:', e);
      }
    };

    if (isText) {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  }, [currentProject?.id, refreshFileTree]);

  // Move a file/directory to a new parent directory (drag-and-drop)
  const handleMoveFile = useCallback(async (sourcePath: string, targetDirPath: string) => {
    if (!currentProject?.id) return;
    const sourceName = sourcePath.split('/').pop() || sourcePath;
    const destPath = `${targetDirPath}/${sourceName}`;

    try {
      const res = await fetch(`/api/projects/${currentProject.id}/files/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: sourcePath, destination: destPath }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error('Move failed:', data.error || res.statusText);
        return;
      }
      // Update open tabs if the moved file had one
      setOpenTabs(prev => prev.map(t =>
        t.path === sourcePath ? { ...t, path: destPath } : t
      ));
      refreshFileTree();
    } catch (e) {
      console.error('Move error:', e);
    }
  }, [currentProject?.id, refreshFileTree, setOpenTabs]);

  // Save the active editor buffer to disk and sync the LLM context map.
  const handleSaveFile = useCallback(async () => {
    if (!currentProject?.id || !currentFile) return;
    try {
      await fetch(`/api/projects/${currentProject.id}/files/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentFile, content: editorContent }),
      });
      markTabSaved();
      // The live preview listens for this and reloads.
      window.dispatchEvent(new CustomEvent('monastery:files-written'));
    } catch (e) {
      console.error('Save failed:', e);
    }
  }, [currentProject?.id, currentFile, editorContent, markTabSaved]);

  // A commit from the file tree's Commit bar or the History & Ship drawer leaves a marker in chat.
  const handleCommitComplete = useCallback((msg: string, snapshotId?: string, wasRestore?: boolean) => {
    const markerMsg: Message = {
      id: `commit-${Date.now()}`,
      role: 'system',
      content: wasRestore ? `⏪ ${msg} — restored from snapshot` : `✅ ${msg}`,
      timestamp: Date.now(),
      model: snapshotId || undefined,
    };
    setMessages(prev => [...prev, markerMsg]);
  }, [setMessages]);

  // Command palette (Ctrl+K): every action reachable by keyboard; new features land here
  // first instead of growing another button somewhere.
  const paletteCommands: CommandItem[] = [
    { id: 'new-session', section: 'Chat', label: 'New session', run: handleCreateSession },
    ...sessions.slice(0, 8).map(s => ({
      id: `session-${s.id}`,
      section: 'Chat',
      label: `Switch to session: ${s.title}`,
      keywords: 'open chat history',
      run: () => handleSelectSession(s.id),
    })),
    { id: 'toggle-chat-mode', section: 'Chat', label: chatMode === 'build' ? 'Switch to Discuss mode' : 'Switch to Build mode', keywords: 'plan question build discuss', run: () => setChatMode(chatMode === 'build' ? 'discuss' : 'build') },
    { id: 'toggle-lean-context', section: 'Chat', label: leanContext ? 'Send harness notes to the model' : 'Lean context: stop sending harness notes to the model', keywords: 'context tokens small local model notes errors', run: () => setLeanContext(!leanContext) },
    { id: 'source-ship', section: 'Ship', label: 'Open History & Ship', keywords: 'deploy git commit push pull snapshot revert undo', run: () => window.dispatchEvent(new CustomEvent('monastery:open-source-ship')) },
    { id: 'deploy', section: 'Ship', label: 'Deploy (Self-Host Wizard)', hint: 'Ctrl+Shift+D', keywords: 'dokploy coolify docker', run: () => setIsWizardOpen(true) },
    { id: 'toggle-sidebar', section: 'Layout', label: `${sidebarCollapsed ? 'Show' : 'Hide'} file tree`, run: toggleSidebar },
    { id: 'toggle-editor', section: 'Layout', label: `${editorCollapsed ? 'Show' : 'Hide'} code editor`, run: toggleEditor },
    { id: 'toggle-preview', section: 'Layout', label: `${previewCollapsed ? 'Show' : 'Hide'} preview pane`, run: togglePreview },
    { id: 'toggle-theme', section: 'Layout', label: `Switch to ${isDarkTheme(theme) ? 'light' : 'dark'} theme`, run: toggleThemeMode },
    ...THEMES.filter(t => t.id !== theme).map(t => ({
      id: `theme-${t.id}`, section: 'Layout', label: `Theme: ${t.label}`, keywords: `colour color appearance ${t.mode}`, run: () => setTheme(t.id),
    })),
    { id: 'settings-appearance', section: 'Settings', label: 'Settings: Appearance', keywords: 'theme colour color dark light', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'appearance' } })) },
    { id: 'settings-chat', section: 'Settings', label: 'Settings: Chat display', keywords: 'tokens speed tok/s thinking reasoning lean context', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'chat' } })) },
    { id: 'settings-stats', section: 'Settings', label: 'Settings: Stats', keywords: 'statistics usage speed tok/s models messages', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'stats' } })) },
    { id: 'settings-llm', section: 'Settings', label: 'Settings: Models', keywords: 'llm endpoint ollama', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'llm' } })) },
    { id: 'settings-git', section: 'Settings', label: 'Settings: Git Forges', keywords: 'github gitlab forgejo gitea', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'git' } })) },
    { id: 'settings-hosting', section: 'Settings', label: 'Settings: Hosting', keywords: 'dokploy coolify pocketbase', run: () => window.dispatchEvent(new CustomEvent('monastery:open-settings', { detail: { tab: 'hosting' } })) },
  ];

  return (
    // Transparent root: the body gradient is the page background, and panes float on it
    // as rounded cards — the gutter between them is the divider (no ruled lines).
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      <CommandPalette
        commands={paletteCommands}
        files={flattenFiles(projectFiles)}
        onOpenFile={openFileInTab}
      />
      <TopBar availableProjects={availableProjects} endpoints={endpoints} availableModels={availableModels} onRefreshProjects={refreshProjects}
        onOpenWizard={() => setIsWizardOpen(true)}
        onCommitComplete={handleCommitComplete}
        onRestoreComplete={() => {
          // Full refresh after snapshot restore
          reloadProjectState();
        }}
        onPullComplete={(msg) => {
          // Reload files + LLM context so the pulled-in remote changes are adopted everywhere,
          // and drop a marker in chat. Open tabs are reset so no stale buffer overwrites merged work.
          reloadProjectState();
          setMessages(prev => [...prev, {
            id: `pull-${Date.now()}`,
            role: 'system' as const,
            content: `⬇️ ${msg}`,
            timestamp: Date.now(),
          }]);
        }}      />

      <SelfHostWizard isOpen={isWizardOpen} onClose={() => setIsWizardOpen(false)} onFixBuildError={handleFixBuildError} />

      <div className="flex-1 flex overflow-hidden gap-2 px-2 pb-2">
        {/* Left Sidebar — slides in/out with CSS transition */}
        <div
          className={`transition-all duration-300 ease-in-out overflow-hidden rounded-xl ${
            sidebarCollapsed ? 'w-0' : 'w-64'
          }`}
        >
          <div className="w-64 h-full flex-shrink-0">
            <Sidebar
              files={projectFiles}
              onSelectFile={openFileInTab}
              onDeleteFile={handleDeleteFile}
              onCreateFile={handleCreateFile}
              onCreateDirectory={handleCreateDirectory}
              onDeleteDirectory={handleDeleteDirectory}
              onUploadFile={handleUploadFile}
              onMoveFile={handleMoveFile}
              onRefreshFiles={refreshFileTree}
              onCommitComplete={handleCommitComplete}
            />
          </div>
        </div>

        {/* Main Content Area — Chat + Editor (+ Preview when open) */}
        <PanelGroup direction="horizontal" className="flex-1">
          {/* Chat Pane — always visible */}
          <Panel
            defaultSize={editorCollapsed && previewCollapsed ? 100 : paneLayout.chat}
            minSize={20}
            onResize={(size) => updatePaneLayout({ ...paneLayout, chat: size })}
          >
           <div className="h-full flex flex-col rounded-xl overflow-hidden">
            <div className="flex-1 min-h-0">
            <ChatPane
              messages={messages}
              onSendMessage={handleSendMessage}
              sessions={sessions}
              currentSessionId={currentSession?.id ?? null}
              onCreateSession={handleCreateSession}
              onSelectSession={handleSelectSession}
              onDeleteSession={handleDeleteSession}
              onStopGeneration={handleStopGeneration}
              onContinue={handleContinueGeneration}
              onReverted={() => {
                // Reload everything after an in-chat "Abandon these changes" restore so the
                // editor tabs and the LLM context map match the restored disk state.
                reloadProjectState();
              }}
              contextToggles={contextToggles}
              isGenerating={isGenerating}
              chatMode={chatMode}
              onChangeChatMode={setChatMode}
              onBuildPlan={buildPlan}
              onRunCommand={runShellCommand}
            />
            </div>
           </div>
          </Panel>

          {/* Code Editor — has its own toggle, independent of the file-tree sidebar */}
          {!editorCollapsed && (
            <>
              <PanelResizeHandle className="w-2 bg-transparent hover:bg-monastery-lantern/50 rounded transition-colors cursor-col-resize" />
              <Panel
                defaultSize={previewCollapsed ? 100 - paneLayout.chat : paneLayout.editor}
                minSize={20}
                onResize={(size) => updatePaneLayout({ ...paneLayout, editor: size })}
              >
                <EditorPane
                  projectId={currentProject?.id}
                  tabs={openTabs}
                  activeTabIndex={activeTabIndex}
                  currentFile={currentFile}
                  editorContent={editorContent}
                  onSelectTab={setActiveTabIndex}
                  onCloseTab={closeTab}
                  onChange={updateTabContent}
                  onSave={handleSaveFile}
                />
              </Panel>
            </>
          )}

          {/* Preview Pane — slides in/out */}
          {!previewCollapsed && (
            <>
              <PanelResizeHandle className="w-2 bg-transparent hover:bg-monastery-lantern/50 rounded transition-colors cursor-col-resize" />
              <Panel
                defaultSize={editorCollapsed ? 100 - paneLayout.chat : paneLayout.preview}
                minSize={15}
                onResize={(size) => updatePaneLayout({ ...paneLayout, preview: size })}
              >
                <div className="h-full animate-slideInRight rounded-xl overflow-hidden bg-monastery-dark-surface">
                  <PreviewPane
                    projectId={currentProject?.id}
                    onFixErrors={(errors) => handleSendMessage(previewErrorsPrompt(errors), undefined, { mode: 'build' })}
                  />
                </div>
              </Panel>
            </>
          )}
        </PanelGroup>
      </div>
    </div>
  );
}
