"use client";

import type { ReactNode } from "react";
import { Compass, Focus, HelpCircle } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { canvasTheme } from "../lib/canvas-theme";
import { CanvasTooltip } from "./canvas-ui";
import { useI18n } from "@/lib/i18n";

type CanvasZoomControlsProps = {
  scale: number;
  onScaleChange: (scale: number) => void;
  onReset: () => void;
  isMiniMapOpen: boolean;
  onToggleMiniMap: () => void;
};

export function CanvasZoomControls({ scale, onScaleChange, onReset, isMiniMapOpen, onToggleMiniMap }: CanvasZoomControlsProps) {
  const { t } = useI18n();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const theme = canvasTheme;

  return (
    <div className="absolute bottom-5 left-5 z-50 animate-in duration-200 fade-in-0 slide-in-from-bottom-2" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
      <div className="flex h-14 items-center gap-1 rounded-xl border border-border bg-card/95 px-2 shadow-lg backdrop-blur transition-shadow duration-200 hover:shadow-xl">
        <CanvasTooltip label={isMiniMapOpen ? t("canvas.zoomControls.closeMiniMap") : t("canvas.zoomControls.openMiniMap")}>
          <Button variant={isMiniMapOpen ? "secondary" : "ghost"} size="icon-sm" onClick={onToggleMiniMap} aria-label={isMiniMapOpen ? t("canvas.zoomControls.closeMiniMap") : t("canvas.zoomControls.openMiniMap")}>
            <Compass className="size-4" />
          </Button>
        </CanvasTooltip>
        <CanvasTooltip label={t("canvas.zoomControls.resetView")}>
          <Button variant="ghost" size="icon-sm" onClick={onReset} aria-label={t("canvas.zoomControls.resetView")}>
            <Focus className="size-4" />
          </Button>
        </CanvasTooltip>
        <input
          type="range"
          min="5"
          max="500"
          step="1"
          value={Math.round(scale * 100)}
          className="w-24"
          style={{ accentColor: theme.node.activeStroke }}
          onChange={(event) => onScaleChange(Number(event.target.value) / 100)}
          aria-label={t("canvas.zoomControls.zoomAria")}
        />
        <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(scale * 100)}%</span>
        <CanvasTooltip label={t("canvas.zoomControls.shortcuts")}>
          <Button variant={shortcutsOpen ? "secondary" : "ghost"} size="icon-sm" onClick={() => setShortcutsOpen(true)} aria-label={t("canvas.zoomControls.shortcuts")}>
            <HelpCircle className="size-4" />
          </Button>
        </CanvasTooltip>
      </div>
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("canvas.zoomControls.shortcuts")}</DialogTitle>
          </DialogHeader>
          <div className={cn("space-y-3 border-t border-border pt-4 text-sm")}>
            <Shortcut label={t("canvas.zoomControls.s1Label")} value={t("canvas.zoomControls.s1Value")} />
            <Shortcut label={t("canvas.zoomControls.s2Label")} value={t("canvas.zoomControls.s2Value")} />
            <Shortcut label={t("canvas.zoomControls.s3Label")} value={t("canvas.zoomControls.s3Value")} />
            <Shortcut label={t("canvas.zoomControls.s4Label")} value={t("canvas.zoomControls.s4Value")} />
            <Shortcut label={t("canvas.zoomControls.s5Label")} value={t("canvas.zoomControls.s5Value")} />
            <Shortcut label={t("canvas.zoomControls.s6Label")} value={t("canvas.zoomControls.s6Value")} />
            <Shortcut label={t("canvas.zoomControls.s7Label")} value={t("canvas.zoomControls.s7Value")} />
            <Shortcut label={t("canvas.zoomControls.s8Label")} value={t("canvas.zoomControls.s8Value")} />
            <Shortcut label={t("canvas.zoomControls.s9Label")} value={t("canvas.zoomControls.s9Value")} />
            <Shortcut label={t("canvas.zoomControls.s10Label")} value={t("canvas.zoomControls.s10Value")} />
            <Shortcut label={t("canvas.zoomControls.s11Label")} value={t("canvas.zoomControls.s11Value")} />
            <Shortcut label={t("canvas.zoomControls.s12Label")} value={t("canvas.zoomControls.s12Value")} />
            <Shortcut label={t("canvas.zoomControls.s13Label")} value={t("canvas.zoomControls.s13Value")} />
            <Shortcut label={t("canvas.zoomControls.s14Label")} value={t("canvas.zoomControls.s14Value")} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Shortcut({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-base font-medium">{label}</span>
      <span className="text-muted-foreground">{value}</span>
    </div>
  );
}
