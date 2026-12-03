"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { t as translate, useI18n } from "@/lib/i18n";

export function CanvasNodeSearchDialog({ open, onOpenChange, nodes, onSelect }: { open: boolean; onOpenChange: (open: boolean) => void; nodes: CanvasNodeData[]; onSelect: (node: CanvasNodeData) => void }) {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase(locale === "en" ? "en-US" : "zh-CN");
    if (!normalized) return nodes.slice(0, 30);
    return nodes.filter((node) => `${node.title}\n${node.metadata?.content || ""}\n${node.metadata?.composerContent || ""}\n${node.metadata?.mediaName || ""}`.toLocaleLowerCase(locale === "en" ? "en-US" : "zh-CN").includes(normalized)).slice(0, 50);
  }, [locale, nodes, query]);
  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setQuery(""); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("canvas.searchNodesTitle")}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus type="search" aria-label={t("canvas.searchNodesTitle")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("canvas.searchNodesPlaceholder")} className="pl-8" />
          </div>
          <div className="max-h-80 space-y-1 overflow-auto">
            {results.map((node) => (
              <button
                key={node.id}
                type="button"
                aria-label={t("canvas.locateNodeAria", { title: node.title })}
                className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-100 hover:bg-muted active:scale-[0.99]"
                onClick={() => { onSelect(node); onOpenChange(false); setQuery(""); }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{node.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{node.metadata?.content || node.metadata?.composerContent || node.metadata?.mediaName || nodeTypeLabel(node.type)}</span>
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{nodeTypeLabel(node.type)}</span>
              </button>
            ))}
            {results.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t("canvas.noMatchingNodes")}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function nodeTypeLabel(type: CanvasNodeType) {
  if (type === CanvasNodeType.Image) return translate("canvas.shortTypes.image");
  if (type === CanvasNodeType.Video) return translate("canvas.shortTypes.video");
  if (type === CanvasNodeType.Audio) return translate("canvas.shortTypes.audio");
  if (type === CanvasNodeType.Config) return translate("canvas.shortTypes.config");
  if (type === CanvasNodeType.TextAnnotation) return translate("canvas.shortTypes.annotation");
  if (type === CanvasNodeType.LayoutCard) return translate("canvas.shortTypes.layoutCard");
  return translate("canvas.shortTypes.text");
}
