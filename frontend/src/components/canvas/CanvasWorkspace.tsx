"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FolderOpen, Frame, Layers, PanelLeftOpen, Plus, Trash2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CanvasEditor } from "./CanvasEditor";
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
};

type SortMode = "updated" | "created" | "name";

export function CanvasWorkspace({ wideMode, onConfigureApiKey, onEnableWideMode, showToast, showPromptGallery, agentTask }: CanvasWorkspaceProps) {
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

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [mounted, setMounted] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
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
    return (
      <div className="relative h-full min-h-[70vh] w-full overflow-hidden rounded-2xl border border-border bg-card">
        <CanvasEditor projectId={activeProjectId} onBack={() => setActiveProjectId(null)} onRequireApiKey={onConfigureApiKey} showToast={showToast} showPromptGallery={showPromptGallery} agentTask={agentTask && taskProjects[agentTask.task.id] === activeProjectId ? agentTask : undefined} importedTaskIds={importedTaskIds} />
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{t("canvas.workspaceTitle")}</h2>
          <p className="text-xs text-muted-foreground">{t("canvas.workspaceDesc")}</p>
        </div>
        <div className="flex items-center gap-2">
          {projects.length > 0 && (
            <Select<SortMode> value={sortMode} onValueChange={setSortMode} options={sortOptions} size="sm" contentClassName="min-w-32" />
          )}
          <input ref={importInputRef} type="file" accept=".zip" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleImport(file); event.target.value = ""; }} />
          <Button variant="outline" size="sm" onClick={() => importInputRef.current?.click()}>
            <Upload className="size-4" />
            {t("canvas.import")}
          </Button>
          <Button size="sm" onClick={startProject}>
            <Plus className="size-4" />
            {t("canvas.newCanvas")}
          </Button>
        </div>
      </div>

      {!mounted || !hydrated ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border py-16 text-sm text-muted-foreground">{t("canvas.loading")}</div>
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
