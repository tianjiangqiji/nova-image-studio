import { generateUUID } from '@/lib/uuid';
import { t } from '@/lib/i18n';

export interface AgentSession {
  id: string;
  name: string;
}

const SESSIONS_KEY = 'nova-agent-sessions';
const SESSION_ACTIVITY_KEY = 'nova-agent-session-activity';
const ACTIVE_SESSION_KEY = 'nova-agent-active-session';
export const DEFAULT_SESSION_ID = 'default';
export const AGENT_SESSIONS_UPDATED_EVENT = 'nova-agent-sessions-updated';

export interface AgentSessionActivity {
  createdAt: number;
  updatedAt: number;
}

function getSessionActivityMap(): Record<string, AgentSessionActivity> {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const value: unknown = JSON.parse(storage.getItem(SESSION_ACTIVITY_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, AgentSessionActivity>
      : {};
  } catch {
    return {};
  }
}

export function getAgentSessionActivity(id: string): AgentSessionActivity {
  return getSessionActivityMap()[id] || { createdAt: 0, updatedAt: 0 };
}

function touchSessionActivity(id: string): void {
  const storage = getStorage();
  if (!storage) return;
  const activity = getSessionActivityMap();
  const previous = activity[id];
  const now = Date.now();
  activity[id] = { createdAt: previous?.createdAt || now, updatedAt: now };
  try { storage.setItem(SESSION_ACTIVITY_KEY, JSON.stringify(activity)); } catch { /* storage is best effort */ }
}

function notifySessionsUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new Event(AGENT_SESSIONS_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

function getDefaultSession(): AgentSession {
  return { id: DEFAULT_SESSION_ID, name: t('agent.sessionsDefaultName') };
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cloneSession(session: AgentSession): AgentSession {
  return { id: session.id, name: session.name };
}

function normalizeSessions(values: unknown[]): AgentSession[] {
  const unique = new Map<string, AgentSession>();
  for (const value of values) {
    if (!isAgentSession(value) || unique.has(value.id)) continue;
    unique.set(value.id, cloneSession(value));
  }

  const sessions = [...unique.values()];
  if (sessions.length === 0) return [getDefaultSession()];
  // 默认会话不再强制补回：删掉后就从列表消失，由删除方负责新建会话。
  const defaultSession = unique.get(DEFAULT_SESSION_ID);
  if (!defaultSession) return sessions;
  return [defaultSession, ...sessions.filter(session => session.id !== DEFAULT_SESSION_ID)];
}

function getStoredSessions(): AgentSession[] {
  const storage = getStorage();
  if (!storage) return [getDefaultSession()];

  try {
    const raw = storage.getItem(SESSIONS_KEY);
    if (!raw) return [getDefaultSession()];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [getDefaultSession()];
    return normalizeSessions(parsed);
  } catch {
    return [getDefaultSession()];
  }
}

function isAgentSession(value: unknown): value is AgentSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Record<string, unknown>;
  return typeof session.id === 'string' && session.id.length > 0
    && typeof session.name === 'string' && session.name.length > 0;
}

function saveSessions(sessions: AgentSession[]): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Keep the in-memory registry usable when storage is unavailable.
  }
}

export function listAgentSessions(): AgentSession[] {
  return getStoredSessions();
}

/** 新建会话（发送前）使用的临时挂起 id：不写入会话列表，刷新即消失。 */
export function createDraftAgentSessionId(): string {
  return generateUUID();
}

/** 该 id 是否已经是持久化会话。 */
export function isAgentSessionStored(id: string): boolean {
  return getStoredSessions().some(session => session.id === id);
}

/** 取用户输入的前一部分作为会话标题。 */
export function deriveAgentSessionTitle(text: string, maxLength = 24): string {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return t('agent.sessionsNewName');
  const chars = Array.from(normalized);
  if (chars.length <= maxLength) return normalized;
  return `${chars.slice(0, maxLength).join('').trim()}…`;
}

export function createAgentSession(name = t('agent.sessionsNewName')): AgentSession {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error(t('agent.sessionsEmptyNameError'));

  const session = { id: generateUUID(), name: normalizedName };
  saveSessions([...getStoredSessions(), session]);
  touchSessionActivity(session.id);
  notifySessionsUpdated();
  return session;
}

/**
 * 挂起会话在收到第一条消息时落库并激活：
 * 标题取消息内容的前一部分；已存在的会话直接返回。
 */
export function materializeAgentSession(id: string, titleSource: string): AgentSession | null {
  if (!id) return null;
  const sessions = getStoredSessions();
  const existing = sessions.find(session => session.id === id);
  if (existing) {
    touchSessionActivity(id);
    notifySessionsUpdated();
    return existing;
  }

  const session: AgentSession = { id, name: deriveAgentSessionTitle(titleSource) };
  saveSessions([...sessions, session]);
  touchSessionActivity(id);
  setActiveAgentSessionId(id);
  notifySessionsUpdated();
  return session;
}

export function renameAgentSession(id: string, name: string): boolean {
  const normalizedName = name.trim();
  if (!normalizedName) return false;

  const sessions = getStoredSessions();
  const index = sessions.findIndex(session => session.id === id);
  if (index < 0) return false;

  const renamed = sessions.map(session => session.id === id ? { ...session, name: normalizedName } : session);
  saveSessions(renamed);
  touchSessionActivity(id);
  notifySessionsUpdated();
  return true;
}

export function deleteAgentSession(id: string): boolean {
  const sessions = getStoredSessions();
  if (!sessions.some(session => session.id === id)) return false;
  const wasActive = getActiveAgentSessionId() === id;
  const remaining = sessions.filter(session => session.id !== id);

  saveSessions(remaining);
  try {
    const activity = getSessionActivityMap();
    delete activity[id];
    getStorage()?.setItem(SESSION_ACTIVITY_KEY, JSON.stringify(activity));
  } catch { /* storage is best effort */ }
  if (wasActive) {
    const next = remaining[0];
    if (next) {
      setActiveAgentSessionId(next.id);
    } else {
      try {
        getStorage()?.removeItem(ACTIVE_SESSION_KEY);
      } catch {
        // 存储不可用时保持内存行为一致
      }
    }
  }
  notifySessionsUpdated();
  return true;
}

export function getActiveAgentSessionId(): string {
  const storage = getStorage();
  if (!storage) return DEFAULT_SESSION_ID;

  try {
    const sessions = getStoredSessions();
    const fallback = sessions[0]?.id ?? DEFAULT_SESSION_ID;
    const activeId = storage.getItem(ACTIVE_SESSION_KEY);
    if (!activeId || !sessions.some(session => session.id === activeId)) {
      return fallback;
    }
    return activeId;
  } catch {
    return DEFAULT_SESSION_ID;
  }
}

export function setActiveAgentSessionId(id: string): boolean {
  if (typeof id !== 'string' || id.length === 0) return false;
  if (!getStoredSessions().some(session => session.id === id)) return false;

  const storage = getStorage();
  if (!storage) return false;

  try {
    storage.setItem(ACTIVE_SESSION_KEY, id);
    notifySessionsUpdated();
    return true;
  } catch {
    return false;
  }
}
