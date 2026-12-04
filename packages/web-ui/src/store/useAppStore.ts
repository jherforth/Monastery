import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppState, Message, LLMEndpoint, Project, Session, SnapshotSummary, SnapshotDetail } from '../types';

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
  setTheme: (theme: 'monastery-dark' | 'scriptorium-light') => void;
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
      
      setTheme: (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        set({ theme });
      },
      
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
      version: 2,
      // v0 → v1: open the preview pane once for existing users, who all have
      // previewCollapsed: true persisted from when collapsed was the default.
      // v1 → v2: Preview became the primary pane — hide the editor once (Code toggle reopens it).
      migrate: (persisted: any, version) => {
        if (!persisted) return persisted;
        let next = persisted;
        if (version < 1) next = { ...next, previewCollapsed: false };
        if (version < 2) next = { ...next, editorCollapsed: true };
        return next;
      },
      partialize: (state) => ({
        theme: state.theme,
        paneLayout: state.paneLayout,
        sidebarCollapsed: state.sidebarCollapsed,
        previewCollapsed: state.previewCollapsed,
        editorCollapsed: state.editorCollapsed,
        selectedModelId: state.selectedModelId,
        leanContext: state.leanContext,
        endpoints: state.endpoints,
      }),
    }
  )
);
