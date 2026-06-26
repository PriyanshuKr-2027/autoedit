import { create } from 'zustand';

export interface EditStep {
  id: string;
  type: string;
  description: string;
  enabled?: boolean;
  actionData?: any;
}

export interface EditPlan {
  id: string;
  steps: EditStep[];
  rawPlan?: any;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  plan?: EditPlan;
}

export interface Session {
  id: string;
  name: string;
  messages: Message[];
}

interface AgentState {
  mode: 'plan' | 'edit';
  sessions: Session[];
  activeSessionId: string;
  isStreaming: boolean;
  transcripts: Record<string, any>;
  setMode: (mode: 'plan' | 'edit') => void;
  addMessage: (message: Omit<Message, 'id' | 'timestamp'> & { id?: string; timestamp?: string }) => void;
  createSession: (name?: string) => void;
  selectSession: (id: string) => void;
  setStreaming: (streaming: boolean) => void;
  deleteSession: (id: string) => void;
  clearMessages: () => void;
  updateActiveSessionLastMessage: (content: string, plan?: EditPlan) => void;
  setTranscript: (assetId: string, result: any) => void;
}

const defaultSessionId = 'session-1';

export const useAgentStore = create<AgentState>((set) => ({
  mode: 'plan',
  sessions: [
    {
      id: defaultSessionId,
      name: 'Session 1',
      messages: [],
    },
  ],
  activeSessionId: defaultSessionId,
  isStreaming: false,
  transcripts: {},

  setMode: (mode) => set({ mode }),

  addMessage: (msg) =>
    set((state) => {
      let currentSessionId = state.activeSessionId;
      let updatedSessions = [...state.sessions];

      if (updatedSessions.length === 0 || !currentSessionId) {
        const newSessionId = 'session-' + Date.now();
        const newSession: Session = {
          id: newSessionId,
          name: 'New Session',
          messages: [],
        };
        updatedSessions.push(newSession);
        currentSessionId = newSessionId;
      }

      const newMessage: Message = {
        id: msg.id || 'msg-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9),
        role: msg.role,
        content: msg.content,
        timestamp:
          msg.timestamp ||
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
        plan: msg.plan,
      };

      updatedSessions = updatedSessions.map((session) => {
        if (session.id === currentSessionId) {
          let name = session.name;
          if (
            (name === 'Session 1' || name === 'New Session') &&
            session.messages.length === 0 &&
            msg.role === 'user'
          ) {
            name = msg.content.substring(0, 20) + (msg.content.length > 20 ? '...' : '');
          }
          return {
            ...session,
            name,
            messages: [...session.messages, newMessage],
          };
        }
        return session;
      });

      return {
        sessions: updatedSessions,
        activeSessionId: currentSessionId,
      };
    }),

  createSession: (name) =>
    set((state) => {
      const newSessionId = 'session-' + Date.now();
      const newSession: Session = {
        id: newSessionId,
        name: name || `Session ${state.sessions.length + 1}`,
        messages: [],
      };
      return {
        sessions: [...state.sessions, newSession],
        activeSessionId: newSessionId,
      };
    }),

  selectSession: (id) => set({ activeSessionId: id }),

  setStreaming: (isStreaming) => set({ isStreaming }),

  deleteSession: (id) =>
    set((state) => {
      const remainingSessions = state.sessions.filter((s) => s.id !== id);
      let newActiveId = state.activeSessionId;
      if (newActiveId === id) {
        newActiveId = remainingSessions.length > 0 ? remainingSessions[0].id : '';
      }
      return {
        sessions: remainingSessions,
        activeSessionId: newActiveId,
      };
    }),

  clearMessages: () =>
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === state.activeSessionId ? { ...s, messages: [] } : s
      ),
    })),

  updateActiveSessionLastMessage: (content, plan) =>
    set((state) => {
      const updatedSessions = state.sessions.map((session) => {
        if (session.id === state.activeSessionId) {
          const messages = [...session.messages];
          if (messages.length > 0) {
            messages[messages.length - 1] = {
              ...messages[messages.length - 1],
              content,
              plan: plan || messages[messages.length - 1].plan,
            };
          }
          return { ...session, messages };
        }
        return session;
      });
      return { sessions: updatedSessions };
    }),

  setTranscript: (assetId, result) =>
    set((state) => ({
      transcripts: {
        ...state.transcripts,
        [assetId]: result,
      },
    })),
}));
