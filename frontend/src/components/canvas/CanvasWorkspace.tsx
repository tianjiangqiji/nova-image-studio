"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowRight, Bot, ChevronLeft, ChevronRight, Download, Frame, PanelLeftOpen, Pencil, Plus, Trash2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { HitokotoLine } from "@/components/HitokotoLine";
import { CanvasEditor } from "./CanvasEditor";
import { CanvasProjectAgent } from "./CanvasProjectAgent";
import { CanvasThumbnail } from "./components/canvas-thumbnail";
import { useCanvasStore } from "./stores/use-canvas-store";
import { exportCanvasProjects, importCanvasProjectsFromZip } from "./utils/canvas-export";
import { getIntlLocale, useI18n } from "@/lib/i18n";
import type { AgentWorkbenchBinding } from "@/lib/agent-workbench";

type CanvasWorkspaceProps = {
  wideMode?: boolean;
  onConfigureApiKey: () => void;
  onEnableWideMode: () => void;
  showToast: (message: string, type: "success" | "error" | "info") => void;
  showPromptGallery?: boolean;
  agentTask?: AgentWorkbenchBinding;
  onOpenEditor?: (task: AgentWorkbenchBinding) => void;
  selectedProjectId?: string | null;
  onSelectProjectId?: (id: string | null) => void;
  onOpenAllProjects?: () => void;
};

type SortMode = "updated" | "created" | "name";

export function CanvasWorkspace({
  wideMode,
  onConfigureApiKey,
  onEnableWideMode,
  showToast,
  showPromptGallery,
  agentTask,
  onOpenEditor,
  selectedProjectId,
  onSelectProjectId,
  onOpenAllProjects,
}: CanvasWorkspaceProps) {
  const { locale, t } = useI18n();
  const intlLocale = getIntlLocale(locale);
  const sortOptions: { value: SortMode; label: string }[] = [
    { value: "updated", label: t("canvas.sortUpdated") },
    { value: "created", label: t("canvas.sortCreated") },
    { value: "name", label: t("canvas.sortName") },
  ];
  const hydrated = useCanvasStore((state) => state.hydrated);
  const projects = useCanvasStore((state) => state.projects);
  const createProject = useCanvasStore((state) => state.createProject);
  const renameProject = useCanvasStore((state) => state.renameProject);
  const deleteProjects = useCanvasStore((state) => state.deleteProjects);
  const importProject = useCanvasStore((state) => state.importProject);

  const [internalProjectId, setInternalProjectId] = useState<string | null>(null);
  const activeProjectId = selectedProjectId !== undefined ? selectedProjectId : internalProjectId;
  const setActiveProjectId = (next: string | null | ((current: string | null) => string | null)) => {
    const resolved = typeof next === "function" ? next(activeProjectId) : next;
    if (onSelectProjectId) onSelectProjectId(resolved);
    else setInternalProjectId(resolved);
  };
  const [agentOpen, setAgentOpen] = useState(true);
  const [agentWidth, setAgentWidth] = useState(400);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [mounted, setMounted] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const appliedTaskIds = useRef(new Set<string>());
  const previousTaskId = useRef<string | null>(null);
  const [taskProjects, setTaskProjects] = useState<Record<string, string>>({});
  const [importedTaskIds] = useState(() => new Set<string>());

  useEffect(() => {
    if (!agentTask) {
      previousTaskId.current = null;
      return;
    }
    if (!hydrated || !wideMode) return;
    const entering = previousTaskId.current !== agentTask.task.id;
    previousTaskId.current = agentTask.task.id;
    if (appliedTaskIds.current.has(agentTask.task.id)) {
      const id = agentTask.task.resourceId || taskProjects[agentTask.task.id];
      if (entering && !activeProjectId && id && projects.some((project) => project.id === id)) queueMicrotask(() => setActiveProjectId((current) => current || id));
      return;
    }
    appliedTaskIds.current.add(agentTask.task.id);
    if (!activeProjectId && agentTask.task.action === "create" && !agentTask.task.resourceId && agentTask.task.status === "pending") {
      const id = createProject(agentTask.task.target);
      queueMicrotask(() => setTaskProjects((current) => ({ ...current, [agentTask.task.id]: id })));
      queueMicrotask(() => setActiveProjectId((current) => current || id));
      agentTask.onUpdate({ status: agentTask.task.imageIds.length ? "review" : "completed", resourceId: id });
      return;
    }
    const target = agentTask.task.resourceId || agentTask.task.target;
    const matches = target ? projects.filter((project) => project.id === target || project.title === target) : [];
    if (matches.length === 1 && (!activeProjectId || activeProjectId === matches[0].id)) {
      const id = matches[0].id;
      queueMicrotask(() => setTaskProjects((current) => ({ ...current, [agentTask.task.id]: id })));
      if (!activeProjectId) queueMicrotask(() => setActiveProjectId((current) => current || id));
      if (agentTask.task.status === "pending") agentTask.onUpdate({ status: agentTask.task.action === "open" ? "completed" : "review", resourceId: id });
      return;
    }
    if (agentTask.task.status === "pending") agentTask.onUpdate({ status: "review" });
  }, [agentTask, hydrated, wideMode, projects, activeProjectId, createProject, taskProjects]);

  const openProject = (id: string) => {
    setActiveProjectId(id);
    if (agentTask) setTaskProjects((current) => ({ ...current, [agentTask.task.id]: id }));
    agentTask?.onUpdate({ status: agentTask.task.action === "open" || (agentTask.task.action === "create" && !agentTask.task.imageIds.length) ? "completed" : "review", resourceId: id });
  };

  const startProject = () => openProject(createProject());

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const sortedProjects = useMemo(() => {
    const list = [...projects];
    if (sortMode === "name") list.sort((a, b) => a.title.localeCompare(b.title, locale === "en" ? "en" : "zh"));
    else if (sortMode === "created") list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }, [locale, projects, sortMode]);

  const activeCanvasSessionId = activeProjectId ? `canvas:${activeProjectId}` : "";

  const formatRelativeTime = (value: string) => {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return "";
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (!minutes) return t("canvas.homeJustNow");
    const formatter = new Intl.RelativeTimeFormat(intlLocale, { numeric: "auto" });
    if (minutes < 60) return formatter.format(-minutes, "minute");
    if (minutes < 1440) return formatter.format(-Math.floor(minutes / 60), "hour");
    return formatter.format(-Math.floor(minutes / 1440), "day");
  };

  const movePointerLight = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    element.style.setProperty("--light-x", `${event.clientX - rect.left}px`);
    element.style.setProperty("--light-y", `${event.clientY - rect.top}px`);
  };

  const canvasTools = [
    { key: "text", cover: "campaign-poster", label: t("canvas.homeToolText") },
    { key: "image", cover: "character-sheet", label: t("canvas.homeToolImage") },
    { key: "video", cover: "cinematic-shot", label: t("canvas.homeToolVideo") },
    { key: "audio", cover: "album-art", label: t("canvas.homeToolAudio") },
    { key: "config", cover: "visual-restyle", label: t("canvas.homeToolConfig") },
  ];

  // 画布仅在宽屏模式下可用（按宽度模式判断，非检测设备），以降低适配成本。
  if (!wideMode) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-border py-20">
        <div className="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
          <Frame className="size-10 text-muted-foreground" />
          <h2 className="text-base font-semibold">{t("canvas.wideRequiredTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("canvas.wideRequiredDesc")}</p>
          <Button size="sm" onClick={onEnableWideMode}>
            <PanelLeftOpen className="size-4" />
            {t("canvas.switchWideMode")}
          </Button>
        </div>
      </div>
    );
  }

  if (activeProjectId) {
    const activeProject = projects.find((project) => project.id === activeProjectId);
    return (
      <div className="flex h-full min-h-[70vh] w-full overflow-hidden bg-background">
        <div className="relative min-w-0 flex-1">
          <CanvasEditor projectId={activeProjectId} onBack={() => setActiveProjectId(null)} onRequireApiKey={onConfigureApiKey} showToast={showToast} showPromptGallery={showPromptGallery} agentTask={agentTask && taskProjects[agentTask.task.id] === activeProjectId ? agentTask : undefined} importedTaskIds={importedTaskIds} hideFloatingHeader={Boolean(onSelectProjectId)} />
          {!agentOpen && (
            <Button type="button" className="absolute right-4 top-4 z-30 gap-2 shadow-lg" size="sm" onClick={() => setAgentOpen(true)}>
              <Bot className="size-4" />画布 Agent
            </Button>
          )}
        </div>
        {agentOpen && activeProject && (
          <aside className="relative hidden h-full shrink-0 border-l border-border/80 bg-[#111114] xl:block" style={{ width: agentWidth }}>
            <div
              className="absolute -left-1 inset-y-0 z-40 w-2 cursor-col-resize transition-colors hover:bg-primary/50"
              title="拖动调整 Agent 宽度，双击复原"
              onDoubleClick={() => setAgentWidth(400)}
              onPointerDown={(event) => {
                event.preventDefault();
                const startX = event.clientX;
                const startWidth = agentWidth;
                event.currentTarget.setPointerCapture(event.pointerId);
                const move = (moveEvent: PointerEvent) => setAgentWidth(Math.max(340, Math.min(680, startWidth + startX - moveEvent.clientX)));
                const up = () => {
                  window.removeEventListener('pointermove', move);
                  window.removeEventListener('pointerup', up);
                };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up, { once: true });
              }}
            />
            <CanvasProjectAgent key={activeCanvasSessionId} project={activeProject} sessionId={activeCanvasSessionId} onClose={() => setAgentOpen(false)} />
          </aside>
        )}
      </div>
    );
  }

  const handleImport = async (file: File) => {
    try {
      const imported = await importCanvasProjectsFromZip(file);
      imported.forEach((project) => importProject(project));
      showToast(t("canvas.importedToast", { count: imported.length }), "success");
    } catch {
      showToast(t("canvas.importFailedToast"), "error");
    }
  };

  const ready = mounted && hydrated;

  return (
    <>
      <div className="canvas-home nova-page-enter">
        <section className="grid gap-6 text-center" aria-label={t("canvas.newCanvas")}>
          <div>
            <h1 className="text-2xl font-semibold leading-9 sm:text-[30px]">{t("canvas.homeTitle")}</h1>
            <div className="mt-2 leading-5">
              <HitokotoLine />
            </div>
          </div>
          <button type="button" disabled={!ready} onClick={startProject} className="canvas-create" onPointerMove={movePointerLight}>
            <span className="grid size-[46px] place-items-center rounded-[13px] bg-foreground text-background">
              <Plus size={22} />
            </span>
            <span className="text-[15px] font-semibold">{t("canvas.newCanvas")}</span>
            <span className="text-xs text-muted-foreground">{t("canvas.homeCreateDesc")}</span>
          </button>
        </section>

        <section className="grid gap-4">
          <h2 className="text-base font-semibold">{t("canvas.homeTools")}</h2>
          <div className="canvas-highlights">
            <div ref={railRef} className="canvas-rail">
              {canvasTools.map((tool) => (
                <button key={tool.key} type="button" disabled={!ready} onClick={startProject}>
                  <img src={`/skill-covers/${tool.cover}.jpg`} alt="" />
                  <span className="grid gap-1 text-sm font-medium">
                    {tool.label}
                    <small className="text-xs font-normal text-muted-foreground">{t("canvas.homeTryNow")}</small>
                  </span>
                </button>
              ))}
            </div>
            <button type="button" aria-label={t("canvas.homePrev")} onClick={() => railRef.current?.scrollBy({ left: -304 })}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" aria-label={t("canvas.homeNext")} onClick={() => railRef.current?.scrollBy({ left: 304 })}>
              <ChevronRight size={17} />
            </button>
          </div>
        </section>

        <section className="grid gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground sm:gap-6">
            <h2 className="mr-auto flex items-center gap-2 text-base font-semibold text-foreground">
              {t("canvas.homeRecent")}
              <span className="rounded-full bg-muted px-1.5 text-xs font-normal text-muted-foreground">{projects.length}</span>
            </h2>
            {projects.length > 0 && <Select<SortMode> value={sortMode} onValueChange={setSortMode} options={sortOptions} size="sm" contentClassName="min-w-32" />}
            <input
              ref={importInputRef}
              type="file"
              accept=".zip"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleImport(file);
                event.target.value = "";
              }}
            />
            <button type="button" className="flex items-center gap-1 hover:text-foreground" onClick={() => importInputRef.current?.click()}>
              <Upload size={13} />
              {t("canvas.import")}
            </button>
            <button
              type="button"
              onClick={() => onOpenAllProjects?.()}
              className="flex items-center gap-1 transition-colors hover:text-foreground"
            >
              {t("canvas.homeAll")}
              <ArrowRight size={14} />
            </button>
          </div>

          {!ready ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-border py-16 text-sm text-muted-foreground">{t("canvas.loading")}</div>
          ) : projects.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">{t("canvas.emptyCanvases")}</div>
          ) : (
            <div className="canvas-recents">
              {sortedProjects.map((project) => (
                <article key={project.id} className="canvas-preview nova-card-hover group">
                  <CanvasThumbnail nodes={project.nodes} bare />
                  {editingId === project.id ? (
                    <form
                      className="canvas-preview-rename absolute inset-x-3 bottom-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        renameProject(project.id, editingTitle);
                        setEditingId(null);
                      }}
                    >
                      <Input
                        autoFocus
                        value={editingTitle}
                        onChange={(event) => setEditingTitle(event.target.value)}
                        onBlur={() => {
                          renameProject(project.id, editingTitle);
                          setEditingId(null);
                        }}
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="canvas-preview-open absolute inset-0 flex w-full flex-col justify-end p-3 text-left"
                      aria-label={`${t("canvas.openCanvasAria")} ${project.title}`}
                      onClick={() => openProject(project.id)}
                    >
                      <span className="block min-w-0">
                        <span className="block truncate text-sm font-medium">{project.title}</span>
                        <span className="mt-1 block text-xs text-white/70">
                          {t("canvas.nodeCountMeta", { count: project.nodes.length, time: formatRelativeTime(project.updatedAt) })}
                        </span>
                      </span>
                    </button>
                  )}
                  <div className="canvas-preview-actions absolute right-2 top-2 flex items-center gap-1">
                    <button
                      type="button"
                      className="nova-icon-btn"
                      aria-label={t("canvas.clickToRename")}
                      title={t("canvas.clickToRename")}
                      onClick={() => {
                        setEditingId(project.id);
                        setEditingTitle(project.title);
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      className="nova-icon-btn"
                      aria-label={t("canvas.export")}
                      title={t("canvas.export")}
                      onClick={() => void exportCanvasProjects([project], project.title || t("canvas.workspaceTitle"))}
                    >
                      <Download size={16} />
                    </button>
                    <button type="button" className="nova-icon-btn" aria-label={t("canvas.delete")} title={t("canvas.delete")} onClick={() => setDeleteId(project.id)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <Dialog open={Boolean(deleteId)} onOpenChange={(open) => !open && setDeleteId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("canvas.deleteCanvasTitle")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t("canvas.deleteCanvasDesc")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleteId) deleteProjects([deleteId]);
                setDeleteId(null);
              }}
            >
              {t("canvas.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
