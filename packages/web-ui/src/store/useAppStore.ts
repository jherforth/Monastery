import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppState, Message, LLMEndpoint, Project, Session, SnapshotSummary, SnapshotDetail } from '../types';
import { ThemeId, ThemeMode, DEFAULT_THEME, isThemeId, themeById, applyThemeAttr } from '../lib/themes';

/** What the chat shows under and inside replies (Settings → Chat). All on by default. */
export interface ChatDisplay {
  tokens: boolean;
  speed: boolean;
  firstToken: boolean;
  reasoning: boolean;
}

const defaultChatDisplay: ChatDisplay = { tokens: true, speed: true, firstToken: true, reasoning: true };

// Chat + Preview is the default workspace (the editor opens from the top-bar Code toggle), so
// the chat gets a comfortable share and the preview takes the rest.
const defaultLayout = {
  chat: 35,
  editor: 30,
  preview: 35,
};

interface AppStore extends AppState {
  // Snapshot state
  currentSnapshots: SnapshotSummary[];
  selectedSnapshot: SnapshotDetail | null;
  isCreatingSnapshot: boolean;
  isRestoring: boolean;
  
  // Actions
  setCurrentProject: (project: Project | null) => void;
  setCurrentSession: (session: Session | null) => void;
  addMessage: (message: Message) => void;
  updateEndpoint: (endpoint: LLMEndpoint) => void;
  setActiveEndpoint: (endpoint: { id: string; name: string } | null) => void;
  setTheme: (theme: ThemeId) => void;
  /** The last theme used in each mode, so the top bar's sun/moon flips back to it. */
  lastThemeByMode: Record<ThemeMode, ThemeId>;
  /** Flip between the last dark and the last light theme. */
  toggleThemeMode: () => void;
  chatDisplay: ChatDisplay;
  setChatDisplay: (patch: Partial<ChatDisplay>) => void;
  toggleSidebar: () => void;
  togglePreview: () => void;
  /** The code editor pane has its own visibility, independent of the file-tree sidebar. */
  editorCollapsed: boolean;
  toggleEditor: () => void;
  /** The user's chosen model id (validated against the live model list before use). */
  selectedModelId: string | null;
  setSelectedModelId: (id: string | null) => void;
  /** Lean context: keep the harness's own notes (wrote / edit failed / errors) out of the
   *  model's context — for small local models short on context. Off = notes are sent. */
  leanContext: boolean;
  setLeanContext: (on: boolean) => void;
  updatePaneLayout: (layout: { chat: number; editor: number; preview: number }) => void;
  setResourceUsage: (usage: { cpu: number; memory: number; gpu?: number }) => void;
  
  // Snapshot actions
  setCurrentSnapshots: (snapshots: SnapshotSummary[]) => void;
  setSelectedSnapshot: (snapshot: SnapshotDetail | null) => void;
  setCreatingSnapshot: (creating: boolean) => void;
  setRestoring: (restoring: boolean) => void;
  lastRestoredSnapshotId: string | null;
  setLastRestoredSnapshotId: (id: string | null) => void;
}

export const useAppStore = create<AppStore>()(
  persist(
    (set) => ({
      // Initial state
      currentProject: null,
      sessions: [],
      currentSession: null,
      endpoints: [],
      activeEndpoint: null,
      resourceUsage: null,
      integrations: [],
      theme: 'monastery-dark',
      sidebarCollapsed: true,
      // Preview open by default — app generation is the product, so the running app is
      // visible from the first response. Code is a toggle, not a default pane.
      previewCollapsed: false,
      editorCollapsed: true,
      paneLayout: defaultLayout,
      
      // Snapshot initial state
      currentSnapshots: [],
      selectedSnapshot: null,
      isCreatingSnapshot: false,
      isRestoring: false,

      // Actions
      setCurrentProject: (project) => set({ currentProject: project }),
      
      setCurrentSession: (session) => set({ currentSession: session }),
      
      addMessage: (message) => set((state) => {
        if (!state.currentSession) return state;
        
        const updatedSession = {
          ...state.currentSession,
          messages: [...state.currentSession.messages, message],
          updatedAt: Date.now(),
        };
        
        return {
          currentSession: updatedSession,
          sessions: state.sessions.map(s => 
            s.id === updatedSession.id ? updatedSession : s
          ),
        };
      }),
      
      updateEndpoint: (endpoint) => set((state) => ({
        endpoints: state.endpoints.map(e => 
          e.id === endpoint.id ? endpoint : e
        ),
        activeEndpoint: state.activeEndpoint?.id === endpoint.id ? endpoint : state.activeEndpoint,
      })),
      
      setActiveEndpoint: (endpoint) => set({
        activeEndpoint: endpoint ? {
          id: endpoint.id,
          name: endpoint.name,
          url: '',
          status: 'connected' as const,
          isLocal: false,
          priority: 1,
        } : null,
      }),
      
      // The attribute is set before the state update, so anything reacting to the new theme
      // (the code editor reads CSS variables) already sees its colours.
      setTheme: (theme) => {
        applyThemeAttr(theme);
        set((state) => ({ theme, lastThemeByMode: { ...state.lastThemeByMode, [themeById(theme).mode]: theme } }));
      },
      lastThemeByMode: { ...DEFAULT_THEME },
      toggleThemeMode: () => {
        const { theme, lastThemeByMode, setTheme } = useAppStore.getState();
        setTheme(lastThemeByMode[themeById(theme).mode === 'dark' ? 'light' : 'dark']);
      },
      chatDisplay: defaultChatDisplay,
      setChatDisplay: (patch) => set((state) => ({ chatDisplay: { ...state.chatDisplay, ...patch } })),
      
      toggleSidebar: () => set((state) => ({ 
        sidebarCollapsed: !state.sidebarCollapsed 
      })),
      
      togglePreview: () => set((state) => ({
        previewCollapsed: !state.previewCollapsed
      })),

      toggleEditor: () => set((state) => ({
        editorCollapsed: !state.editorCollapsed
      })),

      selectedModelId: null,
      setSelectedModelId: (id) => set({ selectedModelId: id }),

      leanContext: false,
      setLeanContext: (on) => set({ leanContext: on }),

      updatePaneLayout: (layout) => set({ paneLayout: layout }),
      
      setResourceUsage: (usage) => set((state) => ({
        resourceUsage: {
          ...state.resourceUsage,
          ...usage,
        },
      })),
      
      // Snapshot actions
      setCurrentSnapshots: (snapshots) => set({ currentSnapshots: snapshots }),
      
      setSelectedSnapshot: (snapshot) => set({ selectedSnapshot: snapshot }),
      
      setCreatingSnapshot: (creating) => set({ isCreatingSnapshot: creating }),
      
      setRestoring: (restoring) => set({ isRestoring: restoring }),
      lastRestoredSnapshotId: null,
      setLastRestoredSnapshotId: (id) => set({ lastRestoredSnapshotId: id }),
    }),
    {
      name: 'monastery-storage',
      version: 3,
      // v0 → v1: open the preview pane once for existing users, who all have
      // previewCollapsed: true persisted from when collapsed was the default.
      // v1 → v2: Preview became the primary pane — hide the editor once (Code toggle reopens it).
      // v2 → v3: more themes — an id this build doesn't know falls back to the default.
      migrate: (persisted: any, version) => {
        if (!persisted) return persisted;
        let next = persisted;
        if (version < 1) next = { ...next, previewCollapsed: false };
        if (version < 2) next = { ...next, editorCollapsed: true };
        if (version < 3 && !isThemeId(next.theme)) next = { ...next, theme: DEFAULT_THEME.dark };
        return next;
      },
      // Older saved state lacks the newer keys; fill them from the defaults.
      merge: (persisted: any, current) => ({
        ...current,
        ...persisted,
        theme: isThemeId(persisted?.theme) ? persisted.theme : current.theme,
        lastThemeByMode: { ...current.lastThemeByMode, ...persisted?.lastThemeByMode },
        chatDisplay: { ...current.chatDisplay, ...persisted?.chatDisplay },
      }),
      // Apply the saved theme before first paint, not after React's first effect.
      onRehydrateStorage: () => (state) => { if (state) applyThemeAttr(state.theme); },
      partialize: (state) => ({
        theme: state.theme,
        lastThemeByMode: state.lastThemeByMode,
        chatDisplay: state.chatDisplay,
        paneLayout: state.paneLayout,
        sidebarCollapsed: state.sidebarCollapsed,
        previewCollapsed: state.previewCollapsed,
        editorCollapsed: state.editorCollapsed,
        selectedModelId: state.selectedModelId,
        // The chosen LLM endpoint survives a reload; App re-checks it against the live list.
        activeEndpoint: state.activeEndpoint,
        leanContext: state.leanContext,
        endpoints: state.endpoints,
      }),
    }
  )
);
