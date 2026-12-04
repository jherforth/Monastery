import { useState, useEffect, useRef } from 'react';
import { Cpu, GitBranch, Server, X, Trash2, CheckCircle, Palette, MessageSquare, BarChart3 } from 'lucide-react';
import { useEndpoints } from '../hooks/useEndpoints';
import { useConnectionHealth, healthLine } from '../hooks/useConnectionHealth';
import { useAppStore } from '../store/useAppStore';
import { GitForgeSetup } from './GitForgeSetup';
import { HostingServicesTab } from './HostingServicesTab';
import { ConnectionForm } from './ui/ConnectionForm';
import { ConnectionCard } from './ui/ConnectionCard';
import { StatusBadge } from './ui/StatusBadge';
import { useDialogs } from './ui/dialogs';
import { AppearanceSection } from './settings/AppearanceSection';
import { ChatSection } from './settings/ChatSection';
import { StatsSection } from './settings/StatsSection';

/** Section ids are the monastery:open-settings deep-link contract (llm/git/hosting are the
 *  original tab names, kept so existing links still land). */
export type SettingsTab = 'appearance' | 'chat' | 'stats' | 'llm' | 'git' | 'hosting';

interface SettingsViewProps {
  isOpen: boolean;
  onClose: () => void;
  /** Section to show when the view opens (deep link, e.g. from "Open Settings" buttons). */
  initialTab?: SettingsTab;
}

interface SectionDef { id: SettingsTab; label: string; icon: typeof Cpu; blurb: string }

const GROUPS: Array<{ title: string; sections: SectionDef[] }> = [
  { title: 'Workspace', sections: [
    { id: 'appearance', label: 'Appearance', icon: Palette, blurb: 'Colour themes for the whole workbench, code editor included' },
    { id: 'chat', label: 'Chat', icon: MessageSquare, blurb: 'What replies show, and what the model is sent' },
    { id: 'stats', label: 'Stats', icon: BarChart3, blurb: 'Usage and model speed across all projects' },
  ] },
  { title: 'Connections', sections: [
    { id: 'llm', label: 'Models', icon: Cpu, blurb: 'LLM endpoints Monastery can chat through' },
    { id: 'git', label: 'Git Forges', icon: GitBranch, blurb: 'GitHub, GitLab, Forgejo, Gitea' },
    { id: 'hosting', label: 'Hosting', icon: Server, blurb: 'Dokploy, Coolify, Pocketbase' },
  ] },
];
const SECTIONS = GROUPS.flatMap(g => g.sections);

/**
 * Settings: a centred modal with a section rail on the left. One home for preferences
 * (Workspace) and every connection type (Connections, built on the shared
 * ConnectionForm/Card primitives).
 */
export function SettingsView({ isOpen, onClose, initialTab }: SettingsViewProps) {
  const [section, setSection] = useState<SettingsTab>('llm');
  const pressedBackdrop = useRef(false);

  // Honor deep links each time the view opens with a requested section.
  useEffect(() => {
    if (isOpen && initialTab) setSection(initialTab);
  }, [isOpen, initialTab]);

  // Escape closes.
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const active = SECTIONS.find(s => s.id === section) ?? SECTIONS[0];

  return (
    <div
      className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      // Close only on a click that both starts and ends on the backdrop — a text selection
      // dragged out of a field must not close Settings mid-edit.
      onMouseDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-[min(980px,96vw)] h-[min(700px,90vh)] flex rounded-2xl overflow-hidden bg-monastery-dark-surface border border-monastery-dark-border shadow-2xl animate-settings-in"
      >
        {/* Section rail */}
        <nav className="w-56 shrink-0 bg-monastery-dark-bg flex flex-col p-3">
          <div className="px-3 pt-2 pb-4">
            <h2 className="text-base font-semibold text-monastery-text-primary">Settings</h2>
          </div>
          <div className="space-y-5 overflow-y-auto">
            {GROUPS.map(g => (
              <div key={g.title}>
                <div className="px-3 mb-1.5 text-[10px] font-medium uppercase tracking-wider text-monastery-text-muted">{g.title}</div>
                <div className="space-y-0.5">
                  {g.sections.map(s => {
                    const Icon = s.icon;
                    const on = s.id === active.id;
                    return (
                      <button
                        key={s.id}
                        onClick={() => setSection(s.id)}
                        aria-current={on ? 'page' : undefined}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                          on
                            ? 'bg-monastery-pine/15 text-monastery-text-primary font-medium'
                            : 'text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary'
                        }`}
                      >
                        <Icon size={15} className={on ? 'text-monastery-lantern' : ''} />
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        {/* Section */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-start justify-between gap-4 px-7 pt-6 pb-4 shrink-0">
            <div>
              <h3 className="text-lg font-semibold text-monastery-text-primary">{active.label}</h3>
              <p className="text-xs text-monastery-text-muted mt-0.5">{active.blurb}</p>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 -mr-2 hover:bg-monastery-dark-tertiary rounded-lg transition-colors text-monastery-text-secondary"
              title="Close settings (Esc)"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-7 pb-7">
            {active.id === 'appearance' && <AppearanceSection />}
            {active.id === 'chat' && <ChatSection />}
            {active.id === 'stats' && <StatsSection />}
            {active.id === 'llm' && <ModelsSection />}
            {active.id === 'git' && <GitForgeSetup />}
            {active.id === 'hosting' && <HostingServicesTab />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Models — LLM endpoints
// ============================================================

function ModelsSection() {
  const { endpoints, isLoading, addEndpoint, deleteEndpoint, testEndpoint, mutate } = useEndpoints();
  const setActiveEndpoint = useAppStore(s => s.setActiveEndpoint);
  const { confirm } = useDialogs();
  const [addError, setAddError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  // Results live on the server (they survive reloads); this only holds a request that failed
  // before reaching it.
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
  const health = useConnectionHealth();

  const handleTest = async (id: string) => {
    setTestingId(id);
    setRequestErrors(({ [id]: _, ...rest }) => rest);
    try {
      const result = await testEndpoint(id);
      if (result.is_healthy) {
        const ep = endpoints.find(e => e.id === id);
        if (ep) setActiveEndpoint({ id: ep.id, name: ep.name });
      }
    } catch (error) {
      setRequestErrors(prev => ({ ...prev, [id]: error instanceof Error ? error.message : 'Request failed' }));
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!await confirm({ title: 'Delete endpoint?', message: 'Are you sure you want to delete this endpoint?', danger: true, confirmLabel: 'Delete' })) return;
    try {
      await deleteEndpoint(id);
      await mutate();
    } catch (error) {
      console.error('Failed to delete endpoint:', error);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-sm font-medium text-monastery-text-secondary uppercase tracking-wider mb-1">
          Configured Endpoints
        </h3>
        <p className="text-xs text-monastery-text-muted mb-3">
          Monastery re-checks each endpoint every few minutes and after every reply, so this status stays current on its own.
        </p>
        {isLoading ? (
          <p className="text-sm text-monastery-text-muted">Loading…</p>
        ) : endpoints.length === 0 ? (
          <p className="text-sm text-monastery-text-muted italic">No endpoints configured. Add one below to get started.</p>
        ) : (
          <div className="space-y-2">
            {endpoints.map(ep => (
              <ConnectionCard
                key={ep.id}
                icon={<Cpu size={18} className="text-monastery-lantern" />}
                title={ep.name}
                subtitle={ep.base_url}
                badges={
                  <>
                    {ep.is_local && <StatusBadge variant="muted">local</StatusBadge>}
                    {ep.is_favorite && <span className="text-monastery-lantern text-xs">★</span>}
                  </>
                }
                testResult={requestErrors[ep.id]
                  ? { ok: false, message: `✗ ${requestErrors[ep.id]}` }
                  : healthLine(health.get('llm', ep.id))}
                actions={[
                  { label: 'Validate', icon: <CheckCircle size={12} />, onClick: () => handleTest(ep.id), busy: testingId === ep.id },
                  { label: 'Delete', icon: <Trash2 size={12} />, onClick: () => handleDelete(ep.id), danger: true },
                ]}
              />
            ))}
          </div>
        )}
      </section>

      <section className="border-t border-monastery-dark-border pt-5">
        <h3 className="text-sm font-medium text-monastery-text-secondary uppercase tracking-wider mb-3">
          Add New Endpoint
        </h3>
        <ConnectionForm
          error={addError}
          submitLabel="Add Endpoint"
          fields={[
            { key: 'name', label: 'Name', placeholder: 'e.g., My Ollama Server', required: true },
            { key: 'base_url', label: 'Base URL', type: 'url', placeholder: 'e.g., http://localhost:11434', required: true,
              help: 'For local services, use http://host.docker.internal:PORT in Docker' },
            { key: 'api_key', label: 'API Key', type: 'password', placeholder: 'sk-...',
              help: 'Required for cloud providers like OpenAI, not needed for local Ollama' },
          ]}
          onSubmit={async (v) => {
            setAddError(null);
            try {
              const added = await addEndpoint({ name: v.name, base_url: v.base_url, api_key: v.api_key || undefined });
              setActiveEndpoint({ id: added.id, name: added.name });
              await mutate();
            } catch (e) {
              setAddError('Failed to add endpoint. Please check the URL and try again.');
              throw e;
            }
          }}
        />
      </section>
    </div>
  );
}
