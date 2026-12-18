import { generateUUID } from '@/lib/uuid';
import { t } from '@/lib/i18n';

export interface AgentSession {
  id: string;
  name: string;
}

export const AGENT_SESSIONS_STORAGE_KEY = 'nova-agent-sessions';
export const AGENT_ACTIVE_SESSION_STORAGE_KEY = 'nova-agent-active-session';
export const AGENT_SESSIONS_UPDATED_EVENT = 'nova-agent-sessions-updated';
const ACTIVITY_KEY = 'nova-agent-session-activity';
const DEFAULT_SESSION_ID = 'default';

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

  const defaultSession = unique.get(DEFAULT_SESSION_ID) || getDefaultSession();
  const otherSessions = [...unique.values()].filter(session => session.id !== DEFAULT_SESSION_ID);
  return [defaultSession, ...otherSessions];
}

function getStoredSessions(): AgentSession[] {
  const storage = getStorage();
  if (!storage) return [getDefaultSession()];

  try {
    const raw = storage.getItem(AGENT_SESSIONS_STORAGE_KEY);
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
    storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    window.dispatchEvent(new Event(AGENT_SESSIONS_UPDATED_EVENT));
  } catch {
    // Keep the in-memory registry usable when storage is unavailable.
  }
}

export function listAgentSessions(): AgentSession[] {
  return getStoredSessions();
}

export function createDraftAgentSessionId(): string {
  return generateUUID();
}

export function isAgentSessionStored(id: string): boolean {
  return listAgentSessions().some(session => session.id === id);
}

function readActivity(): Record<string, unknown> {
  try {
    const activity: unknown = JSON.parse(getStorage()?.getItem(ACTIVITY_KEY) || '{}');
    return activity && typeof activity === 'object' && !Array.isArray(activity) ? activity as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function getAgentSessionActivity(id: string): number {
  const timestamp = readActivity()[id];
  return typeof timestamp === 'number' ? timestamp : 0;
}

function saveActivity(id: string, timestamp?: number): void {
  const activity = readActivity();
  if (timestamp === undefined) delete activity[id];
  else activity[id] = timestamp;
  try {
    getStorage()?.setItem(ACTIVITY_KEY, JSON.stringify(activity));
  } catch {
    // Session history remains usable even if activity timestamps cannot be saved.
  }
}

export function materializeAgentSession(id: string, title: string): AgentSession {
  const sessions = getStoredSessions();
  const existing = sessions.find(session => session.id === id);
  const normalizedTitle = Array.from(title.replace(/\s+/g, ' ').trim());
  const name = normalizedTitle.slice(0, 24).join('') || t('agent.sessionsNewName');
  const session = existing ?? { id, name: normalizedTitle.length > 24 ? `${name}…` : name };
  saveActivity(id, Date.now());
  if (!existing) saveSessions([...sessions, session]);
  setActiveAgentSessionId(id);
  return session;
}

export function createAgentSession(name = t('agent.sessionsNewName')): AgentSession {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error(t('agent.sessionsEmptyNameError'));

  const session = { id: generateUUID(), name: normalizedName };
  saveActivity(session.id, Date.now());
  saveSessions([...getStoredSessions(), session]);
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
  return true;
}

export function deleteAgentSession(id: string): boolean {
  if (id === DEFAULT_SESSION_ID) return false;

  const sessions = getStoredSessions();
  if (!sessions.some(session => session.id === id)) return false;
  const wasActive = getActiveAgentSessionId() === id;

  saveActivity(id);
  saveSessions(sessions.filter(session => session.id !== id));
  if (wasActive) setActiveAgentSessionId(DEFAULT_SESSION_ID);
  return true;
}

export function getActiveAgentSessionId(): string {
  const storage = getStorage();
  if (!storage) return DEFAULT_SESSION_ID;

  try {
    const activeId = storage.getItem(AGENT_ACTIVE_SESSION_STORAGE_KEY);
    if (!activeId || !getStoredSessions().some(session => session.id === activeId)) {
      return DEFAULT_SESSION_ID;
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
    storage.setItem(AGENT_ACTIVE_SESSION_STORAGE_KEY, id);
    window.dispatchEvent(new Event(AGENT_SESSIONS_UPDATED_EVENT));
    return true;
  } catch {
    return false;
  }
}
