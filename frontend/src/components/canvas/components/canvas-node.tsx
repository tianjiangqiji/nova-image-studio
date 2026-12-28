"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Download, FileText, Film, Images, Music, RefreshCw, Save, Sparkles, Upload } from "lucide-react";

import { cn } from "@/lib/utils";
import { canvasTheme } from "../lib/canvas-theme";
import { formatBytes } from "../lib/image-utils";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { NodeProgressOverlay } from "./canvas-node-progress-overlay";
import { Spinner } from "./canvas-ui";
import { CanvasLayoutCardBody } from "./canvas-layout-card";
import { TextAnnotationNodeBody } from "./canvas-node-text-annotation";
import { t as translate } from "@/lib/i18n";

export type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const RETRY_COOLDOWN_MS = 3000;

type CanvasNodeProps = {
  data: CanvasNodeData;
  imageUrl?: string;
  /** 视频/音频素材节点的本地文件播放地址（由 storageKey 解析） */
  mediaUrl?: string;
  isSelected: boolean;
  isRelated: boolean;
  isRouteActive: boolean;
  isConnectionTarget: boolean;
  referenceLimitExceeded?: boolean;
  zIndex: number;
  showImageInfo: boolean;
  onPointerDownNode: (event: React.PointerEvent, nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onContextMenu: (event: React.MouseEvent, nodeId: string) => void;
  onConnectStart: (event: React.PointerEvent, nodeId: string, handleType: "source" | "target") => void;
  onResizeStart: (event: React.PointerEvent, nodeId: string, corner: ResizeCorner) => void;
  onTitleChange: (nodeId: string, title: string) => void;
  onContentChange: (nodeId: string, content: string) => void;
  onUploadToNode?: (nodeId: string) => void;
  /** 视频/音频素材节点：选择本地文件 */
  onUploadMediaToNode?: (nodeId: string) => void;
  onImportToNode?: (nodeId: string) => void;
  onImportTextToNode?: (nodeId: string) => void;
  onSaveToAssets?: (node: CanvasNodeData) => void;
  onSaveTextToAssets?: (node: CanvasNodeData) => void;
  onRetry?: (node: CanvasNodeData) => void;
  onRefreshProgress?: (node: CanvasNodeData) => void | Promise<void>;
  onOpenImage?: (node: CanvasNodeData) => void;
  onAiGenerate?: (nodeId: string) => void;
  onToggleRenderMode?: (nodeId: string) => void;
  renderPanel?: (node: CanvasNodeData, onSelect: () => void) => React.ReactNode;
};

export const CanvasNode = React.memo(function CanvasNode({
  data,
  imageUrl,
  mediaUrl,
  isSelected,
  isRelated,
  isRouteActive,
  isConnectionTarget,
  referenceLimitExceeded = false,
  zIndex,
  showImageInfo,
  onPointerDownNode,
  onSelectNode,
  onContextMenu,
  onConnectStart,
  onResizeStart,
  onTitleChange,
  onContentChange,
  onUploadToNode,
  onUploadMediaToNode,
  onImportToNode,
  onImportTextToNode,
  onSaveToAssets,
  onSaveTextToAssets,
  onRetry,
  onRefreshProgress,
  onOpenImage,
  onAiGenerate,
  onToggleRenderMode,
  renderPanel,
}: CanvasNodeProps) {
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const theme = canvasTheme;
  const status = data.metadata?.status ?? "idle";
  const borderColor = referenceLimitExceeded ? "var(--destructive)" : isSelected || isConnectionTarget || isRouteActive ? theme.node.activeStroke : isRelated ? theme.node.muted : theme.node.stroke;
  const boxShadow = referenceLimitExceeded
    ? "0 0 0 4px color-mix(in srgb, var(--destructive) 18%, transparent)"
    : isSelected
      ? `0 0 0 4px color-mix(in srgb, ${theme.node.activeStroke} 18%, transparent)`
      : isRouteActive
        ? `0 0 0 3px color-mix(in srgb, ${theme.node.activeStroke} 12%, transparent)`
        : undefined;

  return (
    <div
      data-node-id={data.id}
      data-selected={isSelected || undefined}
      data-route-active={isRouteActive || undefined}
      className="group absolute [&_button]:cursor-pointer"
      style={{ left: data.position.x, top: data.position.y, width: data.width, height: data.height, zIndex }}
      onPointerDown={(event) => onPointerDownNode(event, data.id)}
      onContextMenu={(event) => onContextMenu(event, data.id)}
    >
      <div
        className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl border-2 shadow-sm transition-[border-color,box-shadow]"
        style={{ borderColor, background: theme.node.fill, boxShadow }}
      >
        <div
          className="flex min-h-7 items-center gap-2 px-2.5 py-1 text-[11px] font-medium"
          style={{ color: theme.node.label }}
          onDoubleClick={(event) => {
            event.stopPropagation();
            setTitleDraft(data.title);
          }}
          title={titleDraft === null ? translate("canvas.doubleClickRenameNode") : undefined}
        >
          {titleDraft === null ? (
            <span className="truncate">{data.title}</span>
          ) : (
            <input
              autoFocus
              aria-label={translate("canvas.nodeTitleAria")}
              data-canvas-no-zoom="true"
              value={titleDraft}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setTitleDraft(event.target.value)}
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onBlur={() => {
                const nextTitle = titleDraft.trim();
                setTitleDraft(null);
                if (nextTitle && nextTitle !== data.title) onTitleChange(data.id, nextTitle);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") {
                  event.preventDefault();
                  const nextTitle = titleDraft.trim();
                  setTitleDraft(null);
                  if (nextTitle && nextTitle !== data.title) onTitleChange(data.id, nextTitle);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setTitleDraft(null);
                }
              }}
              className="h-5 min-w-0 flex-1 rounded border border-input bg-background px-1.5 text-[11px] font-medium text-foreground outline-none focus:border-ring focus:ring-1 focus:ring-ring/40"
            />
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          {data.type === CanvasNodeType.Image ? (
            <ImageNodeBody data={data} imageUrl={imageUrl} status={status} showImageInfo={showImageInfo} onUploadToNode={onUploadToNode} onImportToNode={onImportToNode} onSaveToAssets={onSaveToAssets} onRetry={onRetry} onRefreshProgress={onRefreshProgress} onOpenImage={onOpenImage} />
          ) : data.type === CanvasNodeType.Video ? (
            <VideoNodeBody data={data} mediaUrl={mediaUrl} status={status} onRetry={onRetry} onRefreshProgress={onRefreshProgress} onUploadMediaToNode={onUploadMediaToNode} />
          ) : data.type === CanvasNodeType.Audio ? (
            <AudioNodeBody data={data} mediaUrl={mediaUrl} onUploadMediaToNode={onUploadMediaToNode} />
          ) : data.type === CanvasNodeType.Text ? (
            <TextNodeBody data={data} onContentChange={onContentChange} onSelectNode={onSelectNode} onImportTextToNode={onImportTextToNode} onSaveTextToAssets={onSaveTextToAssets} onAiGenerate={onAiGenerate} onToggleRenderMode={onToggleRenderMode} />
          ) : data.type === CanvasNodeType.TextAnnotation ? (
            <TextAnnotationNodeBody data={data} onContentChange={onContentChange} onSelectNode={onSelectNode} />
          ) : data.type === CanvasNodeType.LayoutCard ? (
            <CanvasLayoutCardBody data={data} onSelectNode={onSelectNode} />
          ) : (
            <div className="h-full w-full" data-canvas-no-zoom>
              {renderPanel?.(data, () => onSelectNode(data.id))}
            </div>
          )}

          {/* 通用 loading overlay（非图片节点的旧式 loading） */}
          {status === "loading" && data.type !== CanvasNodeType.Image && (
            <div className="absolute inset-0 grid place-items-center bg-background/70 backdrop-blur-sm">
              <Spinner className="size-6 text-primary" />
            </div>
          )}
        </div>
      </div>

      {/* 连接手柄：选中常驻 / 悬停显示，命中区域更大 */}
      <button
        type="button"
        aria-label={translate("canvas.connectOutAria")}
        className={cn(
          "absolute top-1/2 -right-3.5 grid size-7 -translate-y-1/2 place-items-center transition-opacity",
          isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
        onPointerDown={(event) => {
          event.stopPropagation();
          onConnectStart(event, data.id, "source");
        }}
      >
        <span className="size-3 rounded-full border-2 border-background bg-primary shadow-sm" />
      </button>
      <button
        type="button"
        aria-label={translate("canvas.connectInAria")}
        className={cn(
          "absolute top-1/2 -left-3.5 grid size-7 -translate-y-1/2 place-items-center transition-opacity",
          isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
        onPointerDown={(event) => {
          event.stopPropagation();
          onConnectStart(event, data.id, "target");
        }}
      >
        <span className="size-3 rounded-full border-2 border-background bg-muted-foreground shadow-sm" />
      </button>

      {/* 缩放手柄：选中显示，命中区域更大 */}
      {isSelected &&
        (["top-left", "top-right", "bottom-left", "bottom-right"] as ResizeCorner[]).map((corner) => (
          <div
            key={corner}
            className={cn(
              "absolute grid size-6 place-items-center",
              corner === "top-left" && "-top-3 -left-3 cursor-nwse-resize",
              corner === "top-right" && "-top-3 -right-3 cursor-nesw-resize",
              corner === "bottom-left" && "-bottom-3 -left-3 cursor-nesw-resize",
              corner === "bottom-right" && "-right-3 -bottom-3 cursor-nwse-resize",
            )}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.preventDefault();
              onResizeStart(event, data.id, corner);
            }}
          >
            <span className="size-3 rounded-sm border-2 border-primary bg-background shadow-sm" />
          </div>
        ))}
    </div>
  );
});

function ImageNodeBody({
  data,
  imageUrl,
  status,
  showImageInfo,
  onUploadToNode,
  onImportToNode,
  onSaveToAssets,
  onRetry,
  onRefreshProgress,
  onOpenImage,
}: {
  data: CanvasNodeData;
  imageUrl?: string;
  status: string;
  showImageInfo: boolean;
  onUploadToNode?: (nodeId: string) => void;
  onImportToNode?: (nodeId: string) => void;
  onSaveToAssets?: (node: CanvasNodeData) => void;
  onRetry?: (node: CanvasNodeData) => void;
  onRefreshProgress?: (node: CanvasNodeData) => void | Promise<void>;
  onOpenImage?: (node: CanvasNodeData) => void;
}) {
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string>();
  const fallbackContent = data.metadata?.content;
  // 不渲染刷新后失效的 blob: URL（避免 ERR_FILE_NOT_FOUND）；由上层 imageUrl（storageKey 解析）提供有效地址
  const url = imageUrl || (fallbackContent && !fallbackContent.startsWith("blob:") ? fallbackContent : undefined);
  const hasImageLoadError = Boolean(url && failedUrl === url);
  const hasPendingCache = Boolean(
    data.metadata?.generationTaskId
    && (data.metadata?.resultCacheStatus === "pending" || data.metadata?.resultCacheStatus === "failed"),
  );
  // 兼容旧持久化脏状态：completed（尚无可用图片）视为取回中，排队中视为生成中
  const isGenerating =
    status === "submitting"
    || status === "queued"
    || status === "排队中"
    || status === "processing"
    || status === "retrieving"
    || (status === "completed" && !url);
  const isError = status === "error";
  const needsRecovery = Boolean(
    !isGenerating
    && !isError
    && data.metadata?.generationTaskId
    && (hasPendingCache || (!url && (status === "success" || status === "completed"))),
  );

  return (
    <div className="relative h-full w-full">
      {/* 有图片时显示图片 */}
      {url && !hasImageLoadError && (
        <img
          src={url}
          alt={data.title}
          className="h-full w-full object-contain"
          draggable={false}
          onError={() => setFailedUrl(url)}
          onDoubleClick={() => onOpenImage?.(data)}
        />
      )}

      {/* 结果已生成但当前无法显示（待取回 / 远端地址暂不可用）：不要误显示为空节点 */}
      {(!url || hasImageLoadError) && needsRecovery && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center" data-canvas-no-zoom onPointerDown={(event) => event.stopPropagation()}>
          <AlertCircle className="size-6 text-amber-600" />
          <span className="line-clamp-3 text-xs text-foreground">
            {data.metadata?.resultCacheError || translate("canvas.origUnavailableError")}
          </span>
          {onRefreshProgress && (
            <button
              type="button"
              disabled={refreshingCache}
              className="mt-1 inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
              onClick={() => {
                setFailedUrl(undefined);
                setRefreshingCache(true);
                void Promise.resolve(onRefreshProgress(data)).finally(() => setRefreshingCache(false));
              }}
            >
              <RefreshCw className={cn("size-3.5", refreshingCache && "animate-spin")} />
              {translate("canvas.refetchShort")}
            </button>
          )}
        </div>
      )}

      {/* 空状态：无图片且不在生成/待取回中 */}
      {!url && !isGenerating && !isError && !needsRecovery && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground" data-canvas-no-zoom>
          <Images className="size-6 opacity-70" />
          <p className="max-w-[15rem] text-[11px] leading-snug">{translate("canvas.emptyImageNodeHint")}</p>
          <div className="mt-1 flex flex-row items-center justify-center gap-2">
            <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted" onClick={() => onUploadToNode?.(data.id)}>
              <Upload className="size-3.5" />
              {translate("canvas.uploadImage")}
            </button>
            <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted" onClick={() => onImportToNode?.(data.id)}>
              <Images className="size-3.5" />
              {translate("imageGen.importFromAssetsTitle")}
            </button>
          </div>
        </div>
      )}

      {/* 错误状态 */}
      {isError && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center" data-canvas-no-zoom onPointerDown={(event) => event.stopPropagation()}>
          <AlertCircle className="size-6 text-destructive" />
          <span className="line-clamp-3 text-xs text-destructive">{data.metadata?.errorDetails || translate("canvas.genFailed")}</span>
          {onRetry && <RetryButton onRetry={() => onRetry(data)} />}
        </div>
      )}

      {/* 生成中 / 取回中 overlay（覆盖在图片上方，图片可能已有一部分） */}
      {isGenerating && <NodeProgressOverlay data={data} status={status} onRefreshProgress={onRefreshProgress} />}

      {/* 存素材按钮（仅在有图片且非生成中时显示） */}
      {url && !hasImageLoadError && !isGenerating && onSaveToAssets && (
        <button
          type="button"
          data-canvas-no-zoom
          title={translate("canvas.saveToMyAssetsTitle")}
          className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-1 text-[10px] text-white opacity-0 transition-opacity hover:bg-black/70 group-hover:opacity-100"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onSaveToAssets(data)}
        >
          <Save className="size-3.5" />
          {translate("canvas.saveToAssetShort")}
        </button>
      )}

      {url && !hasImageLoadError && !isGenerating && hasPendingCache && onRefreshProgress && (
        <button
          type="button"
          data-canvas-no-zoom
          aria-label={translate("canvas.refetchOrigAria")}
          title={data.metadata?.resultCacheError || translate("canvas.refetchOrigTitle")}
          disabled={refreshingCache}
          className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md bg-amber-600/90 px-2 py-1 text-[10px] font-medium text-white shadow-sm transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => {
            setFailedUrl(undefined);
            setRefreshingCache(true);
            void Promise.resolve(onRefreshProgress(data)).finally(() => setRefreshingCache(false));
          }}
        >
          <RefreshCw className={cn("size-3", refreshingCache && "animate-spin")} />
          {translate("canvas.refetchShort")}
        </button>
      )}

      {/* 图片信息（尺寸/大小） */}
      {url && !hasImageLoadError && !isGenerating && showImageInfo && (data.metadata?.naturalWidth || data.metadata?.bytes) && (
        <div className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
          {data.metadata?.naturalWidth ? `${data.metadata.naturalWidth}×${data.metadata.naturalHeight}` : ""} {data.metadata?.bytes ? formatBytes(data.metadata.bytes) : ""}
        </div>
      )}
    </div>
  );
}

/**
 * Video 节点体：既是视频生成的结果节点，也可上传本地视频作为插件参考素材。
 * 成功内联播放 / 链接过期兜底 / 错误 / 空态（可上传）/ 生成中进度遮罩。
 */
function VideoNodeBody({
  data,
  mediaUrl,
  status,
  onRetry,
  onRefreshProgress,
  onUploadMediaToNode,
}: {
  data: CanvasNodeData;
  mediaUrl?: string;
  status: string;
  onRetry?: (node: CanvasNodeData) => void;
  onRefreshProgress?: (node: CanvasNodeData) => void | Promise<void>;
  onUploadMediaToNode?: (nodeId: string) => void;
}) {
  const generatedUrl = data.metadata?.videoUrl;
  const posterUrl = data.metadata?.videoPosterUrl;
  // 本地上传的素材（storageKey → objectURL）；生成结果优先，避免重新生成后仍播旧文件
  const playUrl = generatedUrl || mediaUrl;
  const isLocalMedia = !generatedUrl && Boolean(mediaUrl);
  const isGenerating = ["uploading", "submitting", "queued", "processing"].includes(status);
  const isError = status === "error";
  // 上游直链数小时后过期：<video> 加载失败时切入过期态；新任务成功写入新 videoUrl 后复位。
  // 复位用渲染期「prop 变化调整 state」写法（React 官方推荐），而不是 effect 里 setState
  const [expired, setExpired] = useState(false);
  const [prevUrl, setPrevUrl] = useState(playUrl);
  if (prevUrl !== playUrl) {
    setPrevUrl(playUrl);
    setExpired(false);
  }

  const durationSec = data.metadata?.videoDurationSec ?? data.metadata?.mediaDurationSec;
  const badgeText = [
    typeof durationSec === "number" ? `${Math.round(durationSec)}s` : "",
    isLocalMedia && data.metadata?.bytes ? formatBytes(data.metadata.bytes) : "",
  ].filter(Boolean).join(" · ");

  return (
    <div className="relative h-full w-full">
      {/* 成功态：内联播放器。controls 区域要能交互，故阻止 pointer 冒泡（不触发节点拖拽/框选） */}
      {playUrl && !expired && (
        <div className="h-full w-full" data-canvas-no-zoom onPointerDown={(event) => event.stopPropagation()}>
          <video
            src={playUrl}
            poster={posterUrl}
            controls
            preload="metadata"
            className="h-full w-full object-contain"
            draggable={false}
            onError={() => setExpired(true)}
          />
        </div>
      )}

      {/* 过期/失效态：有封面用封面兜底，叠提示 + 重新生成（本地素材则提示重新上传） */}
      {playUrl && expired && !isGenerating && (
        <div className="absolute inset-0" data-canvas-no-zoom onPointerDown={(event) => event.stopPropagation()}>
          {posterUrl && <img src={posterUrl} alt={data.title} className="h-full w-full object-contain" draggable={false} />}
          <div className="absolute inset-0 flex animate-in flex-col items-center justify-center gap-2 bg-background/70 p-3 text-center fade-in-0 backdrop-blur-sm">
            <AlertCircle className="size-6 text-destructive" />
            <span className="text-xs text-foreground">
              {isLocalMedia ? translate("canvas.localVideoUnplayable") : translate("canvas.videoUrlExpired")}
            </span>
            {isLocalMedia
              ? onUploadMediaToNode && <MediaUploadButton label={translate("canvas.reupload")} onClick={() => onUploadMediaToNode(data.id)} />
              : onRetry && <RetryButton onRetry={() => onRetry(data)} />}
          </div>
        </div>
      )}

      {/* 错误态 */}
      {isError && (
        <div className="flex h-full w-full animate-in flex-col items-center justify-center gap-2 p-3 text-center fade-in-0" data-canvas-no-zoom onPointerDown={(event) => event.stopPropagation()}>
          <AlertCircle className="size-6 text-destructive" />
          <span className="line-clamp-3 text-xs text-destructive">{data.metadata?.errorDetails || translate("canvas.genFailed")}</span>
          {onRetry && <RetryButton onRetry={() => onRetry(data)} />}
        </div>
      )}

      {/* 空态：可上传本地视频作为参考素材，也可等编排节点写入生成结果 */}
      {!playUrl && !isGenerating && !isError && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground" data-canvas-no-zoom>
          <Film className="size-6 opacity-70" />
          <p className="max-w-[16rem] text-[11px] leading-snug">{translate("canvas.emptyVideoNodeHint")}</p>
          {onUploadMediaToNode && <MediaUploadButton label={translate("canvas.ctxUploadVideo")} onClick={() => onUploadMediaToNode(data.id)} />}
        </div>
      )}

      {/* 生成中遮罩（可能盖在旧结果上，如重新生成场景） */}
      {isGenerating && <NodeProgressOverlay data={data} status={status} onRefreshProgress={onRefreshProgress} />}

      {/* 信息角标：时长 / 本地文件体积（非生成中） */}
      {playUrl && !expired && !isGenerating && badgeText && (
        <div className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">{badgeText}</div>
      )}

      {/* 右上角悬浮操作：下载直链 / 替换本地素材 */}
      {playUrl && !expired && !isGenerating && (
        <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100" data-canvas-no-zoom>
          {isLocalMedia && onUploadMediaToNode && (
            <button
              type="button"
              title={translate("canvas.replaceLocalVideo")}
              className="inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-1 text-[10px] text-white transition-colors hover:bg-black/70 active:scale-95"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onUploadMediaToNode(data.id)}
            >
              <Upload className="size-3.5" /> {translate("canvas.replaceShort")}
            </button>
          )}
          <a
            href={playUrl}
            download={isLocalMedia ? data.metadata?.mediaName || undefined : undefined}
            target={isLocalMedia ? undefined : "_blank"}
            rel="noopener noreferrer"
            title={translate("canvas.downloadVideo")}
            className="inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-1 text-[10px] text-white transition-colors hover:bg-black/70 active:scale-95"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <Download className="size-3.5" /> {translate("results.download")}
          </a>
        </div>
      )}
    </div>
  );
}

/** 音频素材节点体：本地上传 + 内联播放，供插件的参考音频槽引用。 */
function AudioNodeBody({
  data,
  mediaUrl,
  onUploadMediaToNode,
}: {
  data: CanvasNodeData;
  mediaUrl?: string;
  onUploadMediaToNode?: (nodeId: string) => void;
}) {
  const durationSec = data.metadata?.mediaDurationSec;
  const meta = [
    typeof durationSec === "number" ? `${Math.round(durationSec)}s` : "",
    data.metadata?.bytes ? formatBytes(data.metadata.bytes) : "",
  ].filter(Boolean).join(" · ");

  if (!mediaUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground" data-canvas-no-zoom>
        <Music className="size-6 opacity-70" />
        <p className="max-w-[16rem] text-[11px] leading-snug">{translate("canvas.emptyAudioNodeHint")}</p>
        {onUploadMediaToNode && <MediaUploadButton label={translate("canvas.ctxUploadAudio")} onClick={() => onUploadMediaToNode(data.id)} />}
      </div>
    );
  }

  return (
    <div
      className="flex h-full w-full flex-col justify-center gap-2 px-2.5 py-2"
      data-canvas-no-zoom
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <Music className="size-3.5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground" title={data.metadata?.mediaName}>
          {data.metadata?.mediaName || translate("canvas.audioAssetFallback")}
        </span>
        {onUploadMediaToNode && (
          <button
            type="button"
            title={translate("canvas.replaceLocalAudio")}
            className="shrink-0 rounded-md p-1 text-muted-foreground opacity-0 transition-all duration-150 group-hover:opacity-100 hover:bg-muted hover:text-foreground active:scale-95"
            onClick={() => onUploadMediaToNode(data.id)}
          >
            <Upload className="size-3.5" />
          </button>
        )}
      </div>
      <audio src={mediaUrl} controls preload="metadata" className="w-full" />
      {meta && <span className="text-[10px] text-muted-foreground">{meta}</span>}
    </div>
  );
}

/** 素材节点的上传按钮（与图片节点空态按钮同款）。 */
function MediaUploadButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="mt-1 inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-all duration-150 hover:bg-muted active:scale-95"
      onClick={onClick}
    >
      <Upload className="size-3.5" />
      {label}
    </button>
  );
}

/** 重试按钮（带 3s 冷却防连点）。 */
function RetryButton({ onRetry }: { onRetry: () => void }) {
  const [cooldown, setCooldown] = useState(0);

  const handleClick = () => {
    if (cooldown > 0) return;
    onRetry();
    setCooldown(RETRY_COOLDOWN_MS / 1000);
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  return (
    <button
      type="button"
      data-canvas-no-zoom
      className={cn(
        "mt-1 inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
        cooldown > 0 ? "cursor-not-allowed bg-muted text-muted-foreground" : "bg-background text-foreground hover:bg-muted",
      )}
      onClick={handleClick}
      disabled={cooldown > 0}
    >
      <RefreshCw className={cn("size-3.5", cooldown > 0 && "animate-spin")} />
      {cooldown > 0 ? `${cooldown}s` : translate("canvas.regenerate")}
    </button>
  );
}

function TextNodeBody({
  data,
  onContentChange,
  onSelectNode,
  onImportTextToNode,
  onSaveTextToAssets,
  onAiGenerate,
  onToggleRenderMode,
}: {
  data: CanvasNodeData;
  onContentChange: (nodeId: string, content: string) => void;
  onSelectNode: (nodeId: string) => void;
  onImportTextToNode?: (nodeId: string) => void;
  onSaveTextToAssets?: (node: CanvasNodeData) => void;
  onAiGenerate?: (nodeId: string) => void;
  onToggleRenderMode?: (nodeId: string) => void;
}) {
  const content = data.metadata?.content || "";
  const renderMode = data.metadata?.renderMode || "plain";
  const isMarkdown = renderMode === "markdown";

  return (
    <div className="relative h-full w-full">
      {isMarkdown ? (
        <div className="h-full w-full overflow-auto px-2.5 py-1.5 text-sm [&>*:first-child]:mt-0">
          <SimpleMarkdown content={content} />
        </div>
      ) : (
        <textarea
          data-canvas-no-zoom
          value={content}
          onChange={(event) => onContentChange(data.id, event.target.value)}
          placeholder={translate("canvas.textNodePlaceholder")}
          className="h-full w-full cursor-text resize-none bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
          style={{ fontSize: data.metadata?.fontSize || 14 }}
          onPointerDown={() => onSelectNode(data.id)}
        />
      )}

      {/* 右上角按钮栏 */}
      <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100" data-canvas-no-zoom>
        {onToggleRenderMode && (
          <button
            type="button"
            title={isMarkdown ? translate("canvas.switchToPlainText") : translate("canvas.switchToMarkdown")}
            className="inline-flex items-center justify-center rounded-md bg-background/90 p-1 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onToggleRenderMode(data.id)}
          >
            <span className="text-[10px] font-bold">{isMarkdown ? "Tx" : "Md"}</span>
          </button>
        )}
        {onAiGenerate && (
          <button
            type="button"
            title={translate("canvas.aiGenText")}
            className="inline-flex items-center justify-center rounded-md bg-background/90 p-1 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onAiGenerate?.(data.id)}
          >
            <Sparkles className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          title={translate("imageGen.importTextAssetTitle")}
          className="inline-flex items-center justify-center rounded-md bg-background/90 p-1 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onImportTextToNode?.(data.id)}
        >
          <FileText className="size-3.5" />
        </button>
        {content.trim() && (
          <button
            type="button"
            title={translate("imageGen.savePromptAssetTitle")}
            className="inline-flex items-center justify-center rounded-md bg-background/90 p-1 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onSaveTextToAssets?.(data)}
          >
            <Save className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/** 轻量 Markdown 渲染组件（安装 react-markdown 后替换为真实渲染） */
function SimpleMarkdown({ content }: { content: string }) {
  // 预加载 react-markdown（如果已安装则使用，否则 fallback 为纯文本）
  if (typeof content !== "string") return null;
  const lines = content.split("\n");
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert">
      {lines.map((line, i) => {
        if (line.startsWith("# ")) return <h1 key={i} className="text-lg font-bold">{line.slice(2)}</h1>;
        if (line.startsWith("## ")) return <h2 key={i} className="text-base font-bold">{line.slice(3)}</h2>;
        if (line.startsWith("### ")) return <h3 key={i} className="text-sm font-bold">{line.slice(4)}</h3>;
        if (line.startsWith("- ")) return <li key={i} className="ml-4 list-disc text-sm">{line.slice(2)}</li>;
        if (line.startsWith("> ")) return <blockquote key={i} className="border-l-2 border-muted-foreground/30 pl-2 text-sm italic text-muted-foreground">{line.slice(2)}</blockquote>;
        if (line.startsWith("```")) return <pre key={i} className="overflow-x-auto rounded bg-muted p-2 text-xs"><code>{line.slice(3)}</code></pre>;
        if (line === "") return <br key={i} />;
        // 支持 **bold** 和 *italic*
        const processed = line
          .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
          .replace(/\*(.+?)\*/g, "<em>$1</em>")
          .replace(/`(.+?)`/g, "<code class='rounded bg-muted px-1 text-xs'>$1</code>");
        return <p key={i} className="text-sm" dangerouslySetInnerHTML={{ __html: processed }} />;
      })}
    </div>
  );
}
