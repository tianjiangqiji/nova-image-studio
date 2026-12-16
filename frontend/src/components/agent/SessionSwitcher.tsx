'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { deleteAgentSessionDatabase } from '@/lib/agent-context-store';
import {
  AGENT_SESSIONS_UPDATED_EVENT,
  createAgentSession,
  createDraftAgentSessionId,
  deleteAgentSession,
  listAgentSessions,
  renameAgentSession,
  setActiveAgentSessionId,
  type AgentSession,
} from '@/lib/agent-sessions';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

export interface SessionSwitcherProps {
  activeSessionId: string;
  onSessionChange: (sessionId: string) => void | Promise<void>;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
}

type NameDialogState = { mode: 'rename'; session: AgentSession } | null;

export function SessionSwitcher({ activeSessionId, onSessionChange, mobileOpen, onMobileOpenChange }: SessionSwitcherProps) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<AgentSession[]>(() => listAgentSessions());
  const [nameDialog, setNameDialog] = useState<NameDialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgentSession | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [internalMobileOpen, setInternalMobileOpen] = useState(false);

  const isMobileOpen = mobileOpen !== undefined ? mobileOpen : internalMobileOpen;
  const setMobileOpenState = (open: boolean) => {
    if (onMobileOpenChange) onMobileOpenChange(open);
    else setInternalMobileOpen(open);
  };

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpenState(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen]);

  const refreshSessions = () => setSessions(listAgentSessions());

  // 挂起会话收到第一条消息后会被落库并改名，列表需要即时刷新
  useEffect(() => {
    const onSessionsUpdated = () => setSessions(listAgentSessions());
    window.addEventListener(AGENT_SESSIONS_UPDATED_EVENT, onSessionsUpdated);
    return () => window.removeEventListener(AGENT_SESSIONS_UPDATED_EVENT, onSessionsUpdated);
  }, []);

  const handleSessionChange = async (sessionId: string) => {
    if (busy || sessionId === activeSessionId) return;

    setBusy(true);
    try {
      await onSessionChange(sessionId);
    } finally {
      setBusy(false);
    }
  };

  /** 新建会话先挂起：不弹标题框、不写入记录，发首条消息后再落库 */
  const handleCreateSession = async () => {
    if (busy) return;
    const draftId = createDraftAgentSessionId();
    setMobileOpenState(false);
    await handleSessionChange(draftId);
  };

  const openRenameDialog = (session: AgentSession) => {
    setNameDraft(session.name);
    setNameDialog({ mode: 'rename', session });
  };

  const handleNameSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = nameDraft.trim();
    if (!name || !nameDialog || busy) return;

    setBusy(true);
    try {
      renameAgentSession(nameDialog.session.id, name);
      refreshSessions();
      setNameDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    const target = deleteTarget;
    if (!target || busy) return;

    setDeleteError(null);
    setBusy(true);
    const wasActive = target.id === activeSessionId;
    let fallbackId: string | null = null;
    let createdSessionId: string | null = null;
    try {
      if (wasActive) {
        const remaining = listAgentSessions().filter(session => session.id !== target.id);
        if (remaining.length === 0) {
          // 删掉最后一个会话（通常就是默认会话）时立刻补一个可用的新会话。
          const created = createAgentSession(t('agent.sessionsNewName'));
          createdSessionId = created.id;
          fallbackId = created.id;
        } else {
          fallbackId = remaining[0].id;
        }
        await onSessionChange(fallbackId);
        setActiveAgentSessionId(fallbackId);
      }
      await deleteAgentSessionDatabase(target.id);
      deleteAgentSession(target.id);
      refreshSessions();
      setDeleteTarget(null);
      setMobileOpenState(false);
    } catch {
      if (wasActive && fallbackId) {
        try { await onSessionChange(target.id); } catch { /* keep the deletion error visible */ }
        setActiveAgentSessionId(target.id);
      }
      if (createdSessionId) {
        deleteAgentSession(createdSessionId);
        try { await deleteAgentSessionDatabase(createdSessionId); } catch { /* best effort */ }
      }
      setDeleteError(t('agent.sessionsDeleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const renderSessionItems = (isMobile: boolean = false) => (
    sessions.map(session => {
      const isActive = session.id === activeSessionId;
      return (
        <div
          key={session.id}
          className={cn(
            'group flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] transition-colors',
            isActive
              ? 'bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] text-foreground font-medium'
              : 'text-muted-foreground hover:bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)] hover:text-foreground',
          )}
        >
          <button
            type="button"
            aria-current={isActive ? 'true' : undefined}
            disabled={busy || isActive}
            onClick={() => {
              void handleSessionChange(session.id);
              if (isMobile) setMobileOpenState(false);
            }}
            className="min-w-0 flex-1 truncate text-left"
          >
            <span className="flex items-center gap-2 truncate">
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full transition-colors',
                  isActive ? 'bg-primary' : 'bg-muted-foreground/35 group-hover:bg-muted-foreground/70',
                )}
              />
              <span className="truncate">
                {session.id === 'default' && (session.name === '默认会话' || session.name === 'Default Session')
                  ? t('agent.sessionsDefaultName')
                  : session.name}
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label={t('agent.sessionsRenameAria', { name: session.name })}
            title={t('agent.sessionsRenameTitle')}
            disabled={busy}
            onClick={() => openRenameDialog(session)}
            className="shrink-0 rounded p-1 text-muted-foreground/70 opacity-0 transition-opacity hover:bg-background/60 hover:text-foreground group-hover:opacity-100 focus:opacity-100 disabled:opacity-40"
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
            aria-label={t('agent.sessionsDeleteAria', { name: session.name })}
            title={t('common.delete')}
            disabled={busy}
            onClick={() => {
              setDeleteError(null);
              setDeleteTarget(session);
            }}
            className="shrink-0 rounded p-1 text-muted-foreground/70 opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 focus:opacity-100 disabled:opacity-40"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      );
    })
  );

  return (
    <>
      {/* 桌面端左侧导航栏内嵌历史记录 */}
      <div
        aria-label={t('agent.sessionsListAria')}
        className="hidden md:flex min-h-0 flex-1 flex-col px-3"
      >
        <div className="flex items-center justify-between px-1.5 pb-1.5">
          <span className="text-[11px] font-medium tracking-wide text-muted-foreground/80">
            {t('agent.sessionsTitle')}
          </span>
          <button
            type="button"
            title={t('agent.sessionsNewBtn')}
            aria-label={t('agent.sessionsNewBtn')}
            onClick={() => void handleCreateSession()}
            disabled={busy}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] hover:text-foreground disabled:opacity-40"
          >
            <Plus className="size-3.5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3">
          {renderSessionItems(false)}
        </div>
      </div>

      {/* 移动端抽屉侧边栏（由 Agent 顶栏左侧按钮触发打开） */}
      {isMobileOpen && typeof document !== 'undefined' && createPortal(
        <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={t('agent.sessionsDrawerAria')}>
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            onClick={() => setMobileOpenState(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-border bg-card/95 p-3 shadow-2xl backdrop-blur-xl animate-in slide-in-from-left duration-200">
            <div className="flex items-center justify-between border-b border-border/80 pb-2.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="size-4 text-primary" />
                <span className="text-sm font-semibold">{t('agent.sessionsManageTitle')}</span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  {sessions.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpenState(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label={t('agent.sessionsCloseDrawerAria')}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="py-2.5 border-b border-border/60">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-center gap-2 rounded-xl border-dashed border-primary/35 bg-primary/5 hover:bg-primary/10 hover:border-primary/50 text-primary font-medium shadow-xs transition-all"
                onClick={() => void handleCreateSession()}
                disabled={busy}
              >
                <Plus className="size-4" />
                {t('agent.sessionsNewBtn')}
              </Button>
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pt-2 pb-1">
              {renderSessionItems(true)}
            </div>
          </div>
        </div>,
        document.body
      )}

      <Dialog
        open={nameDialog !== null}
        onOpenChange={open => {
          if (!open && !busy) setNameDialog(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={event => void handleNameSubmit(event)}>
            <DialogHeader>
              <DialogTitle>{t('agent.sessionsRenameTitle')}</DialogTitle>
              <DialogDescription>
                {t('agent.sessionsLocalHint')}
              </DialogDescription>
            </DialogHeader>
            <label className="mt-4 block space-y-1.5 text-sm">
              <span>{t('agent.sessionsNameLabel')}</span>
              <Input
                autoFocus
                aria-label={t('agent.sessionsNameLabel')}
                value={nameDraft}
                onChange={event => setNameDraft(event.target.value)}
                maxLength={80}
              />
            </label>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setNameDialog(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!nameDraft.trim() || busy}>
                {t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={open => {
          if (!busy && !open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('agent.sessionsDeleteTitle')}</DialogTitle>
            <DialogDescription>
              {t('agent.sessionsDeleteConfirm', { name: deleteTarget?.name ?? '' })}
            </DialogDescription>
            {deleteError && (
              <p role="alert" className="text-sm text-destructive">
                {deleteError}
              </p>
            )}
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={busy}>
              {t('common.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
