import { useState, useRef, useEffect } from 'react';
import { Send, Paperclip, X, StopCircle, Copy, Check, RotateCcw, Brain, ChevronDown, ChevronRight, Loader2, Coins, MessageSquare, Plus, Trash2, SlidersHorizontal, Hammer, Lightbulb, Play, FileCode, FilePen, FileSearch, Zap } from 'lucide-react';
import { Message, Attachment, SessionInfo } from '../types';
import { DiffCard } from './DiffCard';
import { useAppStore } from '../store/useAppStore';
import { isDarkTheme } from '../lib/themes';
import { useSnapshots } from '../hooks/useSnapshots';
import type { ChatMode } from '../hooks/useChatOrchestrator';
import { Spinner } from './Spinner';

const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;

/** "🪙 1,234 tokens · ⚡ 7.3 tok/s · first token 12s", details on hover. Each part can be
 *  switched off in Settings → Chat; with nothing to show, the line isn't rendered. */
function UsageLine({ usage }: { usage: NonNullable<Message['usage']> }) {
  const show = useAppStore(s => s.chatDisplay);
  const { total_tokens, prompt_tokens, completion_tokens, tokens_per_second: tps, first_token_ms, generation_ms, speed_estimated } = usage;
  const tokens = show.tokens && !!total_tokens;
  const speed = show.speed && !!tps;
  const firstToken = show.firstToken && first_token_ms != null;
  if (!tokens && !speed && !firstToken) return null;
  const details = [
    total_tokens ? `Prompt ${prompt_tokens ?? '?'} · completion ${completion_tokens ?? '?'} tokens` : 'The endpoint reported no token counts',
    tps ? `Generation: ${tps} tokens/s over ${secs(generation_ms ?? 0)}${speed_estimated ? ' (estimated from streamed chunks)' : ''}` : '',
    first_token_ms != null ? `First token after ${secs(first_token_ms)} (prompt processing + queue)` : '',
  ].filter(Boolean).join('\n');
  return (
    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-monastery-text-muted" title={details}>
      {tokens && <span className="flex items-center gap-1"><Coins size={11} /> {total_tokens!.toLocaleString()} tokens</span>}
      {speed && <span className="flex items-center gap-1"><Zap size={11} /> {speed_estimated ? '≈' : ''}{tps} tok/s</span>}
      {firstToken && <span>first token {secs(first_token_ms!)}</span>}
    </div>
  );
}

// Fence languages that mean "a command to run" (a path-tagged block like ```bash:setup.sh is a
// file write instead, so it never matches these exactly).
const COMMAND_LANGS = ['bash', 'sh', 'shell', 'zsh', 'console', 'terminal'];

// A Discuss-mode plan, or (for messages reloaded from a saved session, which don't keep their
// mode) a "## The Plan" reply that didn't write any files.
const isPlanMessage = (m: Message) =>
  m.role === 'assistant' && !!m.content.trim() && (
    m.mode === 'discuss' ||
    (/^#{1,3}\s+The Plan\b/mi.test(m.content) && !/<(file|edit)\s+path=/.test(m.content) && !/```[\w.]*\s*:\s*\S/.test(m.content))
  );

// The action tags the model writes (see crates/harness-api/src/chat/parser.rs). In the chat they
// render as compact rows — the file contents themselves show up in the diff cards and editor.
const ACTION_TAG_RE = /(<file\s+path=["'][^"']*["']\s*>[\s\S]*?(?:<\/file>|$)|<edit\s+path=["'][^"']*["']\s*>[\s\S]*?(?:<\/edit>|$)|<read\s+path=["'][^"']*["']\s*\/?>(?:<\/read>)?)/g;

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'file' | 'edit' | 'read'; path: string; closed: boolean; lines: number; hunks: number };

const splitActions = (content: string): ContentPart[] =>
  content.split(ACTION_TAG_RE).filter(Boolean).map((part): ContentPart => {
    const tag = part.match(/^<(file|edit|read)\s+path=["']([^"']*)["']/);
    if (!tag) return { type: 'text', text: part };
    const kind = tag[1] as 'file' | 'edit' | 'read';
    const closed = kind === 'read' || part.trimEnd().endsWith(`</${kind}>`);
    const body = part.slice(part.indexOf('>') + 1);
    return {
      type: kind, path: tag[2], closed,
      lines: body.split('\n').filter(l => l.trim() && !/^<\/?(file|search|replace|edit)>/.test(l.trim())).length,
      hunks: (body.match(/<search>/g) || []).length,
    };
  });

// Reasoning window — collapsible, scrollable, max ~12 rows
function ReasoningWindow({ reasoning }: { reasoning: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  return (
    <div className="mt-2 rounded-lg overflow-hidden border border-monastery-dark-border bg-monastery-dark-bg/50">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-monastery-text-secondary hover:text-monastery-text-primary hover:bg-monastery-dark-tertiary/50 transition-colors"
      >
        <Brain size={14} className="text-monastery-lantern flex-shrink-0" />
        <span className="font-medium">Reasoning</span>
        <span className="text-monastery-text-muted">
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>
      {isExpanded && (
        <div className="px-3 pb-2">
          <pre className="text-xs text-monastery-text-secondary whitespace-pre-wrap font-mono leading-relaxed overflow-y-auto" style={{ maxHeight: '18em' }}>
            {reasoning}
          </pre>
        </div>
      )}
    </div>
  );
}

// Compact relative timestamp for the session list ("5m ago", "3d ago").
const formatSessionDate = (dateStr: string) => {
  try {
    const d = new Date(dateStr);
    const diffMs = Date.now() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString();
  } catch {
    return dateStr;
  }
};

/** A context/behavior option in the composer's "+ Context" popover. Registry-driven: App
 *  builds these from the skill registry (lib/skills.ts) plus fixed behaviors, so adding a
 *  skill requires no composer changes. */
export interface ComposerToggle {
  id: string;
  label: string;
  description: string;
  active: boolean;
  onToggle: (on: boolean) => void;
  /** Show a removable chip in the toolbar while active (default true). */
  showChip?: boolean;
}

interface ChatPaneProps {
  messages: Message[];
  onSendMessage: (content: string, attachments?: Attachment[]) => void;
  /** Chat sessions for the active project — shown in the header session switcher. */
  sessions?: SessionInfo[];
  currentSessionId?: string | null;
  onCreateSession?: () => void;
  onSelectSession?: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  /** Context & behavior options for the composer popover. */
  contextToggles?: ComposerToggle[];
  onStopGeneration?: () => void;
  onContinue?: (messageId: string) => void;
  /** Called after an in-chat snapshot restore succeeds so the app can reload files/tabs. */
  onReverted?: () => void;
  isGenerating?: boolean;
  /** Build writes files; Discuss answers and plans without touching the project. */
  chatMode?: ChatMode;
  onChangeChatMode?: (mode: ChatMode) => void;
  /** Implement a Discuss-mode plan (switches to Build). */
  onBuildPlan?: (plan: string) => void;
  /** Run a command block the user clicked "Run" on — never called automatically. */
  onRunCommand?: (command: string) => Promise<void>;
}

export function ChatPane({
  messages,
  onSendMessage,
  sessions = [],
  currentSessionId = null,
  onCreateSession,
  onSelectSession,
  onDeleteSession,
  contextToggles = [],
  onStopGeneration,
  onContinue,
  onReverted,
  isGenerating = false,
  chatMode = 'build',
  onChangeChatMode,
  onBuildPlan,
  onRunCommand,
}: ChatPaneProps) {
  const [inputValue, setInputValue] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  // Which command block is currently running ("<messageId>-<blockIndex>").
  const [runningBlock, setRunningBlock] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Shared compact-pill styling for the inline toolbar (context toggles + chips).
  const pill = (active: boolean) =>
    `flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-md border transition-colors ${
      active
        ? 'bg-monastery-lantern text-monastery-dark-bg border-monastery-lantern font-medium'
        : 'bg-monastery-dark-surface text-monastery-text-secondary border-monastery-dark-border hover:border-monastery-pine'
    }`;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { activeEndpoint, theme } = useAppStore();
  const showReasoning = useAppStore(s => s.chatDisplay.reasoning);
  const { restoreSnapshot } = useSnapshots();
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const handleRevert = async (snapshotId: string) => {
    setRevertingId(snapshotId);
    try {
      await restoreSnapshot(snapshotId, { create_backup: true });
      useAppStore.getState().setLastRestoredSnapshotId(snapshotId);
      onReverted?.();
    } catch (e) {
      console.error('Revert failed:', e);
    } finally {
      setRevertingId(null);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Auto-grow the input with its content (handles wrapped long lines, not just newlines),
  // up to a generous max; beyond that it scrolls. Users can also drag the handle (resize-y).
  const MAX_INPUT_HEIGHT = 260;
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  }, [inputValue]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() && attachments.length === 0) return;
    
    onSendMessage(inputValue.trim(), attachments.length > 0 ? attachments : undefined);
    setInputValue('');
    setAttachments([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const attachment: Attachment = {
          type: file.type.startsWith('image/') ? 'image' : 'file',
          name: file.name,
          content: event.target?.result as string,
        };
        setAttachments((prev) => [...prev, attachment]);
      };
      reader.readAsDataURL(file);
    });
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  // Keyed "<messageId>-<blockIndex>" so "Copied" only shows on the block that was copied.
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    });
  };

  const runCommandBlock = async (code: string, key: string) => {
    if (!onRunCommand) return;
    setRunningBlock(key);
    try {
      await onRunCommand(code);
    } finally {
      setRunningBlock(null);
    }
  };

  // Render markdown-style formatting inline
  const renderInline = (text: string) => {
    // Bold **text**
    const withBold = text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={i} className="text-monastery-text-primary">{part.slice(2, -2)}</strong>;
      }
      return part;
    });
    // Inline code `text`
    return withBold.flatMap((part, i) => {
      if (typeof part === 'string') {
        return part.split(/(`[^`]+`)/g).map((sub, j) => {
          if (sub.startsWith('`') && sub.endsWith('`')) {
            return <code key={`${i}-${j}`} className="px-1 py-0.5 bg-monastery-dark-tertiary rounded text-xs font-mono">{sub.slice(1, -1)}</code>;
          }
          return sub;
        });
      }
      return [part];
    });
  };

  // One action tag as a compact row. `discuss` = the reply came from Discuss mode, where the
  // server never applies changes.
  const renderAction = (part: Exclude<ContentPart, { type: 'text' }>, key: string, discuss: boolean) => {
    const row = 'my-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-monastery-dark-tertiary/60 text-xs';
    if (part.type === 'read') {
      return <div key={key} className={row}><FileSearch size={13} className="text-monastery-text-muted shrink-0" /><span className="text-monastery-text-secondary">Read <code className="font-mono">{part.path}</code></span></div>;
    }
    const Icon = part.type === 'file' ? FileCode : FilePen;
    const verb = !part.closed ? (part.type === 'file' ? 'Writing' : 'Editing') : (part.type === 'file' ? 'Wrote' : 'Edited');
    const detail = part.type === 'edit' ? `${part.hunks} change${part.hunks === 1 ? '' : 's'}` : `${part.lines} line${part.lines === 1 ? '' : 's'}`;
    return (
      <div key={key} className={row}>
        {part.closed ? <Icon size={13} className="text-monastery-lantern shrink-0" /> : <Loader2 size={13} className="animate-spin text-monastery-lantern shrink-0" />}
        <span className="text-monastery-text-secondary truncate">{verb} <code className="font-mono text-monastery-text-primary">{part.path}</code></span>
        <span className="ml-auto text-monastery-text-muted shrink-0">{discuss ? 'not applied (Discuss)' : detail}</span>
      </div>
    );
  };

  // Message content: action tags as rows, everything else as markdown + code blocks.
  const renderContent = (content: string, msgId: string, runnable = false, discuss = false) =>
    splitActions(content).map((part, i) =>
      part.type === 'text'
        ? <div key={i}>{renderMarkdown(part.text, `${msgId}-${i}`, runnable)}</div>
        : renderAction(part, `${msgId}-a${i}`, discuss));

  // Markdown and code blocks. `runnable` (assistant messages only) gives command blocks a Run
  // button.
  const renderMarkdown = (content: string, msgId: string, runnable = false) => {
    // Split on complete code blocks (opening + closing fence).
    // Also match unclosed blocks (streaming in progress or truncated).
    const parts = content.split(/(```[\s\S]*?```|```[^\n]*\n[\s\S]*$)/g);
    let codeBlockIndex = -1;
    
    return parts.map((part, i) => {
      if (!part?.startsWith('```')) {
        // Plain text / markdown
        return (
          <div key={i} className="whitespace-pre-wrap text-sm leading-relaxed">
            {renderInline(part || '')}
          </div>
        );
      }
      
      codeBlockIndex++;
      const blockKey = `${msgId}-${codeBlockIndex}`;
      const lines = part.split('\n');
      const lang = lines[0].replace('```', '').trim();
      // If the block is unclosed, the last line won't be ```
      const isUnclosed = !lines[lines.length - 1].trim().startsWith('```');
      const codeLines = isUnclosed ? lines.slice(1) : lines.slice(1, -1);
      const code = codeLines.join('\n');

      // Color-code diff blocks
      const isDiff = lang === 'diff';
      const diffLines = isDiff ? code.split('\n') : null;
      // Commands are only ever run by the user clicking Run — never automatically.
      const canRun = runnable && !!onRunCommand && !isUnclosed && COMMAND_LANGS.includes(lang.toLowerCase()) && !!code.trim();
      const isRunning = runningBlock === blockKey;

      return (
        <div key={i} className="mt-2 mb-2 rounded-lg overflow-hidden border border-monastery-dark-border">
          <div className="flex items-center justify-between px-3 py-1.5 bg-monastery-dark-tertiary">
            <span className="text-xs text-monastery-text-muted">{lang || 'code'}</span>
            <div className="flex items-center gap-1">
              {canRun && (
                <button
                  onClick={() => runCommandBlock(code, blockKey)}
                  disabled={runningBlock !== null}
                  className="flex items-center gap-1 px-2 py-0.5 text-xs text-monastery-lantern hover:bg-monastery-dark-bg rounded transition-colors disabled:opacity-50"
                  title="Run this command in the project folder (one line at a time, stops on the first failure)"
                >
                  {isRunning ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                  {isRunning ? 'Running…' : 'Run'}
                </button>
              )}
              <button
                onClick={() => copyToClipboard(code, blockKey)}
                className="flex items-center gap-1 px-2 py-0.5 text-xs text-monastery-text-secondary hover:text-monastery-text-primary hover:bg-monastery-dark-bg rounded transition-colors"
              >
                {copiedKey === blockKey ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                {copiedKey === blockKey ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <pre className="p-3 bg-monastery-dark-bg overflow-x-auto overflow-y-auto max-h-80">
            {isDiff ? (
              <code className="text-xs font-mono block">
                {diffLines!.map((line, li) => (
                  <span
                    key={li}
                    className={
                      line.startsWith('+') && !line.startsWith('+++') ? 'text-green-400 block' :
                      line.startsWith('-') && !line.startsWith('---') ? 'text-red-400 block' :
                      line.startsWith('@@') ? 'text-monastery-lantern block' :
                      'text-monastery-text-secondary block'
                    }
                  >
                    {line}
                  </span>
                ))}
              </code>
            ) : (
              <code className="text-xs font-mono text-monastery-text-primary">
                {code}
                {isUnclosed && <span className="text-monastery-text-muted animate-pulse">▊</span>}
              </code>
            )}
          </pre>
        </div>
      );
    });
  };

  return (
    <div className="flex flex-col h-full bg-monastery-dark-surface relative overflow-hidden">
      {/* Chat header — session switcher (sessions belong to the chat, not the file tree) */}
      {onSelectSession && (
        <div className="relative z-20 flex items-center gap-1 px-3 py-1.5 shrink-0">
          <div className="relative min-w-0">
            <button
              onClick={() => setSessionMenuOpen(o => !o)}
              className="flex items-center gap-1.5 px-2 py-1 max-w-full hover:bg-monastery-dark-tertiary rounded-md transition-colors text-xs text-monastery-text-secondary"
              title="Switch chat session"
            >
              <MessageSquare size={13} className="shrink-0" />
              <span className="truncate">
                {sessions.find(s => s.id === currentSessionId)?.title || 'New session'}
              </span>
              <ChevronDown size={12} className="text-monastery-text-muted shrink-0" />
            </button>
            {sessionMenuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setSessionMenuOpen(false)} />
                <div className="absolute top-full left-0 mt-1 w-72 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl z-20 py-1 max-h-80 overflow-y-auto">
                  {onCreateSession && (
                    <>
                      <button
                        onClick={() => { onCreateSession(); setSessionMenuOpen(false); }}
                        className="w-full text-left px-3 py-2 text-sm text-monastery-lantern hover:bg-monastery-dark-tertiary transition-colors flex items-center gap-2"
                      >
                        <Plus size={14} /> New Session
                      </button>
                      {sessions.length > 0 && <div className="border-t border-monastery-dark-border my-1" />}
                    </>
                  )}
                  {sessions.map(session => (
                    <div
                      key={session.id}
                      onClick={() => { onSelectSession(session.id); setSessionMenuOpen(false); }}
                      className={`group flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors ${
                        currentSessionId === session.id
                          ? 'bg-monastery-dark-tertiary text-monastery-text-primary'
                          : 'text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary'
                      }`}
                    >
                      <MessageSquare size={14} className="shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm truncate">{session.title}</div>
                        <div className="text-xs text-monastery-text-muted">
                          {formatSessionDate(session.updated_at)}
                          {session.message_count > 0 && ` · ${session.message_count} msgs`}
                        </div>
                      </div>
                      {onDeleteSession && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onDeleteSession(session.id); }}
                          className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/20 rounded transition-all shrink-0"
                          title="Delete session"
                        >
                          <Trash2 size={12} className="text-red-400" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          {onCreateSession && (
            <button
              onClick={onCreateSession}
              className="p-1 hover:bg-monastery-dark-tertiary rounded-md transition-colors text-monastery-text-secondary hover:text-monastery-text-primary shrink-0"
              title="New session"
            >
              <Plus size={14} />
            </button>
          )}

        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 relative z-10">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <div className="text-center max-w-lg px-6">
              {/* Monastery Logo */}
              <img
                src={isDarkTheme(theme) ? '/images/logoDark.svg' : '/images/logoLight.svg'}
                alt="Monastery"
                className="w-16 h-16 mx-auto mb-6"
              />

              <h1 className="text-2xl font-semibold text-monastery-text-primary mb-2">
                Welcome to Monastery
              </h1>
              <p className="text-sm text-monastery-text-secondary mb-2">
                AI's self-hosted sanctuary for coding.
              </p>
              <p className="text-xs text-monastery-text-muted mb-8 max-w-sm mx-auto leading-relaxed">
                Describe a website or small web app — it appears in the live preview as it's built.
              </p>

              {/* Quick Start Suggestions */}
              <div className="grid grid-cols-2 gap-2 text-left max-w-sm mx-auto">
                <button
                  onClick={() => onSendMessage('Build a landing page for a local bakery: hero section, menu, opening hours, and a contact form')}
                  className="p-3 bg-monastery-dark-bg rounded-xl text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-all border border-monastery-dark-border hover:border-monastery-pine text-left"
                >
                  <div className="font-medium text-monastery-text-primary mb-0.5">Website</div>
                  A landing page for a local bakery
                </button>
                <button
                  onClick={() => onSendMessage('Build a to-do app that saves tasks in the browser (localStorage), with filters for all / active / done')}
                  className="p-3 bg-monastery-dark-bg rounded-xl text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-all border border-monastery-dark-border hover:border-monastery-pine text-left"
                >
                  <div className="font-medium text-monastery-text-primary mb-0.5">Web App</div>
                  A to-do app that saves in the browser
                </button>
                <button
                  // Planning belongs in Discuss mode — switch and prefill rather than sending in Build.
                  onClick={() => {
                    onChangeChatMode?.('discuss');
                    setInputValue('Help me plan a personal portfolio site — which pages and sections should it have?');
                    textareaRef.current?.focus();
                  }}
                  className="p-3 bg-monastery-dark-bg rounded-xl text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-all border border-monastery-dark-border hover:border-monastery-pine text-left"
                >
                  <div className="font-medium text-monastery-text-primary mb-0.5">Plan first</div>
                  Talk through a site before building it
                </button>
                <button
                  // Deploying is a real flow (History & Ship → wizard), not a chat request —
                  // point first-time users at the actual door.
                  onClick={() => window.dispatchEvent(new CustomEvent('monastery:open-source-ship'))}
                  className="p-3 bg-monastery-dark-bg rounded-xl text-xs text-monastery-text-secondary hover:bg-monastery-dark-tertiary hover:text-monastery-text-primary transition-all border border-monastery-dark-border hover:border-monastery-pine text-left"
                >
                  <div className="font-medium text-monastery-text-primary mb-0.5">Deploy 🚀</div>
                  Ship this to your homelab (History & Ship)
                </button>
              </div>

              {/* First Steps Hint */}
              {!activeEndpoint && (
                <div className="mt-8 p-3 bg-amber-400/10 border border-amber-400/20 rounded-xl max-w-sm mx-auto">
                  <p className="text-xs text-amber-300 font-medium mb-1">First step</p>
                  <p className="text-xs text-amber-200/80">
                    Click <strong>No LLM connected</strong> in the top bar or open{' '}
                    <strong>Settings → LLM Endpoints</strong> to connect your AI backend.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            // Activity chatter (context pulls, recovery steps) renders as a slim inline row,
            // not a bubble — the conversation stays about the conversation.
            if (message.kind === 'activity') {
              return (
                <div key={message.id} className="flex justify-start">
                  <div className="px-2 py-0.5 text-[11px] text-monastery-text-muted leading-relaxed">
                    {renderInline(message.content)}
                  </div>
                </div>
              );
            }
            // Compact timestamp: time-of-day for today's messages, date + time for older ones.
            // Hidden when the timestamp is missing/unparseable (e.g. a malformed session row).
            const ts = new Date(message.timestamp);
            const hasTime = Number.isFinite(ts.getTime());
            const isToday = hasTime && ts.toDateString() === new Date().toDateString();
            const timeLabel = !hasTime
              ? null
              : isToday
              ? ts.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
              : ts.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
            return (
            <div
              key={message.id}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                  message.role === 'user'
                    ? 'bg-monastery-pine text-white'
                    : message.role === 'system'
                    ? 'bg-monastery-dark-tertiary text-center'
                    : 'bg-monastery-dark-bg'
                }`}
              >
                {/* Discuss-mode marker on user messages — these never change files */}
                {message.role === 'user' && message.mode === 'discuss' && (
                  <div className="flex mb-1.5">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-white/15 font-medium">
                      <Lightbulb size={10} /> Discuss
                    </span>
                  </div>
                )}
                {message.attachments && message.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2">
                    {message.attachments.map((attachment, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-monastery-dark-tertiary rounded text-xs"
                      >
                        <Paperclip size={12} />
                        {attachment.name}
                      </span>
                    ))}
                  </div>
                )}
                {/* Reasoning window for assistant messages */}
                {message.role === 'assistant' && message.reasoning && showReasoning && (
                  <ReasoningWindow reasoning={message.reasoning} />
                )}
                <div className={`text-sm ${message.role === 'system' ? 'text-monastery-text-secondary' : ''}`}>
                  {renderContent(message.content, message.id, message.role === 'assistant', message.mode === 'discuss')}
                </div>
                {/* Discuss → Build hand-off: implement the plan this reply laid out */}
                {onBuildPlan && !isGenerating && isPlanMessage(message) && (
                  <div className="mt-2">
                    <button
                      onClick={() => onBuildPlan(message.content)}
                      className="flex items-center gap-1.5 px-3 py-1 text-xs bg-monastery-pine hover:bg-monastery-forest text-white rounded-lg transition-colors font-medium"
                      title="Switch to Build mode and implement this plan"
                    >
                      <Hammer size={12} /> Build this plan
                    </button>
                  </div>
                )}
                {/* Per-file diff cards on AI-change feedback messages */}
                {message.fileChanges && message.fileChanges.map(change => (
                  <DiffCard key={change.path} change={change} />
                ))}
                {/* Token usage (when the endpoint reports it) and generation speed for the turn. */}
                {message.role === 'assistant' && (message.usage?.total_tokens || message.usage?.tokens_per_second) ? (
                  <UsageLine usage={message.usage} />
                ) : null}
                {/* Manual Continue button — the reply is still cut off after the server's automatic
                    continuations (or the user hit Stop). */}
                {message.role === 'assistant' && message.truncated && !isGenerating && onContinue && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      onClick={() => onContinue(message.id)}
                      className="flex items-center gap-1.5 px-3 py-1 text-xs bg-monastery-lantern text-monastery-dark-bg hover:opacity-90 rounded-lg transition-opacity font-medium"
                    >
                      ⏵ Continue generating
                    </button>
                    <span className="text-xs text-monastery-text-muted">
                      The reply was cut off before it finished
                    </span>
                  </div>
                )}
                {/* Revert button on commit markers */}
                {message.role === 'system' && message.model && (
                  <button
                    onClick={() => handleRevert(message.model!)}
                    disabled={revertingId === message.model}
                    className="mt-2 flex items-center gap-1.5 px-3 py-1 text-xs bg-monastery-dark-surface hover:bg-monastery-lantern hover:text-monastery-dark-bg rounded-lg transition-colors disabled:opacity-50 mx-auto"
                  >
                    <RotateCcw size={12} />
                    {revertingId === message.model ? 'Reverting...' : (message.revertLabel || 'Revert to this snapshot')}
                  </button>
                )}
                {/* Timestamp footer on every message */}
                {timeLabel && (
                  <div
                    className={`mt-1 text-[11px] leading-none ${
                      message.role === 'user'
                        ? 'text-white/50 text-right'
                        : message.role === 'system'
                        ? 'text-monastery-text-muted text-center'
                        : 'text-monastery-text-muted'
                    }`}
                    title={ts.toLocaleString()}
                  >
                    {timeLabel}
                  </div>
                )}
              </div>
            </div>
            );
          })
        )}
        
        {isGenerating && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-monastery-dark-surface border border-monastery-dark-border">
              <div className="flex items-center gap-2">
                <Spinner size={28} />
                <span className="text-monastery-text-muted text-sm">Contemplating...</span>
              </div>
            </div>
          </div>
        )}
        
        <div ref={messagesEndRef} />
      </div>

      {/* Input — no rule above it; the inset field carries its own edge */}
      <form onSubmit={handleSubmit} className="p-4 pt-2">
        {/* Composer toolbar: a "Context" popover holds the registry-driven skills so new ones
            never widen this row; active ones surface as removable chips. The Build/Discuss mode
            selector sits at the right. */}
        <div className="flex items-center flex-wrap gap-1.5 mb-2">
          {/* Context popover */}
          {contextToggles.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setContextMenuOpen(o => !o)}
                className={pill(false)}
                title="Context & behavior options"
              >
                <SlidersHorizontal size={12} /> Context
              </button>
              {contextMenuOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setContextMenuOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-1 w-80 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg shadow-xl z-30 py-1">
                    {contextToggles.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        role="switch"
                        aria-checked={t.active}
                        onClick={() => t.onToggle(!t.active)}
                        className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-monastery-dark-tertiary transition-colors"
                      >
                        <span className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          t.active ? 'bg-monastery-pine border-monastery-pine text-white' : 'border-monastery-dark-border'
                        }`}>
                          {t.active && <Check size={11} />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm text-monastery-text-primary">{t.label}</span>
                          <span className="block text-xs text-monastery-text-muted">{t.description}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Active context chips (click to remove) */}
          {contextToggles.filter(t => t.active && t.showChip !== false).map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => t.onToggle(false)}
              className={pill(true)}
              title={`${t.description} — click to disable`}
            >
              {t.label} <X size={10} />
            </button>
          ))}

          {/* Mode selector — Build changes files; Discuss answers and plans without touching them */}
          {onChangeChatMode && (
            <div className="ml-auto flex rounded-md border border-monastery-dark-border overflow-hidden" role="radiogroup" aria-label="Chat mode">
              {([
                { mode: 'build' as const, label: 'Build', icon: <Hammer size={11} />, title: 'Build — the assistant writes and edits project files' },
                { mode: 'discuss' as const, label: 'Discuss', icon: <Lightbulb size={11} />, title: 'Discuss — ask questions and plan; nothing is written to files' },
              ]).map(opt => (
                <button
                  key={opt.mode}
                  type="button"
                  role="radio"
                  aria-checked={chatMode === opt.mode}
                  onClick={() => onChangeChatMode(opt.mode)}
                  title={opt.title}
                  className={`flex items-center gap-1 px-2 py-0.5 text-[11px] transition-colors ${
                    chatMode === opt.mode
                      ? 'bg-monastery-lantern text-monastery-dark-bg font-medium'
                      : 'bg-monastery-dark-surface text-monastery-text-secondary hover:text-monastery-text-primary'
                  }`}
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {attachments.map((attachment, index) => (
              <div
                key={index}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-monastery-dark-surface border border-monastery-dark-border rounded-lg text-sm"
              >
                <Paperclip size={14} className="text-monastery-text-muted" />
                <span>{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => removeAttachment(index)}
                  className="hover:text-monastery-lantern transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        
        <div className="flex items-end gap-2">
          <label className="p-2 hover:bg-monastery-dark-tertiary rounded-lg transition-colors cursor-pointer">
            <Paperclip size={20} className="text-monastery-text-secondary" />
            <input
              type="file"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>
          
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              !activeEndpoint
                ? "Connect an LLM endpoint to start chatting"
                : chatMode === 'discuss'
                ? "Ask a question or plan a change — nothing is written to files (Shift+Enter for new line)"
                : "Describe what to build or change… (Shift+Enter for new line)"
            }
            disabled={!activeEndpoint && messages.length === 0}
            rows={1}
            style={{ maxHeight: MAX_INPUT_HEIGHT }}
            className="flex-1 bg-monastery-dark-bg border border-monastery-dark-border rounded-xl px-4 py-3 text-sm resize-y overflow-y-auto focus:outline-none focus:border-monastery-pine transition-colors"
          />
          
          {isGenerating ? (
            <button
              type="button"
              onClick={onStopGeneration}
              className="p-3 bg-status-error hover:bg-red-600 text-white rounded-xl transition-colors"
              title="Stop generation"
            >
              <StopCircle size={20} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputValue.trim() && attachments.length === 0}
              className="p-3 bg-monastery-pine hover:bg-monastery-forest disabled:bg-monastery-dark-tertiary disabled:text-monastery-text-muted text-white rounded-xl transition-colors"
              title="Send message"
            >
              <Send size={20} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
