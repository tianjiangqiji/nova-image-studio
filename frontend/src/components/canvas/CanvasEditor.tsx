"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { flushSync } from "react-dom";
import { useModelRegistrySync } from "@/hooks/use-model-registry-sync";
import { ArrowLeft, Check, CloudAlert, LoaderCircle } from "lucide-react";
import { nanoid } from "nanoid";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GenerationConfirmDialog, type GenerationConfirmation } from "@/components/workspace/dialogs/GenerationConfirmDialog";
import { AgentAssetPickerDialog, AgentTextAssetPickerDialog } from "@/components/agent/AgentAssetPickerDialog";
import { addImageAsset, addTextAsset, getAssetBlob, type ImageAsset, type TextAsset } from "@/lib/asset-store";
import { InfiniteCanvas } from "./components/infinite-canvas";
import { CanvasNode, type ResizeCorner } from "./components/canvas-node";
import { ActiveConnectionPath, ConnectionPath } from "./components/canvas-connections";
import { Minimap } from "./components/canvas-mini-map";
import { CanvasZoomControls } from "./components/canvas-zoom-controls";
import { CanvasToolbar } from "./components/canvas-toolbar";
import { CanvasPromptGalleryImportDialog } from "./components/canvas-prompt-gallery-import-dialog";
import { CanvasTemplateDialog, type CanvasTemplate } from "./components/canvas-template-dialog";
import { LayoutSpecDialog } from "@/components/layout/LayoutSpecDialog";
import { isLayoutSpecEmpty, type LayoutSpec } from "@/lib/layout-spec";
import { CanvasContextMenu } from "./components/canvas-context-menu";
import { CanvasConfigNodePanel } from "./components/canvas-config-node-panel";
import { CanvasBatchGenerationDialog, CanvasGenerationPreviewDialog, type CanvasBatchPreviewItem, type CanvasVideoPreviewInfo } from "./components/canvas-generation-preview-dialog";
import { CanvasNodeSearchDialog } from "./components/canvas-node-search-dialog";
import { FullscreenImageViewer } from "./components/fullscreen-image-viewer";
import { copyImagePayload, type ImageActionPayload } from "@/lib/image-actions";
import { CanvasCropDialog, CanvasUpscaleDialog, CanvasSplitDialog, CanvasAngleDialog } from "./components/canvas-node-dialogs";
import { canvasTheme } from "./lib/canvas-theme";
import { getNodeSpec } from "./constants";
import { t, useI18n } from "@/lib/i18n";
import { estimateCost, findModel, localizePlugin, resolveModel, summarizeSchemaParams } from "@/lib/plugin-schema";
import { flushPendingCanvasSave, useCanvasStore } from "./stores/use-canvas-store";
import { useCanvasConfigStore } from "./stores/use-canvas-config-store";
import { CanvasApiKeyMissingError, submitNodeGeneration, pollNodeTask, checkExistingTask, type CanvasGeneratedImage } from "./canvas-generation-service";
import {
  submitCanvasVideoGeneration,
  pollCanvasVideoTask,
  checkExistingVideoTask,
  visibleCanvasMediaFields,
  findCanvasPromptField,
  type CanvasVideoMediaItem,
} from "./canvas-video-generation-service";
import { clearPendingMedia, getPendingMedia } from "./lib/canvas-video-media-store";
import { clearUploadProgress } from "./lib/canvas-video-upload-store";
import {
  computeCanvasVideoBlockReason,
  computeCanvasVideoSlotCounts,
  effectiveVideoState,
  type CanvasImageOption,
  type CanvasMediaOption,
} from "./components/canvas-video-config-section";
import { isMediaStorageKey, resolveMediaUrl, storeCanvasMedia } from "./lib/media-storage";
import { cleanupUnusedCanvasStorage } from "./lib/canvas-storage-gc";
import { describeRejections, getAcceptAttribute, isAcceptedFile, selectFiles, type MediaKind } from "@/lib/plugin-media-config";
import {
  getPluginRegistryServerSnapshot,
  getPluginRegistrySnapshot,
  loadPluginRegistry,
  subscribePluginRegistry,
} from "@/lib/plugin-registry-client";
import { getVideoPlugins, type FacetValues, type FieldValues, type InstalledPlugin, type VideoInstalledPlugin } from "@/lib/plugin-schema";
import { buildNodeGenerationContext, buildNodeGenerationInputs, hydrateNodeGenerationContext } from "./components/canvas-node-generation";
import { buildNodeMentionReferences } from "./utils/canvas-resource-references";
import { fitNodeSize } from "./utils/canvas-node-size";
import { getImageBlob, imageToDataUrl, resolveImageUrl, uploadImage, type UploadedImage } from "./lib/image-storage";
import { imageReferenceLabel } from "./lib/image-reference-prompt";
import {
  enumeratePromptRoutes,
  findSelectedPromptRoute,
  isInvalidPromptRouteSelection,
  MANUAL_PROMPT_ROUTE_VALUE,
} from "./lib/canvas-prompt-routes";
import { compressReferenceDataUrl, readFileAsDataUrl } from "./lib/image-utils";
import { CanvasNodeType, type CanvasConnection, type CanvasGenerationConfig, type CanvasInteractionMode, type CanvasNodeData, type CanvasNodeMetadata, type ContextMenuState, type ConnectionHandle, type Position, type SelectionBox, type ViewportTransform } from "./types";
import type { ReferenceImage } from "./types-media";
import { PromptOptimizeDialog } from "@/components/PromptOptimizeDialog";
import { AiTextGenerateDialog } from "./components/canvas-ai-text-dialog";
import { streamPromptOptimize, type StreamPromptOptimizeHandle, type OptimizeImageInput } from "@/lib/prompt-optimize-client";
import { requireDefaultConfiguredTextModel } from "@/lib/model-endpoints";
import { buildSimpleProxyTextRequestBody, handleSimpleTextStreamEvent } from "@/lib/nova-proxy-text";
import { readSseStream } from "@/lib/sse-stream-parser";
import { MODEL_IMAGE_LIMITS } from "@/lib/gemini-config";
import {
  normalizeBanana3Feature,
  normalizeModel,
  supportsBanana3Features,
  supportsNativeSvgOutput,
} from "@/lib/model-capabilities";
import type { PromptWithKey } from "@/lib/prompt-gallery-data";
import { duplicateCanvasSelection } from "./utils/canvas-clipboard";
import { arrangeCanvasNodes, layoutCanvasGraph, type CanvasArrangeMode } from "./utils/canvas-layout";
import type { CanvasAgentEditorHandle } from "./canvas-agent-tools";

type DialogState = { type: "crop" | "split" | "upscale" | "angle"; nodeId: string; source: string } | null;

type HistorySnapshot = { nodes: CanvasNodeData[]; connections: CanvasConnection[] };

type CanvasEditorProps = {
  projectId: string;
  onBack: () => void;
  onRequireApiKey: () => void;
  showToast: (message: string, type: "success" | "error" | "info") => void;
  showPromptGallery?: boolean;
  agentTask?: import("@/lib/agent-workbench").AgentWorkbenchBinding;
  importedTaskIds?: Set<string>;
  hideFloatingHeader?: boolean;
  agentEditorRef?: Ref<CanvasAgentEditorHandle>;
};

const MAX_HISTORY = 50;
const RESULT_CACHE_RETRY_DELAYS = [15_000, 30_000, 60_000] as const;

function describeVideoCharge(plugin: VideoInstalledPlugin, facets: FacetValues, fields: FieldValues) {
  const model = resolveModel(plugin.uiSchema, facets);
  if (!model) return null;
  const cost = estimateCost(plugin, model, fields, facets);
  return {
    provider: plugin.name,
    model,
    estimatedCost: cost === null ? null : `${findModel(plugin, model)?.price?.currency || "CNY"} ${cost.toFixed(2)}`,
  };
}

function waitForResultCacheRetry(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}

function connectedNodeIds(seedId: string, connections: CanvasConnection[]) {
  const visited = new Set([seedId]);
  const queue = [seedId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const connection of connections) {
      const next = connection.fromNodeId === id ? connection.toNodeId : connection.toNodeId === id ? connection.fromNodeId : null;
      if (next && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return [...visited];
}

/**
 * 构建AI文本生成的系统提示词
 * 包含使用场景说明、用户意图识别和节点内容上下文
 */
function buildAiTextSystemPrompt(existingContent: string | undefined, locale: string): string {
  if (locale === "en") {
    const sections: string[] = [];
    sections.push(
      "You are an AI text generation assistant helping create content for a Text node in an Infinite Canvas.",
      "",
      "[Use Case]",
      "- Infinite Canvas is a visual orchestration tool where users create text nodes for ideas, prompts, notes, and descriptions.",
      "- Text nodes can stand alone or connect to other nodes (images, config nodes, etc.).",
      "- The user may want to draft something new or refine, expand, or rewrite existing text.",
      "",
      "[Intent Recognition]",
      "- Analyze the user's request carefully to identify the core intent:",
      "  1) New draft: create specific text from scratch",
      "  2) Refinement: polish, improve, condense, or expand existing content",
      "  3) Reformat: convert into lists, headings, descriptions, etc.",
      "  4) Tone/style shift: adjust voice, tone, or writing style",
      "  5) Enrichment: add details or missing context",
      "  6) Summarization: summarize or extract key points",
      "- Choose the most suitable strategy and structure based on that intent."
    );
    if (existingContent && existingContent.trim()) {
      sections.push(
        "",
        "[Existing Node Content]",
        "The current text node contains the following context:",
        "---",
        existingContent,
        "---",
        "",
        "Notes:",
        "- Understand the theme, tone, and structure of the existing text",
        "- Keep consistency if modifying or expanding it",
        "- Offer a fresh angle if asked to regenerate"
      );
    } else {
      sections.push(
        "",
        "[Existing Node Content]",
        "The current text node is empty. Create fresh content matching the user's request."
      );
    }
    sections.push(
      "",
      "[Output Requirements]",
      "- Output only the final text without preambles or meta-explanations",
      "- Keep it clear, concise, and coherent",
      "- Use standard bullet formatting for lists and blank lines between paragraphs",
      "- Match length appropriately to the user's request"
    );
    return sections.join("\n");
  }

  const sections: string[] = [];

  // 1. 使用场景说明
  sections.push(
    "你是一个AI文本生成助手，正在为无限画布（Infinite Canvas）中的文本节点生成内容。",
    "",
    "【使用场景】",
    "- 无限画布是一个可视化编排工具，用户可以在画布上创建文本节点来记录想法、提示词、说明等",
    "- 文本节点可以独立存在，也可以与其他节点（图片、配置节点等）建立连接关系",
    "- 用户可能想要新建内容，也可能是基于现有内容进行优化、扩展或改写",
    ""
  );

  // 2. 用户意图识别指导
  sections.push(
    "【用户意图识别】",
    "- 请仔细分析用户的输入，识别其核心意图：",
    "  1) 新建内容：用户希望从零开始创建特定类型的文本",
    "  2) 优化改进：用户希望基于现有内容进行润色、优化、精简或扩展",
    "  3) 格式转换：用户希望将内容转换为特定格式（如列表、标题、说明等）",
    "  4) 风格调整：用户希望改变文本的风格或语调",
    "  5) 信息补充：用户希望为现有内容添加更多信息或细节",
    "  6) 摘要概括：用户希望对长文本进行总结或提炼要点",
    "- 根据识别的意图，采用合适的生成策略和输出形式"
  );

  // 3. 节点内容上下文
  if (existingContent && existingContent.trim()) {
    sections.push(
      "",
      "【节点现有内容】",
      "当前文本节点已包含以下内容，请作为上下文参考：",
      "---",
      existingContent,
      "---",
      "",
      "注意事项：",
      "- 理解现有内容的主题、风格和结构",
      "- 如果用户要求修改或扩展，请保持与现有内容的一致性",
      "- 如果用户要求重新生成，可以基于现有内容提供全新的视角"
    );
  } else {
    sections.push(
      "",
      "【节点现有内容】",
      "当前文本节点为空，请根据用户需求创建全新的内容。"
    );
  }

  // 4. 输出要求
  sections.push(
    "",
    "【输出要求】",
    "- 直接输出最终文本，不要添加任何解释、前缀或额外说明",
    "- 保持内容简洁、清晰、有逻辑性",
    "- 如果是列表，使用标准的项目符号格式",
    "- 如果包含多段落，段落之间用空行分隔",
    "- 根据内容类型，合理使用标题、加粗等格式（如果支持）",
    "- 输出长度应根据用户需求和内容合理控制，不要冗长也不要过于简略"
  );

  return sections.join("\n");
}

function formatImageLabels(count: number, locale: string) {
  const labels = Array.from({ length: count }, (_, index) => imageReferenceLabel(index));
  if (labels.length <= 1) return labels[0] || (locale === "en" ? "Template Reference" : "模板参考图");
  if (locale === "en") return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `${labels.slice(0, -1).join("、")}和${labels[labels.length - 1]}`;
}

function buildPromptGalleryCanvasPrompt(referenceImageCount: number, locale: string) {
  const referenceLabels = formatImageLabels(referenceImageCount, locale);
  const targetLabel = imageReferenceLabel(referenceImageCount);
  if (locale === "en") {
    if (referenceImageCount <= 0) {
      return [
        `Task: Use the character/OC in ${targetLabel} as the sole identity source and generate the scene guided by the reference prompt.`,
        `Target Character Image: ${targetLabel}. Preserve their facial structure, features, hairstyle, hair color, body build, outfit, accessories, signature traits, and overall identity recognizability.`,
        "Do not invent a different character identity or blend traits from other figures.",
      ].join("\n");
    }
    return [
      `Task: Use the character/OC in ${targetLabel} as the sole identity source and place their character identity into the template composition shown in ${referenceLabels}.`,
      `Template Reference(s): ${referenceLabels}. Reference only pose, gesture, expression cues, composition, camera angle, background, lighting, materials, style, and action.`,
      `Target Character Image: ${targetLabel}. Preserve their facial structure, features, hairstyle, hair color, body build, outfit, accessories, signature traits, and overall identity recognizability.`,
      "Do not take the face, hair, outfit, or accessories from the template reference image as the final character, and do not blend traits across multiple images. Keep the template layout and structure intact aside from replacing the character identity.",
    ].join("\n");
  }
  if (referenceImageCount <= 0) {
    return [
      `任务：以${targetLabel}中的角色/OC作为唯一身份来源，结合参考提示词生成画面。`,
      `目标角色图：${targetLabel}。优先保留该角色的脸型、五官、发型、发色、体型、服装、配饰、标志性特征和整体身份辨识度。`,
      "不要凭空替换角色身份，不要混合其他人物特征。",
    ].join("\n");
  }
  return [
    `任务：以${targetLabel}中的角色/OC作为唯一身份来源，将其角色特征覆盖到${referenceLabels}的模板画面中。`,
    `模板参考图：${referenceLabels}。只参考姿势、手势、口型、构图、镜头、背景、光影、材质、风格和行为。`,
    `目标角色图：${targetLabel}。优先保留该角色的脸型、五官、发型、发色、体型、服装、配饰、标志性特征和整体身份辨识度。`,
    "不要把模板参考图中的人物身份、脸、发型、服装或配饰当作最终角色来源，不要混合多个参考图的人物特征；除角色身份替换外，模板参考图的画面结构尽量保持不变。",
  ].join("\n");
}

function storedToMetadata(stored: UploadedImage | CanvasGeneratedImage, extra?: Partial<CanvasNodeMetadata>): CanvasNodeMetadata {
  const generated = "cacheStatus" in stored ? stored : undefined;
  return {
    status: "success",
    content: stored.url,
    storageKey: stored.storageKey,
    mimeType: stored.mimeType,
    naturalWidth: stored.width,
    naturalHeight: stored.height,
    bytes: stored.bytes,
    resultCacheStatus: generated?.cacheStatus,
    resultRemoteUrl: generated?.remoteUrl,
    resultCacheError: generated?.cacheError,
    ...extra,
  };
}

function hasValidLocalImage(node: CanvasNodeData): boolean {
  if (node.metadata?.storageKey) return true;
  const content = node.metadata?.content;
  return Boolean(content && !content.startsWith("blob:"));
}

async function importPromptGalleryImage(url: string, promptContent: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const stored = await uploadImage(blob);
    return {
      downloaded: true,
      metadata: storedToMetadata(stored, { prompt: promptContent, canvasRole: "reference" }),
      width: stored.width,
      height: stored.height,
    };
  } catch {
    return {
      downloaded: false,
      metadata: { status: "success" as const, content: url, prompt: promptContent, canvasRole: "reference" as const },
      width: 320,
      height: 240,
    };
  }
}

async function optimizeImportedPromptContent(prompt: PromptWithKey, referenceImageCount: number): Promise<{ content: string; optimized: boolean }> {
  const original = prompt.content.trim();
  const textModel = requireDefaultConfiguredTextModel("promptOptimize");
  if (!original) return { content: original, optimized: false };

  let output = "";
  let failed = false;
  const handle = streamPromptOptimize(
    {
      apiKey: textModel.apiKey,
      model: textModel.id,
      mode: "canvas-prompt-gallery-import",
      prompt: original,
      context: t("canvas.promptOptimizeContext", { count: referenceImageCount }),
    },
    {
      onDelta(token) { output += token; },
      onDone(fullText) { if (fullText.trim()) output = fullText; },
      onError() { failed = true; },
    },
    textModel.baseUrl,
  );
  await handle.promise;

  const content = output.trim();
  return failed || !content ? { content: original, optimized: false } : { content, optimized: true };
}

export function CanvasEditor({ projectId, onBack, onRequireApiKey, showToast, showPromptGallery = true, agentTask, importedTaskIds, hideFloatingHeader = false, agentEditorRef }: CanvasEditorProps) {
  useModelRegistrySync(); // 模型注册表更新时重渲染（MODEL_OPTIONS 就地替换，引用不变）
  const { locale, t: tr } = useI18n();
  const theme = canvasTheme;
  const openProject = useCanvasStore((state) => state.openProject);
  const updateProject = useCanvasStore((state) => state.updateProject);
  const appendAgentNode = useCanvasStore((state) => state.appendAgentNode);
  const saveStatus = useCanvasStore((state) => state.saveStatus);
  const renameProject = useCanvasStore((state) => state.renameProject);
  const projectTitle = useCanvasStore((state) => state.projects.find((item) => item.id === projectId)?.title) ?? tr("canvas.canvasFallbackTitle");
  const defaultConfig = useCanvasConfigStore((state) => state.config);
  const setStoreConfig = useCanvasConfigStore((state) => state.setConfig);

  const project = useMemo(() => openProject(projectId), [openProject, projectId]);

  const [nodes, setNodes] = useState<CanvasNodeData[]>(() => project?.nodes ?? []);
  useEffect(() => useCanvasStore.subscribe((state, previous) => {
    const imported = state.lastAgentImport;
    if (!imported || imported === previous.lastAgentImport || imported.projectId !== projectId) return;
    setNodes((current) => current.some((node) => node.id === imported.node.id) ? current : [...current, imported.node]);
  }), [projectId]);
  const [connections, setConnections] = useState<CanvasConnection[]>(() => project?.connections ?? []);
  const latestNodesRef = useRef(nodes);
  const latestConnectionsRef = useRef(connections);
  useLayoutEffect(() => {
    latestNodesRef.current = nodes;
    latestConnectionsRef.current = connections;
  }, [connections, nodes]);
  const [viewport, setViewport] = useState<ViewportTransform>(() => project?.viewport ?? { x: 0, y: 0, k: 1 });
  const [backgroundMode, setBackgroundMode] = useState(project?.backgroundMode ?? "lines");
  const [showImageInfo, setShowImageInfo] = useState(project?.showImageInfo ?? false);
  const [interactionMode, setInteractionMode] = useState<CanvasInteractionMode>("select");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [connecting, setConnecting] = useState<{ handle: ConnectionHandle; mouseWorld: Position; targetId?: string } | null>(null);
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [busyNodeIds, setBusyNodeIds] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [assetPicker, setAssetPicker] = useState<{ open: boolean; nodeId: string | null }>({ open: false, nodeId: null });
  const [textAssetPicker, setTextAssetPicker] = useState<{ open: boolean; nodeId: string | null }>({ open: false, nodeId: null });
  const [promptGalleryOpen, setPromptGalleryOpen] = useState(false);
  const [aiTextDialogOpen, setAiTextDialogOpen] = useState(false);
  const [aiTextGenerating, setAiTextGenerating] = useState(false);
  const [aiTextError, setAiTextError] = useState<string | null>(null);
  const [aiTextOriginal, setAiTextOriginal] = useState("");
  const [aiTextGenerated, setAiTextGenerated] = useState("");
  const [aiTextTargetNodeId, setAiTextTargetNodeId] = useState<string | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [promptGalleryImporting, setPromptGalleryImporting] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 720 });
  const [miniMapOpen, setMiniMapOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [replaceConfirm, setReplaceConfirm] = useState<{ nodeId: string; stored: UploadedImage } | null>(null);
  const [textReplaceConfirm, setTextReplaceConfirm] = useState<{ nodeId: string; content: string } | null>(null);
  const [fullscreenImageUrl, setFullscreenImageUrl] = useState<{ src: string; title: string; actionPayload?: ImageActionPayload } | null>(null);
  const [generationPreviewNodeId, setGenerationPreviewNodeId] = useState<string | null>(null);
  const [batchGenerationOpen, setBatchGenerationOpen] = useState(false);
  const [videoConfirmation, setVideoConfirmation] = useState<{ summary: GenerationConfirmation; submit: () => void } | null>(null);
  const [nodeSearchOpen, setNodeSearchOpen] = useState(false);
  const [nodeZIndexMap, setNodeZIndexMap] = useState<Record<string, number>>({});
  const topZIndexRef = useRef(1);

  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const mediaUploadTargetRef = useRef<{ nodeId: string; kind: MediaKind } | null>(null);
  /** 正在解析中 / 确认缺失的 storageKey，避免并发渲染竞态吞掉 URL，也避免缺文件死循环重试 */
  const inFlightStorageKeysRef = useRef<Set<string>>(new Set());
  const failedStorageKeysRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const interaction = useRef<
    | { kind: "drag"; startX: number; startY: number; origin: Map<string, Position> }
    | { kind: "connect"; handle: ConnectionHandle }
    | { kind: "selection"; additive: boolean; initial: string[] }
    | { kind: "resize"; nodeId: string; corner: ResizeCorner; startX: number; startY: number; width: number; height: number; pos: Position }
    | null
  >(null);
  const gestureActive = useRef(false);
  const clipboard = useRef<{ nodes: CanvasNodeData[]; connections: CanvasConnection[] }>({ nodes: [], connections: [] });
  const activeGenerationsRef = useRef<Map<string, AbortController>>(new Map());
  const resultCacheRetriesRef = useRef<Map<string, AbortController>>(new Map());
  const retryCooldownRef = useRef<Map<string, number>>(new Map());
  const textGenerationControllersRef = useRef<Map<string, AbortController>>(new Map());
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const continuousHistoryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // 提示词优化（结合连接的上游图片/文字引用）
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optimizedText, setOptimizedText] = useState("");
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const [optimizeNodeId, setOptimizeNodeId] = useState<string | null>(null);
  const [optimizeOriginalPrompt, setOptimizeOriginalPrompt] = useState("");
  const optimizeHandleRef = useRef<StreamPromptOptimizeHandle | null>(null);

  // ---- persistence: content changes affect updatedAt; view-only changes do not ----
  useEffect(() => {
    if (!project) return;
    updateProject(projectId, { nodes, connections });
  }, [nodes, connections, project, projectId, updateProject]);

  useEffect(() => {
    if (!project) return;
    updateProject(projectId, { viewport, backgroundMode, showImageInfo }, { touchUpdatedAt: false });
  }, [viewport, backgroundMode, showImageInfo, project, projectId, updateProject]);

  useEffect(() => {
    const flushNow = () => {
      void flushPendingCanvasSave();
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushNow();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushNow);
    window.addEventListener("beforeunload", flushNow);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushNow);
      window.removeEventListener("beforeunload", flushNow);
      flushNow();
    };
  }, []);

  // ---- resolve blob URLs for nodes that only have a storageKey（图片 image: / 音视频 media:）----
  useEffect(() => {
    const missing = nodes.filter((node) => {
      const key = node.metadata?.storageKey;
      return key && !imageUrls[key] && !inFlightStorageKeysRef.current.has(key) && !failedStorageKeysRef.current.has(key);
    });
    if (!missing.length) return;
    const uniqueKeys = Array.from(new Set(missing.map((node) => node.metadata!.storageKey!)));
    for (const key of uniqueKeys) inFlightStorageKeysRef.current.add(key);
    const keyToFallback = new Map<string, string>();
    for (const node of missing) {
      const key = node.metadata!.storageKey!;
      if (keyToFallback.has(key)) continue;
      // 持久化的 blob: URL 刷新后已失效，不能作为兜底（否则写回后仍 404）；优先从 IndexedDB 重建
      const content = node.metadata?.content;
      keyToFallback.set(key, content && !content.startsWith("blob:") ? content : "");
    }
    void Promise.all(
      uniqueKeys.map(async (key) => {
        const fallback = keyToFallback.get(key) ?? "";
        try {
          const url = isMediaStorageKey(key) ? await resolveMediaUrl(key) : await resolveImageUrl(key, fallback);
          return [key, url] as const;
        } catch {
          return [key, fallback] as const;
        }
      }),
    ).then((entries) => {
      for (const [key, url] of entries) {
        inFlightStorageKeysRef.current.delete(key);
        if (!url) failedStorageKeysRef.current.add(key);
        else failedStorageKeysRef.current.delete(key);
      }
      if (!mountedRef.current) return;
      const resolved = entries.filter(([, url]) => Boolean(url));
      if (!resolved.length) return;
      setImageUrls((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [key, url] of resolved) {
          if (next[key] !== url) {
            next[key] = url;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
  }, [nodes, imageUrls]);

  // ---- viewport size tracking ----
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setViewportSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const nodeImageUrl = useCallback(
    (node: CanvasNodeData) => {
      const key = node.metadata?.storageKey;
      if (key && imageUrls[key]) return imageUrls[key];
      const content = node.metadata?.content;
      // 刷新后失效的 blob: URL 不渲染，等待 storageKey 异步解析重建，避免 ERR_FILE_NOT_FOUND
      if (content && content.startsWith("blob:")) return undefined;
      return content;
    },
    [imageUrls],
  );

  /** 视频/音频素材节点的本地文件地址：只认 media-storage 解析出的 objectURL。 */
  const nodeMediaUrl = useCallback(
    (node: CanvasNodeData) => {
      const key = node.metadata?.storageKey;
      if (!key || !isMediaStorageKey(key)) return undefined;
      return imageUrls[key];
    },
    [imageUrls],
  );

  // ---- 视频模式：插件注册表（视频生成完全由已安装的视频插件驱动） ----
  const pluginRegistry = useSyncExternalStore(subscribePluginRegistry, getPluginRegistrySnapshot, getPluginRegistryServerSnapshot);
  useEffect(() => {
    void loadPluginRegistry();
  }, []);
  const videoPlugins = useMemo(
    () => getVideoPlugins(pluginRegistry.plugins).map((item) => localizePlugin(item, locale)),
    [locale, pluginRegistry.plugins],
  );

  // 画布上可作为帧引用/参考素材的图片节点（blob: 预览刷新后失效，参照 nodeImageUrl 只下发可靠地址）
  const canvasImages = useMemo<CanvasImageOption[]>(
    () =>
      nodes
        .filter((node) => node.type === CanvasNodeType.Image && Boolean(node.metadata?.content || node.metadata?.storageKey))
        .map((node) => {
          const key = node.metadata?.storageKey;
          const content = node.metadata?.content ?? "";
          const resolved = key ? imageUrls[key] : undefined;
          return { id: node.id, title: node.title, previewUrl: resolved ?? (content && !content.startsWith("blob:") ? content : undefined) };
        }),
    [imageUrls, nodes],
  );

  const createVideoNode = useCallback((position: Position, partial?: Partial<CanvasNodeData>): CanvasNodeData => {
    const spec = getNodeSpec(CanvasNodeType.Video);
    return { id: nanoid(), type: CanvasNodeType.Video, title: spec.title, position, width: spec.width, height: spec.height, metadata: { status: "idle" }, ...partial };
  }, []);

  // 画布上已上传文件的视频/音频素材节点：可被插件的参考视频/音频槽引用
  const canvasMedia = useMemo<CanvasMediaOption[]>(
    () =>
      nodes
        .filter((node) => (node.type === CanvasNodeType.Video || node.type === CanvasNodeType.Audio) && isMediaStorageKey(node.metadata?.storageKey))
        .map((node) => ({
          id: node.id,
          title: node.title,
          kind: node.type === CanvasNodeType.Audio ? ("audios" as const) : ("videos" as const),
          name: node.metadata?.mediaName,
        })),
    [nodes],
  );
  const canvasMediaIds = useMemo(() => new Set(canvasMedia.map((item) => item.id)), [canvasMedia]);

  // ---- history helpers ----
  const snapshot = useCallback((): HistorySnapshot => ({ nodes: nodes.map((node) => ({ ...node, metadata: { ...node.metadata } })), connections: connections.map((connection) => ({ ...connection })) }), [nodes, connections]);
  const pushHistory = useCallback(() => {
    setUndoStack((stack) => {
      const next = [...stack, snapshot()];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    setRedoStack([]);
  }, [snapshot]);
  const clearContinuousHistory = useCallback(() => {
    continuousHistoryTimersRef.current.forEach((timer) => clearTimeout(timer));
    continuousHistoryTimersRef.current.clear();
  }, []);
  const recordContinuousHistory = useCallback((key: string) => {
    const currentTimer = continuousHistoryTimersRef.current.get(key);
    if (!currentTimer) pushHistory();
    else clearTimeout(currentTimer);
    continuousHistoryTimersRef.current.set(key, setTimeout(() => continuousHistoryTimersRef.current.delete(key), 600));
  }, [pushHistory]);
  useEffect(() => clearContinuousHistory, [clearContinuousHistory]);
  const beginGesture = useCallback(() => {
    if (gestureActive.current) return;
    gestureActive.current = true;
    pushHistory();
  }, [pushHistory]);
  const undo = useCallback(() => {
    if (!undoStack.length) return;
    clearContinuousHistory();
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((redo) => [...redo, snapshot()]);
    setUndoStack((stack) => stack.slice(0, -1));
    setNodes(previous.nodes);
    setConnections(previous.connections);
  }, [clearContinuousHistory, snapshot, undoStack]);
  const redo = useCallback(() => {
    if (!redoStack.length) return;
    clearContinuousHistory();
    const next = redoStack[redoStack.length - 1];
    setUndoStack((stack) => [...stack, snapshot()]);
    setRedoStack((redo) => redo.slice(0, -1));
    setNodes(next.nodes);
    setConnections(next.connections);
  }, [clearContinuousHistory, snapshot, redoStack]);

  const worldFromClient = useCallback(
    (clientX: number, clientY: number): Position => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return { x: (clientX - rect.left - viewport.x) / viewport.k, y: (clientY - rect.top - viewport.y) / viewport.k };
    },
    [viewport],
  );

  const viewportCenterWorld = useCallback((): Position => {
    return { x: (viewportSize.width / 2 - viewport.x) / viewport.k, y: (viewportSize.height / 2 - viewport.y) / viewport.k };
  }, [viewport, viewportSize]);

  // ---- node mutations ----
  const patchNode = useCallback((nodeId: string, patch: (node: CanvasNodeData) => CanvasNodeData) => {
    setNodes((prev) => prev.map((node) => (node.id === nodeId ? patch(node) : node)));
  }, []);

  const createImageNode = useCallback((position: Position, partial?: Partial<CanvasNodeData>): CanvasNodeData => {
    const spec = getNodeSpec(CanvasNodeType.Image);
    return { id: nanoid(), type: CanvasNodeType.Image, title: spec.title, position, width: spec.width, height: spec.height, metadata: { status: "idle" }, ...partial };
  }, []);

  const createTextNode = useCallback((position: Position, content: string): CanvasNodeData => {
    const spec = getNodeSpec(CanvasNodeType.Text);
    return {
      id: nanoid(),
      type: CanvasNodeType.Text,
      title: spec.title,
      position: { x: position.x - spec.width / 2, y: position.y - spec.height / 2 },
      width: spec.width,
      height: spec.height,
      metadata: { ...spec.metadata, content },
    };
  }, []);

  const createMediaNode = useCallback((kind: "videos" | "audios", position: Position, partial?: Partial<CanvasNodeData>): CanvasNodeData => {
    const type = kind === "audios" ? CanvasNodeType.Audio : CanvasNodeType.Video;
    const spec = getNodeSpec(type);
    return { id: nanoid(), type, title: spec.title, position, width: spec.width, height: spec.height, metadata: { status: "idle" }, ...partial };
  }, []);

  /** 校验并存入本地音视频文件；返回 null 表示已被拒绝（原因已提示）。 */
  const prepareMediaFile = useCallback(
    async (kind: MediaKind, files: File[]) => {
      const result = selectFiles(kind, files, 1);
      const rejection = describeRejections(kind, result);
      const file = result.accepted[0];
      if (!file) {
        showToast(rejection || tr("canvas.unsupportedFormat"), "error");
        return null;
      }
      if (rejection) showToast(rejection, "info");
      try {
        const stored = await storeCanvasMedia(file, kind);
        // 立刻登记 objectURL，节点无需等异步解析就能播放
        setImageUrls((prev) => ({ ...prev, [stored.storageKey]: stored.url }));
        return stored;
      } catch (error) {
        showToast(error instanceof Error ? error.message : tr("canvas.assetReadFailed"), "error");
        return null;
      }
    },
    [showToast, tr],
  );

  /** 把本地音视频文件写进已有素材节点。 */
  const fillMediaNode = useCallback(
    async (nodeId: string, kind: MediaKind, files: File[]) => {
      const stored = await prepareMediaFile(kind, files);
      if (!stored) return;
      pushHistory();
      patchNode(nodeId, (node) => ({
        ...node,
        metadata: {
          ...node.metadata,
          status: "success",
          storageKey: stored.storageKey,
          mimeType: stored.mimeType,
          bytes: stored.bytes,
          mediaName: stored.name,
          mediaDurationSec: stored.durationSec,
          errorDetails: undefined,
        },
      }));
    },
    [patchNode, prepareMediaFile, pushHistory],
  );

  const addNode = useCallback(
    (type: CanvasNodeType, position?: Position) => {
      // 构图卡片不接受空节点：直接打开构图编辑器，画好后自动生成卡片
      if (type === CanvasNodeType.LayoutCard) {
        setLayoutOpen(true);
        return;
      }
      pushHistory();
      const spec = getNodeSpec(type);
      const center = position ?? viewportCenterWorld();
      const metadata: CanvasNodeMetadata = { ...spec.metadata };
      if (type === CanvasNodeType.Config) metadata.genConfig = defaultConfig;
      const node: CanvasNodeData = {
        id: nanoid(),
        type,
        title: spec.title,
        position: { x: center.x - spec.width / 2, y: center.y - spec.height / 2 },
        width: spec.width,
        height: spec.height,
        metadata,
      };
      setNodes((prev) => [...prev, node]);
      setSelectedConnectionId(null);
      setSelectedIds([node.id]);
    },
    [defaultConfig, pushHistory, viewportCenterWorld],
  );

  const deleteNodes = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      pushHistory();
      const idSet = new Set(ids);
      // 被删节点上的进行中任务直接中止；模块级 store 的条目不随节点移除，需显式清理
      for (const id of ids) {
        if (activeGenerationsRef.current.has(id)) {
          activeGenerationsRef.current.get(id)?.abort();
          activeGenerationsRef.current.delete(id);
        }
        clearUploadProgress(id);
        if (nodes.find((node) => node.id === id)?.type === CanvasNodeType.Config) clearPendingMedia(id);
      }
      const nextNodes = nodes
        .filter((node) => !idSet.has(node.id))
        .map((node) => {
          // 剩余编排节点上指向被删节点的帧引用/素材引用都是死引用，一并清除（保留其余字段）
          if (node.type !== CanvasNodeType.Config) return node;
          const frameRefs = node.metadata?.videoFrameRefs;
          const mediaRefs = node.metadata?.videoMediaRefs;
          const frameStale = frameRefs && Object.values(frameRefs).some((refId) => refId && idSet.has(refId));
          const mediaStale = mediaRefs && Object.values(mediaRefs).some((ids) => ids?.some((refId) => idSet.has(refId)));
          if (!frameStale && !mediaStale) return node;
          const nextFrameRefs = { ...(frameRefs ?? {}) };
          for (const [slot, refId] of Object.entries(nextFrameRefs)) {
            if (refId && idSet.has(refId)) delete nextFrameRefs[slot];
          }
          const nextMediaRefs: Record<string, string[]> = {};
          for (const [slot, ids] of Object.entries(mediaRefs ?? {})) {
            const kept = (ids ?? []).filter((refId) => !idSet.has(refId));
            if (kept.length) nextMediaRefs[slot] = kept;
          }
          return { ...node, metadata: { ...node.metadata, videoFrameRefs: nextFrameRefs, videoMediaRefs: nextMediaRefs } };
        });
      const nextConnections = connections.filter((connection) => !idSet.has(connection.fromNodeId) && !idSet.has(connection.toNodeId));
      setNodes(nextNodes);
      setConnections(nextConnections);
      const projectsWithCurrentState = useCanvasStore.getState().projects.map((item) => item.id === projectId ? { ...item, nodes: nextNodes, connections: nextConnections } : item);
      void cleanupUnusedCanvasStorage([...projectsWithCurrentState, { nodes, connections }, ...undoStack]);
      setSelectedConnectionId(null);
      setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    },
    [connections, nodes, projectId, pushHistory, undoStack],
  );

  useImperativeHandle(agentEditorRef, () => {
    const focusedNodeId = () => {
      const element = document.activeElement;
      return element?.closest("input, textarea, [contenteditable='true']")
        ? element.closest("[data-node-id]")?.getAttribute("data-node-id")
        : null;
    };
    return {
      read: () => {
        flushSync(() => {});
        const current = useCanvasStore.getState().openProject(projectId);
        return current && { ...current, nodes: latestNodesRef.current, connections: latestConnectionsRef.current };
      },
      apply: (next) => {
        if (gestureActive.current || interaction.current) return false;
        const focused = focusedNodeId();
        if (focused && next.nodes.find(node => node.id === focused) !== latestNodesRef.current.find(node => node.id === focused)) return false;
        if (next.nodes === latestNodesRef.current && next.connections === latestConnectionsRef.current) return true;
        flushSync(() => {
          clearContinuousHistory();
          pushHistory();
          setNodes(next.nodes);
          setConnections(next.connections);
        });
        return true;
      },
      deleteNodes: (ids) => {
        const focused = focusedNodeId();
        if (gestureActive.current || interaction.current || (focused && ids.includes(focused))) return false;
        if (ids.some(id => busyNodeIds.includes(id) || activeGenerationsRef.current.has(id) || textGenerationControllersRef.current.has(id) || getPendingMedia(id).length > 0)) return false;
        flushSync(() => {
          clearContinuousHistory();
          deleteNodes(ids);
        });
        return true;
      },
    };
  }, [busyNodeIds, clearContinuousHistory, deleteNodes, projectId, pushHistory]);

  const pasteClipboardAt = useCallback((position: Position) => {
    if (!clipboard.current.nodes.length) return;
    const duplicated = duplicateCanvasSelection(clipboard.current.nodes, clipboard.current.connections, clipboard.current.nodes.map((node) => node.id), nanoid, 0);
    const minX = Math.min(...duplicated.nodes.map((node) => node.position.x));
    const minY = Math.min(...duplicated.nodes.map((node) => node.position.y));
    const placedNodes = duplicated.nodes.map((node) => ({ ...node, position: { x: node.position.x - minX + position.x, y: node.position.y - minY + position.y } }));
    pushHistory();
    setNodes((current) => [...current, ...placedNodes]);
    setConnections((current) => [...current, ...duplicated.connections]);
    setSelectedIds(placedNodes.map((node) => node.id));
    setSelectedConnectionId(null);
  }, [pushHistory]);

  const deleteConnection = useCallback(
    (connectionId: string | null) => {
      if (!connectionId) return;
      pushHistory();
      setConnections((prev) => prev.filter((connection) => connection.id !== connectionId));
      setSelectedConnectionId((selectedId) => (selectedId === connectionId ? null : selectedId));
    },
    [pushHistory],
  );

  const duplicateNodes = useCallback(
    (ids: string[]) => {
      const duplicated = duplicateCanvasSelection(nodes, connections, ids, nanoid, 32);
      if (!duplicated.nodes.length) return;
      pushHistory();
      setNodes((prev) => [...prev, ...duplicated.nodes]);
      setConnections((prev) => [...prev, ...duplicated.connections]);
      setSelectedConnectionId(null);
      setSelectedIds(duplicated.nodes.map((node) => node.id));
    },
    [connections, nodes, pushHistory],
  );

  // ---- image source: upload / asset library / save to assets ----
  const fillNodeWithStored = useCallback(
    (nodeId: string, stored: UploadedImage) => {
      pushHistory();
      const size = fitNodeSize(stored.width, stored.height, 360, 360);
      patchNode(nodeId, (node) => ({ ...node, width: size.width, height: size.height, metadata: { ...node.metadata, ...storedToMetadata(stored) } }));
    },
    [patchNode, pushHistory],
  );

  // 填充前若已有图片，先弹「是否替换」确认。
  const fillNodeWithConfirm = useCallback(
    (nodeId: string, stored: UploadedImage) => {
      const node = nodes.find((item) => item.id === nodeId);
      if (node?.metadata?.content) {
        setReplaceConfirm({ nodeId, stored });
        return;
      }
      fillNodeWithStored(nodeId, stored);
    },
    [fillNodeWithStored, nodes],
  );

  // 仅删除节点内图片（保留节点，回到空态）。
  const clearNodeImage = useCallback(
    (nodeId: string) => {
      pushHistory();
      patchNode(nodeId, (node) => ({ ...node, metadata: { status: "idle", ...(node.metadata?.canvasRole === "target" ? { canvasRole: "target" as const } : {}) } }));
    },
    [patchNode, pushHistory],
  );

  const ingestFiles = useCallback(
    async (files: FileList | File[], position?: Position, onAgentNode?: (node: CanvasNodeData) => void) => {
      const all = Array.from(files);
      const images = all.filter((file) => file.type.startsWith("image/") || isAcceptedFile("images", file));
      const videos = all.filter((file) => !images.includes(file) && isAcceptedFile("videos", file));
      const audios = all.filter((file) => !images.includes(file) && !videos.includes(file) && isAcceptedFile("audios", file));
      if (!images.length && !videos.length && !audios.length) return 0;
      pushHistory();
      const base = position ?? viewportCenterWorld();
      let offset = 0;
      let importedImages = 0;
      for (const file of images) {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const stored = await uploadImage(dataUrl);
          const size = fitNodeSize(stored.width, stored.height, 320, 320);
          const node = createImageNode({ x: base.x + offset, y: base.y + offset }, { metadata: storedToMetadata(stored), width: size.width, height: size.height });
          if (onAgentNode) onAgentNode(node);
          else setNodes((prev) => [...prev, node]);
          importedImages++;
          offset += 28;
        } catch {
          showToast(tr("canvas.imgReadFailed"), "error");
        }
      }
      // 拖入的音视频直接落成素材节点，供编排节点的参考视频/音频槽引用
      for (const [kind, list] of [["videos", videos], ["audios", audios]] as const) {
        for (const file of list) {
          const stored = await prepareMediaFile(kind, [file]);
          if (!stored) continue;
          // 文件名去扩展名当标题；纯扩展名之类取不出名字时保留节点默认标题
          const fileTitle = stored.name.replace(/\.[^.]+$/, "").trim();
          const node = createMediaNode(kind, { x: base.x + offset, y: base.y + offset }, {
            ...(fileTitle ? { title: fileTitle } : {}),
            metadata: {
              status: "success",
              storageKey: stored.storageKey,
              mimeType: stored.mimeType,
              bytes: stored.bytes,
              mediaName: stored.name,
              mediaDurationSec: stored.durationSec,
            },
          });
          setNodes((prev) => [...prev, node]);
          offset += 28;
        }
      }
      return importedImages;
    },
    [createImageNode, createMediaNode, prepareMediaFile, pushHistory, showToast, tr, viewportCenterWorld],
  );

  useEffect(() => {
    if (!agentTask || !importedTaskIds || !["import", "create"].includes(agentTask.task.action || "") || !agentTask.task.imageIds.length || importedTaskIds.has(agentTask.task.id) || ["completed", "failed", "cancelled"].includes(agentTask.task.status)) return;
    const selected = agentTask.images.filter((image) => agentTask.task.imageIds.includes(image.id));
    if (selected.length !== agentTask.task.imageIds.length) return;
    importedTaskIds.add(agentTask.task.id);
    const { onUpdate } = agentTask;
    onUpdate({ status: "running", resourceId: projectId });
    void (async () => {
      try {
        const files = await Promise.all(selected.map(async (image) => {
          const response = await fetch(image.dataUrl);
          if (!response.ok) throw new Error(tr("canvas.imgReadFailed"));
          return new File([await response.blob()], image.name, { type: image.mimeType });
        }));
        const imported = await ingestFiles(files, undefined, (node) => {
          if (!appendAgentNode(projectId, node)) throw new Error(tr("canvas.imgReadFailed"));
        });
        if (imported !== files.length) throw new Error(tr("canvas.imgReadFailed"));
        if (!await flushPendingCanvasSave()) throw new Error(tr("canvas.imgReadFailed"));
        onUpdate({ status: "completed", resourceId: projectId });
      } catch (error) {
        onUpdate({ status: "failed", resourceId: projectId, error: error instanceof Error ? error.message : tr("canvas.imgReadFailed") });
      }
    })();
  }, [agentTask, importedTaskIds, ingestFiles, projectId, tr, appendAgentNode]);

  const handleNodeUpload = useCallback((nodeId: string) => {
    uploadTargetRef.current = nodeId;
    fileInputRef.current?.click();
  }, []);

  /** 视频/音频素材节点：按节点类型决定可选格式后打开文件选择。 */
  const handleMediaUpload = useCallback(
    (nodeId: string) => {
      const node = nodes.find((item) => item.id === nodeId);
      if (!node || (node.type !== CanvasNodeType.Video && node.type !== CanvasNodeType.Audio)) return;
      const kind: MediaKind = node.type === CanvasNodeType.Audio ? "audios" : "videos";
      const input = mediaInputRef.current;
      if (!input) return;
      mediaUploadTargetRef.current = { nodeId, kind };
      input.accept = getAcceptAttribute(kind);
      input.click();
    },
    [nodes],
  );

  const handleNodeImport = useCallback((nodeId: string) => {
    setAssetPicker({ open: true, nodeId });
  }, []);

  const handleTextNodeImport = useCallback((nodeId: string) => {
    setTextAssetPicker({ open: true, nodeId });
  }, []);

  const handleAssetPickerConfirm = useCallback(
    async (assets: ImageAsset[]) => {
      const targetId = assetPicker.nodeId;
      const asset = assets[0];
      if (!asset || !targetId) return;
      try {
        const blob = await getAssetBlob(asset.id);
        if (!blob) {
          showToast(tr("canvas.assetReadFailed"), "error");
          return;
        }
        const stored = await uploadImage(blob);
        fillNodeWithConfirm(targetId, stored);
      } catch {
        showToast(tr("canvas.importAssetFailed"), "error");
      }
    },
    [assetPicker.nodeId, fillNodeWithConfirm, showToast, tr],
  );

  const fillTextNode = useCallback(
    (nodeId: string, content: string) => {
      pushHistory();
      patchNode(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, content } }));
    },
    [patchNode, pushHistory],
  );

  const fillTextNodeWithConfirm = useCallback(
    (nodeId: string, content: string) => {
      const node = nodes.find((item) => item.id === nodeId);
      const current = (node?.metadata?.content || "").trim();
      if (current && current !== content.trim()) {
        setTextReplaceConfirm({ nodeId, content });
        return;
      }
      fillTextNode(nodeId, content);
    },
    [fillTextNode, nodes],
  );

  const handleTextAssetPickerConfirm = useCallback(
    (asset: TextAsset) => {
      const targetId = textAssetPicker.nodeId;
      if (!targetId) return;
      fillTextNodeWithConfirm(targetId, asset.content);
    },
    [fillTextNodeWithConfirm, textAssetPicker.nodeId],
  );

  const handleSaveTextToAssets = useCallback(
    async (node: CanvasNodeData) => {
      const content = (node.metadata?.content || "").trim();
      if (!content) return;
      try {
        await addTextAsset({
          content,
          sourceKind: 'manual',
          sourceLabel: tr("canvas.sourceTitle"),
          sourceRef: node.id,
        });
        showToast(tr("canvas.textAssetSavedToast"), "success");
      } catch (error) {
        showToast(error instanceof Error ? error.message : tr("canvas.saveTextAssetFailedToast"), "error");
      }
    },
    [showToast, tr],
  );

  const importPromptGalleryTemplate = useCallback(
    async (prompt: PromptWithKey) => {
      if (promptGalleryImporting) return;
      setPromptGalleryImporting(true);
      try {
        const imageUrls = prompt.images.filter(Boolean);
        const optimizedPrompt = await optimizeImportedPromptContent(prompt, imageUrls.length);
        const promptContent = optimizedPrompt.content || prompt.content;
        const importedImages = await Promise.all(imageUrls.map((url) => importPromptGalleryImage(url, promptContent)));
        const failedCount = importedImages.filter((image) => !image.downloaded).length;
        const center = viewportCenterWorld();
        const cols = imageUrls.length > 4 ? 3 : 2;
        const cellWidth = 280;
        const cellHeight = 260;
        const baseX = center.x - (cols * cellWidth + 540) / 2;
        const baseY = center.y - 220;
        const positionForInput = (index: number): Position => ({
          x: baseX + (index % cols) * cellWidth,
          y: baseY + Math.floor(index / cols) * cellHeight,
        });

        const referenceNodes = importedImages.map((image, index) => {
          const size = fitNodeSize(image.width, image.height, 240, 240);
          return createImageNode(positionForInput(index), {
            title: tr("canvas.refImageTitle", { index: index + 1 }),
            width: size.width,
            height: size.height,
            metadata: image.metadata,
          });
        });

        const targetNode = createImageNode(positionForInput(referenceNodes.length), {
          title: tr("canvas.targetCharacterTitle"),
          width: 260,
          height: 220,
          metadata: { status: "idle", canvasRole: "target" },
        });

        const inputRows = Math.max(1, Math.ceil((referenceNodes.length + 1) / cols));
        const textNode: CanvasNodeData = {
          id: nanoid(),
          type: CanvasNodeType.Text,
          title: tr("canvas.refPromptTitle"),
          position: { x: baseX, y: baseY + inputRows * cellHeight + 36 },
          width: Math.max(340, cols * cellWidth - 24),
          height: 200,
          metadata: { content: promptContent, status: "idle", fontSize: 14, canvasRole: "reference-prompt" },
        };

        const upstreamNodes = [...referenceNodes, targetNode, textNode];
        const referenceTokens = referenceNodes.map((node) => `@[node:${node.id}]`).join(" ");
        const promptToken = `@[node:${textNode.id}]`;
        const targetToken = `@[node:${targetNode.id}]`;
        const composerContent = [
          referenceTokens ? tr("canvas.templateRefImgTag", { tokens: referenceTokens }) : "",
          tr("canvas.refPromptTag", { token: promptToken }),
          tr("canvas.targetCharTag", { token: targetToken }),
          "",
          buildPromptGalleryCanvasPrompt(referenceNodes.length, locale),
        ].join("\n");
        const configSpec = getNodeSpec(CanvasNodeType.Config);
        const configNode: CanvasNodeData = {
          id: nanoid(),
          type: CanvasNodeType.Config,
          title: tr("canvas.promptGalleryConfigTitle"),
          position: { x: baseX + cols * cellWidth + 96, y: baseY },
          width: configSpec.width,
          height: configSpec.height,
          metadata: {
            ...configSpec.metadata,
            genConfig: defaultConfig,
            composerContent,
          },
        };
        const newConnections = upstreamNodes.map((node) => ({ id: nanoid(), fromNodeId: node.id, toNodeId: configNode.id }));

        pushHistory();
        setNodes((prev) => [...prev, ...upstreamNodes, configNode]);
        setConnections((prev) => [...prev, ...newConnections]);
        setSelectedConnectionId(null);
        setSelectedIds([configNode.id]);
        setPromptGalleryOpen(false);
        showToast(
          failedCount > 0
            ? tr("canvas.importedGalleryFallback", { count: failedCount })
            : optimizedPrompt.optimized
              ? tr("canvas.importedGalleryOptimized")
              : tr("canvas.importedGalleryOk"),
          "success",
        );
      } catch {
        showToast(tr("canvas.importedGalleryFail"), "error");
      } finally {
        setPromptGalleryImporting(false);
      }
    },
    [createImageNode, defaultConfig, locale, promptGalleryImporting, pushHistory, showToast, tr, viewportCenterWorld],
  );

  const applyCanvasTemplate = useCallback(
    (template: CanvasTemplate) => {
      const center = viewportCenterWorld();
      const textSpec = getNodeSpec(CanvasNodeType.Text);
      const configSpec = getNodeSpec(CanvasNodeType.Config);
      const gap = 80;

      const textNode: CanvasNodeData = {
        id: nanoid(),
        type: CanvasNodeType.Text,
        title: template.title,
        position: { x: center.x - textSpec.width - gap / 2, y: center.y - textSpec.height / 2 },
        width: textSpec.width,
        height: textSpec.height,
        metadata: { ...textSpec.metadata, content: template.prompt },
      };

      const composerContent = tr("canvas.refPromptTag", { token: `@[node:${textNode.id}]` });
      const configNode: CanvasNodeData = {
        id: nanoid(),
        type: CanvasNodeType.Config,
        title: tr("canvas.workflowTemplateConfigTitle"),
        position: { x: center.x + configSpec.width / 2 + gap / 2, y: center.y - configSpec.height / 2 },
        width: configSpec.width,
        height: configSpec.height,
        metadata: { ...configSpec.metadata, genConfig: defaultConfig, composerContent },
      };

      const connection: CanvasConnection = { id: nanoid(), fromNodeId: textNode.id, toNodeId: configNode.id };

      pushHistory();
      setNodes((prev) => [...prev, textNode, configNode]);
      setConnections((prev) => [...prev, connection]);
      setSelectedConnectionId(null);
      setSelectedIds([configNode.id]);
      setTemplateOpen(false);
      showToast(tr("canvas.importedTemplateToast", { title: template.title }), "success");
    },
    [defaultConfig, pushHistory, showToast, tr, viewportCenterWorld],
  );

  // 构图规范 → 构图卡片（承载 JSON，预览图与文字段落实时生成）+ 编排节点
  const applyLayoutSpec = useCallback(
    (spec: LayoutSpec) => {
      if (isLayoutSpecEmpty(spec)) {
        showToast(tr("canvas.emptyLayoutError"), "error");
        return;
      }
      const center = viewportCenterWorld();
      const cardSpec = getNodeSpec(CanvasNodeType.LayoutCard);
      const configSpec = getNodeSpec(CanvasNodeType.Config);
      const gap = 80;

      const cardNode: CanvasNodeData = {
        id: nanoid(),
        type: CanvasNodeType.LayoutCard,
        title: tr("canvas.shortTypes.layoutCard"),
        position: { x: center.x - cardSpec.width - gap / 2, y: center.y - cardSpec.height / 2 },
        width: cardSpec.width,
        height: cardSpec.height,
        metadata: { ...cardSpec.metadata, layoutSpec: spec },
      };

      const composerContent = tr("canvas.layoutRefTag", { token: `@[node:${cardNode.id}]` });
      const configNode: CanvasNodeData = {
        id: nanoid(),
        type: CanvasNodeType.Config,
        title: tr("canvas.layoutConfigTitle"),
        position: { x: center.x + configSpec.width / 2 + gap / 2, y: center.y - configSpec.height / 2 },
        width: configSpec.width,
        height: configSpec.height,
        metadata: { ...configSpec.metadata, genConfig: defaultConfig, composerContent },
      };

      const connection: CanvasConnection = { id: nanoid(), fromNodeId: cardNode.id, toNodeId: configNode.id };

      pushHistory();
      setNodes((prev) => [...prev, cardNode, configNode]);
      setConnections((prev) => [...prev, connection]);
      setSelectedConnectionId(null);
      setSelectedIds([configNode.id]);
      setLayoutOpen(false);
      showToast(tr("canvas.importedLayoutToast", { count: spec.objects.length }), "success");
    },
    [defaultConfig, pushHistory, showToast, tr, viewportCenterWorld],
  );

  const handleSaveToAssets = useCallback(
    async (node: CanvasNodeData) => {
      try {
        const key = node.metadata?.storageKey;
        let blob: Blob | null = key ? await getImageBlob(key) : null;
        if (!blob) {
          const url = nodeImageUrl(node);
          if (url) blob = await (await fetch(url)).blob();
        }
        if (!blob) {
          showToast(tr("canvas.cannotReadImage"), "error");
          return;
        }
        await addImageAsset({ blob, sourceKind: "manual", sourceLabel: tr("canvas.sourceTitle"), name: node.title, prompt: node.metadata?.prompt });
        showToast(tr("canvas.savedAssetToast"), "success");
      } catch {
        showToast(tr("canvas.saveAssetFailedToast"), "error");
      }
    },
    [nodeImageUrl, showToast, tr],
  );

  // ---- generation (编排节点 → 输出图片节点；走宿主任务队列；逐节点独立并发) ----
  const setBusy = useCallback((nodeId: string, busy: boolean) => {
    setBusyNodeIds((prev) => (busy ? [...new Set([...prev, nodeId])] : prev.filter((id) => id !== nodeId)));
  }, []);

  const getConfigReferenceLimit = useCallback(
    (configNode: CanvasNodeData) => {
      const promptText = configNode.metadata?.composerContent ?? configNode.metadata?.prompt ?? "";
      const genConfig: CanvasGenerationConfig = configNode.metadata?.genConfig ?? defaultConfig;
      const model = normalizeModel(genConfig.model);
      const max = typeof MODEL_IMAGE_LIMITS[model]?.max === "number" ? MODEL_IMAGE_LIMITS[model].max : 1;
      const context = buildNodeGenerationContext(configNode.id, nodes, connections, promptText);
      const exceeded = max <= 0 ? context.imageCount > 0 : context.imageCount > max;
      return { imageCount: context.imageCount, max, exceeded };
    },
    [connections, defaultConfig, nodes],
  );

  /** 构图弹窗底图：当前选中的第一个图片节点，框选时可直接描参考图 */
  const layoutBackgroundUrl = useMemo(() => {
    const imageNode = nodes.find((node) => selectedIds.includes(node.id) && node.type === CanvasNodeType.Image);
    return imageNode ? nodeImageUrl(imageNode) : undefined;
  }, [nodeImageUrl, nodes, selectedIds]);

  const selectedConfigNodes = useMemo(
    () => nodes.filter((node) => selectedIds.includes(node.id) && node.type === CanvasNodeType.Config),
    [nodes, selectedIds],
  );
  const previewNode = useMemo(
    () => nodes.find((node) => node.id === generationPreviewNodeId && node.type === CanvasNodeType.Config) ?? null,
    [generationPreviewNodeId, nodes],
  );
  const previewContext = useMemo(() => previewNode
    ? buildNodeGenerationContext(previewNode.id, nodes, connections, previewNode.metadata?.composerContent ?? previewNode.metadata?.prompt ?? "")
    : null, [connections, nodes, previewNode]);

  // ---- video generation (编排节点视频模式 → 输出视频节点；素材上传 + 插件任务轮询) ----

  // 读取节点上的视频参数（含插件选择），缺省/非法时按插件 schema 收敛出安全取值
  const effectiveVideoConfig = useCallback(
    (configNode: CanvasNodeData): { plugin: VideoInstalledPlugin | null; facets: FacetValues; fields: FieldValues } => {
      const pluginId = configNode.metadata?.videoPluginId;
      const plugin = videoPlugins.find((item) => item.id === pluginId) ?? videoPlugins[0] ?? null;
      if (!plugin) return { plugin: null, facets: {}, fields: {} };
      const { facets, fields } = effectiveVideoState(plugin, configNode.metadata?.videoFacets, configNode.metadata?.videoFields);
      return { plugin, facets, fields };
    },
    [videoPlugins],
  );

  // 收集视频素材：帧槽（本地文件优先，回退画布图片引用）；第一个非帧图片槽聚合 @ 引用 + 本地文件；其余槽本地文件
  const collectVideoMediaSlots = useCallback(
    (sourceNode: CanvasNodeData, hydratedContext: ReturnType<typeof hydrateNodeGenerationContext> extends Promise<infer T> ? T : never): Record<string, CanvasVideoMediaItem[]> => {
      const { plugin, facets, fields } = effectiveVideoConfig(sourceNode);
      if (!plugin) return {};
      const slots = visibleCanvasMediaFields(plugin, facets, fields);
      const pending = getPendingMedia(sourceNode.id);
      const mediaSlots: Record<string, CanvasVideoMediaItem[]> = {};
      const firstImageSlot = slots.find(({ field }) => field.kind === "images" && field.style !== "frame");

      for (const { field } of slots) {
        const items: CanvasVideoMediaItem[] = [];
        const files = pending.filter((item) => item.slot === field.key);
        if (field.style === "frame") {
          if (files.length > 0) {
            for (const media of files) items.push({ id: media.id, name: media.file.name, kind: media.kind, file: media.file });
          } else {
            // 帧槽回退：引用的画布图片节点（与 canvas-node-generation 的 readReferenceImage 同一读取方式）
            const refId = sourceNode.metadata?.videoFrameRefs?.[field.key];
            const node = refId ? nodes.find((item) => item.id === refId) : undefined;
            if (node && node.type === CanvasNodeType.Image && (node.metadata?.content || node.metadata?.storageKey)) {
              const name = `${node.title || node.id}.png`;
              items.push({
                id: node.id,
                name,
                kind: "images",
                referenceImage: { id: node.id, name, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content || "", storageKey: node.metadata.storageKey },
              });
            }
          }
        } else if (field.kind === "videos" || field.kind === "audios") {
          // 画布视频/音频素材节点引用（文件在 IndexedDB，刷新后仍可用）+ 本地内存文件
          for (const refId of sourceNode.metadata?.videoMediaRefs?.[field.key] ?? []) {
            const node = nodes.find((item) => item.id === refId);
            const storageKey = node?.metadata?.storageKey;
            const expectedType = field.kind === "audios" ? CanvasNodeType.Audio : CanvasNodeType.Video;
            if (!node || node.type !== expectedType || !isMediaStorageKey(storageKey)) continue;
            items.push({
              id: node.id,
              name: node.metadata?.mediaName || `${node.title || node.id}`,
              kind: field.kind,
              mediaStorageKey: storageKey,
              mimeType: node.metadata?.mimeType,
              bytes: node.metadata?.bytes,
            });
          }
          for (const media of files) items.push({ id: media.id, name: media.file.name, kind: media.kind, file: media.file });
        } else if (field.kind === "images" && field === firstImageSlot?.field) {
          for (const ref of hydratedContext.referenceImages) {
            items.push({ id: ref.id, name: ref.name, kind: "images", referenceImage: ref });
          }
          for (const media of files) items.push({ id: media.id, name: media.file.name, kind: media.kind, file: media.file });
        } else {
          for (const media of files) items.push({ id: media.id, name: media.file.name, kind: media.kind, file: media.file });
        }
        mediaSlots[field.key] = items;
      }
      return mediaSlots;
    },
    [effectiveVideoConfig, nodes],
  );

  // 视频提交前的最终校验（与面板同一套规则；面板快照过期时这里是最后防线）
  const validateVideoSubmission = useCallback(
    (sourceNode: CanvasNodeData, promptText: string, imageCount: number): string | null => {
      const { plugin, facets, fields } = effectiveVideoConfig(sourceNode);
      if (!plugin) return tr("canvas.noVideoPlugin");
      const promptField = findCanvasPromptField(plugin);
      const mergedFields = promptField ? { ...fields, [promptField.key]: promptText } : fields;
      return computeCanvasVideoBlockReason({
        plugin,
        facets,
        fields: mergedFields,
        imageCount,
        frameRefs: sourceNode.metadata?.videoFrameRefs ?? {},
        canvasImageIds: new Set(canvasImages.map((image) => image.id)),
        mediaRefs: sourceNode.metadata?.videoMediaRefs ?? {},
        canvasMediaIds,
        pendingMedia: getPendingMedia(sourceNode.id),
      });
    },
    [canvasImages, canvasMediaIds, effectiveVideoConfig, tr],
  );

  // 预览对话框：视频模式下展示插件参数与素材槽占用（图片模式沿用 genConfig）
  const previewVideoInfo = useMemo<CanvasVideoPreviewInfo | null>(() => {
    if (!previewNode || (previewNode.metadata?.generationMode ?? "image") !== "video") return null;
    const { plugin, facets, fields } = effectiveVideoConfig(previewNode);
    if (!plugin) return { plugin: null, facets: {}, fields: {}, slots: [] };
    const promptField = findCanvasPromptField(plugin);
    const promptText = previewContext?.prompt ?? "";
    const mergedFields = promptField ? { ...fields, [promptField.key]: promptText } : fields;
    const slots = computeCanvasVideoSlotCounts({
      plugin,
      facets,
      fields: mergedFields,
      imageCount: previewContext?.imageCount ?? 0,
      frameRefs: previewNode.metadata?.videoFrameRefs ?? {},
      canvasImageIds: new Set(canvasImages.map((image) => image.id)),
      mediaRefs: previewNode.metadata?.videoMediaRefs ?? {},
      canvasMediaIds,
      pendingMedia: getPendingMedia(previewNode.id),
    });
    return {
      plugin,
      facets,
      fields: mergedFields,
      slots: slots.map((slot) => ({ label: slot.field.label || slot.field.key, count: slot.count, maxCount: slot.maxCount })),
      promptFieldLabel: promptField ? promptField.label || promptField.key : undefined,
    };
  }, [canvasImages, canvasMediaIds, effectiveVideoConfig, previewContext, previewNode]);

  const batchPreviewItems = useMemo<CanvasBatchPreviewItem[]>(() => selectedConfigNodes.map((node) => {
    const prompt = node.metadata?.composerContent ?? node.metadata?.prompt ?? "";
    const context = buildNodeGenerationContext(node.id, nodes, connections, prompt);
    // 视频模式：一次只产出一个结果节点，素材/参数按插件规则校验
    if ((node.metadata?.generationMode ?? "image") === "video") {
      const videoReason = !context.routeValid
        ? tr("canvas.routeInvalid")
        : !context.prompt.trim()
          ? tr("canvas.promptEmpty")
          : busyNodeIds.includes(node.id)
            ? tr("canvas.generating")
            : validateVideoSubmission(node, context.prompt, context.imageCount) ?? undefined;
      const { plugin, facets, fields } = effectiveVideoConfig(node);
      return { node, valid: !videoReason, reason: videoReason, imageCount: 1, videoCharge: plugin ? describeVideoCharge(plugin, facets, fields) : null };
    }
    const limit = getConfigReferenceLimit(node);
    const config = node.metadata?.genConfig ?? defaultConfig;
    const normalizedModel = normalizeModel(config.model);
    const outputFormat = supportsNativeSvgOutput(normalizedModel) && config.gptImageOutputFormat === "svg" ? "svg" : "png";
    const banana3Supported = supportsBanana3Features(normalizedModel);
    const isUpscale = banana3Supported && outputFormat !== "svg" && normalizeBanana3Feature(config.banana3Feature) === "upscale";
    const svgRefsBlocked = outputFormat === "svg" && !banana3Supported && context.imageCount > 0;
    const reason = !context.routeValid
      ? tr("canvas.routeInvalid")
      : svgRefsBlocked
        ? tr("canvas.svgI2iBlockedToast")
        : isUpscale && context.imageCount === 0
          ? tr("canvas.banana3UpscaleNeedRef")
          : !isUpscale && !context.prompt.trim()
            ? tr("canvas.promptEmpty")
            : limit.exceeded
              ? tr("canvas.refLimitExceededShort")
              : busyNodeIds.includes(node.id)
                ? tr("canvas.generating")
                : undefined;
    return { node, valid: !reason, reason, imageCount: Number(config.count) || 1 };
  }), [busyNodeIds, connections, defaultConfig, effectiveVideoConfig, getConfigReferenceLimit, nodes, selectedConfigNodes, tr, validateVideoSubmission]);

  // 对单个结果视频节点启动独立生成任务（素材上传 + 提交 + 轮询）。
  const startVideoNodeGeneration = useCallback(
    async (nodeId: string, sourceNodeId: string, promptText: string, plugin: InstalledPlugin, facets: FacetValues, fields: FieldValues, mediaSlots: Record<string, CanvasVideoMediaItem[]>) => {
      // 取消该节点之前的任务（如有）
      activeGenerationsRef.current.get(nodeId)?.abort();
      const controller = new AbortController();
      activeGenerationsRef.current.set(nodeId, controller);

      // 先进入上传态：素材逐个上传可能耗时较久
      setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "uploading", errorDetails: undefined, generationTaskId: undefined, generationStartedAt: Date.now() } } : node)));
      setBusy(sourceNodeId, true);

      try {
        const taskId = await submitCanvasVideoGeneration({ resultNodeId: nodeId, plugin, prompt: promptText, facets, fields, mediaSlots, signal: controller.signal });
        if (controller.signal.aborted) return;
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, generationTaskId: taskId, status: "queued" } } : node)));

        const result = await pollCanvasVideoTask(taskId, (progress) => {
          if (controller.signal.aborted) return;
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: progress.status === "queued" ? "queued" : "processing", videoProgress: progress.progress, videoUpstreamStatus: progress.upstreamStatus } } : node)));
        }, controller.signal);

        if (controller.signal.aborted) return;
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "success", videoUrl: result.videoUrl, videoPosterUrl: result.posterUrl, videoDurationSec: result.durationSec, videoProgress: undefined, videoUpstreamStatus: undefined } } : node)));
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof CanvasApiKeyMissingError) {
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "idle", generationTaskId: undefined, generationStartedAt: undefined } } : node)));
          onRequireApiKey();
        } else {
          const message = error instanceof Error ? error.message : tr("canvas.genFailed");
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "error", errorDetails: message } } : node)));
        }
      } finally {
        activeGenerationsRef.current.delete(nodeId);
        // 终态清理上传进度明细（error 态遮罩已换为错误提示，进度明细不再展示，清理安全）
        clearUploadProgress(nodeId);
        // 视频一次只产出一个结果节点，直接解除编排节点的忙碌状态
        setBusy(sourceNodeId, false);
      }
    },
    [onRequireApiKey, setBusy, tr],
  );

  const runVideoGeneration = useCallback(
    (sourceNode: CanvasNodeData, confirmed = false, retryNode?: CanvasNodeData) => {
      if (busyNodeIds.includes(sourceNode.id)) return;
      const promptText = (sourceNode.metadata?.composerContent ?? sourceNode.metadata?.prompt ?? retryNode?.metadata?.prompt ?? "").trim();
      const context = buildNodeGenerationContext(sourceNode.id, nodes, connections, promptText);
      if (!context.routeValid) { showToast(tr("canvas.routeInvalidToast"), "error"); return; }
      if (!context.prompt.trim()) { showToast(tr("canvas.enterPromptToast"), "info"); return; }

      const { plugin, facets, fields } = effectiveVideoConfig(sourceNode);
      if (!plugin) { showToast(tr("canvas.noVideoPluginToast"), "error"); return; }

      const validationError = validateVideoSubmission(sourceNode, context.prompt, context.imageCount);
      if (validationError) { showToast(validationError, "error"); return; }
      const mediaSlots = collectVideoMediaSlots(sourceNode, context);
      const charge = describeVideoCharge(plugin, facets, fields);
      if (!charge) { showToast(tr("canvas.noModelForParams"), "error"); return; }

      const submit = () => {
        if (retryNode) {
          retryCooldownRef.current.set(retryNode.id, Date.now());
          void startVideoNodeGeneration(retryNode.id, sourceNode.id, context.prompt, plugin, facets, fields, mediaSlots);
          return;
        }
        pushHistory();
        const resultNode = createVideoNode({ x: sourceNode.position.x + sourceNode.width + 80, y: sourceNode.position.y }, { title: tr("canvas.resultTitle", { title: sourceNode.title }) });
        setNodes((prev) => [...prev, resultNode]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: sourceNode.id, toNodeId: resultNode.id }]);
        void startVideoNodeGeneration(resultNode.id, sourceNode.id, context.prompt, plugin, facets, fields, mediaSlots);
      };

      if (confirmed) { submit(); return; }
      setVideoConfirmation({
        summary: {
          ...charge,
          title: tr(retryNode ? "generationConfirm.retryTitle" : "generationConfirm.videoTitle"),
          count: 1,
          parameters: summarizeSchemaParams(plugin, facets, fields),
          referenceCount: Object.values(mediaSlots).flat().length,
          prompt: context.prompt,
          warning: retryNode ? tr("generationConfirm.retryWarning") : undefined,
        },
        submit,
      });
    },
    [busyNodeIds, collectVideoMediaSlots, connections, createVideoNode, effectiveVideoConfig, nodes, pushHistory, showToast, startVideoNodeGeneration, tr, validateVideoSubmission],
  );

  const applyGeneratedImages = useCallback((nodeId: string, images: CanvasGeneratedImage[], options?: { prompt?: string; sourceNodeId?: string; updateExistingOnly?: boolean }) => {
    const first = images[0];
    if (!first) return;
    const currentNodes = latestNodesRef.current;
    const baseNode = currentNodes.find((item) => item.id === nodeId);
    const taskId = baseNode?.metadata?.generationTaskId;
    // 同步登记本地 objectURL，避免 storageKey 异步解析前闪退成空节点
    const resolvedPairs = images.flatMap((img) => (img.storageKey && img.url ? [[img.storageKey, img.url] as const] : []));
    if (resolvedPairs.length > 0) {
      for (const [key] of resolvedPairs) failedStorageKeysRef.current.delete(key);
      setImageUrls((prev) => {
        const next = { ...prev };
        for (const [key, url] of resolvedPairs) next[key] = url;
        return next;
      });
    }

    const isCacheRecovery = Boolean(
      options?.updateExistingOnly
      || baseNode?.metadata?.resultCacheStatus === "pending"
      || baseNode?.metadata?.resultCacheStatus === "failed",
    );

    if (isCacheRecovery) {
      const sameTaskNodes = taskId
        ? currentNodes.filter((item) => item.type === CanvasNodeType.Image && item.metadata?.generationTaskId === taskId)
        : baseNode
          ? [baseNode]
          : [];
      const updates = new Map<string, CanvasGeneratedImage>();
      const usedTargetIds = new Set<string>();
      for (const img of images) {
        const targetKey = img.sourceUrl ?? img.remoteUrl;
        const matched = targetKey
          ? sameTaskNodes.find((item) => !usedTargetIds.has(item.id) && item.metadata?.resultRemoteUrl === targetKey)
          : undefined;
        if (matched) {
          updates.set(matched.id, img);
          usedTargetIds.add(matched.id);
        }
      }
      if (updates.size === 0 && baseNode) {
        updates.set(baseNode.id, first);
      } else if (baseNode && !updates.has(baseNode.id) && images.length === 1) {
        updates.set(baseNode.id, first);
      }
      if (updates.size === 0) return;
      setNodes((prev) => prev.map((node) => {
        const img = updates.get(node.id);
        if (!img) return node;
        const size = fitNodeSize(img.width, img.height, 360, 360);
        return {
          ...node,
          width: size.width,
          height: size.height,
          metadata: {
            ...node.metadata,
            ...storedToMetadata(img, { prompt: options?.prompt ?? node.metadata?.prompt }),
            errorDetails: undefined,
            generationTaskId: node.metadata?.generationTaskId,
            generationStartedAt: node.metadata?.generationStartedAt,
          },
        };
      }));
      return;
    }

    const firstSize = fitNodeSize(first.width, first.height, 360, 360);
    const upstreamSourceId = options?.sourceNodeId
      || latestConnectionsRef.current.find((conn) => conn.toNodeId === nodeId)?.fromNodeId
      || "";
    const extraNodes: CanvasNodeData[] = [];
    const extraConnections: CanvasConnection[] = [];
    if (images.length > 1 && baseNode) {
      const baseTitle = baseNode.title || "";
      let offsetY = firstSize.height + 48;
      images.slice(1).forEach((img, index) => {
        const layerSize = fitNodeSize(img.width, img.height, 360, 360);
        const layerNode = createImageNode(
          { x: baseNode.position.x, y: baseNode.position.y + offsetY },
          {
            title: tr("canvas.banana3LayerTitle", { title: baseTitle || nodeId, index: index + 2 }),
            width: layerSize.width,
            height: layerSize.height,
            metadata: {
              ...storedToMetadata(img, { prompt: options?.prompt ?? baseNode.metadata?.prompt }),
              generationTaskId: baseNode.metadata?.generationTaskId,
              generationStartedAt: baseNode.metadata?.generationStartedAt,
            },
          },
        );
        offsetY += layerSize.height + 48;
        extraNodes.push(layerNode);
        if (upstreamSourceId) {
          extraConnections.push({ id: nanoid(), fromNodeId: upstreamSourceId, toNodeId: layerNode.id });
        }
      });
    }
    setNodes((prev) => [
      ...prev.map((node) => (node.id === nodeId
        ? {
          ...node,
          width: firstSize.width,
          height: firstSize.height,
          metadata: {
            ...node.metadata,
            ...storedToMetadata(first, { prompt: options?.prompt ?? node.metadata?.prompt }),
            errorDetails: undefined,
            generationTaskId: node.metadata?.generationTaskId,
            generationStartedAt: node.metadata?.generationStartedAt,
          },
        }
        : node)),
      ...extraNodes,
    ]);
    if (extraConnections.length > 0) {
      setConnections((prev) => [...prev, ...extraConnections]);
    }
  }, [createImageNode, tr]);

  // 对单个结果图片节点启动独立生成任务（提交 + 轮询）。
  const startNodeGeneration = useCallback(
    async (nodeId: string, promptText: string, referenceImages: ReferenceImage[], genConfig: CanvasGenerationConfig, sourceNodeId: string) => {
      // 取消该节点之前的任务（如有）
      activeGenerationsRef.current.get(nodeId)?.abort();
      const previousTaskId = latestNodesRef.current.find((node) => node.id === nodeId)?.metadata?.generationTaskId;
      if (previousTaskId) {
        resultCacheRetriesRef.current.get(previousTaskId)?.abort();
        resultCacheRetriesRef.current.delete(previousTaskId);
      }
      const controller = new AbortController();
      activeGenerationsRef.current.set(nodeId, controller);

      // 立即标记节点为提交中状态（同步，确保 UI 即时更新）
      setNodes((prev) => prev.map((node) => (node.id === nodeId ? {
        ...node,
        metadata: {
          ...node.metadata,
          status: "submitting",
          errorDetails: undefined,
          resultCacheStatus: undefined,
          resultRemoteUrl: undefined,
          resultCacheError: undefined,
          generationTaskId: undefined,
          generationStartedAt: Date.now(),
        },
      } : node)));
      setBusy(sourceNodeId, true);

      try {
        const taskId = await submitNodeGeneration({ prompt: promptText, referenceImages, config: genConfig });
        if (controller.signal.aborted) return;
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, generationTaskId: taskId, status: "queued" } } : node)));

        const images = await pollNodeTask(taskId, (taskStatus) => {
          if (controller.signal.aborted) return;
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: taskStatus } } : node)));
        }, controller.signal);

        if (controller.signal.aborted) return;
        if (images.length > 0) {
          applyGeneratedImages(nodeId, images, { prompt: promptText, sourceNodeId });
        } else {
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "error", errorDetails: tr("canvas.emptyResultError") } } : node)));
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof CanvasApiKeyMissingError) {
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "idle", generationTaskId: undefined, generationStartedAt: undefined } } : node)));
          onRequireApiKey();
        } else {
          const message = error instanceof Error ? error.message : tr("canvas.genFailed");
          setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: "error", errorDetails: message } } : node)));
        }
      } finally {
        if (activeGenerationsRef.current.get(nodeId) === controller) {
          activeGenerationsRef.current.delete(nodeId);
        }
        // 检查该编排节点是否还有其他活跃子任务（读取 latestConnectionsRef 避免闭包过期）
        const siblingTargetIds = new Set(
          sourceNodeId
            ? latestConnectionsRef.current.filter((conn) => conn.fromNodeId === sourceNodeId).map((conn) => conn.toNodeId)
            : [],
        );
        let hasActive = false;
        for (const key of activeGenerationsRef.current.keys()) {
          if (key === nodeId) continue;
          if (sourceNodeId ? siblingTargetIds.has(key) : latestNodesRef.current.some((item) => item.id === key && item.metadata?.generationStartedAt)) {
            hasActive = true;
            break;
          }
        }
        if (!hasActive) setBusy(sourceNodeId, false);
      }
    },
    [applyGeneratedImages, onRequireApiKey, setBusy, tr],
  );

  const runGeneration = useCallback(
    async (sourceNode: CanvasNodeData, confirmedVideo = false) => {
      // 视频模式分流：走独立的素材上传 + 插件任务链路
      const mode = sourceNode.metadata?.generationMode ?? "image";
      if (mode === "video") {
        runVideoGeneration(sourceNode, confirmedVideo);
        return;
      }
      const promptText = (sourceNode.metadata?.composerContent ?? sourceNode.metadata?.prompt ?? "").trim();
      const genConfig: CanvasGenerationConfig = sourceNode.metadata?.genConfig ?? defaultConfig;
      const locked = Boolean(sourceNode.metadata?.lockResultNodes);
      const count = genConfig.count;
      const context = buildNodeGenerationContext(sourceNode.id, nodes, connections, promptText);
      if (!context.routeValid) { showToast(tr("canvas.routeInvalidToast"), "error"); return; }
      const model = normalizeModel(genConfig.model);
      const outputFormat = supportsNativeSvgOutput(model) && genConfig.gptImageOutputFormat === "svg" ? "svg" : "png";
      const banana3Supported = supportsBanana3Features(model);
      const isUpscale = banana3Supported && outputFormat !== "svg" && normalizeBanana3Feature(genConfig.banana3Feature) === "upscale";
      if (outputFormat === "svg" && !banana3Supported && context.imageCount > 0) {
        showToast(tr("canvas.svgI2iBlockedToast"), "error");
        return;
      }
      if (isUpscale) {
        if (context.imageCount === 0) { showToast(tr("canvas.banana3UpscaleNeedRef"), "info"); return; }
      } else if (!context.prompt.trim()) {
        showToast(tr("canvas.enterPromptToast"), "info");
        return;
      }
      const maxReferenceImages = typeof MODEL_IMAGE_LIMITS[model]?.max === "number" ? MODEL_IMAGE_LIMITS[model].max : 1;

      if (maxReferenceImages <= 0 && context.imageCount > 0) {
        showToast(tr("canvas.modelNoReferenceImages"), "error");
        return;
      }
      if (context.imageCount > maxReferenceImages) {
        showToast(tr("canvas.refTooManyModel"), "error");
        return;
      }

      pushHistory();

      // 确定目标结果节点（并补齐不足的节点）
      let targetIds: string[] = [];
      const newConnections: CanvasConnection[] = [];

      if (locked) {
        // 锁定模式：复用已连接的下游图片节点，不足则新建补齐
        const existingTargets = connections
          .filter((c) => c.fromNodeId === sourceNode.id)
          .map((c) => nodes.find((n) => n.id === c.toNodeId))
          .filter((n): n is CanvasNodeData => Boolean(n && n.type === CanvasNodeType.Image));
        targetIds = existingTargets.map((n) => n.id);

        if (targetIds.length < count) {
          const needed = count - targetIds.length;
          for (let i = 0; i < needed; i++) {
            const resultIndex = targetIds.length + 1;
            const node = createImageNode(
              { x: sourceNode.position.x + sourceNode.width + 80 + (resultIndex - 1) * 400, y: sourceNode.position.y + sourceNode.height + 60 },
              { title: tr("canvas.resultTitleIndex", { title: sourceNode.title, index: resultIndex }) },
            );
            targetIds.push(node.id);
            newConnections.push({ id: nanoid(), fromNodeId: sourceNode.id, toNodeId: node.id });
            setNodes((prev) => [...prev, node]);
          }
        } else if (targetIds.length > count) {
          // 多余的锁定节点不参与本轮生成（保持原状态）
          targetIds = targetIds.slice(0, count);
        }
      } else {
        // 非锁定模式：新建 count 个结果节点
        for (let i = 0; i < count; i++) {
          const node = createImageNode(
            { x: sourceNode.position.x + sourceNode.width + 80 + i * 400, y: sourceNode.position.y },
            { title: tr("canvas.resultTitleIndex", { title: sourceNode.title, index: i + 1 }) },
          );
          targetIds.push(node.id);
          newConnections.push({ id: nanoid(), fromNodeId: sourceNode.id, toNodeId: node.id });
          setNodes((prev) => [...prev, node]);
        }
      }

      if (newConnections.length) {
        setConnections((prev) => [...prev, ...newConnections]);
      }

      const hydrated = await hydrateNodeGenerationContext(context);

      // 逐节点独立并发提交
      for (const nodeId of targetIds) {
        void startNodeGeneration(nodeId, hydrated.prompt || promptText, hydrated.referenceImages, genConfig, sourceNode.id);
      }
    },
    [connections, createImageNode, defaultConfig, nodes, pushHistory, runVideoGeneration, startNodeGeneration, showToast, tr],
  );

  // 单节点重试（带冷却）
  const RETRY_COOLDOWN_MS = 3000;
  const handleNodeRetry = useCallback(
    (node: CanvasNodeData) => {
      const now = Date.now();
      const lastRetry = retryCooldownRef.current.get(node.id) ?? 0;
      if (now - lastRetry < RETRY_COOLDOWN_MS) return;

      // 找到连接的编排节点，取其 prompt 和 config
      const configConnection = connections.find((c) => c.toNodeId === node.id);
      const sourceNode = configConnection ? nodes.find((n) => n.id === configConnection.fromNodeId) : undefined;
      const promptText = sourceNode?.metadata?.composerContent ?? sourceNode?.metadata?.prompt ?? node.metadata?.prompt ?? "";

      // 视频节点：按当前可得素材重试（内存音视频素材刷新即丢；素材不合法时校验会 toast 拦截）
      if (node.type === CanvasNodeType.Video) {
        if (!sourceNode) { showToast(tr("canvas.cannotGetConfig"), "info"); return; }
        runVideoGeneration(sourceNode, false, node);
        return;
      }

      retryCooldownRef.current.set(node.id, now);
      const genConfig = sourceNode?.metadata?.genConfig ?? defaultConfig;

      void (async () => {
        const context = sourceNode
          ? buildNodeGenerationContext(sourceNode.id, nodes, connections, promptText)
          : { prompt: promptText, referenceImages: [], textCount: 0, imageCount: 0, routeValid: true };
        if (!context.routeValid) { showToast(tr("canvas.routeInvalidToast"), "error"); return; }
        const retryModel = normalizeModel(genConfig.model);
        const retryOutputFormat = supportsNativeSvgOutput(retryModel) && genConfig.gptImageOutputFormat === "svg" ? "svg" : "png";
        const retryBanana3Supported = supportsBanana3Features(retryModel);
        const retryUpscale = retryBanana3Supported && retryOutputFormat !== "svg" && normalizeBanana3Feature(genConfig.banana3Feature) === "upscale";
        if (retryOutputFormat === "svg" && !retryBanana3Supported && context.imageCount > 0) {
          showToast(tr("canvas.svgI2iBlockedToast"), "error");
          return;
        }
        if (retryUpscale) {
          if (context.imageCount === 0) { showToast(tr("canvas.banana3UpscaleNeedRef"), "info"); return; }
        } else if (!context.prompt.trim()) {
          showToast(tr("canvas.cannotGetPrompt"), "info");
          return;
        }
        const hydrated = await hydrateNodeGenerationContext(context);
        void startNodeGeneration(node.id, hydrated.prompt || promptText, hydrated.referenceImages, genConfig, sourceNode?.id ?? "");
      })();
    },
    [connections, defaultConfig, nodes, runVideoGeneration, showToast, startNodeGeneration, tr],
  );

  const handleRefreshProgress = useCallback(
    async (node: CanvasNodeData) => {
      const taskId = node.metadata?.generationTaskId;
      if (!taskId) {
        showToast(tr("canvas.noTaskToCheck"), "info");
        return;
      }
      try {
        // 视频节点：查询插件任务链路
        if (node.type === CanvasNodeType.Video) {
          const result = await checkExistingVideoTask(taskId);
          if (result.status === "completed" && result.result) {
            const video = result.result;
            activeGenerationsRef.current.get(node.id)?.abort();
            activeGenerationsRef.current.delete(node.id);
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "success", videoUrl: video.videoUrl, videoPosterUrl: video.posterUrl, videoDurationSec: video.durationSec, videoProgress: undefined, videoUpstreamStatus: undefined } }));
            showToast(tr("canvas.fetchedResultToast"), "success");
            return;
          }
          if (result.status === "failed" || result.status === "expired") {
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error || tr("canvas.genFailed") } }));
            showToast(tr("canvas.taskFailedToast"), "error");
            return;
          }
          patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: result.status === "queued" ? "queued" : "processing", videoProgress: result.progress, videoUpstreamStatus: result.upstreamStatus } }));
          showToast(tr("canvas.fetchedProgressToast"), "info");
          return;
        }

        const isPendingRetry = node.metadata?.resultCacheStatus === "pending" || node.metadata?.resultCacheStatus === "failed";
        const result = await checkExistingTask(taskId, 3, {
          onStatus: isPendingRetry ? undefined : (taskStatus) => {
            if (!mountedRef.current) return;
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: taskStatus } }));
          },
        });
        if (!mountedRef.current) return;
        if (result.status === "completed") {
          activeGenerationsRef.current.get(node.id)?.abort();
          activeGenerationsRef.current.delete(node.id);
          if (result.images?.length) {
            const allCached = result.images.every((item) => item.cacheStatus === "cached");
            if (allCached) {
              resultCacheRetriesRef.current.get(taskId)?.abort();
              resultCacheRetriesRef.current.delete(taskId);
            }
            applyGeneratedImages(node.id, result.images, { updateExistingOnly: isPendingRetry });
            showToast(allCached ? tr("canvas.fetchedResultToast") : tr("canvas.origUnavailableRetrying"), allCached ? "success" : "info");
            return;
          }
          patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error || tr("canvas.emptyResultError") } }));
          showToast(result.error || tr("canvas.emptyResultError"), "error");
          return;
        }
        if (result.status === "failed" || result.status === "expired") {
          activeGenerationsRef.current.get(node.id)?.abort();
          activeGenerationsRef.current.delete(node.id);
          resultCacheRetriesRef.current.get(taskId)?.abort();
          resultCacheRetriesRef.current.delete(taskId);
          if (isPendingRetry) {
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, resultCacheStatus: "failed", resultCacheError: result.error || tr("canvas.origUnavailableError") } }));
          } else {
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error || tr("canvas.genFailed") } }));
          }
          showToast(result.error || tr("canvas.taskFailedToast"), "error");
          return;
        }
        const nextStatus = result.status;
        patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: nextStatus } }));
        showToast(tr("canvas.fetchedProgressToast"), "info");
      } catch {
        showToast(tr("canvas.fetchProgressFailedToast"), "error");
      }
    },
    [applyGeneratedImages, patchNode, showToast, tr],
  );

  // 已完成任务的图片缓存失败时，在后台按 taskId 去重并按递增间隔继续取回；刷新页面后 pending 节点也会进入这里。
  const pendingCacheTasksKey = useMemo(() => {
    const taskLeadIds = new Map<string, string>();
    for (const node of nodes) {
      if (node.type !== CanvasNodeType.Image) continue;
      const taskId = node.metadata?.generationTaskId;
      const cacheStatus = node.metadata?.resultCacheStatus;
      if (taskId && (cacheStatus === "pending" || cacheStatus === "failed") && !taskLeadIds.has(taskId)) {
        taskLeadIds.set(taskId, node.id);
      }
    }
    return Array.from(taskLeadIds, ([taskId, nodeId]) => `${taskId}:${nodeId}`).join("|");
  }, [nodes]);

  useEffect(() => {
    const activeTasks = new Map<string, string>();
    if (pendingCacheTasksKey) {
      for (const entry of pendingCacheTasksKey.split("|")) {
        const sep = entry.indexOf(":");
        if (sep > 0) activeTasks.set(entry.slice(0, sep), entry.slice(sep + 1));
      }
    }

    for (const [taskId, controller] of resultCacheRetriesRef.current) {
      if (!activeTasks.has(taskId)) {
        controller.abort();
        resultCacheRetriesRef.current.delete(taskId);
      }
    }

    for (const [taskId, leadNodeId] of activeTasks) {
      if (resultCacheRetriesRef.current.has(taskId)) continue;
      if (activeGenerationsRef.current.has(leadNodeId)) continue;
      const controller = new AbortController();
      resultCacheRetriesRef.current.set(taskId, controller);

      void (async () => {
        try {
          for (const retryDelay of RESULT_CACHE_RETRY_DELAYS) {
            await waitForResultCacheRetry(retryDelay, controller.signal);
            const result = await checkExistingTask(taskId, 1, { signal: controller.signal });
            if (controller.signal.aborted) return;
            if (result.status === "completed" && result.images?.length) {
              applyGeneratedImages(leadNodeId, result.images, { updateExistingOnly: true });
              if (result.images.every((item) => item.cacheStatus === "cached")) return;
              continue;
            }
            if (result.status === "failed" || result.status === "expired") {
              setNodes((prev) => prev.map((current) => (
                current.type === CanvasNodeType.Image
                && current.metadata?.generationTaskId === taskId
                && (current.metadata?.resultCacheStatus === "pending" || current.metadata?.resultCacheStatus === "failed")
                  ? { ...current, metadata: { ...current.metadata, resultCacheStatus: "failed", resultCacheError: result.error || t("canvas.origUnavailableError") } }
                  : current
              )));
              return;
            }
          }
          setNodes((prev) => prev.map((current) => (
            current.type === CanvasNodeType.Image
            && current.metadata?.generationTaskId === taskId
            && current.metadata?.resultCacheStatus === "pending"
              ? { ...current, metadata: { ...current.metadata, resultCacheStatus: "failed", resultCacheError: current.metadata?.resultCacheError || t("canvas.autoFetchFailed") } }
              : current
          )));
        } catch (error) {
          if (controller.signal.aborted) return;
          setNodes((prev) => prev.map((current) => (
            current.type === CanvasNodeType.Image
            && current.metadata?.generationTaskId === taskId
            && current.metadata?.resultCacheStatus === "pending"
              ? { ...current, metadata: { ...current.metadata, resultCacheStatus: "failed", resultCacheError: error instanceof Error ? error.message : t("canvas.autoFetchFailed") } }
              : current
          )));
        } finally {
          if (resultCacheRetriesRef.current.get(taskId) === controller) {
            resultCacheRetriesRef.current.delete(taskId);
          }
        }
      })();
    }
  }, [applyGeneratedImages, pendingCacheTasksKey]);

  useEffect(() => {
    const activeGenerations = activeGenerationsRef.current;
    const resultCacheRetries = resultCacheRetriesRef.current;
    return () => {
      for (const controller of activeGenerations.values()) controller.abort();
      activeGenerations.clear();
      for (const controller of resultCacheRetries.values()) controller.abort();
      resultCacheRetries.clear();
    };
  }, []);

  // 刷新页面后恢复进行中 / 取回中的生成任务（含兼容旧版遗留的 "排队中" 与无图 "completed" 脏状态）
  useEffect(() => {
    // 视频节点卡在上传阶段（无 taskId）：素材 File 只在内存里，刷新后已丢，只能置错让用户重新提交
    for (const node of nodes) {
      if (node.type === CanvasNodeType.Video && node.metadata?.status === "uploading") {
        patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: t("canvas.uploadInterruptedReload") } }));
      }
    }

    const activeNodes = nodes.filter((node) => {
      const s = node.metadata?.status as string | undefined;
      if (!node.metadata?.generationTaskId) return false;
      if (s === "submitting" || s === "queued" || s === "排队中" || s === "processing" || s === "retrieving") return true;
      if (node.type === CanvasNodeType.Image && s === "completed" && !hasValidLocalImage(node)) return true;
      return false;
    });
    if (!activeNodes.length) return;

    for (const node of activeNodes) {
      if (activeGenerationsRef.current.has(node.id)) continue;
      const taskId = node.metadata!.generationTaskId!;
      const controller = new AbortController();
      activeGenerationsRef.current.set(node.id, controller);

      // 视频节点：查插件任务状态，终态直接写入结果，进行中则接续轮询
      if (node.type === CanvasNodeType.Video) {
        void (async () => {
          try {
            const result = await checkExistingVideoTask(taskId);
            if (controller.signal.aborted) return;

            if (result.status === "completed" && result.result) {
              const video = result.result;
              patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "success", videoUrl: video.videoUrl, videoPosterUrl: video.posterUrl, videoDurationSec: video.durationSec, videoProgress: undefined, videoUpstreamStatus: undefined } }));
              return;
            }
            if (result.status === "failed" || result.status === "expired") {
              patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error || t("canvas.genFailed") } }));
              return;
            }

            // 仍在进行中 → 置当前状态后继续轮询
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: result.status === "queued" ? "queued" : "processing", videoProgress: result.progress, videoUpstreamStatus: result.upstreamStatus } }));
            const finalResult = await pollCanvasVideoTask(taskId, (progress) => {
              if (controller.signal.aborted) return;
              patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: progress.status === "queued" ? "queued" : "processing", videoProgress: progress.progress, videoUpstreamStatus: progress.upstreamStatus } }));
            }, controller.signal);

            if (controller.signal.aborted) return;
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "success", videoUrl: finalResult.videoUrl, videoPosterUrl: finalResult.posterUrl, videoDurationSec: finalResult.durationSec, videoProgress: undefined, videoUpstreamStatus: undefined } }));
          } catch {
            if (controller.signal.aborted) return;
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: t("canvas.recoverStateFailed") } }));
          } finally {
            if (activeGenerationsRef.current.get(node.id) === controller) {
              activeGenerationsRef.current.delete(node.id);
            }
          }
        })();
        continue;
      }

      void (async () => {
        try {
          // 先检查当前状态
          const result = await checkExistingTask(taskId, 3, {
            signal: controller.signal,
            onStatus: (taskStatus) => {
              if (controller.signal.aborted) return;
              patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: taskStatus } }));
            },
          });
          if (controller.signal.aborted) return;

          if (result.status === "completed") {
            if (result.images?.length) {
              applyGeneratedImages(node.id, result.images);
              return;
            }
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error || t("canvas.emptyResultError") } }));
            return;
          }
          if (result.status === "failed" || result.status === "expired") {
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: result.error } }));
            return;
          }

          // 仍在进行中 → 继续轮询
          const nextStatus = result.status;
          patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: nextStatus } }));
          const images = await pollNodeTask(taskId, (taskStatus) => {
            if (controller.signal.aborted) return;
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: taskStatus } }));
          }, controller.signal);

          if (controller.signal.aborted) return;
          if (images.length > 0) {
            applyGeneratedImages(node.id, images);
          } else {
            patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: t("canvas.emptyResultError") } }));
          }
        } catch {
          if (controller.signal.aborted) return;
          patchNode(node.id, (n) => ({ ...n, metadata: { ...n.metadata, status: "error", errorDetails: t("canvas.recoverStateFailed") } }));
        } finally {
          if (activeGenerationsRef.current.get(node.id) === controller) {
            activeGenerationsRef.current.delete(node.id);
          }
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // 仅在挂载时运行一次

  // ---- node ops (dialogs) ----
  const openDialog = useCallback(
    (type: NonNullable<DialogState>["type"], node: CanvasNodeData) => {
      const source = nodeImageUrl(node);
      if (!source) return;
      setDialog({ type, nodeId: node.id, source });
    },
    [nodeImageUrl],
  );

  const applyOpResult = useCallback(
    async (nodeId: string, dataUrl: string) => {
      const stored = await uploadImage(dataUrl);
      fillNodeWithStored(nodeId, stored);
    },
    [fillNodeWithStored],
  );

  const applySplitResult = useCallback(
    async (sourceNode: CanvasNodeData, pieces: { row: number; column: number; dataUrl: string }[]) => {
      pushHistory();
      const created: CanvasNodeData[] = [];
      for (const piece of pieces) {
        const stored = await uploadImage(piece.dataUrl);
        const size = fitNodeSize(stored.width, stored.height, 220, 220);
        created.push(createImageNode({ x: sourceNode.position.x + sourceNode.width + 60 + piece.column * (size.width + 16), y: sourceNode.position.y + piece.row * (size.height + 16) }, { metadata: storedToMetadata(stored), width: size.width, height: size.height }));
      }
      setNodes((prev) => [...prev, ...created]);
    },
    [createImageNode, pushHistory],
  );

  // ---- pointer interactions (drag / connect / selection / resize) ----
  const handleNodePointerDown = useCallback(
    (event: React.PointerEvent, nodeId: string) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      setSelectedConnectionId(null);
      setContextMenu(null); // 点击节点时关闭右键菜单

      // 点击节点时自动置顶（Fix 2: z-index stacking）
      topZIndexRef.current += 1;
      setNodeZIndexMap((prev) => ({ ...prev, [nodeId]: topZIndexRef.current }));

      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
      let nextSelection = selectedIds;
      if (additive) {
        nextSelection = selectedIds.includes(nodeId) ? selectedIds.filter((id) => id !== nodeId) : [...selectedIds, nodeId];
      } else if (!selectedIds.includes(nodeId)) {
        nextSelection = [nodeId];
      }
      setSelectedIds(nextSelection);

      // 点击交互元素（按钮 / 输入框 / 可编辑区 / 标记 data-no-drag 的区域）时只选中、不启动拖拽；
      // 其余区域（节点空白、面板留白、标题栏、图片）均可拖动整块节点。
      const target = event.target as HTMLElement | null;
      const isInteractive =
        Boolean(target?.isContentEditable) ||
        Boolean(target?.closest('button, a, input, textarea, select, [role="slider"], [role="textbox"], [data-no-drag]'));
      if (isInteractive) return;

      beginGesture();
      const origin = new Map<string, Position>();
      for (const id of nextSelection.length ? nextSelection : [nodeId]) {
        const target = nodes.find((item) => item.id === id);
        if (target) origin.set(id, { ...target.position });
      }
      interaction.current = { kind: "drag", startX: event.clientX, startY: event.clientY, origin };
    },
    [beginGesture, nodes, selectedIds],
  );

  const handleConnectStart = useCallback(
    (event: React.PointerEvent, nodeId: string, handleType: "source" | "target") => {
      event.stopPropagation();
      interaction.current = { kind: "connect", handle: { nodeId, handleType } };
      setConnecting({ handle: { nodeId, handleType }, mouseWorld: worldFromClient(event.clientX, event.clientY) });
    },
    [worldFromClient],
  );

  const handleResizeStart = useCallback(
    (event: React.PointerEvent, nodeId: string, corner: ResizeCorner) => {
      const node = nodes.find((item) => item.id === nodeId);
      if (!node) return;
      beginGesture();
      interaction.current = { kind: "resize", nodeId, corner, startX: event.clientX, startY: event.clientY, width: node.width, height: node.height, pos: { ...node.position } };
    },
    [beginGesture, nodes],
  );

  const handleCanvasSelectionStart = useCallback(
    (event: React.PointerEvent) => {
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      const world = worldFromClient(event.clientX, event.clientY);
      interaction.current = { kind: "selection", additive, initial: additive ? selectedIds : [] };
      setSelectionBox({ startWorldX: world.x, startWorldY: world.y, currentWorldX: world.x, currentWorldY: world.y, additive, initialSelectedNodeIds: additive ? selectedIds : [] });
    },
    [selectedIds, worldFromClient],
  );

  useEffect(() => {
    const handleMove = (event: PointerEvent) => {
      const current = interaction.current;
      if (!current) return;
      if (current.kind === "drag") {
        const dx = (event.clientX - current.startX) / viewport.k;
        const dy = (event.clientY - current.startY) / viewport.k;
        setNodes((prev) => prev.map((node) => (current.origin.has(node.id) ? { ...node, position: { x: current.origin.get(node.id)!.x + dx, y: current.origin.get(node.id)!.y + dy } } : node)));
      } else if (current.kind === "connect") {
        const world = worldFromClient(event.clientX, event.clientY);
        const overEl = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-node-id]") as HTMLElement | null;
        const targetId = overEl?.getAttribute("data-node-id") || undefined;
        setConnecting({ handle: current.handle, mouseWorld: world, targetId: targetId && targetId !== current.handle.nodeId ? targetId : undefined });
      } else if (current.kind === "selection") {
        const world = worldFromClient(event.clientX, event.clientY);
        setSelectionBox((prev) => (prev ? { ...prev, currentWorldX: world.x, currentWorldY: world.y } : prev));
      } else if (current.kind === "resize") {
        const dx = (event.clientX - current.startX) / viewport.k;
        const dy = (event.clientY - current.startY) / viewport.k;
        const minSize = 80;
        let width = current.width;
        let height = current.height;
        const position = { ...current.pos };
        if (current.corner.includes("right")) width = Math.max(minSize, current.width + dx);
        if (current.corner.includes("left")) {
          width = Math.max(minSize, current.width - dx);
          position.x = current.pos.x + (current.width - width);
        }
        if (current.corner.includes("bottom")) height = Math.max(minSize, current.height + dy);
        if (current.corner.includes("top")) {
          height = Math.max(minSize, current.height - dy);
          position.y = current.pos.y + (current.height - height);
        }
        setNodes((prev) => prev.map((node) => (node.id === current.nodeId ? { ...node, width, height, position } : node)));
      }
    };

    const handleUp = (event: PointerEvent) => {
      const current = interaction.current;
      if (current?.kind === "connect") {
        setConnecting((conn) => {
          if (conn?.targetId) {
            const from = current.handle.handleType === "source" ? current.handle.nodeId : conn.targetId;
            const to = current.handle.handleType === "source" ? conn.targetId : current.handle.nodeId;
            if (from !== to && !connections.some((item) => item.fromNodeId === from && item.toNodeId === to)) {
              pushHistory();
              setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: from, toNodeId: to }]);
            }
          } else {
            // 拖到空白处松开 → 弹出连线创建菜单
            setContextMenu({
              type: "connection-create",
              x: event.clientX,
              y: event.clientY,
              position: worldFromClient(event.clientX, event.clientY),
              sourceNodeId: current.handle.nodeId,
              handleType: current.handle.handleType,
            });
          }
          return null;
        });
      } else if (current?.kind === "selection") {
        setSelectionBox((box) => {
          if (box) {
            const minX = Math.min(box.startWorldX, box.currentWorldX);
            const maxX = Math.max(box.startWorldX, box.currentWorldX);
            const minY = Math.min(box.startWorldY, box.currentWorldY);
            const maxY = Math.max(box.startWorldY, box.currentWorldY);
            const inside = nodes.filter((node) => node.position.x + node.width >= minX && node.position.x <= maxX && node.position.y + node.height >= minY && node.position.y <= maxY).map((node) => node.id);
            setSelectedConnectionId(null);
            if (box.additive) {
              const next = new Set(box.initialSelectedNodeIds);
              inside.forEach((id) => next.has(id) ? next.delete(id) : next.add(id));
              setSelectedIds([...next]);
            } else {
              setSelectedIds(inside);
            }
          }
          return null;
        });
      }
      interaction.current = null;
      gestureActive.current = false;
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [connections, nodes, pushHistory, viewport.k, worldFromClient]);

  // ---- keyboard ----
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-canvas-agent]")) return;
      const editing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (editing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setNodeSearchOpen(true);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c") {
        const selectedSet = new Set(selectedIds);
        clipboard.current = {
          nodes: nodes.filter((node) => selectedSet.has(node.id)).map((node) => ({ ...node, metadata: { ...node.metadata } })),
          connections: connections.filter((connection) => selectedSet.has(connection.fromNodeId) && selectedSet.has(connection.toNodeId)).map((connection) => ({ ...connection })),
        };
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") {
        if (!clipboard.current.nodes.length) return;
        event.preventDefault();
        pushHistory();
        const duplicated = duplicateCanvasSelection(clipboard.current.nodes, clipboard.current.connections, clipboard.current.nodes.map((node) => node.id), nanoid, 40);
        setNodes((prev) => [...prev, ...duplicated.nodes]);
        setConnections((prev) => [...prev, ...duplicated.connections]);
        setSelectedConnectionId(null);
        setSelectedIds(duplicated.nodes.map((node) => node.id));
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedConnectionId) {
          event.preventDefault();
          deleteConnection(selectedConnectionId);
        } else if (selectedIds.length) {
          event.preventDefault();
          deleteNodes(selectedIds);
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [connections, deleteConnection, deleteNodes, nodes, pushHistory, redo, selectedConnectionId, selectedIds, undo]);

  // ---- 粘贴图片/文本：选中单个同类节点则填充，否则在视口中心新建 ----
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("[data-canvas-agent]") || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      let imageFile: File | null = null;
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item.kind === "file" && item.type.startsWith("image/")) {
          imageFile = item.getAsFile();
          break;
        }
      }
      if (!imageFile) return;
      event.preventDefault();
      const file = imageFile;
      const selectedImageNodes = nodes.filter((node) => node.type === CanvasNodeType.Image && selectedIds.includes(node.id));
      void (async () => {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const stored = await uploadImage(dataUrl);
          if (selectedImageNodes.length === 1) {
            fillNodeWithConfirm(selectedImageNodes[0].id, stored);
            return;
          }
          pushHistory();
          const size = fitNodeSize(stored.width, stored.height, 320, 320);
          const node = createImageNode(viewportCenterWorld(), { metadata: storedToMetadata(stored), width: size.width, height: size.height });
          setNodes((prev) => [...prev, node]);
          setSelectedConnectionId(null);
          setSelectedIds([node.id]);
        } catch {
          showToast(tr("canvas.pasteImageFailed"), "error");
        }
      })();
      return;
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [createImageNode, fillNodeWithConfirm, nodes, pushHistory, selectedIds, showToast, tr, viewportCenterWorld]);

  useEffect(() => {
    const handlePasteText = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("[data-canvas-agent]") || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const items = event.clipboardData?.items;
      if (items) {
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index];
          if (item.kind === "file" && item.type.startsWith("image/")) return;
        }
      }
      const text = event.clipboardData?.getData("text/plain").trim();
      if (!text) return;
      event.preventDefault();
      const selectedTextNodes = nodes.filter((node) => node.type === CanvasNodeType.Text && selectedIds.includes(node.id));
      if (selectedTextNodes.length === 1) {
        fillTextNodeWithConfirm(selectedTextNodes[0].id, text);
        return;
      }
      pushHistory();
      const node = createTextNode(viewportCenterWorld(), text);
      setNodes((prev) => [...prev, node]);
      setSelectedConnectionId(null);
      setSelectedIds([node.id]);
    };
    window.addEventListener("paste", handlePasteText);
    return () => window.removeEventListener("paste", handlePasteText);
  }, [createTextNode, fillTextNodeWithConfirm, nodes, pushHistory, selectedIds, viewportCenterWorld]);

  const relatedIds = useMemo(() => {
    const set = new Set<string>();
    for (const connection of connections) {
      if (selectedIds.includes(connection.fromNodeId)) set.add(connection.toNodeId);
      if (selectedIds.includes(connection.toNodeId)) set.add(connection.fromNodeId);
    }
    return set;
  }, [connections, selectedIds]);

  const activePromptRoute = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    const selectedNode = nodes.find((node) => node.id === selectedIds[0]);
    if (selectedNode?.type !== CanvasNodeType.Config) return null;
    const routes = enumeratePromptRoutes(selectedNode.id, nodes, connections).routes;
    return findSelectedPromptRoute(selectedNode.metadata?.promptRouteSelection, routes);
  }, [connections, nodes, selectedIds]);
  const activeRouteNodeIds = useMemo(() => new Set(activePromptRoute?.nodeIds ?? []), [activePromptRoute]);
  const activeRouteConnectionIds = useMemo(() => new Set(activePromptRoute?.connectionIds ?? []), [activePromptRoute]);

  const nodeById = useCallback((id: string) => nodes.find((node) => node.id === id), [nodes]);
  const contextNode = contextMenu?.type === "node" ? nodeById(contextMenu.nodeId) : undefined;

  const focusNode = useCallback((node: CanvasNodeData) => {
    const scale = Math.min(Math.max(viewport.k, 0.5), 1.25);
    setViewport({
      x: viewportSize.width / 2 - (node.position.x + node.width / 2) * scale,
      y: viewportSize.height / 2 - (node.position.y + node.height / 2) * scale,
      k: scale,
    });
    setSelectedConnectionId(null);
    setSelectedIds([node.id]);
  }, [viewport.k, viewportSize.height, viewportSize.width]);

  const handleTextChange = useCallback(
    (nodeId: string, content: string) => {
      recordContinuousHistory(`text:${nodeId}`);
      patchNode(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, content } }));
    },
    [patchNode, recordContinuousHistory],
  );

  const runSelectedGenerations = useCallback(() => {
    if (!batchGenerationOpen) return;
    const validNodes = batchPreviewItems.filter((item) => item.valid).map((item) => item.node);
    setBatchGenerationOpen(false);
    validNodes.forEach((node) => void runGeneration(node, true));
  }, [batchGenerationOpen, batchPreviewItems, runGeneration]);

  const handleConfigChange = useCallback(
    (nodeId: string, patch: Partial<CanvasGenerationConfig>) => {
      recordContinuousHistory(`config:${nodeId}`);
      patchNode(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, genConfig: { ...(node.metadata?.genConfig ?? defaultConfig), ...patch } } }));
      setStoreConfig(patch);
    },
    [defaultConfig, patchNode, recordContinuousHistory, setStoreConfig],
  );

  const handleArrange = useCallback((mode: CanvasArrangeMode | "graph") => {
    const targetIds = mode === "graph"
      ? selectedIds.length > 1
        ? selectedIds
        : selectedIds.length === 1
          ? connectedNodeIds(selectedIds[0], connections)
          : nodes.map((node) => node.id)
      : selectedIds;
    if (targetIds.length < 2) {
      showToast(tr("canvas.arrangeNeedTwo"), "info");
      return;
    }
    pushHistory();
    setNodes((current) => mode === "graph"
      ? layoutCanvasGraph(current, connections, targetIds)
      : arrangeCanvasNodes(current, targetIds, mode));
  }, [connections, nodes, pushHistory, selectedIds, showToast, tr]);

  // ---- AI 文本生成对话框逻辑 ----
  const handleAiTextOpen = useCallback((nodeId: string) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node || node.type !== CanvasNodeType.Text) return;

    setAiTextTargetNodeId(nodeId);
    setAiTextOriginal(node.metadata?.content || "");
    setAiTextGenerated("");
    setAiTextGenerating(false);
    setAiTextError(null);
    setAiTextDialogOpen(true);
  }, [nodes]);

  const handleAiTextPromptSubmit = useCallback(async (prompt: string) => {
    const nodeId = aiTextTargetNodeId;
    if (!nodeId) return;

    let textModel;
    try {
      textModel = requireDefaultConfiguredTextModel("agent");
    } catch {
      onRequireApiKey();
      return;
    }

    setAiTextGenerating(true);
    setAiTextGenerated("");
    setAiTextError(null);

    const controller = new AbortController();

    try {
      const systemPrompt = buildAiTextSystemPrompt(aiTextOriginal, locale);
      const body = buildSimpleProxyTextRequestBody(
        textModel.protocol,
        textModel.modelId,
        [{ type: "text", text: tr("canvas.userInputLabel", { prompt }) }],
        { stream: true, systemInstruction: systemPrompt, reasoningEffort: "low" }
      );

      const response = await fetch("/api/nova/proxy/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          protocol: textModel.protocol,
          baseUrl: textModel.baseUrl,
          apiKey: textModel.apiKey,
          model: textModel.modelId,
          stream: true,
          requestBody: body,
        }),
        signal: controller.signal,
      });

      if (!response.ok) throw new Error(tr("canvas.genHttpFailed", { status: response.status }));
      if (!response.body) throw new Error(tr("canvas.noReadableStream"));

      let accumulated = "";

      await readSseStream(response.body, controller.signal, (event) => {
        if (!event.data || event.data === "[DONE]") return;
        let payload: Record<string, unknown>;
        try { payload = JSON.parse(event.data); } catch { return; }
        accumulated = handleSimpleTextStreamEvent(
          textModel.protocol,
          payload,
          event.event || "",
          accumulated,
          (delta) => setAiTextGenerated((prev) => prev + delta),
          () => undefined
        );
      });

      if (controller.signal.aborted) return;

      setAiTextGenerated(accumulated);
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof Error ? err.message : tr("canvas.aiGenFailed");
      setAiTextError(message);
    } finally {
      setAiTextGenerating(false);
    }
  }, [aiTextTargetNodeId, aiTextOriginal, locale, onRequireApiKey, tr]);

  const handleAiTextAccept = useCallback(() => {
    const nodeId = aiTextTargetNodeId;
    if (!nodeId || !aiTextGenerated) return;

    pushHistory();
    patchNode(nodeId, (n) => ({
      ...n,
      metadata: {
        ...n.metadata,
        content: aiTextGenerated,
      },
    }));
  }, [aiTextTargetNodeId, aiTextGenerated, patchNode, pushHistory]);

  const handleAiTextCancel = useCallback(() => {
    setAiTextDialogOpen(false);
    setAiTextTargetNodeId(null);
    setAiTextOriginal("");
    setAiTextGenerated("");
    setAiTextGenerating(false);
    setAiTextError(null);
  }, []);

  // ---- AI 文本生成：复用 default agent 文本模型流式生成 ----
  const handleAiGenerate = useCallback(
    async (nodeId: string, userPrompt: string) => {
      let textModel;
      try {
        textModel = requireDefaultConfiguredTextModel("agent");
      } catch {
        onRequireApiKey();
        return;
      }

      // 取消该节点已有的生成
      textGenerationControllersRef.current.get(nodeId)?.abort();
      const controller = new AbortController();
      textGenerationControllersRef.current.set(nodeId, controller);

      // 获取当前节点的现有内容
      const currentNode = nodes.find((n) => n.id === nodeId);
      const existingContent = currentNode?.metadata?.content || "";

      patchNode(nodeId, (n) => ({
        ...n,
        metadata: { ...n.metadata, isStreaming: true, streamPreview: "", lastError: undefined },
      }));

      try {
        const systemPrompt = buildAiTextSystemPrompt(existingContent, locale);
        const body = buildSimpleProxyTextRequestBody(
          textModel.protocol,
          textModel.modelId,
          [{ type: "text", text: tr("canvas.userInputLabel", { prompt: userPrompt }) }],
          { stream: true, systemInstruction: systemPrompt, reasoningEffort: "low" }
        );

        const response = await fetch("/api/nova/proxy/text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            protocol: textModel.protocol,
            baseUrl: textModel.baseUrl,
            apiKey: textModel.apiKey,
            model: textModel.modelId,
            stream: true,
            requestBody: body,
          }),
          signal: controller.signal,
        });

        if (!response.ok) throw new Error(tr("canvas.genHttpFailed", { status: response.status }));
        if (!response.body) throw new Error(tr("canvas.noReadableStream"));

        let accumulated = "";

        await readSseStream(response.body, controller.signal, (event) => {
          if (!event.data || event.data === "[DONE]") return;
          let payload: Record<string, unknown>;
          try { payload = JSON.parse(event.data); } catch { return; }
          accumulated = handleSimpleTextStreamEvent(
            textModel.protocol,
            payload,
            event.event || "",
            accumulated,
            (delta) => {
              patchNode(nodeId, (n) => ({
                ...n,
                metadata: { ...n.metadata, streamPreview: `${n.metadata?.streamPreview || ""}${delta}` },
              }));
            },
            () => undefined
          );
        });

        if (controller.signal.aborted) return;

        patchNode(nodeId, (n) => ({
          ...n,
          metadata: {
            ...n.metadata,
            content: accumulated || n.metadata?.content || "",
            isStreaming: false,
            streamPreview: undefined,
          },
        }));
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : tr("canvas.aiGenFailed");
        patchNode(nodeId, (n) => ({
          ...n,
          metadata: { ...n.metadata, isStreaming: false, streamPreview: undefined, lastError: message },
        }));
        showToast(message, "error");
      } finally {
        textGenerationControllersRef.current.delete(nodeId);
      }
    },
    [locale, nodes, patchNode, showToast, onRequireApiKey, tr],
  );

  // ---- 提示词优化：结合连接的上游图片（vision）/ 文字（context） ----
  const handleOptimizePrompt = useCallback(
    async (configNode: CanvasNodeData) => {
      let textModel;
      try {
        textModel = requireDefaultConfiguredTextModel("promptOptimize");
      } catch {
        onRequireApiKey();
        return;
      }
      const promptText = (configNode.metadata?.composerContent ?? configNode.metadata?.prompt ?? "").trim();
      if (!promptText) { showToast(tr("canvas.enterPromptToast"), "info"); return; }

      optimizeHandleRef.current?.abort();
      setOptimizeNodeId(configNode.id);
      setOptimizeOriginalPrompt(promptText);
      setOptimizedText("");
      setOptimizeError(null);
      setOptimizing(true);
      setOptimizeOpen(true);

      try {
        const inputs = buildNodeGenerationInputs(configNode.id, nodes, connections);
        const upstreamText = inputs
          .filter((input) => input.type === "text")
          .map((input) => input.text)
          .filter((text): text is string => Boolean(text))
          .join("\n\n");
        const imageInputs = inputs.filter((input) => Boolean(input.image));
        const hasPromptGalleryRoles = inputs.some((input) => {
          const role = nodeById(input.nodeId)?.metadata?.canvasRole;
          return role === "reference" || role === "target" || role === "reference-prompt";
        });
        const upstreamImages = (hasPromptGalleryRoles
          ? imageInputs.filter((input) => nodeById(input.nodeId)?.metadata?.canvasRole === "target")
          : imageInputs
        )
          .map((input) => input.image)
          .filter((image): image is ReferenceImage => Boolean(image));

        const images: OptimizeImageInput[] = [];
        for (const image of upstreamImages) {
          try {
            const dataUrl = await imageToDataUrl(image);
            const compressed = await compressReferenceDataUrl(dataUrl);
            images.push({ dataUrl: compressed.dataUrl, mimeType: compressed.mimeType });
          } catch {
            // 跳过无法读取的上游图片
          }
        }

        const mode = hasPromptGalleryRoles ? "canvas-prompt-gallery-config" : images.length > 0 ? "image-to-image" : "text-to-image";
        const context = [
          hasPromptGalleryRoles
            ? tr("canvas.promptGalleryOptimizeContext")
            : "",
          upstreamText ? tr("canvas.upstreamTextRefHeader", { text: upstreamText }) : "",
        ].filter(Boolean).join("\n\n") || undefined;

        optimizeHandleRef.current = streamPromptOptimize(
          { apiKey: textModel.apiKey, model: textModel.id, mode, prompt: promptText, images, context },
          {
            onDelta(token) { setOptimizedText((prev) => prev + token); },
            onDone() { setOptimizing(false); },
            onError(err) { setOptimizeError(err.message); setOptimizing(false); },
          },
          textModel.baseUrl,
        );
      } catch (err) {
        setOptimizeError(err instanceof Error ? err.message : String(err));
        setOptimizing(false);
      }
    },
    [connections, nodeById, nodes, onRequireApiKey, showToast, tr],
  );

  const handleOptimizeCancel = useCallback(() => {
    optimizeHandleRef.current?.abort();
    optimizeHandleRef.current = null;
    setOptimizing(false);
    setOptimizedText("");
    setOptimizeError(null);
  }, []);

  const handleOptimizeAccept = useCallback(() => {
    if (optimizedText && optimizeNodeId) {
      pushHistory();
      patchNode(optimizeNodeId, (node) => ({ ...node, metadata: { ...node.metadata, composerContent: optimizedText } }));
    }
    optimizeHandleRef.current = null;
    setOptimizedText("");
    setOptimizeError(null);
  }, [optimizedText, optimizeNodeId, patchNode, pushHistory]);

  const selectionRect = useMemo(() => {
    if (!selectionBox) return null;
    return {
      x: Math.min(selectionBox.startWorldX, selectionBox.currentWorldX),
      y: Math.min(selectionBox.startWorldY, selectionBox.currentWorldY),
      width: Math.abs(selectionBox.currentWorldX - selectionBox.startWorldX),
      height: Math.abs(selectionBox.currentWorldY - selectionBox.startWorldY),
    };
  }, [selectionBox]);

  return (
    <div className="relative h-full w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = event.target.files;
          const targetId = uploadTargetRef.current;
          uploadTargetRef.current = null;
          if (files && files.length) {
            if (targetId) {
              const file = Array.from(files).find((item) => item.type.startsWith("image/"));
              if (file) {
                void (async () => {
                  try {
                    const dataUrl = await readFileAsDataUrl(file);
                    const stored = await uploadImage(dataUrl);
                    fillNodeWithConfirm(targetId, stored);
                  } catch {
                    showToast("图片读取失败", "error");
                  }
                })();
              }
            } else {
              void ingestFiles(files);
            }
          }
          event.target.value = "";
        }}
      />

      {/* 视频/音频素材节点的文件选择（accept 在点击前按节点类型设置） */}
      <input
        ref={mediaInputRef}
        type="file"
        hidden
        onChange={(event) => {
          const target = mediaUploadTargetRef.current;
          mediaUploadTargetRef.current = null;
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (target && files.length) void fillMediaNode(target.nodeId, target.kind, files);
        }}
      />

      <InfiniteCanvas
        containerRef={containerRef}
        viewport={viewport}
        interactionMode={interactionMode}
        backgroundMode={backgroundMode}
        onViewportChange={setViewport}
        onCanvasMouseDown={handleCanvasSelectionStart}
        onCanvasDeselect={() => { setSelectedIds([]); setSelectedConnectionId(null); setContextMenu(null); if (titleDraft !== null) { renameProject(projectId, titleDraft); setTitleDraft(null); } }}
        onContextMenu={(event) => {
          event.preventDefault();
          const target = event.target instanceof Element ? event.target : null;
          if (target?.closest("[data-node-id],[data-connection-id]")) return;
          setSelectedIds([]);
          setSelectedConnectionId(null);
          setContextMenu({ type: "canvas", x: event.clientX, y: event.clientY, position: worldFromClient(event.clientX, event.clientY) });
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (event.dataTransfer?.files?.length) void ingestFiles(event.dataTransfer.files, worldFromClient(event.clientX, event.clientY));
        }}
      >
        <svg className="pointer-events-none absolute overflow-visible" style={{ width: 1, height: 1 }}>
          {connections.map((connection) => {
            const from = nodeById(connection.fromNodeId);
            const to = nodeById(connection.toNodeId);
            if (!from || !to) return null;
            const endpointSelected = selectedIds.includes(connection.fromNodeId) || selectedIds.includes(connection.toNodeId);
            const active = selectedConnectionId === connection.id || (!activePromptRoute && endpointSelected);
            const routeActive = activeRouteConnectionIds.has(connection.id);
            return (
              <g key={connection.id} className="pointer-events-auto">
                <ConnectionPath
                  connection={connection}
                  from={from}
                  to={to}
                  active={active}
                  routeActive={routeActive}
                  onSelect={() => {
                    setSelectedIds([]);
                    setSelectedConnectionId(connection.id);
                    setContextMenu(null);
                  }}
                  onContextMenu={(event) => {
                    setSelectedIds([]);
                    setSelectedConnectionId(connection.id);
                    setContextMenu({ type: "connection", x: event.clientX, y: event.clientY, connectionId: connection.id });
                  }}
                />
              </g>
            );
          })}
          {connecting && <ActiveConnectionPath node={nodeById(connecting.handle.nodeId)} handle={connecting.handle} mouseWorld={connecting.mouseWorld} target={connecting.targetId ? nodeById(connecting.targetId) : undefined} />}
        </svg>

        {nodes.map((node) => {
          const referenceLimit = node.type === CanvasNodeType.Config ? getConfigReferenceLimit(node) : null;
          const routeEnumeration = node.type === CanvasNodeType.Config
            ? enumeratePromptRoutes(node.id, nodes, connections)
            : { routes: [], truncated: false };
          const routeSelection = node.metadata?.promptRouteSelection ?? { mode: "manual" as const };
          const selectedRoute = findSelectedPromptRoute(routeSelection, routeEnumeration.routes);
          const routeInvalid = isInvalidPromptRouteSelection(routeSelection, routeEnumeration.routes);
          const routeValue = routeInvalid
            ? "invalid"
            : selectedRoute?.id ?? MANUAL_PROMPT_ROUTE_VALUE;
          const routeOptions = [
            { value: MANUAL_PROMPT_ROUTE_VALUE, label: tr("canvas.manualRouteOption") },
            ...(routeInvalid ? [{ value: "invalid", label: tr("canvas.routeInvalidOption"), disabled: true }] : []),
            ...routeEnumeration.routes.map((route) => ({ value: route.id, label: route.label })),
          ];
          return (
            <CanvasNode
              key={node.id}
              data={node}
              imageUrl={nodeImageUrl(node)}
              mediaUrl={nodeMediaUrl(node)}
              isSelected={selectedIds.includes(node.id)}
              isRelated={relatedIds.has(node.id)}
              isRouteActive={activeRouteNodeIds.has(node.id)}
              isConnectionTarget={connecting?.targetId === node.id}
              referenceLimitExceeded={Boolean(referenceLimit?.exceeded)}
              zIndex={nodeZIndexMap[node.id] ?? 1}
              showImageInfo={showImageInfo}
              onPointerDownNode={handleNodePointerDown}
              onSelectNode={(id) => { setSelectedConnectionId(null); if (!selectedIds.includes(id)) setSelectedIds([id]); }}
              onContextMenu={(event, id) => {
                event.preventDefault();
                setSelectedConnectionId(null);
                if (!selectedIds.includes(id)) setSelectedIds([id]);
                setContextMenu({ type: "node", x: event.clientX, y: event.clientY, nodeId: id });
              }}
              onConnectStart={handleConnectStart}
              onResizeStart={handleResizeStart}
              onTitleChange={(nodeId, title) => {
                pushHistory();
                patchNode(nodeId, (current) => ({ ...current, title }));
              }}
              onContentChange={handleTextChange}
              onUploadToNode={handleNodeUpload}
              onUploadMediaToNode={handleMediaUpload}
              onImportToNode={handleNodeImport}
              onImportTextToNode={handleTextNodeImport}
              onSaveToAssets={handleSaveToAssets}
              onSaveTextToAssets={handleSaveTextToAssets}
              onRetry={handleNodeRetry}
              onRefreshProgress={handleRefreshProgress}
              onOpenImage={(target) => {
                const url = nodeImageUrl(target);
                if (url) {
                  const payload: ImageActionPayload = {
                    id: target.id,
                    name: target.title,
                    src: url,
                    sourceKind: 'manual',
                    sourceLabel: tr("canvas.sourceTitle"),
                    sourceRef: target.metadata?.storageKey ?? target.id,
                    prompt: target.metadata?.prompt,
                  };
                  setFullscreenImageUrl({ src: url, title: target.title, actionPayload: payload });
                }
              }}
              onToggleRenderMode={(nodeId) => {
                pushHistory();
                patchNode(nodeId, (n) => ({
                  ...n,
                  metadata: { ...n.metadata, renderMode: n.metadata?.renderMode === "markdown" ? "plain" : "markdown" },
                }));
              }}
              onAiGenerate={handleAiTextOpen}
              renderPanel={(configNode, onSelect) => {
                const { plugin: videoPlugin, facets: videoFacets, fields: videoFields } = effectiveVideoConfig(configNode);
                return (
                <CanvasConfigNodePanel
                  prompt={configNode.metadata?.composerContent || ""}
                  references={buildNodeMentionReferences(configNode, nodes, connections, imageUrls)}
                  config={configNode.metadata?.genConfig ?? defaultConfig}
                  lockResultNodes={Boolean(configNode.metadata?.lockResultNodes)}
                  referenceLimit={referenceLimit ?? getConfigReferenceLimit(configNode)}
                  routeValue={routeValue}
                  routeOptions={routeOptions}
                  routeInvalid={routeInvalid}
                  routesTruncated={routeEnumeration.truncated}
                  busy={busyNodeIds.includes(configNode.id)}
                  optimizing={optimizing && optimizeNodeId === configNode.id}
                  generationMode={configNode.metadata?.generationMode ?? "image"}
                  onGenerationModeChange={(mode) => {
                    // 切回图片模式时清空内存素材（File 不持久化，留着只会让下一次生成误读）
                    if (mode === "image") clearPendingMedia(configNode.id);
                    patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, generationMode: mode } }));
                  }}
                  videoConfig={{
                    configNodeId: configNode.id,
                    plugins: videoPlugins,
                    plugin: videoPlugin,
                    facets: videoFacets,
                    fields: videoFields,
                    frameRefs: configNode.metadata?.videoFrameRefs ?? {},
                    mediaRefs: configNode.metadata?.videoMediaRefs ?? {},
                    canvasImages,
                    canvasMedia,
                    imageCount: referenceLimit?.imageCount ?? 0,
                    onPluginChange: (pluginId) => {
                      // 换插件：参数与素材引用随旧插件 schema 失效，一并重置
                      pushHistory();
                      clearPendingMedia(configNode.id);
                      patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, videoPluginId: pluginId, videoFacets: undefined, videoFields: undefined, videoFrameRefs: undefined, videoMediaRefs: undefined } }));
                    },
                    onFacetsChange: (facets) => {
                      recordContinuousHistory(`video-config:${configNode.id}`);
                      patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, videoFacets: facets } }));
                    },
                    onFieldsChange: (patch) => {
                      recordContinuousHistory(`video-config:${configNode.id}`);
                      patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, videoFields: { ...(n.metadata?.videoFields ?? {}), ...patch } } }));
                    },
                    onFrameRefChange: (patch) => {
                      patchNode(configNode.id, (n) => {
                        const nextRefs = { ...(n.metadata?.videoFrameRefs ?? {}) };
                        for (const [slot, refId] of Object.entries(patch)) {
                          if (refId === undefined) delete nextRefs[slot];
                          else nextRefs[slot] = refId;
                        }
                        return { ...n, metadata: { ...n.metadata, videoFrameRefs: nextRefs } };
                      });
                    },
                    onMediaRefsChange: (slot, nodeIds) => {
                      patchNode(configNode.id, (n) => {
                        const nextRefs = { ...(n.metadata?.videoMediaRefs ?? {}) };
                        if (nodeIds.length) nextRefs[slot] = nodeIds;
                        else delete nextRefs[slot];
                        return { ...n, metadata: { ...n.metadata, videoMediaRefs: nextRefs } };
                      });
                    },
                  }}
                  onPromptChange={(value) => {
                    recordContinuousHistory(`prompt:${configNode.id}`);
                    patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, composerContent: value } }));
                  }}
                  onConfigChange={(patch) => handleConfigChange(configNode.id, patch)}
                  onToggleLock={() => {
                    pushHistory();
                    patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, lockResultNodes: !n.metadata?.lockResultNodes } }));
                  }}
                  onRouteChange={(value) => {
                    pushHistory();
                    if (value === MANUAL_PROMPT_ROUTE_VALUE) {
                      patchNode(configNode.id, (n) => ({ ...n, metadata: { ...n.metadata, promptRouteSelection: { mode: "manual" } } }));
                      return;
                    }
                    const route = routeEnumeration.routes.find((item) => item.id === value);
                    if (!route) return;
                    patchNode(configNode.id, (n) => ({
                      ...n,
                      metadata: { ...n.metadata, promptRouteSelection: { mode: "route", connectionIds: route.connectionIds } },
                    }));
                  }}
                  onSelect={onSelect}
                  onOptimizePrompt={() => void handleOptimizePrompt(configNode)}
                  onPreview={() => setGenerationPreviewNodeId(configNode.id)}
                  onGenerate={() => void runGeneration(configNode)}
                />
                );
              }}
            />
          );
        })}

        {selectionRect && (
          <div
            className="pointer-events-none absolute rounded-md border-2"
            style={{ left: selectionRect.x, top: selectionRect.y, width: selectionRect.width, height: selectionRect.height, borderColor: theme.canvas.selectionStroke, background: theme.canvas.selectionFill }}
          />
        )}
      </InfiniteCanvas>

      {/* 顶部返回 + 标题（点击重命名） */}
      {!hideFloatingHeader && <div data-canvas-no-zoom className="absolute top-4 left-4 z-50 flex items-center gap-2" onPointerDown={(event) => event.stopPropagation()}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void flushPendingCanvasSave().then(onBack);
          }}
        >
          <ArrowLeft className="size-4" />
          {tr("canvas.canvasList")}
        </Button>
        {titleDraft !== null ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              renameProject(projectId, titleDraft);
              setTitleDraft(null);
            }}
          >
            <Input
              autoFocus
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => {
                renameProject(projectId, titleDraft);
                setTitleDraft(null);
              }}
              className="h-7 w-44 text-xs"
            />
          </form>
        ) : (
          <button
            type="button"
            title={tr("canvas.clickToRename")}
            onClick={() => setTitleDraft(projectTitle)}
            className="max-w-44 truncate rounded-lg border border-border bg-card/90 px-2.5 py-1 text-xs text-muted-foreground shadow-sm transition-colors hover:text-foreground"
          >
            {projectTitle}
          </button>
        )}
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground" aria-live="polite">
          {saveStatus === "saving" ? <LoaderCircle className="size-3 animate-spin" /> : saveStatus === "error" ? <CloudAlert className="size-3 text-destructive" /> : <Check className="size-3" />}
          {saveStatus === "saving" ? tr("canvas.saveStatusSaving") : saveStatus === "error" ? tr("canvas.saveStatusError") : tr("canvas.saveStatusSaved")}
        </span>
      </div>}

      <CanvasToolbar
        className={hideFloatingHeader ? "max-w-[calc(100%_-_1rem)] flex-wrap justify-center" : undefined}
        selectedCount={selectedIds.length + (selectedConnectionId ? 1 : 0)}
        nodeCount={nodes.length}
        selectedConfigCount={selectedConfigNodes.length}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        backgroundMode={backgroundMode}
        showImageInfo={showImageInfo}
        interactionMode={interactionMode}
        showPromptGallery={showPromptGallery}
        onAddImage={() => addNode(CanvasNodeType.Image)}
        onAddVideo={() => addNode(CanvasNodeType.Video)}
        onAddAudio={() => addNode(CanvasNodeType.Audio)}
        onAddText={() => addNode(CanvasNodeType.Text)}
        onAddAnnotation={() => addNode(CanvasNodeType.TextAnnotation)}
        onAddConfig={() => addNode(CanvasNodeType.Config)}
        onImportPromptGallery={() => setPromptGalleryOpen(true)}
        onOpenTemplate={() => setTemplateOpen(true)}
        onOpenLayout={() => setLayoutOpen(true)}
        onUndo={undo}
        onRedo={redo}
        onDelete={() => selectedConnectionId ? deleteConnection(selectedConnectionId) : deleteNodes(selectedIds)}
        onArrange={handleArrange}
        onGenerateSelected={() => setBatchGenerationOpen(true)}
        onSearch={() => setNodeSearchOpen(true)}
        onBackgroundModeChange={setBackgroundMode}
        onShowImageInfoChange={setShowImageInfo}
        onInteractionModeChange={setInteractionMode}
      />

      <CanvasZoomControls
        scale={viewport.k}
        onScaleChange={(scale) => {
          const center = { x: viewportSize.width / 2, y: viewportSize.height / 2 };
          const worldX = (center.x - viewport.x) / viewport.k;
          const worldY = (center.y - viewport.y) / viewport.k;
          setViewport({ k: scale, x: center.x - worldX * scale, y: center.y - worldY * scale });
        }}
        onReset={() => {
          // 重置视图：将所有节点内容居中并自动缩放，保证全部可见（Fix 7）
          if (!nodes.length) { setViewport({ x: 0, y: 0, k: 1 }); return; }
          const PAD = 80;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          nodes.forEach((node) => {
            minX = Math.min(minX, node.position.x);
            minY = Math.min(minY, node.position.y);
            maxX = Math.max(maxX, node.position.x + node.width);
            maxY = Math.max(maxY, node.position.y + node.height);
          });
          const contentW = maxX - minX + PAD * 2;
          const contentH = maxY - minY + PAD * 2;
          const scale = Math.min(viewportSize.width / contentW, viewportSize.height / contentH, 1);
          const centeredX = (viewportSize.width - (maxX + minX) * scale) / 2;
          const centeredY = (viewportSize.height - (maxY + minY) * scale) / 2;
          setViewport({ x: centeredX, y: centeredY, k: scale });
        }}
        isMiniMapOpen={miniMapOpen}
        onToggleMiniMap={() => setMiniMapOpen((open) => !open)}
      />

      {miniMapOpen && <Minimap nodes={nodes} viewport={viewport} viewportSize={viewportSize} onViewportChange={setViewport} />}

      <CanvasContextMenu
        state={contextMenu}
        node={contextNode}
        onClose={() => setContextMenu(null)}
        actions={{
          onGenerate: () => contextNode?.type === CanvasNodeType.Config && void runGeneration(contextNode),
          onCopyText: () => {
            const content = contextNode?.metadata?.content;
            if (!content) return;
            navigator.clipboard?.writeText(content)
              .then(() => showToast(tr("canvas.copiedText"), "success"))
              .catch(() => showToast(tr("canvas.copyTextFailed"), "error"));
          },
          onCopyImage: () => {
            if (!contextNode) return;
            void (async () => {
              try {
                const storageKey = contextNode.metadata?.storageKey;
                const stored = storageKey ? await getImageBlob(storageKey) : null;
                if (stored) {
                  await copyImagePayload({ blob: stored, sourceKind: "manual" });
                } else if (contextNode.metadata?.content) {
                  await copyImagePayload({ src: contextNode.metadata.content, sourceKind: "manual" });
                } else {
                  throw new Error(tr("canvas.imgUnavailable"));
                }
                showToast(tr("canvas.copiedImage"), "success");
              } catch {
                showToast(tr("canvas.copyImageFailed"), "error");
              }
            })();
          },
          onDuplicate: () => contextMenu?.type === "node" && duplicateNodes([contextMenu.nodeId]),
          onDelete: () => contextMenu?.type === "node" && deleteNodes(selectedIds.length ? selectedIds : [contextMenu.nodeId]),
          onDeleteImageOnly: () => contextNode && clearNodeImage(contextNode.id),
          // 上传只对素材节点开放：已承接生成结果的视频节点不提供，避免覆盖掉生成产物
          onUploadMedia: contextNode
            && (contextNode.type === CanvasNodeType.Audio
              || (contextNode.type === CanvasNodeType.Video && !contextNode.metadata?.videoUrl && !contextNode.metadata?.generationTaskId))
            ? () => handleMediaUpload(contextNode.id)
            : undefined,
          onRetry: () => contextNode && handleNodeRetry(contextNode),
          onCrop: () => contextNode && openDialog("crop", contextNode),
          onSplit: () => contextNode && openDialog("split", contextNode),
          onUpscale: () => contextNode && openDialog("upscale", contextNode),
          onAngle: () => contextNode && openDialog("angle", contextNode),
          onDeleteConnection: () => {
            if (contextMenu?.type === "connection") {
              deleteConnection(contextMenu.connectionId);
            }
          },
          onAddNodeAt: (type) => {
            if (contextMenu?.type === "canvas") addNode(type, contextMenu.position);
          },
          onConnectionCreate: (type) => {
            if (contextMenu?.type !== "connection-create") return;
            const { position, sourceNodeId, handleType } = contextMenu;
            pushHistory();
            const spec = getNodeSpec(type);
            const metadata: CanvasNodeMetadata = { ...spec.metadata };
            if (type === CanvasNodeType.Config) metadata.genConfig = defaultConfig;
            const newNode: CanvasNodeData = {
              id: nanoid(),
              type,
              title: spec.title,
              position: { x: position.x - spec.width / 2, y: position.y - spec.height / 2 },
              width: spec.width,
              height: spec.height,
              metadata,
            };
            const from = handleType === "source" ? sourceNodeId : newNode.id;
            const to = handleType === "source" ? newNode.id : sourceNodeId;
            setNodes((prev) => [...prev, newNode]);
            setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: from, toNodeId: to }]);
            setSelectedConnectionId(null);
            setSelectedIds([newNode.id]);
          },
          onPasteAt: () => {
            if (contextMenu?.type === "canvas") pasteClipboardAt(contextMenu.position);
          },
          canPaste: clipboard.current.nodes.length > 0,
          onToggleRenderMode: contextNode?.type === CanvasNodeType.Text
            ? () => {
                pushHistory();
                patchNode(contextNode.id, (n) => ({
                  ...n,
                  metadata: { ...n.metadata, renderMode: n.metadata?.renderMode === "markdown" ? "plain" : "markdown" },
                }));
              }
            : undefined,
          onAnnotationChangeColor: contextNode?.type === CanvasNodeType.TextAnnotation
            ? () => {
                pushHistory();
                const colors = ["#fef3c7", "#dbeafe", "#fce7f3", "#d1fae5", "#fce4ec", "#ede9fe"];
                const current = contextNode.metadata?.backgroundColor || "";
                const next = colors[(colors.indexOf(current) + 1) % colors.length];
                patchNode(contextNode.id, (n) => ({
                  ...n,
                  metadata: { ...n.metadata, backgroundColor: next === colors[0] ? undefined : next },
                }));
              }
            : undefined,
          onAnnotationChangeFontSize: contextNode?.type === CanvasNodeType.TextAnnotation
            ? () => {
                pushHistory();
                const sizes = [14, 16, 18, 20, 22, 24];
                const current = contextNode.metadata?.fontSize || 14;
                const next = sizes[(sizes.indexOf(current) + 1) % sizes.length];
                patchNode(contextNode.id, (n) => ({
                  ...n,
                  metadata: { ...n.metadata, fontSize: next },
                }));
              }
            : undefined,
        }}
      />

      <AgentAssetPickerDialog open={assetPicker.open} maxSelected={1} onOpenChange={(open) => setAssetPicker((prev) => ({ ...prev, open }))} onConfirm={(assets) => void handleAssetPickerConfirm(assets)} />
      <AgentTextAssetPickerDialog open={textAssetPicker.open} onOpenChange={(open) => setTextAssetPicker((prev) => ({ ...prev, open }))} onConfirm={handleTextAssetPickerConfirm} />

      <CanvasPromptGalleryImportDialog open={promptGalleryOpen} importing={promptGalleryImporting} onOpenChange={setPromptGalleryOpen} onConfirm={(prompt) => void importPromptGalleryTemplate(prompt)} />

      <CanvasTemplateDialog open={templateOpen} onOpenChange={setTemplateOpen} onConfirm={(template) => applyCanvasTemplate(template)} />

      <LayoutSpecDialog
        open={layoutOpen}
        onOpenChange={setLayoutOpen}
        backgroundImageUrl={layoutBackgroundUrl}
        onConfirm={applyLayoutSpec}
      />

      <CanvasGenerationPreviewDialog
        open={Boolean(previewNode)}
        onOpenChange={(open) => !open && setGenerationPreviewNodeId(null)}
        node={previewNode}
        context={previewContext}
        config={previewNode?.metadata?.genConfig ?? defaultConfig}
        mode={previewNode?.metadata?.generationMode ?? "image"}
        video={previewVideoInfo}
        onCopy={(text) => {
          void navigator.clipboard?.writeText(text);
          showToast(tr("canvas.copiedFinalPrompt"), "success");
        }}
      />

      <CanvasBatchGenerationDialog open={batchGenerationOpen} onOpenChange={setBatchGenerationOpen} items={batchPreviewItems} onConfirm={runSelectedGenerations} />

      {videoConfirmation && <GenerationConfirmDialog
        summary={videoConfirmation.summary}
        onCancel={() => setVideoConfirmation(null)}
        onConfirm={() => {
          setVideoConfirmation(null);
          videoConfirmation.submit();
        }}
      />}

      <CanvasNodeSearchDialog open={nodeSearchOpen} onOpenChange={setNodeSearchOpen} nodes={nodes} onSelect={focusNode} />

      <PromptOptimizeDialog
        open={optimizeOpen}
        onOpenChange={(open) => { if (!open) handleOptimizeCancel(); setOptimizeOpen(open); }}
        originalPrompt={optimizeOriginalPrompt}
        optimizedPrompt={optimizedText}
        loading={optimizing}
        error={optimizeError}
        onAccept={handleOptimizeAccept}
        onCancel={handleOptimizeCancel}
      />

      <AiTextGenerateDialog
        open={aiTextDialogOpen}
        onOpenChange={setAiTextDialogOpen}
        originalContent={aiTextOriginal}
        generatedContent={aiTextGenerated}
        loading={aiTextGenerating}
        error={aiTextError}
        onPromptSubmit={handleAiTextPromptSubmit}
        onAccept={handleAiTextAccept}
        onCancel={handleAiTextCancel}
      />

      <Dialog open={Boolean(replaceConfirm)} onOpenChange={(open) => !open && setReplaceConfirm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("canvas.replaceImageTitle")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("canvas.replaceImageMessage")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReplaceConfirm(null)}>
              {tr("common.cancel")}
            </Button>
            <Button
              onClick={() => {
                if (replaceConfirm) fillNodeWithStored(replaceConfirm.nodeId, replaceConfirm.stored);
                setReplaceConfirm(null);
              }}
            >
              {tr("canvas.replace")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(textReplaceConfirm)} onOpenChange={(open) => !open && setTextReplaceConfirm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("canvas.overwriteTextTitle")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("canvas.overwriteTextMessage")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTextReplaceConfirm(null)}>
              {tr("common.cancel")}
            </Button>
            <Button
              onClick={() => {
                if (textReplaceConfirm) fillTextNode(textReplaceConfirm.nodeId, textReplaceConfirm.content);
                setTextReplaceConfirm(null);
              }}
            >
              {tr("canvas.overwrite")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {dialog?.type === "crop" && <CanvasCropDialog open source={dialog.source} onClose={() => setDialog(null)} onApply={(dataUrl) => void applyOpResult(dialog.nodeId, dataUrl)} />}
      {dialog?.type === "upscale" && <CanvasUpscaleDialog open source={dialog.source} onClose={() => setDialog(null)} onApply={(dataUrl) => void applyOpResult(dialog.nodeId, dataUrl)} />}
      {dialog?.type === "angle" && <CanvasAngleDialog open source={dialog.source} onClose={() => setDialog(null)} onApply={(dataUrl) => void applyOpResult(dialog.nodeId, dataUrl)} />}
      {dialog?.type === "split" && (
        <CanvasSplitDialog
          open
          source={dialog.source}
          onClose={() => setDialog(null)}
          onApply={(pieces) => {
            const node = nodeById(dialog.nodeId);
            if (node) void applySplitResult(node, pieces);
          }}
        />
      )}

      {fullscreenImageUrl && (
        <FullscreenImageViewer src={fullscreenImageUrl.src} title={fullscreenImageUrl.title} onClose={() => setFullscreenImageUrl(null)} actionPayload={fullscreenImageUrl.actionPayload} />
      )}
    </div>
  );
}
