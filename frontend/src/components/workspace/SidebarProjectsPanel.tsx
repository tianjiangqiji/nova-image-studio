'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Bot,
  FolderKanban,
  FolderOpen,
  Frame,
  MoreHorizontal,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCanvasStore, type CanvasProject } from '@/components/canvas/stores/use-canvas-store';
import { deleteAgentSessionDatabase } from '@/lib/agent-context-store';
import {
  AGENT_SESSIONS_UPDATED_EVENT,
  createAgentSession,
  createDraftAgentSessionId,
  deleteAgentSession,
  getAgentSessionActivity,
  listAgentSessions,
  materializeAgentSession,
  renameAgentSession,
  setActiveAgentSessionId,
  type AgentSession,
} from '@/lib/agent-sessions';
import type { StoredJob } from '@/lib/job-store';
import { removePluginJob, type PluginJob } from '@/lib/plugin-job-store';
import { ProjectMediaThumbnail } from '@/components/workspace/ProjectMediaThumbnail';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

export type ProjectCategory = 'all' | 'agent' | 'image' | 'video' | 'digital-human' | 'canvas';

interface SidebarProjectsPanelProps {
  activeTab: string;
  activeSessionId: string;
  activeCanvasProjectId: string | null;
  activeImageJobId?: string | null;
  activeVideoJobId?: string | null;
  generationJobs: StoredJob[];
  pluginJobs: PluginJob[];
  onSelectAgentSession: (sessionId: string) => void | Promise<void>;
  onSelectImageTab: () => void;
  onSelectImageJob?: (jobId: string) => void;
  onDeleteImageJob?: (jobId: string) => void | Promise<void>;
  onSelectVideoTab: () => void;
  onSelectVideoJob?: (jobId: string) => void;
  onDeletePluginJob?: (jobId: string) => void | Promise<void>;
  onSelectDigitalHumanTab: () => void;
  onSelectCanvasProject: (projectId: string) => void;
  onOpenAllProjects: (category?: ProjectCategory) => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
}

type SidebarItem = {
  key: string;
  category: Exclude<ProjectCategory, 'all'>;
  id: string;
  title: string;
  updatedAtMs: number;
  isActive: boolean;
  session?: AgentSession;
  canvas?: CanvasProject;
  imageJob?: StoredJob;
  pluginJob?: PluginJob;
};

const GROUP_STORAGE_KEY = 'yaoxing:sidebar:groupByType';

function toTimestamp(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function SidebarProjectsPanel({
  activeTab,
  activeSessionId,
  activeCanvasProjectId,
  activeImageJobId = null,
  activeVideoJobId = null,
  generationJobs,
  pluginJobs,
  onSelectAgentSession,
  onSelectImageTab,
  onSelectImageJob,
  onDeleteImageJob,
  onSelectVideoTab,
  onSelectVideoJob,
  onDeletePluginJob,
  onSelectDigitalHumanTab,
  onSelectCanvasProject,
  onOpenAllProjects,
  mobileOpen = false,
  onMobileOpenChange,
}: SidebarProjectsPanelProps) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<AgentSession[]>(() =>
    listAgentSessions().filter(session => !session.id.startsWith('canvas:'))
  );
  const [groupByType, setGroupByType] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(GROUP_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [menuKey, setMenuKey] = useState('');
  const [renameTarget, setRenameTarget] = useState<SidebarItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SidebarItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canvasProjects = useCanvasStore(state => state.projects);
  const renameCanvasProject = useCanvasStore(state => state.renameProject);
  const deleteCanvasProjects = useCanvasStore(state => state.deleteProjects);

  const refreshSessions = () => {
    setSessions(listAgentSessions().filter(session => !session.id.startsWith('canvas:')));
  };

  useEffect(() => {
    window.addEventListener(AGENT_SESSIONS_UPDATED_EVENT, refreshSessions);
    return () => window.removeEventListener(AGENT_SESSIONS_UPDATED_EVENT, refreshSessions);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onMobileOpenChange?.(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onMobileOpenChange]);

  const toggleGroupByType = () => {
    setGroupByType(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem(GROUP_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleCreateAgentSession = async () => {
    if (busy) return;
    const draftId = createDraftAgentSessionId();
    onMobileOpenChange?.(false);
    setBusy(true);
    try {
      await onSelectAgentSession(draftId);
    } finally {
      setBusy(false);
    }
  };

  const agentItems = useMemo<SidebarItem[]>(() => {
    const list: SidebarItem[] = sessions.map(session => {
      const activity = getAgentSessionActivity(session.id);
      const displayName =
        session.id === 'default' && (session.name === '默认会话' || session.name === 'Default Session')
          ? t('agent.sessionsDefaultName')
          : session.name;
      return {
        key: `agent:${session.id}`,
        category: 'agent',
        id: session.id,
        title: displayName,
        updatedAtMs: activity.updatedAt || 0,
        isActive: activeTab === 'agent' && session.id === activeSessionId,
        session,
      };
    });
    if (activeSessionId && !activeSessionId.startsWith('canvas:') && !list.some(item => item.id === activeSessionId)) {
      list.unshift({
        key: `agent:${activeSessionId}`,
        category: 'agent',
        id: activeSessionId,
        title: t('agent.sessionsNewName'),
        updatedAtMs: Date.now(),
        isActive: activeTab === 'agent',
      });
    }
    return list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [activeSessionId, activeTab, sessions, t]);

  const imageItems = useMemo<SidebarItem[]>(
    () =>
      generationJobs
        .map(job => ({
          key: `image:${job.id}`,
          category: 'image' as const,
          id: job.id,
          title: job.prompt?.trim() || '图片生成任务',
          updatedAtMs: toTimestamp(job.created_at),
          isActive: activeTab === 'image-generation' && activeImageJobId === job.id,
          imageJob: job,
        }))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [activeImageJobId, activeTab, generationJobs],
  );

  const videoItems = useMemo<SidebarItem[]>(
    () =>
      pluginJobs
        .filter(job => !job.modelLabel?.startsWith('数字人 ·'))
        .map(job => ({
          key: `video:${job.id}`,
          category: 'video' as const,
          id: job.id,
          title: job.prompt?.trim() || job.modelLabel || '视频生成任务',
          updatedAtMs: toTimestamp(job.createdAt),
          isActive: activeTab === 'video-generation' && activeVideoJobId === job.id,
          pluginJob: job,
        }))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [activeTab, activeVideoJobId, pluginJobs],
  );

  const digitalHumanItems = useMemo<SidebarItem[]>(
    () =>
      pluginJobs
        .filter(job => job.modelLabel?.startsWith('数字人 ·'))
        .map(job => ({
          key: `digital-human:${job.id}`,
          category: 'digital-human' as const,
          id: job.id,
          title: job.fields?.seconds
            ? `${job.fields.seconds}秒 · ${job.prompt?.trim() || '数字人口播'}`
            : (job.prompt?.trim() || '数字人口播'),
          updatedAtMs: toTimestamp(job.createdAt),
          isActive: activeTab === 'digital-human',
          pluginJob: job,
        }))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [activeTab, pluginJobs],
  );

  const canvasItems = useMemo<SidebarItem[]>(
    () =>
      canvasProjects
        .map(project => ({
          key: `canvas:${project.id}`,
          category: 'canvas' as const,
          id: project.id,
          title: project.title,
          updatedAtMs: toTimestamp(project.updatedAt),
          isActive: activeTab === 'canvas' && activeCanvasProjectId === project.id,
          canvas: project,
        }))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [activeCanvasProjectId, activeTab, canvasProjects],
  );

  const mixedItems = useMemo(
    () =>
      [...agentItems, ...imageItems, ...videoItems, ...digitalHumanItems, ...canvasItems]
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, 30),
    [agentItems, canvasItems, digitalHumanItems, imageItems, videoItems],
  );

  const groupedSections = useMemo(
    () =>
      [
        { id: 'agent' as const, label: 'Agent 对话', items: agentItems.slice(0, 8), total: agentItems.length },
        { id: 'canvas' as const, label: '画布', items: canvasItems.slice(0, 8), total: canvasItems.length },
        { id: 'image' as const, label: '图片', items: imageItems.slice(0, 6), total: imageItems.length },
        { id: 'video' as const, label: '视频', items: videoItems.slice(0, 6), total: videoItems.length },
        { id: 'digital-human' as const, label: '数字人', items: digitalHumanItems.slice(0, 6), total: digitalHumanItems.length },
      ].filter(section => section.items.length > 0),
    [agentItems, canvasItems, digitalHumanItems, imageItems, videoItems],
  );

  const hasAnyProjects = mixedItems.length > 0;

  const openItem = (item: SidebarItem, isMobile = false) => {
    if (isMobile) onMobileOpenChange?.(false);
    if (item.category === 'agent') {
      void onSelectAgentSession(item.id);
      return;
    }
    if (item.category === 'image') {
      if (onSelectImageJob) onSelectImageJob(item.id);
      else onSelectImageTab();
      return;
    }
    if (item.category === 'video') {
      if (onSelectVideoJob) onSelectVideoJob(item.id);
      else onSelectVideoTab();
      return;
    }
    if (item.category === 'digital-human') {
      onSelectDigitalHumanTab();
      return;
    }
    onSelectCanvasProject(item.id);
  };

  const handleRenameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = renameDraft.trim();
    if (!nextName || !renameTarget) return;
    if (renameTarget.category === 'agent') {
      renameAgentSession(renameTarget.id, nextName);
      refreshSessions();
    } else if (renameTarget.category === 'canvas') {
      renameCanvasProject(renameTarget.id, nextName);
    }
    setRenameTarget(null);
  };

  const handleDeleteConfirm = async () => {
    const target = deleteTarget;
    if (!target || busy) return;
    setBusy(true);
    setDeleteError(null);
    const wasActive = target.category === 'agent' && target.id === activeSessionId;
    let createdSessionId: string | null = null;
    try {
      if (target.category === 'agent') {
        const remaining = listAgentSessions().filter(s => !s.id.startsWith('canvas:') && s.id !== target.id);
        let fallbackId = remaining[0]?.id ?? '';
        if (!fallbackId) {
          // 删掉最后一个已保存会话（含默认会话）时先落盘替代会话，避免 deleteAgentSession 清空后重新生成默认会话
          const created = (!wasActive && activeSessionId && !activeSessionId.startsWith('canvas:'))
            ? materializeAgentSession(activeSessionId, t('agent.sessionsNewName'))
            : createAgentSession(t('agent.sessionsNewName'));
          const replacement = created ?? createAgentSession(t('agent.sessionsNewName'));
          createdSessionId = replacement.id;
          fallbackId = replacement.id;
        }
        if (wasActive && fallbackId) {
          await onSelectAgentSession(fallbackId);
          setActiveAgentSessionId(fallbackId);
        }
        await deleteAgentSessionDatabase(target.id);
        deleteAgentSession(target.id);
        refreshSessions();
      } else if (target.category === 'canvas') {
        deleteCanvasProjects([target.id]);
      } else if (target.category === 'image') {
        await onDeleteImageJob?.(target.id);
      } else if (target.category === 'video' || target.category === 'digital-human') {
        if (onDeletePluginJob) await onDeletePluginJob(target.id);
        else removePluginJob(target.id);
      }
      setDeleteTarget(null);
    } catch (error) {
      if (wasActive) {
        try { await onSelectAgentSession(target.id); } catch { /* keep the error visible */ }
        setActiveAgentSessionId(target.id);
      }
      if (createdSessionId) {
        deleteAgentSession(createdSessionId);
        try { await deleteAgentSessionDatabase(createdSessionId); } catch { /* best effort */ }
        refreshSessions();
      }
      setDeleteError(error instanceof Error ? error.message : t('agent.sessionsDeleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const renderRowLeading = (item: SidebarItem) => {
    switch (item.category) {
      case 'agent':
        return <Bot size={14} className="shrink-0 text-muted-foreground" />;
      case 'canvas':
        return <Frame size={14} className="shrink-0 text-muted-foreground" />;
      case 'image':
      case 'video':
      case 'digital-human':
        return <ProjectMediaThumbnail imageJob={item.imageJob} pluginJob={item.pluginJob} kind={item.category} variant="row" />;
    }
  };

  const renderProjectRow = (item: SidebarItem, isMobile = false) => {
    const canManage = (item.category === 'agent' && Boolean(item.session)) || item.category === 'canvas';
    return (
      <div
        key={item.key}
        data-active={item.isActive}
        className="nova-nav-item !h-8 !gap-1 !rounded-lg !px-2 !py-0 !pr-1 !text-xs group"
        onContextMenu={canManage ? (event) => {
          event.preventDefault();
          setMenuKey(item.key);
        } : undefined}
      >
        <button
          type="button"
          title={item.title}
          onClick={() => openItem(item, isMobile)}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
        >
          {renderRowLeading(item)}
          <span className="truncate">{item.title}</span>
        </button>
        {canManage ? (
          <DropdownMenu open={menuKey === item.key} onOpenChange={(open) => setMenuKey(open ? item.key : '')}>
            <DropdownMenuTrigger
              className="nova-icon-btn !size-6 shrink-0 opacity-60 transition-opacity sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[popup-open]:opacity-100"
              aria-label={`${item.title} · 更多`}
            >
              <MoreHorizontal size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="nova-compact-menu w-36 rounded-xl p-1.5" align="start">
              <DropdownMenuItem onClick={() => openItem(item, isMobile)}>
                <FolderOpen className="size-3.5" />打开
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => {
                setRenameDraft(item.title);
                setRenameTarget(item);
              }}>
                <Pencil className="size-3.5" />重命名
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(item);
                }}
              >
                <Trash2 className="size-3.5" />删除
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            className="nova-icon-btn !size-6 shrink-0 text-muted-foreground opacity-60 transition-opacity hover:text-destructive sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            aria-label={`删除 ${item.title}`}
            title="删除记录"
            onClick={(event) => {
              event.stopPropagation();
              setDeleteError(null);
              setDeleteTarget(item);
            }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    );
  };

  const renderProjectBody = (isMobile = false) => (
    <div className="mt-1.5 mb-3 flex-1 min-h-0 overflow-y-auto rounded-xl border border-border p-1">
      {!hasAnyProjects && (
        <p className="px-2.5 py-2 text-xs text-muted-foreground">暂无项目记录</p>
      )}
      {hasAnyProjects && !groupByType && mixedItems.map(item => renderProjectRow(item, isMobile))}
      {hasAnyProjects && groupByType && groupedSections.map((section, idx) => (
        <div
          key={section.id}
          className={cn(
            'flex flex-col',
            idx > 0 && 'mt-1.5 border-t border-border/60 pt-1.5',
          )}
        >
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              {section.label}
              <span className="ml-1 opacity-70">{section.total}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (isMobile) onMobileOpenChange?.(false);
                onOpenAllProjects(section.id);
              }}
              className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground/80 transition-colors hover:text-foreground"
            >
              全部
              <ArrowRight className="size-2.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {section.items.map(item => renderProjectRow(item, isMobile))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <div className="hidden min-h-0 flex-1 flex-col px-3 lg:flex">
        <div
          className="nova-nav-item !pr-1.5"
          data-active={activeTab === 'projects'}
        >
          <button
            type="button"
            onClick={() => onOpenAllProjects('all')}
            aria-current={activeTab === 'projects' ? 'page' : undefined}
            className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
          >
            <FolderKanban size={17} className="shrink-0" />
            <span className="truncate">项目</span>
          </button>
          <button
            type="button"
            className="nova-icon-btn !size-7 shrink-0"
            title="新建 Agent 对话"
            aria-label="新建 Agent 对话"
            disabled={busy}
            onClick={() => void handleCreateAgentSession()}
          >
            <Plus size={14} />
          </button>
          {hasAnyProjects && (
            <button
              type="button"
              className="nova-icon-btn !size-7 shrink-0"
              aria-pressed={groupByType}
              title={groupByType ? '当前：分类显示（点击按时间混合）' : '当前：按时间混合（点击分类显示）'}
              onClick={toggleGroupByType}
            >
              <SlidersHorizontal size={14} />
            </button>
          )}
        </div>

        {renderProjectBody(false)}
      </div>

      {/* 移动端抽屉 */}
      {mobileOpen && typeof document !== 'undefined' && createPortal(
        <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="项目与记录">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => onMobileOpenChange?.(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-border bg-card/95 p-3 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-border/80 pb-2.5">
              <button
                type="button"
                onClick={() => {
                  onMobileOpenChange?.(false);
                  onOpenAllProjects('all');
                }}
                className="flex items-center gap-2 text-sm font-semibold"
              >
                <FolderKanban className="size-4 text-primary" />
                <span>项目</span>
              </button>
              <div className="flex items-center gap-1">
                <Button type="button" size="icon-xs" variant="ghost" onClick={() => void handleCreateAgentSession()} title="新建 Agent 对话">
                  <Plus className="size-3.5" />
                </Button>
                <Button type="button" size="icon-xs" variant="ghost" onClick={() => onMobileOpenChange?.(false)} aria-label="关闭">
                  <X className="size-4" />
                </Button>
              </div>
            </div>
            <div className="mt-2 flex min-h-0 flex-1 flex-col">
              {renderProjectBody(true)}
            </div>
          </div>
        </div>,
        document.body,
      )}

      <Dialog open={Boolean(renameTarget)} onOpenChange={(open) => { if (!open) setRenameTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={handleRenameSubmit}>
            <DialogHeader>
              <DialogTitle>重命名项目</DialogTitle>
              <DialogDescription>输入新的名称</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Input
                autoFocus
                value={renameDraft}
                onChange={e => setRenameDraft(e.target.value)}
                placeholder="输入名称"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>取消</Button>
              <Button type="submit" disabled={!renameDraft.trim()}>保存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !busy) { setDeleteError(null); setDeleteTarget(null); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>确定删除「{deleteTarget?.title}」吗？此操作无法撤销。</DialogDescription>
          </DialogHeader>
          {deleteError && <p role="alert" className="text-xs text-destructive">{deleteError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setDeleteError(null); setDeleteTarget(null); }}>取消</Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void handleDeleteConfirm()}>删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
