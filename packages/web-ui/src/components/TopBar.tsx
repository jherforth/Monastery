import { useState, useEffect } from 'react';
import { FolderGit2, Brain, Settings, ChevronLeft, ChevronRight, ArrowDown, Monitor, MonitorOff, Sun, Moon, ChevronDown, Cpu, Plus, Trash2, Code, Rocket, History } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { isDarkTheme } from '../lib/themes';
import { SettingsView, type SettingsTab } from './SettingsView';
import { SourceShipDrawer } from './SourceShipDrawer';
import { useDialogs } from './ui/dialogs';
import { useGitForge } from '../hooks/useGitForge';
import type { EndpointConfig } from '../hooks/useEndpoints';
import { useConnectionHealth, timeAgo, type ConnectionHealth } from '../hooks/useConnectionHealth';

/** Green: last check passed. Red: it failed (reason in the tooltip). Grey: never checked. */
function HealthDot({ health }: { health: ConnectionHealth | undefined }) {
  const color = !health ? 'bg-monastery-text-muted opacity-50' : health.ok ? 'bg-status-success' : 'bg-status-error';
  const title = !health
    ? 'Not checked yet'
    : `${health.ok ? 'Reachable' : 'Unreachable'}: ${health.message} (checked ${timeAgo(health.checked_at)})`;
  return <span title={title} className={`w-2 h-2 rounded-full shrink-0 ${color}`} />;
}

interface TopBarProps {
  availableProjects?: Array<{ id: string; name: string; description?: string | null }>;
  endpoints?: EndpointConfig[];
  /** Models reported by the active endpoint — the LLM menu offers them for selection. */
  availableModels?: Array<{ id: string; name?: string }>;
  onRefreshProjects?: () => void;
  onCommitComplete?: (message: string, snapshotId?: string, wasRestore?: boolean) => void;
  onRestoreComplete?: () => void;
  onOpenWizard?: () => void;
  /** Called after a successful pull so the app can reload files + LLM context. */
  onPullComplete?: (message: string) => void;
}

export function TopBar({ availableProjects = [], endpoints = [], availableModels = [], onRefreshProjects, onCommitComplete, onRestoreComplete, onOpenWizard, onPullComplete }: TopBarProps) {
  const {
    currentProject,
    setCurrentProject,
    activeEndpoint,
    selectedModelId,
    setSelectedModelId,
    resourceUsage,
    toggleSidebar,
    togglePreview,
    toggleEditor,
    sidebarCollapsed,
    previewCollapsed,
    editorCollapsed,
    theme,
    toggleThemeMode,
    setActiveEndpoint,
  } = useAppStore();
  const llmHealth = useConnectionHealth();

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);

  // Anywhere in the app can deep-link into Settings via this event
  // (e.g. the drawer's "Create repo" action targets the Git Forges section).
  useEffect(() => {
    const handler = (e: Event) => {
      const tab = (e as CustomEvent).detail?.tab as SettingsTab | undefined;
      setSettingsTab(tab);
      setIsSettingsOpen(true);
    };
    window.addEventListener('monastery:open-settings', handler);
    return () => window.removeEventListener('monastery:open-settings', handler);
  }, []);

  // The command palette (and anything else) can open the History & Ship drawer via this event.
  useEffect(() => {
    const openHandler = () => setSourceShipOpen(true);
    window.addEventListener('monastery:open-source-ship', openHandler);
    return () => window.removeEventListener('monastery:open-source-ship', openHandler);
  }, []);
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  // Starter templates (static sites that preview immediately); fetched when the modal opens.
  const [starters, setStarters] = useState<Array<{ id: string; name: string; description: string }>>([]);
  const [newProjectStarter, setNewProjectStarter] = useState('blank');
  const [creatingProject, setCreatingProject] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [llmDropdownOpen, setLlmDropdownOpen] = useState(false);
  const [sourceShipOpen, setSourceShipOpen] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const { gitStatus } = useGitForge(currentProject?.id);
  const { confirm, notice, promptText } = useDialogs();

  // Delete a project: wipes the local directory (so a git repo/branch can be re-cloned
  // fresh) plus its sessions and snapshots. Asks for explicit confirmation first.
  const handleDeleteProject = async (proj: { id: string; name: string }) => {
    const confirmed = await confirm({
      title: `Delete project "${proj.name}"?`,
      message: 'This permanently removes its local files, chat sessions, and snapshots. ' +
        'Anything pushed to a git remote is unaffected — you can clone it again afterwards.',
      danger: true,
      confirmLabel: 'Delete project',
    });
    if (!confirmed) return;
    setDeletingProjectId(proj.id);
    try {
      const res = await fetch(`/api/projects/${proj.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notice({ title: 'Failed to delete project', message: String(err.error || res.statusText) });
        return;
      }
      if (currentProject?.id === proj.id) setCurrentProject(null);
      onRefreshProjects?.();
    } catch (e: any) {
      notice({ title: 'Failed to delete project', message: String(e?.message || e) });
    } finally {
      setDeletingProjectId(null);
    }
  };

  useEffect(() => {
    if (!newProjectOpen || starters.length > 0) return;
    fetch('/api/starters').then(r => r.ok ? r.json() : []).then(setStarters).catch(() => {});
  }, [newProjectOpen, starters.length]);

  const handleCreateProject = async () => {
    const name = newProjectName.trim();
    if (!name) { setCreateError('Project name is required.'); return; }
    setCreatingProject(true); setCreateError(null);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: newProjectDesc.trim() || undefined, starter: newProjectStarter }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to create project' }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const proj = await res.json();
      setCurrentProject({ id: proj.id, name: proj.name, path: '', lastOpened: Date.now(), files: [] });
      onRefreshProjects?.();
      setNewProjectOpen(false);
      setNewProjectName('');
      setNewProjectDesc('');
      setNewProjectStarter('blank');
      setProjectDropdownOpen(false);
    } catch (e: any) {
      setCreateError(e.message || 'Failed to create project');
    } finally {
      setCreatingProject(false);
    }
  };

  // The model chats will actually use: the user's pick when the active endpoint still
  // serves it (or can't list models at all — custom entry), else the endpoint's first
  // model (mirrors the orchestrator's resolution).
  const resolvedModelId =
    (selectedModelId && (availableModels.length === 0 || availableModels.some(m => m.id === selectedModelId)))
      ? selectedModelId
      : availableModels[0]?.id ?? null;

  
  return (
    <>
      {/* Floats on the page gradient — the gutter below it is the separation */}
      <header className="h-14 flex items-center justify-between px-4 shrink-0">
        {/* Left: Logo + Project */}
        <div className="flex items-center gap-3">
          <button
            onClick={toggleSidebar}
            className="p-2 hover:bg-monastery-dark-surface rounded-lg transition-colors"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
          
          <div className="flex items-center gap-2">
            <img
              src={isDarkTheme(theme) ? '/images/logoDark.svg' : '/images/logoLight.svg'}
              alt="Monastery"
              className="w-8 h-8"
            />
            <span className="font-semibold text-lg">Monastery</span>
            {/* Project menu — always available, for switching projects and creating new ones */}
            <span className="text-monastery-text-muted">/</span>
            <div className="relative">
              <button
                onClick={() => setProjectDropdownOpen(!projectDropdownOpen)}
                className="flex items-center gap-1.5 px-2 py-1 hover:bg-monastery-dark-surface rounded-md transition-colors text-sm"
                title="Switch or create a project"
              >
                <FolderGit2 size={14} />
                <span className={currentProject ? 'text-monastery-text-secondary' : 'text-monastery-text-muted'}>
                  {currentProject?.name || 'Select project'}
                </span>
                <ChevronDown size={12} className="text-monastery-text-muted" />
              </button>

              {/* Project Dropdown — z-50 so pane chrome (e.g. the chat header) can never
                  paint over an open top-bar menu */}
              {projectDropdownOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProjectDropdownOpen(false)}
                  />
                  <div className="absolute top-full left-0 mt-1 w-64 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl z-50 py-1 max-h-72 overflow-y-auto">
                    {availableProjects.length === 0 && (
                      <div className="px-3 py-2 text-xs text-monastery-text-muted">No projects yet — create one below.</div>
                    )}
                    {availableProjects.map((proj) => (
                      <div
                        key={proj.id}
                        className={`group flex items-start w-full transition-colors ${
                          currentProject?.id === proj.id
                            ? 'bg-monastery-dark-tertiary text-monastery-text-primary'
                            : 'text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary'
                        }`}
                      >
                        <button
                          onClick={() => {
                            setCurrentProject({
                              id: proj.id,
                              name: proj.name,
                              path: '',
                              lastOpened: Date.now(),
                              files: [],
                            });
                            setProjectDropdownOpen(false);
                          }}
                          className="flex-1 min-w-0 text-left px-3 py-2 text-sm"
                        >
                          <div className="flex items-center gap-2">
                            <FolderGit2 size={14} className="text-monastery-text-muted shrink-0" />
                            <span className="truncate">{proj.name}</span>
                            {currentProject?.id === proj.id && (
                              <span className="ml-auto w-2 h-2 rounded-full bg-status-success shrink-0" />
                            )}
                          </div>
                          {proj.description && (
                            <div className="text-xs text-monastery-text-muted mt-0.5 truncate pl-6">
                              {proj.description}
                            </div>
                          )}
                        </button>
                        {/* Delete: wipes local files so a repo/branch can be re-cloned fresh */}
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeleteProject(proj); }}
                          disabled={deletingProjectId === proj.id}
                          className="p-2 mt-1 mr-1 rounded text-monastery-text-muted opacity-0 group-hover:opacity-100 hover:text-status-error hover:bg-monastery-dark-surface transition-all disabled:opacity-50 shrink-0"
                          title={`Delete "${proj.name}" (local files, sessions, and snapshots)`}
                        >
                          <Trash2 size={13} className={deletingProjectId === proj.id ? 'animate-pulse' : ''} />
                        </button>
                      </div>
                    ))}
                    <div className="border-t border-monastery-dark-border mt-1 pt-1">
                      <button
                        onClick={() => { setCreateError(null); setNewProjectOpen(true); setProjectDropdownOpen(false); }}
                        className="w-full text-left px-3 py-2 text-sm text-monastery-lantern hover:bg-monastery-dark-tertiary transition-colors flex items-center gap-2"
                      >
                        <Plus size={14} /> New Project
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center: LLM Selector + Git Status */}
        <div className="flex items-center gap-3">
          {/* LLM Endpoint Selector */}
          {endpoints.length > 0 ? (
            <div className="relative">
              <button
                onClick={() => setLlmDropdownOpen(!llmDropdownOpen)}
                className="flex items-center gap-2 px-3 py-1.5 bg-monastery-dark-surface rounded-lg border border-monastery-dark-border hover:border-monastery-lantern transition-colors"
              >
                <Brain size={16} className={activeEndpoint ? 'text-pink-400' : 'text-monastery-text-muted'} />
                {activeEndpoint && <HealthDot health={llmHealth.get('llm', activeEndpoint.id)} />}
                <span className="text-sm font-medium text-monastery-text-primary">
                  {activeEndpoint?.name || 'Select LLM'}
                </span>
                {resolvedModelId && (
                  <span className="text-xs text-monastery-text-muted truncate max-w-[140px]" title={`Model: ${resolvedModelId}`}>
                    · {resolvedModelId}
                  </span>
                )}
                <ChevronDown size={12} className="text-monastery-text-muted" />
              </button>

              {llmDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setLlmDropdownOpen(false)} />
                  <div className="absolute top-full right-0 mt-1 w-64 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl z-50 py-1">
                    {endpoints.map((ep) => (
                      <button
                        key={ep.id}
                        onClick={() => {
                          setActiveEndpoint({ id: ep.id, name: ep.name });
                          setLlmDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 text-sm transition-colors flex items-center gap-2 ${
                          activeEndpoint?.id === ep.id
                            ? 'bg-monastery-dark-tertiary text-monastery-text-primary'
                            : 'text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary'
                        }`}
                      >
                        <Cpu size={14} className="text-monastery-text-muted shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="truncate">{ep.name}</div>
                          <div className="text-xs text-monastery-text-muted truncate">{ep.base_url}</div>
                        </div>
                        <HealthDot health={llmHealth.get('llm', ep.id)} />
                      </button>
                    ))}

                    {/* Models of the active endpoint — pick which one chats use. No list means
                        the endpoint's /v1/models came back empty or unreachable. */}
                    <div className="border-t border-monastery-dark-border mt-1 pt-1">
                      <div className="px-3 py-1 text-[11px] text-monastery-text-muted font-medium uppercase tracking-wider">
                        Model
                      </div>
                      {availableModels.length === 0 && (
                        <p className="px-3 py-1.5 text-xs text-monastery-text-muted italic">
                          No models reported by this endpoint — pick one manually below.
                        </p>
                      )}
                      {availableModels.map(m => (
                        <button
                          key={m.id}
                          onClick={() => { setSelectedModelId(m.id); setLlmDropdownOpen(false); }}
                          className={`w-full text-left px-3 py-1.5 text-sm transition-colors flex items-center gap-2 ${
                            resolvedModelId === m.id
                              ? 'bg-monastery-dark-tertiary text-monastery-text-primary'
                              : 'text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary'
                          }`}
                        >
                          <span className="flex-1 truncate font-mono text-xs">{m.id}</span>
                          {resolvedModelId === m.id && (
                            <div className="w-2 h-2 rounded-full bg-status-success shrink-0" />
                          )}
                        </button>
                      ))}
                      {/* Custom entry — shown as a row when active but not in the list */}
                      {selectedModelId && resolvedModelId === selectedModelId && !availableModels.some(m => m.id === selectedModelId) && (
                        <div className="px-3 py-1.5 text-sm flex items-center gap-2 bg-monastery-dark-tertiary text-monastery-text-primary">
                          <span className="flex-1 truncate font-mono text-xs">{selectedModelId}</span>
                          <span className="text-[11px] text-monastery-text-muted shrink-0">custom</span>
                          <div className="w-2 h-2 rounded-full bg-status-success shrink-0" />
                        </div>
                      )}
                      <button
                        onClick={async () => {
                          setLlmDropdownOpen(false);
                          const id = await promptText({
                            title: 'Custom model',
                            label: 'Model id (sent verbatim to the endpoint)',
                            placeholder: 'e.g. deepseek-v4-flash, llama3.3:70b',
                            initialValue: selectedModelId ?? '',
                          });
                          if (id?.trim()) setSelectedModelId(id.trim());
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs text-monastery-lantern hover:bg-monastery-dark-tertiary transition-colors"
                      >
                        Custom model…
                      </button>
                    </div>

                    <div className="border-t border-monastery-dark-border mt-1 pt-1 px-1">
                      <button
                        onClick={() => { setIsSettingsOpen(true); setLlmDropdownOpen(false); }}
                        className="w-full text-left px-3 py-1.5 text-xs text-monastery-text-secondary hover:text-monastery-text-primary hover:bg-monastery-dark-tertiary rounded transition-colors flex items-center gap-2"
                      >
                        <Settings size={12} />
                        Manage endpoints...
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="px-3 py-1.5 bg-monastery-dark-surface rounded-lg border border-monastery-dark-border hover:border-monastery-lantern transition-colors"
              title="Click to configure LLM endpoint"
            >
              <span className="text-sm text-monastery-text-muted">No LLM connected • Click to configure</span>
            </button>
          )}

          {/* History & Ship chip — undo and deploy are first-class; git sync is in the drawer's
              Advanced section. A "behind" count still shows here so a remote that moved ahead
              (e.g. an external agent pushed) is noticed without opening anything. */}
          {currentProject && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('monastery:open-source-ship'))}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-monastery-dark-surface rounded-lg border border-monastery-dark-border hover:border-monastery-pine transition-colors"
              title="History & Ship — deploy, undo changes, and git sync"
            >
              <History size={13} className="text-monastery-text-secondary" />
              <span className="text-xs text-monastery-text-secondary">History</span>
              <span className="h-3.5 w-px bg-monastery-dark-border" aria-hidden />
              <Rocket size={12} className="text-monastery-lantern" />
              <span className="text-xs text-monastery-text-secondary">Ship</span>
              {gitStatus && gitStatus.behind > 0 && (
                <span
                  className="flex items-center text-xs text-amber-400"
                  title={`origin/${gitStatus.branch} has ${gitStatus.behind} new commit(s) — pull from Advanced · Git sync`}
                >
                  <ArrowDown size={10} />{gitStatus.behind}
                </span>
              )}
              <ChevronDown size={12} className="text-monastery-text-muted" />
            </button>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          {/* Editor Toggle */}
          <button
            onClick={toggleEditor}
            className={`p-2 hover:bg-monastery-dark-surface rounded-lg transition-colors ${editorCollapsed ? 'text-monastery-text-muted' : 'text-monastery-lantern'}`}
            title={editorCollapsed ? 'Show code editor' : 'Hide code editor'}
          >
            <Code size={18} />
          </button>

          {/* Preview Toggle */}
          <button
            onClick={togglePreview}
            className="p-2 hover:bg-monastery-dark-surface rounded-lg transition-colors"
            title={previewCollapsed ? 'Show preview pane' : 'Hide preview pane'}
          >
            {previewCollapsed ? <Monitor size={18} /> : <MonitorOff size={18} />}
          </button>

          {/* Resource Monitor */}
          {resourceUsage && (
            <div className="flex items-center gap-3 px-3 py-1.5 text-xs text-monastery-text-secondary">
              <span>CPU: {resourceUsage.cpu}%</span>
              <span>RAM: {resourceUsage.memory}%</span>
              {resourceUsage.gpu !== undefined && <span>GPU: {resourceUsage.gpu}%</span>}
            </div>
          )}

          <button
            onClick={toggleThemeMode}
            className="p-2 hover:bg-monastery-dark-surface rounded-lg transition-colors"
            title={`${isDarkTheme(theme) ? 'Switch to light mode' : 'Switch to dark mode'} (more themes in Settings → Appearance)`}
          >
            {isDarkTheme(theme) ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 hover:bg-monastery-dark-surface rounded-lg transition-colors"
            title="Settings"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      <SettingsView isOpen={isSettingsOpen} initialTab={settingsTab} onClose={() => { setIsSettingsOpen(false); setSettingsTab(undefined); onRefreshProjects?.(); }} />

      <SourceShipDrawer
        open={sourceShipOpen}
        onClose={() => setSourceShipOpen(false)}
        onCommitComplete={onCommitComplete}
        onRestoreComplete={onRestoreComplete}
        onPullComplete={onPullComplete}
        onOpenWizard={onOpenWizard}
      />

      {/* New Project modal */}
      {newProjectOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => { if (!creatingProject) setNewProjectOpen(false); }}
        >
          <div
            className="bg-monastery-dark-surface rounded-lg w-full max-w-md p-5 shadow-xl border border-monastery-dark-border"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <FolderGit2 size={16} className="text-monastery-lantern" /> New Project
            </h3>
            <label className="block text-xs text-monastery-text-secondary mb-1">Name</label>
            <input
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateProject(); }}
              placeholder="my-app"
              className="w-full mb-3 px-3 py-2 bg-monastery-dark-bg border border-monastery-dark-border rounded-lg text-sm text-monastery-text-primary placeholder-monastery-text-muted focus:border-monastery-pine focus:outline-none"
            />
            <label className="block text-xs text-monastery-text-secondary mb-1">Description (optional)</label>
            <input
              value={newProjectDesc}
              onChange={(e) => setNewProjectDesc(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateProject(); }}
              placeholder="What is this project?"
              className="w-full mb-3 px-3 py-2 bg-monastery-dark-bg border border-monastery-dark-border rounded-lg text-sm text-monastery-text-primary placeholder-monastery-text-muted focus:border-monastery-pine focus:outline-none"
            />
            {starters.length > 0 && (
              <>
                <label className="block text-xs text-monastery-text-secondary mb-1">Start from</label>
                <div className="grid grid-cols-2 gap-2 mb-3" role="radiogroup" aria-label="Starter template">
                  {starters.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={newProjectStarter === s.id}
                      onClick={() => setNewProjectStarter(s.id)}
                      title={s.description}
                      className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                        newProjectStarter === s.id
                          ? 'border-monastery-pine bg-monastery-pine/15 text-monastery-text-primary'
                          : 'border-monastery-dark-border text-monastery-text-secondary hover:border-monastery-pine'
                      }`}
                    >
                      <span className="block font-medium text-monastery-text-primary">{s.name}</span>
                      <span className="block text-[11px] text-monastery-text-muted leading-snug mt-0.5">{s.description}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {createError && <p className="text-xs text-red-400 mb-2">{createError}</p>}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setNewProjectOpen(false)}
                disabled={creatingProject}
                className="px-3 py-1.5 text-sm text-monastery-text-secondary hover:text-monastery-text-primary disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateProject}
                disabled={creatingProject || !newProjectName.trim()}
                className="px-3 py-1.5 text-sm bg-monastery-pine text-white rounded-lg hover:bg-monastery-forest disabled:opacity-50 flex items-center gap-1.5"
              >
                {creatingProject ? 'Creating…' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
