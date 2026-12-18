"use client";

import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, BetweenHorizontalStart, BetweenVerticalStart, CircleDot, Columns3, Film, Grid2x2, Hand, Image as ImageIcon, Info, LayoutDashboard, LayoutTemplate, LibraryBig, MousePointer2, Music, Redo2, Rows3, Search, Settings2, SlidersHorizontal, Sparkles, Square, Trash2, Type, Undo2, Workflow } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/toggle-group";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CanvasBackgroundMode } from "../lib/canvas-theme";
import type { CanvasInteractionMode } from "../types";
import type { CanvasArrangeMode } from "../utils/canvas-layout";
import { CanvasTooltip } from "./canvas-ui";

type CanvasToolbarProps = {
  className?: string;
  selectedCount: number;
  nodeCount: number;
  selectedConfigCount: number;
  canUndo: boolean;
  canRedo: boolean;
  backgroundMode: CanvasBackgroundMode;
  showImageInfo: boolean;
  interactionMode: CanvasInteractionMode;
  showPromptGallery?: boolean;
  onAddImage: () => void;
  onAddVideo: () => void;
  onAddAudio: () => void;
  onAddText: () => void;
  onAddAnnotation: () => void;
  onAddConfig: () => void;
  onImportPromptGallery: () => void;
  onOpenTemplate: () => void;
  onOpenLayout: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
  onArrange: (mode: CanvasArrangeMode | "graph") => void;
  onGenerateSelected: () => void;
  onSearch: () => void;
  onBackgroundModeChange: (mode: CanvasBackgroundMode) => void;
  onShowImageInfoChange: (value: boolean) => void;
  onInteractionModeChange: (mode: CanvasInteractionMode) => void;
};

export function CanvasToolbar({
  className,
  selectedCount,
  nodeCount,
  selectedConfigCount,
  canUndo,
  canRedo,
  backgroundMode,
  showImageInfo,
  interactionMode,
  showPromptGallery = true,
  onAddImage,
  onAddVideo,
  onAddAudio,
  onAddText,
  onAddAnnotation,
  onAddConfig,
  onImportPromptGallery,
  onOpenTemplate,
  onOpenLayout,
  onUndo,
  onRedo,
  onDelete,
  onArrange,
  onGenerateSelected,
  onSearch,
  onBackgroundModeChange,
  onShowImageInfoChange,
  onInteractionModeChange,
}: CanvasToolbarProps) {
  const { t } = useI18n();
  return (
    // 定位用 -translate-x-1/2（Tailwind v4 走独立的 translate 属性），与 animate-in 的 transform 关键帧互不覆盖
    <div
      data-canvas-no-zoom
      className={cn("absolute top-4 left-1/2 z-50 flex -translate-x-1/2 animate-in items-center gap-1 rounded-2xl border border-border bg-card/95 px-2 py-1.5 shadow-lg duration-200 fade-in-0 slide-in-from-top-2 backdrop-blur transition-shadow hover:shadow-xl", className)}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Segmented
        value={interactionMode}
        onChange={onInteractionModeChange}
        options={[
          { value: "select", icon: <MousePointer2 />, title: t("canvas.toolbar.selectMode") },
          { value: "pan", icon: <Hand />, title: t("canvas.toolbar.panMode") },
        ]}
        className="border-0 bg-transparent p-0"
      />

      <div className="mx-1 h-5 w-px bg-border" />

      <CanvasTooltip label={t("canvas.toolbar.addImage")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddImage} aria-label={t("canvas.toolbar.addImage")}>
          <ImageIcon className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.addVideoTitle")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddVideo} aria-label={t("canvas.toolbar.addVideo")}>
          <Film className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.addAudioTitle")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddAudio} aria-label={t("canvas.toolbar.addAudio")}>
          <Music className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.addText")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddText} aria-label={t("canvas.toolbar.addText")}>
          <Type className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.addAnnotation")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddAnnotation} aria-label={t("canvas.toolbar.addAnnotation")}>
          <Square className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.addConfigTitle")}>
        <Button variant="ghost" size="icon-sm" onClick={onAddConfig} aria-label={t("canvas.toolbar.addConfig")}>
          <Settings2 className="size-4" />
        </Button>
      </CanvasTooltip>
      {showPromptGallery && (
        <CanvasTooltip label={t("canvas.toolbar.importPromptGallery")}>
          <Button variant="ghost" size="icon-sm" onClick={onImportPromptGallery} aria-label={t("canvas.toolbar.importPromptGallery")}>
            <LibraryBig className="size-4" />
          </Button>
        </CanvasTooltip>
      )}
      <CanvasTooltip label={t("canvas.toolbar.workflowTemplates")}>
        <Button variant="ghost" size="icon-sm" onClick={onOpenTemplate} aria-label={t("canvas.toolbar.workflowTemplates")}>
          <LayoutDashboard className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.layoutMode")}>
        <Button variant="ghost" size="icon-sm" onClick={onOpenLayout} aria-label={t("canvas.toolbar.layoutMode")}>
          <LayoutTemplate className="size-4" />
        </Button>
      </CanvasTooltip>

      <div className="mx-1 h-5 w-px bg-border" />

      <CanvasTooltip label={t("canvas.toolbar.undo")}>
        <Button variant="ghost" size="icon-sm" disabled={!canUndo} onClick={onUndo} aria-label={t("canvas.toolbar.undo")}>
          <Undo2 className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.redo")}>
        <Button variant="ghost" size="icon-sm" disabled={!canRedo} onClick={onRedo} aria-label={t("canvas.toolbar.redo")}>
          <Redo2 className="size-4" />
        </Button>
      </CanvasTooltip>
      <CanvasTooltip label={t("canvas.toolbar.searchNodes")}>
        <Button variant="ghost" size="icon-sm" onClick={onSearch} aria-label={t("canvas.toolbar.searchNodes")}>
          <Search className="size-4" />
        </Button>
      </CanvasTooltip>

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("canvas.toolbar.arrangeNodes")}
          title={t("canvas.toolbar.arrangeNodes")}
          disabled={nodeCount < 2}
          className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}
        >
          <AlignStartVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("canvas.toolbar.alignLabel")}</DropdownMenuLabel>
            <ArrangeItem label={t("canvas.toolbar.alignLeft")} icon={<AlignStartVertical />} disabled={selectedCount < 2} onClick={() => onArrange("align-left")} />
            <ArrangeItem label={t("canvas.toolbar.alignCenterH")} icon={<AlignCenterVertical />} disabled={selectedCount < 2} onClick={() => onArrange("align-center-horizontal")} />
            <ArrangeItem label={t("canvas.toolbar.alignRight")} icon={<AlignEndVertical />} disabled={selectedCount < 2} onClick={() => onArrange("align-right")} />
            <ArrangeItem label={t("canvas.toolbar.alignTop")} icon={<AlignStartHorizontal />} disabled={selectedCount < 2} onClick={() => onArrange("align-top")} />
            <ArrangeItem label={t("canvas.toolbar.alignCenterV")} icon={<AlignCenterHorizontal />} disabled={selectedCount < 2} onClick={() => onArrange("align-center-vertical")} />
            <ArrangeItem label={t("canvas.toolbar.alignBottom")} icon={<AlignEndHorizontal />} disabled={selectedCount < 2} onClick={() => onArrange("align-bottom")} />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("canvas.toolbar.distributeLabel")}</DropdownMenuLabel>
            <ArrangeItem label={t("canvas.toolbar.distH")} icon={<BetweenHorizontalStart />} disabled={selectedCount < 3} onClick={() => onArrange("distribute-horizontal")} />
            <ArrangeItem label={t("canvas.toolbar.distV")} icon={<BetweenVerticalStart />} disabled={selectedCount < 3} onClick={() => onArrange("distribute-vertical")} />
            <ArrangeItem label={t("canvas.toolbar.row")} icon={<Columns3 />} disabled={selectedCount < 2} onClick={() => onArrange("row")} />
            <ArrangeItem label={t("canvas.toolbar.column")} icon={<Rows3 />} disabled={selectedCount < 2} onClick={() => onArrange("column")} />
            <ArrangeItem label={t("canvas.toolbar.grid")} icon={<Grid2x2 />} disabled={selectedCount < 2} onClick={() => onArrange("grid")} />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <ArrangeItem label={t("canvas.toolbar.graph")} icon={<Workflow />} onClick={() => onArrange("graph")} />
        </DropdownMenuContent>
      </DropdownMenu>

      {selectedConfigCount > 1 && (
        <CanvasTooltip label={t("canvas.toolbar.generateSelected", { count: selectedConfigCount })}>
          <Button variant="ghost" size="icon-sm" onClick={onGenerateSelected} aria-label={t("canvas.toolbar.generateSelectedAria")}>
            <Sparkles className="size-4" />
          </Button>
        </CanvasTooltip>
      )}

      <div className="mx-1 h-5 w-px bg-border" />

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("canvas.toolbar.displaySettings")}
          title={t("canvas.toolbar.displaySettings")}
          className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}
        >
          <SlidersHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("canvas.toolbar.backgroundLabel")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={backgroundMode} onValueChange={(value) => onBackgroundModeChange(value as CanvasBackgroundMode)}>
              <DropdownMenuRadioItem value="lines"><Grid2x2 />{t("canvas.toolbar.bgLines")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dots"><CircleDot />{t("canvas.toolbar.bgDots")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="blank"><Square />{t("canvas.toolbar.bgBlank")}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={showImageInfo} onCheckedChange={(checked) => onShowImageInfoChange(Boolean(checked))}>
            <Info />{t("canvas.toolbar.showImageInfo")}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {selectedCount > 0 && (
        <>
          <div className="mx-1 h-5 w-px bg-border" />
          <CanvasTooltip label={t("canvas.toolbar.deleteSelected", { count: selectedCount })}>
            <Button variant="destructive" size="icon-sm" onClick={onDelete} aria-label={t("canvas.toolbar.deleteSelectedAria")}>
              <Trash2 className="size-4" />
            </Button>
          </CanvasTooltip>
        </>
      )}
    </div>
  );
}

function ArrangeItem({ label, icon, disabled, onClick }: { label: string; icon: React.ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <DropdownMenuItem disabled={disabled} onClick={onClick}>
      {icon}
      {label}
    </DropdownMenuItem>
  );
}
