"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Bot, Check, ChevronLeft, ChevronRight, CloudAlert, Download, FolderOpen, Frame, Layers, LoaderCircle, PanelLeftOpen, Plus, Trash2, Upload } from "lucide-react";
import { nanoid } from "nanoid";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CanvasEditor } from "./CanvasEditor";
import { CanvasProjectAgent } from "./CanvasProjectAgent";
import type { CanvasAgentEditorHandle } from "./canvas-agent-tools";
import "./canvas-space.css";
import { CanvasThumbnail } from "./components/canvas-thumbnail";
import { flushPendingCanvasSave, useCanvasStore } from "./stores/use-canvas-store";
import { useCanvasConfigStore } from "./stores/use-canvas-config-store";
import { CanvasNodeType } from "./types";
import { getNodeSpec } from "./constants";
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
  space?: boolean;
  openProjectRequest?: { id: string } | null;
  onNavigate?: (tab: "image-to-slice" | "gif" | "reverse-prompt" | "projects") => void;
  onActiveProjectChange?: (id: string | null) => void;
};

type SortMode = "updated" | "created" | "name";

const highlights = [
  { zh: "文字编辑", en: "Text editing", mode: "text", cover: "campaign-poster" },
  { zh: "图像生成", en: "Image generation", mode: "image", cover: "character-sheet" },
  { zh: "视频生成", en: "Video generation", mode: "video", cover: "cinematic-shot" },
  { zh: "UI 设计模式", en: "UI design", tab: "image-to-slice", cover: "visual-restyle" },
  { zh: "动图生成", en: "GIF generation", tab: "gif", cover: "mv-sequence" },
  { zh: "反推提示词", en: "Reverse prompts", tab: "reverse-prompt", cover: "cinematic-still" },
] as const;

function CanvasProjectHeader({ projectId, onBack, onOpenAgent }: { projectId: string; onBack: () => void; onOpenAgent?: () => void }) {
  const { t, locale } = useI18n();
  const title = useCanvasStore(state => state.projects.find(project => project.id === projectId)?.title) ?? t("canvas.canvasFallbackTitle");
  const renameProject = useCanvasStore(state => state.renameProject);
  const saveStatus = useCanvasStore(state => state.saveStatus);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);

  const commitTitle = () => {
    if (titleDraft !== null) renameProject(projectId, titleDraft);
    setTitleDraft(null);
  };

  return (
    <header className="canvas-space-header flex min-h-[52px] shrink-0 items-center gap-2 border-b border-border px-3">
      <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={() => { void flushPendingCanvasSave().then(onBack); }}>
        <ArrowLeft className="size-4" />
        {t("canvas.canvasList")}
      </Button>
      {titleDraft !== null ? (
        <form className="min-w-0" onSubmit={event => { event.preventDefault(); commitTitle(); }}>
          <Input autoFocus value={titleDraft} onChange={event => setTitleDraft(event.target.value)} onBlur={commitTitle} className="h-8 w-44 max-w-full text-xs" />
        </form>
      ) : (
        <button type="button" title={t("canvas.clickToRename")} onClick={() => setTitleDraft(title)} className="max-w-48 truncate rounded-md border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">{title}</button>
      )}
      <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground" aria-live="polite">
        {saveStatus === "saving" ? <LoaderCircle className="size-3 animate-spin" /> : saveStatus === "error" ? <CloudAlert className="size-3 text-destructive" /> : <Check className="size-3" />}
        <span className="truncate">{saveStatus === "saving" ? t("canvas.saveStatusSaving") : saveStatus === "error" ? t("canvas.saveStatusError") : t("canvas.saveStatusSaved")}</span>
      </span>
      {onOpenAgent && <Button data-canvas-agent type="button" variant="outline" size="sm" className="ml-auto h-8 shrink-0" onClick={onOpenAgent}><Bot className="size-4" />{locale === "en" ? "Canvas Agent" : "画布 Agent"}</Button>}
    </header>
  );
}

export function CanvasWorkspace({ wideMode, onConfigureApiKey, onEnableWideMode, showToast, showPromptGallery, agentTask, space = false, openProjectRequest = null, onNavigate, onActiveProjectChange }: CanvasWorkspaceProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const canEdit = space || wideMode;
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

  const [selectedProjectId, setActiveProjectId] = useState<string | null>(null);
  const activeProject = projects.find(project => project.id === selectedProjectId);
  const activeProjectId = activeProject?.id ?? null;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [mounted, setMounted] = useState(false);
  const [agentOpen, setAgentOpen] = useState(true);
  const [agentWidth, setAgentWidth] = useState(400);
  const agentEditorRef = useRef<CanvasAgentEditorHandle | null>(null);
  const resizeStart = useRef<{ x: number; width: number } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const handledOpenProjectRequest = useRef<CanvasWorkspaceProps["openProjectRequest"]>(null);
  const openingProject = useRef(false);
  const appliedTaskIds = useRef(new Set<string>());
  const previousTaskId = useRef<string | null>(null);
  const [taskProjects, setTaskProjects] = useState<Record<string, string>>({});
  const [importedTaskIds] = useState(() => new Set<string>());

  useEffect(() => {
    if (!openProjectRequest) {
      handledOpenProjectRequest.current = null;
      return;
    }
    if (!hydrated || !canEdit || handledOpenProjectRequest.current === openProjectRequest || !projects.some(project => project.id === openProjectRequest.id)) return;
    handledOpenProjectRequest.current = openProjectRequest;
    if (activeProjectId === openProjectRequest.id) return;
    openingProject.current = true;
    queueMicrotask(() => {
      if (handledOpenProjectRequest.current === openProjectRequest) setActiveProjectId(openProjectRequest.id);
      openingProject.current = false;
    });
  }, [activeProjectId, canEdit, hydrated, openProjectRequest, projects]);

  useEffect(() => {
    onActiveProjectChange?.(activeProjectId);
  }, [activeProjectId, onActiveProjectChange]);

  useEffect(() => {
    if (!agentTask) {
      previousTaskId.current = null;
      return;
    }
    if (!hydrated || !canEdit || openingProject.current) return;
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
  }, [agentTask, hydrated, canEdit, projects, activeProjectId, createProject, taskProjects]);

  const openProject = (id: string) => {
    setActiveProjectId(id);
    if (agentTask) setTaskProjects((current) => ({ ...current, [agentTask.task.id]: id }));
    agentTask?.onUpdate({ status: agentTask.task.action === "open" || (agentTask.task.action === "create" && !agentTask.task.imageIds.length) ? "completed" : "review", resourceId: id });
  };

  const startProject = () => openProject(createProject());

  const openHighlight = (item: typeof highlights[number]) => {
    if ("tab" in item) {
      onNavigate?.(item.tab);
      return;
    }
    const type = item.mode === "text" ? CanvasNodeType.Text : CanvasNodeType.Config;
    const spec = getNodeSpec(type);
    const metadata = item.mode === "text" ? { ...spec.metadata } : {
      ...spec.metadata, generationMode: item.mode, genConfig: useCanvasConfigStore.getState().config,
    };
    openProject(importProject({
      title: en ? item.en : item.zh,
      nodes: [{ ...spec, id: nanoid(), type, metadata, position: { x: 80, y: 100 } }],
    }));
  };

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

  // 画布仅在宽屏模式下可用（按宽度模式判断，非检测设备），以降低适配成本。
  if (!canEdit) {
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

  if (activeProject && activeProjectId) {
    const editor = <CanvasEditor key={activeProjectId} projectId={activeProjectId} onBack={() => setActiveProjectId(null)} onRequireApiKey={onConfigureApiKey} showToast={showToast} showPromptGallery={showPromptGallery} agentTask={agentTask && taskProjects[agentTask.task.id] === activeProjectId ? agentTask : undefined} importedTaskIds={importedTaskIds} hideFloatingHeader={space} agentEditorRef={space ? agentEditorRef : undefined} />;
    if (space) {
      return (
        <div className="canvas-space-shell">
          <main className="canvas-space-main">
            <CanvasProjectHeader key={activeProjectId} projectId={activeProjectId} onBack={() => setActiveProjectId(null)} onOpenAgent={agentOpen ? undefined : () => setAgentOpen(true)} />
            <div className="canvas-space-editor relative min-h-0 flex-1">{editor}</div>
          </main>
          <aside data-canvas-agent className="canvas-space-agent" hidden={!agentOpen} style={{ "--canvas-agent-width": `${agentWidth}px` } as CSSProperties}>
            <div
              className="canvas-space-agent-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label={en ? "Resize Canvas Agent sidebar" : "调整画布 Agent 宽度"}
              aria-valuemin={320}
              aria-valuemax={680}
              aria-valuenow={agentWidth}
              tabIndex={0}
              onPointerDown={event => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                resizeStart.current = { x: event.clientX, width: agentWidth };
              }}
              onPointerMove={event => {
                const start = resizeStart.current;
                if (start) setAgentWidth(Math.max(320, Math.min(680, start.width + start.x - event.clientX)));
              }}
              onLostPointerCapture={() => { resizeStart.current = null; }}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                setAgentWidth(width => Math.max(320, Math.min(680, width + (event.key === "ArrowLeft" ? 24 : -24))));
              }}
              onDoubleClick={() => setAgentWidth(400)}
            />
            <CanvasProjectAgent key={activeProjectId} project={activeProject} editorRef={agentEditorRef} onConfigureApiKey={onConfigureApiKey} onClose={() => setAgentOpen(false)} />
          </aside>
        </div>
      );
    }
    return (
      <div className="relative h-full min-h-[70vh] w-full overflow-hidden rounded-2xl border border-border bg-card">
        {editor}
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

  return (
    <div className={space ? "mx-auto w-full max-w-[1440px] space-y-4 px-3 pt-4 pb-10 sm:px-8" : "space-y-4"}>
      {space && (
        <>
          <section className="mb-10 grid gap-6 text-center">
            <h1 className="text-2xl leading-9 font-semibold sm:text-[30px]">{en ? "Create freely on canvas" : "用画布，自由造梦"}</h1>
            <button type="button" disabled={!hydrated} onClick={startProject} className="group relative grid min-h-[196px] place-content-center justify-items-center gap-2.5 overflow-hidden rounded-[20px] border border-border bg-foreground/[.03] p-6 transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-60">
              <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(currentColor_1px,transparent_1.5px)] bg-size-[22px_22px] opacity-10 [mask-image:radial-gradient(ellipse,black,transparent_88%)]" />
              <span className="grid size-[46px] place-items-center rounded-[13px] bg-foreground text-background transition-transform motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:-rotate-12"><Plus size={22} /></span>
              <span className="text-[15px] font-semibold">{t("canvas.newCanvas")}</span>
              <span className="text-xs text-muted-foreground">{en ? "Start with a blank canvas and connect nodes freely" : "点击创建空白自由画布，支持多节点连线"}</span>
            </button>
          </section>
          <section className="mb-10 grid min-w-0 gap-4">
            <h2 className="font-semibold">{en ? "Highlights" : "亮点功能"}</h2>
            <div className="group relative min-w-0">
              <div ref={rail} className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto motion-safe:scroll-smooth [scrollbar-width:none]">
                {highlights.filter(item => !("tab" in item) || onNavigate).map(item => (
                  <button key={item.cover} type="button" disabled={!hydrated} onClick={() => openHighlight(item)} className="flex basis-[min(294px,92%)] shrink-0 snap-start items-center gap-4 rounded-2xl bg-foreground/[.04] p-1 text-left transition-colors hover:bg-muted disabled:opacity-60">
                    <img src={`/skill-covers/${item.cover}.jpg`} alt="" className="h-[78px] w-[49%] rounded-xl object-cover" />
                    <span className="grid gap-1 text-sm font-medium">{en ? item.en : item.zh}<small className="text-xs font-normal text-muted-foreground">{en ? "Try now" : "立即体验"}</small></span>
                  </button>
                ))}
              </div>
              {[-1, 1].map(direction => (
                <button key={direction} type="button" aria-label={direction < 0 ? (en ? "Previous" : "上一个") : (en ? "Next" : "下一个")} onClick={() => rail.current?.scrollBy({ left: direction * 304 })}
                  className={cn("absolute top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full border border-border bg-card shadow-sm transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100", direction < 0 ? "-left-3" : "-right-3")}>
                  {direction < 0 ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
                </button>
              ))}
            </div>
          </section>
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {space ? (
          <h2 className="flex items-center gap-2 font-semibold">{en ? "Recent canvases" : "最近画布"}<span className="rounded-full bg-muted px-1.5 text-xs font-normal text-muted-foreground">{projects.length}</span></h2>
        ) : <div>
          <h2 className="text-lg font-semibold tracking-tight">{t("canvas.workspaceTitle")}</h2>
          <p className="text-xs text-muted-foreground">{t("canvas.workspaceDesc")}</p>
        </div>}
        <div className="flex items-center gap-2">
          {projects.length > 0 && (
            <Select<SortMode> value={sortMode} onValueChange={setSortMode} options={sortOptions} size="sm" contentClassName="min-w-32" />
          )}
          <input ref={importInputRef} type="file" accept=".zip" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleImport(file); event.target.value = ""; }} />
          <Button variant="outline" size="sm" onClick={() => importInputRef.current?.click()}>
            <Upload className="size-4" />
            {t("canvas.import")}
          </Button>
          {space ? onNavigate && <Button variant="ghost" size="sm" onClick={() => onNavigate("projects")}>{en ? "All projects" : "全部项目"}<ChevronRight className="size-4" /></Button> : <Button size="sm" onClick={startProject}>
            <Plus className="size-4" />
            {t("canvas.newCanvas")}
          </Button>}
        </div>
      </div>

      {!mounted || !hydrated ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border py-16 text-sm text-muted-foreground">{t("canvas.loading")}</div>
      ) : projects.length === 0 && space ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{en ? "No canvases yet" : "暂无画布"}</p>
      ) : projects.length === 0 ? (
        <button
          type="button"
          onClick={startProject}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
        >
          <Layers className="size-8" />
          {t("canvas.emptyCanvases")}
        </button>
      ) : (
        <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3", space && "xl:grid-cols-4")}>
          {sortedProjects.map((project) => (
            <div key={project.id} className={cn("group flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm transition-colors hover:border-primary/40")}>
              <button type="button" className="block w-full" aria-label={t("canvas.openCanvasAria")} onClick={() => openProject(project.id)}>
                <CanvasThumbnail nodes={project.nodes} />
              </button>

              {editingId === project.id ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    renameProject(project.id, editingTitle);
                    setEditingId(null);
                  }}
                >
                  <Input autoFocus value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onBlur={() => { renameProject(project.id, editingTitle); setEditingId(null); }} />
                </form>
              ) : (
                <button type="button" className="w-full rounded-md text-left transition-colors hover:text-primary" title={t("canvas.clickToRename")} onClick={() => { setEditingId(project.id); setEditingTitle(project.title); }}>
                  <span className="line-clamp-1 font-medium">{project.title}</span>
                </button>
              )}

              <p className="text-xs text-muted-foreground">
                {t("canvas.nodeCountMeta", {
                  count: project.nodes.length,
                  time: new Date(project.updatedAt).toLocaleString(intlLocale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
                })}
              </p>
              <div className="flex items-center gap-1">
                <Button variant="secondary" size="sm" className="flex-1" onClick={() => openProject(project.id)}>
                  <FolderOpen className="size-4" />
                  {t("canvas.open")}
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={t("canvas.export")} onClick={() => void exportCanvasProjects([project], project.title || t("canvas.workspaceTitle"))}>
                  <Download className="size-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={t("canvas.delete")} onClick={() => setDeleteId(project.id)}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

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
    </div>
  );
}
