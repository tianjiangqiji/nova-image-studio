"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ClipboardCopy, Copy, Crop, Eraser, FileText, Film, Grid3x3, Image as ImageIcon, LayoutTemplate, Maximize2, Music, PaintBucket, RefreshCw, Rotate3d, Settings2, Sparkles, Square, Text, Trash2, Type, Upload } from "lucide-react";

import { CanvasNodeType, type CanvasNodeData, type ContextMenuState } from "../types";
import { t } from "@/lib/i18n";

export type CanvasContextMenuActions = {
  onGenerate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDeleteImageOnly: () => void;
  onRetry: () => void;
  onCrop: () => void;
  onSplit: () => void;
  onUpscale: () => void;
  onAngle: () => void;
  onDeleteConnection: () => void;
  onToggleRenderMode?: () => void;
  onAiGenerateText?: (prompt: string) => void;
  onAnnotationChangeColor?: () => void;
  onAnnotationChangeFontSize?: () => void;
  onAddNodeAt?: (type: CanvasNodeType) => void;
  onConnectionCreate?: (type: CanvasNodeType) => void;
  /** 文本节点：复制文本内容到剪贴板 */
  onCopyText?: () => void;
  /** 图片节点：复制图片位图到剪贴板 */
  onCopyImage?: () => void;
  /** 视频/音频素材节点：选择本地文件 */
  onUploadMedia?: () => void;
  onPasteAt?: () => void;
  canPaste?: boolean;
};

export function CanvasContextMenu({ state, node, onClose, actions }: { state: ContextMenuState | null; node?: CanvasNodeData; onClose: () => void; actions: CanvasContextMenuActions }) {
  useEffect(() => {
    if (!state) return;
    const handle = () => onClose();
    const handleKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("pointerdown", handle);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("pointerdown", handle);
      window.removeEventListener("keydown", handleKey);
    };
  }, [state, onClose]);

  if (!state) return null;

  const isImage = state.type === "node" && node?.type === CanvasNodeType.Image && Boolean(node.metadata?.content);
  const canGenerate = state.type === "node" && node?.type === CanvasNodeType.Config;
  const canRetry = state.type === "node" && Boolean(node) && (node!.type === CanvasNodeType.Image || node!.type === CanvasNodeType.Video) && node!.metadata?.status === "error";
  const isText = state.type === "node" && node?.type === CanvasNodeType.Text;
  const isAnnotation = state.type === "node" && node?.type === CanvasNodeType.TextAnnotation;
  const isMediaNode = state.type === "node" && (node?.type === CanvasNodeType.Video || node?.type === CanvasNodeType.Audio);

  const items: { label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean }[] = [];
  if (state.type === "connection-create") {
    items.push({ label: t("canvas.shortTypes.image"), icon: <ImageIcon className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.Image) });
    items.push({ label: t("canvas.shortTypes.video"), icon: <Film className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.Video) });
    items.push({ label: t("canvas.shortTypes.audio"), icon: <Music className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.Audio) });
    items.push({ label: t("canvas.shortTypes.text"), icon: <FileText className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.Text) });
    items.push({ label: t("canvas.shortTypes.annotation"), icon: <Square className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.TextAnnotation) });
    items.push({ label: t("canvas.shortTypes.orchestrate"), icon: <Settings2 className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.Config) });
    items.push({ label: t("canvas.shortTypes.layoutCard"), icon: <LayoutTemplate className="size-4" />, onClick: () => actions.onConnectionCreate?.(CanvasNodeType.LayoutCard) });
  } else if (state.type === "canvas") {
    items.push({ label: t("canvas.ctxAddImage"), icon: <ImageIcon className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.Image) });
    items.push({ label: t("canvas.ctxAddVideo"), icon: <Film className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.Video) });
    items.push({ label: t("canvas.ctxAddAudio"), icon: <Music className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.Audio) });
    items.push({ label: t("canvas.ctxAddText"), icon: <FileText className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.Text) });
    items.push({ label: t("canvas.ctxAddConfig"), icon: <Settings2 className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.Config) });
    items.push({ label: t("canvas.ctxAddAnnotation"), icon: <Square className="size-4" />, onClick: () => actions.onAddNodeAt?.(CanvasNodeType.TextAnnotation) });
    if (actions.canPaste && actions.onPasteAt) items.push({ label: t("canvas.ctxPasteHere"), icon: <Copy className="size-4" />, onClick: actions.onPasteAt });
  } else if (state.type === "connection") {
    items.push({ label: t("canvas.ctxDeleteConnection"), icon: <Trash2 className="size-4" />, onClick: actions.onDeleteConnection, danger: true });
  } else {
    if (canGenerate) items.push({ label: t("canvas.generateBtn"), icon: <Sparkles className="size-4" />, onClick: actions.onGenerate });
    if (isMediaNode && actions.onUploadMedia) {
      items.push({
        label: node?.metadata?.storageKey ? t("canvas.ctxReplaceLocal") : node?.type === CanvasNodeType.Audio ? t("canvas.ctxUploadAudio") : t("canvas.ctxUploadVideo"),
        icon: <Upload className="size-4" />,
        onClick: actions.onUploadMedia,
      });
    }
    if (isImage) {
      if (actions.onCopyImage) items.push({ label: t("canvas.ctxCopyImage"), icon: <ClipboardCopy className="size-4" />, onClick: actions.onCopyImage });
      items.push({ label: t("canvas.ctxCrop"), icon: <Crop className="size-4" />, onClick: actions.onCrop });
      items.push({ label: t("canvas.ctxSplit"), icon: <Grid3x3 className="size-4" />, onClick: actions.onSplit });
      items.push({ label: t("canvas.ctxUpscale"), icon: <Maximize2 className="size-4" />, onClick: actions.onUpscale });
      items.push({ label: t("canvas.ctxAngle"), icon: <Rotate3d className="size-4" />, onClick: actions.onAngle });
      items.push({ label: t("canvas.ctxDeleteImage"), icon: <Eraser className="size-4" />, onClick: actions.onDeleteImageOnly });
    }
    if (isText) {
      if (actions.onCopyText && node?.metadata?.content) {
        items.push({ label: t("canvas.ctxCopyText"), icon: <ClipboardCopy className="size-4" />, onClick: actions.onCopyText });
      }
      if (actions.onToggleRenderMode) {
        items.push({ label: t("canvas.ctxToggleMarkdown"), icon: <Text className="size-4" />, onClick: actions.onToggleRenderMode });
      }
    }
    if (isAnnotation) {
      if (actions.onAnnotationChangeColor) {
        items.push({ label: t("canvas.ctxChangeColor"), icon: <PaintBucket className="size-4" />, onClick: actions.onAnnotationChangeColor });
      }
      if (actions.onAnnotationChangeFontSize) {
        items.push({ label: t("canvas.ctxChangeFontSize"), icon: <Type className="size-4" />, onClick: actions.onAnnotationChangeFontSize });
      }
    }
    if (canRetry) items.push({ label: t("canvas.ctxRegenerate"), icon: <RefreshCw className="size-4" />, onClick: actions.onRetry });
    items.push({ label: t("canvas.ctxDuplicate"), icon: <Copy className="size-4" />, onClick: actions.onDuplicate });
    items.push({ label: t("canvas.delete"), icon: <Trash2 className="size-4" />, onClick: actions.onDelete, danger: true });
  }

  return createPortal(
    <div
      data-canvas-no-zoom
      className="fixed z-[130] min-w-40 animate-in overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl duration-100 fade-in-0 zoom-in-95"
      style={{ left: state.x, top: state.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-muted active:scale-[0.98] ${item.danger ? "text-destructive hover:bg-destructive/10" : "text-foreground"}`}
          onClick={() => {
            item.onClick();
            onClose();
          }}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
