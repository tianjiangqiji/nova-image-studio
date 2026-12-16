'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Bot,
  Film,
  Frame,
  Image as ImageIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CanvasThumbnail } from '@/components/canvas/components/canvas-thumbnail';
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
import { getModelDisplayName } from '@/lib/model-capabilities';
import type { StoredJob } from '@/lib/job-store';
import { removePluginJob, type PluginJob } from '@/lib/plugin-job-store';
import type { ProjectCategory } from '@/components/workspace/SidebarProjectsPanel';
import { ProjectMediaThumbnail } from '@/components/workspace/ProjectMediaThumbnail';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

interface AllProjectsWorkspaceProps {
  initialCategory?: ProjectCategory;
  activeSessionId: string;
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
  onCreateCanvasProject: () => void;
}

type UnifiedProjectCard = {
  key: string;
  category: Exclude<ProjectCategory, 'all'>;
  id: string;
  title: string;
  subtitle: string;
  updatedAtMs: number;
  updatedLabel: string;
  session?: AgentSession;
  canvas?: CanvasProject;
  imageJob?: StoredJob;
  pluginJob?: PluginJob;
};

const CATEGORY_TABS: { id: ProjectCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'agent', label: 'Agent 对话' },
  { id: 'canvas', label: '画布' },
  { id: 'image', label: '图片' },
  { id: 'video', label: '视频' },
  { id: 'digital-human', label: '数字人' },
];

function formatTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '刚刚';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(ms).toLocaleDateString('zh-CN');
}

function parseMs(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function AllProjectsWorkspace({
  initialCategory = 'all',
  activeSessionId,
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
  onCreateCanvasProject,
}: AllProjectsWorkspaceProps) {
  const { t } = useI18n();
  const [category, setCategory] = useState<ProjectCategory>(initialCategory);
  const [search, setSearch] = useState('');
  const [sessions, setSessions] = useState<AgentSession[]>(() =>
    listAgentSessions().filter(session => !session.id.startsWith('canvas:'))
  );
  const [renameTarget, setRenameTarget] = useState<UnifiedProjectCard | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UnifiedProjectCard | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canvasProjects = useCanvasStore(state => state.projects);
  const renameCanvasProject = useCanvasStore(state => state.renameProject);
  const deleteCanvasProjects = useCanvasStore(state => state.deleteProjects);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  const refreshSessions = () => {
    setSessions(listAgentSessions().filter(session => !session.id.startsWith('canvas:')));
  };

  useEffect(() => {
    window.addEventListener(AGENT_SESSIONS_UPDATED_EVENT, refreshSessions);
    return () => window.removeEventListener(AGENT_SESSIONS_UPDATED_EVENT, refreshSessions);
  }, []);

  const allItems = useMemo<UnifiedProjectCard[]>(() => {
    const agentCards: UnifiedProjectCard[] = sessions.map(session => {
      const activity = getAgentSessionActivity(session.id);
      const ms = activity.updatedAt || Date.now();
      const title =
        session.id === 'default' && (session.name === '默认会话' || session.name === 'Default Session')
          ? t('agent.sessionsDefaultName')
          : session.name;
      return {
        key: `agent:${session.id}`,
        category: 'agent',
        id: session.id,
        title,
        subtitle: 'Agent 对话会话',
        updatedAtMs: ms,
        updatedLabel: formatTime(ms),
        session,
      };
    });

    const canvasCards: UnifiedProjectCard[] = canvasProjects.map(project => {
      const ms = parseMs(project.updatedAt);
      return {
        key: `canvas:${project.id}`,
        category: 'canvas',
        id: project.id,
        title: project.title,
        subtitle: `${project.nodes.length} 个节点`,
        updatedAtMs: ms,
        updatedLabel: formatTime(ms),
        canvas: project,
      };
    });

    const imageCards: UnifiedProjectCard[] = generationJobs.map(job => {
      const ms = parseMs(job.created_at);
      return {
        key: `image:${job.id}`,
        category: 'image',
        id: job.id,
        title: job.prompt?.trim() || '图片生成任务',
        subtitle: `${getModelDisplayName(job.model)} · ${job.status === 'completed' ? '已完成' : job.status === 'failed' ? '失败' : '生成中'}`,
        updatedAtMs: ms,
        updatedLabel: formatTime(ms),
        imageJob: job,
      };
    });

    const videoCards: UnifiedProjectCard[] = pluginJobs
      .filter(job => !job.modelLabel?.startsWith('数字人 ·'))
      .map(job => {
        const ms = parseMs(job.createdAt);
        return {
          key: `video:${job.id}`,
          category: 'video',
          id: job.id,
          title: job.prompt?.trim() || job.modelLabel || '视频生成任务',
          subtitle: `${job.modelLabel || job.model} · ${job.status === 'completed' ? '已完成' : job.status === 'failed' ? '失败' : '处理中'}`,
          updatedAtMs: ms,
          updatedLabel: formatTime(ms),
          pluginJob: job,
        };
      });

    const digitalHumanCards: UnifiedProjectCard[] = pluginJobs
      .filter(job => job.modelLabel?.startsWith('数字人 ·'))
      .map(job => {
        const ms = parseMs(job.createdAt);
        return {
          key: `digital-human:${job.id}`,
          category: 'digital-human',
          id: job.id,
          title: job.fields?.seconds
            ? `${job.fields.seconds} 秒 · ${job.prompt?.trim() || '数字人口播'}`
            : (job.prompt?.trim() || '数字人口播'),
          subtitle: `${job.modelLabel || '数字人'} · ${job.status === 'completed' ? '已完成' : job.status === 'failed' ? '失败' : '处理中'}`,
          updatedAtMs: ms,
          updatedLabel: formatTime(ms),
          pluginJob: job,
        };
      });

    return [...agentCards, ...canvasCards, ...imageCards, ...videoCards, ...digitalHumanCards]
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [canvasProjects, generationJobs, pluginJobs, sessions, t]);

  const counts = useMemo(() => {
    const map: Record<ProjectCategory, number> = {
      all: allItems.length,
      agent: 0,
      canvas: 0,
      image: 0,
      video: 0,
      'digital-human': 0,
    };
    for (const item of allItems) map[item.category] += 1;
    return map;
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter(item => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q);
    });
  }, [allItems, category, search]);

  const openItem = (item: UnifiedProjectCard) => {
    if (item.category === 'agent') {
      void onSelectAgentSession(item.id);
      return;
    }
    if (item.category === 'canvas') {
      onSelectCanvasProject(item.id);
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
    onSelectDigitalHumanTab();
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

  const categoryMeta = (cat: UnifiedProjectCard['category']) => {
    switch (cat) {
      case 'agent':
        return { label: 'Agent', icon: Bot, badgeClass: 'bg-primary/10 text-primary' };
      case 'canvas':
        return { label: '画布', icon: Frame, badgeClass: 'bg-violet-500/10 text-violet-400' };
      case 'image':
        return { label: '图片', icon: ImageIcon, badgeClass: 'bg-sky-500/10 text-sky-400' };
      case 'video':
        return { label: '视频', icon: Film, badgeClass: 'bg-amber-500/10 text-amber-400' };
      case 'digital-human':
        return { label: '数字人', icon: UserRound, badgeClass: 'bg-emerald-500/10 text-emerald-400' };
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-2 py-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">全部项目与历史记录</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            统一管理 Agent 对话、画布项目、图片、视频与数字人生成记录
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full gap-1.5"
            onClick={() => void onSelectAgentSession(createDraftAgentSessionId())}
          >
            <Plus className="size-4" />
            新建对话
          </Button>
          <Button
            type="button"
            size="sm"
            className="rounded-full gap-1.5"
            onClick={onCreateCanvasProject}
          >
            <Plus className="size-4" />
            新建画布
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="项目分类">
          {CATEGORY_TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              onClick={() => setCategory(tab.id)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors',
                category === tab.id
                  ? 'bg-foreground text-background'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span>{tab.label}</span>
              <span className={cn('text-[11px] tabular-nums', category === tab.id ? 'opacity-80' : 'opacity-60')}>
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="搜索标题、提示词或模型..."
            className="h-9 rounded-full pl-8 text-xs"
          />
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border py-20 text-center text-sm text-muted-foreground">
          {search.trim() ? '没有匹配的项目记录' : '当前分类暂无记录'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map(item => {
            const meta = categoryMeta(item.category);
            const Icon = meta.icon;
            const canManage = item.category === 'agent' || item.category === 'canvas';
            return (
              <article
                key={item.key}
                className="nova-card-hover group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-foreground/20"
              >
                <button
                  type="button"
                  onClick={() => openItem(item)}
                  className="flex flex-1 flex-col text-left"
                >
                  {item.canvas ? (
                    <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-border/60 bg-muted/40">
                      <CanvasThumbnail nodes={item.canvas.nodes} bare />
                      <span className={cn('absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium backdrop-blur-md', meta.badgeClass)}>
                        <Icon className="size-3" />
                        {meta.label}
                      </span>
                    </div>
                  ) : (item.imageJob || item.pluginJob) ? (
                    <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-border/60 bg-muted/40">
                      <ProjectMediaThumbnail imageJob={item.imageJob} pluginJob={item.pluginJob} variant="cover" />
                      <span className={cn('absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium backdrop-blur-md', meta.badgeClass)}>
                        <Icon className="size-3" />
                        {meta.label}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between px-4 pt-4">
                      <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium', meta.badgeClass)}>
                        <Icon className="size-3" />
                        {meta.label}
                      </span>
                      <ArrowUpRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  )}

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <h3 className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                      {item.title}
                    </h3>
                    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate">{item.subtitle}</span>
                      <span className="shrink-0 tabular-nums">{item.updatedLabel}</span>
                    </div>
                  </div>
                </button>

                {canManage ? (
                  <div className="absolute right-2.5 top-2.5">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        className="nova-icon-btn !size-7 bg-background/70 backdrop-blur-md opacity-70 transition-opacity sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[popup-open]:opacity-100"
                        aria-label={`${item.title} · 操作`}
                      >
                        <MoreHorizontal size={14} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="nova-compact-menu w-36 rounded-xl p-1.5" align="end">
                        <DropdownMenuItem onClick={() => openItem(item)}>
                          <ArrowUpRight className="size-3.5" />打开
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
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`删除 ${item.title}`}
                    title="删除记录"
                    onClick={(event) => {
                      event.stopPropagation();
                      setDeleteError(null);
                      setDeleteTarget(item);
                    }}
                    className="nova-icon-btn absolute right-2.5 top-2.5 !size-7 bg-background/75 text-muted-foreground backdrop-blur-md opacity-70 transition-opacity hover:text-destructive sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(renameTarget)} onOpenChange={(open) => { if (!open) setRenameTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={handleRenameSubmit}>
            <DialogHeader>
              <DialogTitle>重命名</DialogTitle>
              <DialogDescription>输入新的项目名称</DialogDescription>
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
    </div>
  );
}
