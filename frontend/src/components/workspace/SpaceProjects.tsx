'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowDownWideNarrow, ArrowRight, ArrowUpWideNarrow, Bot, Check, Ellipsis, Film, FolderKanban, FolderOpen, Frame, ImageIcon, LoaderCircle, Pencil, Plus, Search, SlidersHorizontal, Trash2, UserRound } from 'lucide-react';
import { CanvasThumbnail } from '@/components/canvas/components/canvas-thumbnail';
import { useCanvasStore, type CanvasProject } from '@/components/canvas/stores/use-canvas-store';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useImageLazyLoad } from '@/hooks/useImageLazyLoad';
import { useProjectActivity, type AgentActivity } from '@/hooks/useProjectActivity';
import { deleteAgentSessionDatabase } from '@/lib/agent-context-store';
import {
  AGENT_SESSIONS_UPDATED_EVENT, deleteAgentSession, getAgentSessionActivity,
  listAgentSessions, renameAgentSession,
} from '@/lib/agent-sessions';
import { resolveStoredImageRef } from '@/lib/image-downloader';
import { getImageSrc, type StoredJob } from '@/lib/job-store';
import { useI18n } from '@/lib/i18n';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { getPluginJobsServerSnapshot, getPluginJobsSnapshot, removePluginJob, subscribePluginJobs, primaryAsset, type PluginJob } from '@/lib/plugin-job-store';
import { cn } from '@/lib/utils';

const categories = {
  agent: { name: 'tabs.agent', icon: Bot },
  image: { name: 'space.image', icon: ImageIcon },
  video: { name: 'space.video', icon: Film },
  'digital-human': { name: 'space.human', icon: UserRound },
  canvas: { name: 'space.canvas', icon: Frame },
} as const;
const sidebarSettings = 'nova-projects-sidebar';

export type SpaceProject = {
  id: string;
  title: string;
  time: number;
} & (
  | { kind: 'agent' }
  | { kind: 'canvas'; canvas: CanvasProject }
  | { kind: 'image'; job: StoredJob }
  | { kind: 'video' | 'digital-human'; job: PluginJob }
);

function ProjectCover({ project, large }: { project: SpaceProject; large: boolean }) {
  const { elementRef, isVisible } = useImageLazyLoad<HTMLSpanElement>();
  const [resolved, setResolved] = useState('');
  const [failed, setFailed] = useState(false);
  const image = project.kind === 'image' ? project.job.images?.[0] || project.job.imageData : undefined;
  const video = project.kind === 'video' || project.kind === 'digital-human' ? primaryAsset(project.job) : undefined;
  const Icon = categories[project.kind].icon;

  useEffect(() => {
    if (!image || !isVisible) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    void resolveStoredImageRef(project.id, image, 0).then(result => {
      if (cancelled) {
        if (result.blobUrl) URL.revokeObjectURL(result.blobUrl);
        return;
      }
      objectUrl = result.blobUrl;
      setResolved(getImageSrc(result.image));
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image, isVisible, project.id]);

  const poster = resolved || video?.posterUrl;
  return (
    <span ref={elementRef} className={cn('space-cover', large && 'space-cover-large')} aria-hidden="true">
      {isVisible && large && project.kind === 'canvas'
        ? <CanvasThumbnail nodes={project.canvas.nodes} className="h-full border-0" />
        : isVisible && !failed && poster
          ? <img alt="" src={poster} onError={() => setFailed(true)} />
          : isVisible && large && !failed && video?.kind === 'video'
            ? <video muted playsInline preload="metadata" src={video.url} onError={() => setFailed(true)} />
            : <Icon />}
    </span>
  );
}

function ProjectGrid({ projects, renderItem }: {
  projects: SpaceProject[];
  renderItem: (project: SpaceProject, large: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(24);
  const loader = useRef<HTMLDivElement>(null);
  const hasMore = limit < projects.length;

  useEffect(() => {
    if (!hasMore) return;
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      frame = requestAnimationFrame(() => setLimit(limit + 24));
    }, { rootMargin: '300px' });
    observer.observe(loader.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [hasMore, limit]);

  return (
    <>
      <div className="space-project-grid">
        {projects.slice(0, limit).map(project => renderItem(project, true))}
      </div>
      {hasMore && (
        <div ref={loader} role="status" aria-label={t('space.loading')} className="flex justify-center py-6 text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
    </>
  );
}

type Props = {
  images: StoredJob[];
  full: boolean;
  selected: string;
  activeSession: string | null;
  agentActivity?: AgentActivity;
  onSelect: (project: SpaceProject) => void;
  onNew: () => void;
  onShowAll: () => void;
  onRemoveImage: (id: string) => Promise<void>;
  onLeaveSession: () => Promise<void>;
};

export function SpaceProjects({ images, full, selected, activeSession, agentActivity, onSelect, onNew, onShowAll, onRemoveImage, onLeaveSession }: Props) {
  const { t, locale } = useI18n();
  const videos = useSyncExternalStore(subscribePluginJobs, getPluginJobsSnapshot, getPluginJobsServerSnapshot);
  const { pending, unread, markRead } = useProjectActivity(images, videos, agentActivity, selected);
  const canvases = useCanvasStore(state => state.projects);
  const [sessions, setSessions] = useState(listAgentSessions);
  const [grouped, setGrouped] = useState(() => loadJsonFromStorage<{ grouped: boolean }>(sidebarSettings).grouped ?? true);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [newest, setNewest] = useState(true);
  const [editing, setEditing] = useState<{ project: SpaceProject; rename: boolean } | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => setSessions(listAgentSessions());
    window.addEventListener(AGENT_SESSIONS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(AGENT_SESSIONS_UPDATED_EVENT, refresh);
  }, []);

  const projects = useMemo(() => {
    const items: SpaceProject[] = [];
    for (const session of sessions) {
      if (session.id.startsWith('canvas:')) continue;
      items.push({ kind: 'agent', id: session.id, title: session.name, time: getAgentSessionActivity(session.id) });
    }
    for (const canvas of canvases) items.push({ kind: 'canvas', id: canvas.id, title: canvas.title, time: Date.parse(canvas.updatedAt), canvas });
    for (const job of images) items.push({ kind: 'image', id: job.id, title: job.prompt || t('tabs.imageGeneration'), time: Date.parse(job.created_at), job });
    for (const job of videos) {
      items.push({
        kind: job.digitalHuman ? 'digital-human' : 'video',
        id: job.id, title: job.digitalHuman?.title || job.prompt || job.modelLabel, time: Date.parse(job.createdAt), job,
      });
    }
    return items.sort((left, right) => right.time - left.time);
  }, [sessions, canvases, images, videos, t]);

  const matches = useMemo(() => {
    if (!full) return [];
    const search = query.trim().toLowerCase();
    if (newest && filter === 'all' && !search) return projects;
    const results = projects.filter(project =>
      (filter === 'all' || project.kind === filter) && (!search || project.title.toLowerCase().includes(search))
    );
    return newest ? results : results.reverse();
  }, [full, projects, filter, query, newest]);

  function showProjects(category = 'all') {
    setFilter(category);
    setQuery('');
    onShowAll();
  }

  async function applyEdit() {
    if (!editing) return;
    const project = editing.project;
    setBusy(true);
    try {
      if (editing.rename) {
        if (project.kind === 'canvas') useCanvasStore.getState().renameProject(project.id, title.trim());
        if (project.kind === 'agent') renameAgentSession(project.id, title.trim());
      } else if (project.kind === 'agent') {
        if (activeSession === project.id) await onLeaveSession();
        await deleteAgentSessionDatabase(project.id);
        deleteAgentSession(project.id);
      } else if (project.kind === 'canvas') {
        useCanvasStore.getState().deleteProjects([project.id]);
      } else if (project.kind === 'image') {
        await onRemoveImage(project.id);
      } else {
        removePluginJob(project.id);
      }
      setEditing(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('space.editError'));
    } finally {
      setBusy(false);
    }
  }

  function projectItem(project: SpaceProject, large: boolean) {
    const key = `${project.kind}:${project.id}`;
    const renameable = project.kind === 'canvas' || project.kind === 'agent';
    return (
      <div key={key} className={cn('space-project group', large && 'space-project-card')} data-current={key === selected}>
        <button type="button" className="space-project-link" onClick={() => { markRead(key); onSelect(project); }} title={project.title}>
          {pending.has(key) ? (
            <span className={cn('space-cover', large && 'space-cover-large')} role="status" aria-label={locale === 'en' ? 'Generating' : '生成中'}>
              <LoaderCircle className="animate-spin text-primary" />
            </span>
          ) : <ProjectCover project={project} large={large} />}
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="truncate">{project.title}</span>
            {unread.has(key) && <span role="img" aria-label={locale === 'en' ? 'Unread' : '未读'} className="size-2 shrink-0 rounded-full bg-destructive" />}
          </span>
          {large && (
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {t(categories[project.kind].name)}
              {project.time > 0 && <time>{new Date(project.time).toLocaleDateString(locale)}</time>}
              {'job' in project && project.job.status === 'failed' && <span className="text-destructive">{t('space.failed')}</span>}
            </span>
          )}
        </button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger aria-label={t('space.manage', { title: project.title })} className="space-project-more"><Ellipsis size={16} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {renameable && <DropdownMenuItem onClick={() => {
              setError('');
              setTitle(project.title);
              setEditing({ project, rename: true });
            }}><Pencil />{t('space.rename')}</DropdownMenuItem>}
            {(project.kind !== 'agent' || project.id !== 'default') && <DropdownMenuItem className="text-destructive" onClick={() => {
              setError('');
              setEditing({ project, rename: false });
            }}><Trash2 />{t('common.delete')}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  return (
    <>
      <div className="space-recent" data-project-open={projects.some(project => `${project.kind}:${project.id}` === selected)}>
        <div className="nova-nav-item !pr-1.5" data-active={full}>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left" onClick={() => showProjects()} title={t('space.projects')}>
            <FolderKanban size={17} />{t('space.projects')}
          </button>
          <button type="button" onClick={onNew} aria-label={t('space.newChat')} title={t('space.newChat')} className="nova-icon-btn !size-7"><Plus size={14} /></button>
          <button type="button" className="nova-icon-btn !size-7" aria-pressed={grouped} title={t(grouped ? 'space.timeline' : 'space.grouped')}
            onClick={() => {
              saveJsonToStorage(sidebarSettings, { grouped: !grouped });
              setGrouped(!grouped);
            }}>
            <SlidersHorizontal size={14} />
          </button>
        </div>
        <div className="mt-1.5 min-h-0 flex-1 overflow-y-auto rounded-2xl border border-border p-1">
          {grouped ? ['agent', 'canvas', 'image', 'video', 'digital-human'].map(kind => {
            const items = projects.filter(project => project.kind === kind);
            if (!items.length) return null;
            return (
              <section key={kind} className="not-first:mt-2 not-first:border-t not-first:border-border/60 not-first:pt-1.5">
                <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted-foreground">
                  <span>{t(kind === 'agent' ? 'space.chats' : categories[items[0].kind].name)} <span className="opacity-70">{items.length}</span></span>
                  <button type="button" className="flex items-center gap-0.5 text-[10px] hover:text-foreground" onClick={() => showProjects(kind)}>
                    {t('space.all')} <ArrowRight size={10} />
                  </button>
                </div>
                {items.slice(0, kind === 'agent' || kind === 'canvas' ? 8 : 6).map(project => projectItem(project, false))}
              </section>
            );
          }) : projects.slice(0, 30).map(project => projectItem(project, false))}
        </div>
      </div>
      {full && (
        <section className="space-library">
          <div className="mx-auto w-full max-w-[1480px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-semibold tracking-tight">{t('space.projects')}</h1>
              <div className="flex items-center gap-2">
                <label className="flex min-w-0 items-center gap-2 rounded-xl border bg-background px-3 py-2">
                  <Search size={15} className="text-muted-foreground" />
                  <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('space.search')} className="w-36 text-sm outline-none sm:w-52" />
                </label>
                <Button size="icon" variant="outline" aria-label={t(newest ? 'space.earliest' : 'space.latest')} onClick={() => setNewest(!newest)}>
                  {newest ? <ArrowDownWideNarrow /> : <ArrowUpWideNarrow />}
                </Button>
              </div>
            </div>
            <div className="my-5 flex gap-1 overflow-x-auto" role="group" aria-label={t('space.type')}>
              {[['all', t('space.all')], ...Object.entries(categories).map(([key, category]) => [key, t(category.name)])].map(([key, label]) => (
                <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className="flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-sm text-muted-foreground hover:bg-muted aria-pressed:bg-foreground aria-pressed:text-background">
                  {filter === key && <Check size={14} />}{label}
                </button>
              ))}
            </div>
            {matches.length ? (
              <ProjectGrid key={`${filter}:${newest}:${query}`} projects={matches} renderItem={projectItem} />
            ) : <div className="flex flex-col items-center gap-3 py-24 text-muted-foreground">
              <FolderOpen size={32} strokeWidth={1.4} />{t(query ? 'space.noMatch' : 'space.empty')}
            </div>}
          </div>
        </section>
      )}
      <Dialog open={!!editing} onOpenChange={open => { if (!open && !busy) setEditing(null); }}>
        <DialogContent>
          <DialogTitle>{t(editing?.rename ? 'space.renameProject' : 'space.deleteProject')}</DialogTitle>
          <DialogDescription className="line-clamp-3 break-all">{editing && (editing.rename ? t('space.newName') : t('space.confirmDelete', { title: editing.project.title }))}</DialogDescription>
          <form onSubmit={event => { event.preventDefault(); void applyEdit(); }} className="space-y-4">
            {editing?.rename && <Input value={title} onChange={event => setTitle(event.target.value)} autoFocus />}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
              <Button type="submit" variant={editing?.rename ? 'default' : 'destructive'} disabled={busy || (editing?.rename && !title.trim())}>{t(editing?.rename ? 'common.save' : 'common.delete')}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
