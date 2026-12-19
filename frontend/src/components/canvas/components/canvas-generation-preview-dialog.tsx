"use client";

import { Copy, Film, Image as ImageIcon, Route, Settings2 } from "lucide-react";
import { useModelRegistrySync } from "@/hooks/use-model-registry-sync";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MODEL_OPTIONS, isGptImageModel } from "@/lib/gemini-config";
import {
  composeBanana3Prompt,
  getGptImageBackgroundOptions,
  getGptImageQualityOptions,
  getOutputSizeLabel,
  getSupportsTemperature,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  normalizeModel,
  supportsBanana3Features,
  supportsGptImageAdvancedParams,
  supportsNativeSvgOutput,
} from "@/lib/model-capabilities";
import {
  estimateCost,
  findModel,
  localizePlugin,
  resolveModel,
  summarizeSchemaParams,
  type FacetValues,
  type FieldValues,
  type InstalledPlugin,
} from "@/lib/plugin-schema";
import type { NodeGenerationContext } from "./canvas-node-generation";
import type { CanvasGenerationConfig, CanvasGenerationMode, CanvasNodeData } from "../types";
import { t as translate, useI18n } from "@/lib/i18n";

/** 视频模式的预览信息（由 CanvasEditor 按当前编排节点组装）。 */
export type CanvasVideoPreviewInfo = {
  plugin: InstalledPlugin | null;
  facets: FacetValues;
  fields: FieldValues;
  /** 素材槽占用：画布引用 + 本地上传 */
  slots: { label: string; count: number; maxCount: number }[];
  /** 提示词写入插件的哪个字段（用于说明这段提示词的去处） */
  promptFieldLabel?: string;
};

export function CanvasGenerationPreviewDialog({
  open,
  onOpenChange,
  node,
  context,
  config,
  mode = "image",
  video,
  onCopy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  node: CanvasNodeData | null;
  context: NodeGenerationContext | null;
  config: CanvasGenerationConfig | null;
  /** 当前编排节点的生成模式；视频模式下展示插件参数而不是图片参数 */
  mode?: CanvasGenerationMode;
  video?: CanvasVideoPreviewInfo | null;
  onCopy: (text: string) => void;
}) {
  const isVideo = mode === "video";
  useModelRegistrySync(); // 模型注册表更新时重渲染（MODEL_OPTIONS 就地替换，引用不变）
  const { locale, t } = useI18n();
  const plugin = video?.plugin?.uiSchema ? localizePlugin(video.plugin, locale) : null;
  const videoModel = plugin?.uiSchema ? resolveModel(plugin.uiSchema, video?.facets ?? {}) : null;
  const videoModelInfo = plugin && videoModel ? findModel(plugin, videoModel) : undefined;
  const videoChips = plugin ? summarizeSchemaParams(plugin, video?.facets ?? {}, video?.fields ?? {}) : [];
  const videoCost = plugin && videoModel ? estimateCost(plugin, videoModel, video?.fields ?? {}, video?.facets) : null;
  const currency = videoModelInfo?.price?.currency || "CNY";
  const imageModel = config ? normalizeModel(config.model) : null;
  const imageOutputFormat = imageModel && supportsNativeSvgOutput(imageModel) && config?.gptImageOutputFormat === "svg" ? "svg" : "png";
  const imageBanana3Feature = imageModel && supportsBanana3Features(imageModel) && imageOutputFormat !== "svg"
    ? normalizeBanana3Feature(config?.banana3Feature)
    : "standard";
  const isImageUpscale = Boolean(imageModel && supportsBanana3Features(imageModel) && imageBanana3Feature === "upscale");
  const effectiveImagePrompt = !isVideo && context
    ? (imageModel && supportsBanana3Features(imageModel)
      ? composeBanana3Prompt(isImageUpscale ? "" : context.prompt, imageBanana3Feature, imageOutputFormat)
      : context.prompt)
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          {/* 模式做成标题旁的小标签而不是写进标题：对话框的可访问名保持稳定 */}
          <div className="flex items-center gap-2">
            <DialogTitle>{t("canvas.previewTitle")}</DialogTitle>
            <span className="rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {isVideo ? t("canvas.videoMode") : t("canvas.imageMode")}
            </span>
          </div>
        </DialogHeader>
        {node && context && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <PreviewMeta icon={<Route />} label={t("canvas.promptRouteLabel")} value={context.route?.label || t("canvas.manualRouteShort")} />
              <PreviewMeta
                icon={<ImageIcon />}
                label={t("canvas.referencedResources")}
                value={isVideo ? describeVideoSlots(video, context) : t("canvas.textImageCountSummary", { textCount: context.textCount, imageCount: context.imageCount })}
              />
              {isVideo ? (
                <PreviewMeta
                  icon={<Film />}
                  label={t("canvas.videoPluginLabel")}
                  value={plugin ? `${plugin.name}${videoModelInfo ? ` · ${videoModelInfo.shortName || videoModelInfo.name}` : ""}` : t("canvas.noVideoPlugin")}
                />
              ) : (
                <PreviewMeta icon={<Settings2 />} label={t("canvas.genParamsLabel")} value={config ? describeImageParams(config) : "—"} />
              )}
            </div>

            {/* 视频模式：schema 驱动的参数快照 + 模型 ID + 预估计费 */}
            {isVideo && plugin && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {videoChips.map((chip) => (
                    <span key={`${chip.label}-${chip.value}`} className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[11px] text-foreground">
                      {chip.label}{locale === "en" ? ": " : "："}{chip.value}
                    </span>
                  ))}
                  <span className="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                    {videoCost === null ? t("generationConfirm.unknownCost") : t("canvas.estimatedCost", { currency: `${currency} `, cost: videoCost.toFixed(2) })}
                  </span>
                </div>
                {videoModel && <p className="font-mono text-[10px] text-muted-foreground/80">{videoModel}</p>}
              </div>
            )}

            {/* 图片模式：gpt-image 高级参数与温度只在支持的模型上出现 */}
            {!isVideo && config && (
              <div className="flex flex-wrap gap-1.5">
                {describeImageExtras(config).map((chip) => (
                  <span key={chip} className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[11px] text-foreground">{chip}</span>
                ))}
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{t("canvas.finalPromptNodeTitle", { title: node.title })}</span>
                <Button variant="outline" size="xs" disabled={!isVideo && !effectiveImagePrompt} onClick={() => onCopy(isVideo ? context.prompt : effectiveImagePrompt)}>
                  <Copy className="size-3.5" />
                  {t("canvas.copy")}
                </Button>
              </div>
              <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed">
                {isVideo
                  ? (context.prompt || t("canvas.emptyPromptParen"))
                  : isImageUpscale
                    ? t("canvas.banana3UpscalePromptIgnored")
                    : (effectiveImagePrompt || t("canvas.emptyPromptParen"))}
              </pre>
              {isVideo && video?.promptFieldLabel && (
                <p className="mt-1 text-[11px] text-muted-foreground">{t("canvas.writeToPluginField", { field: video.promptFieldLabel })}</p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 图片模式主参数：模型友好名 · 分辨率（自定义优先）· 比例 · 张数。 */
function describeImageParams(config: CanvasGenerationConfig) {
  const model = normalizeModel(config.model);
  const modelLabel = MODEL_OPTIONS.find((option) => option.value === model)?.label || config.model;
  const parts = [modelLabel];
  const isUpscale = supportsBanana3Features(model) && config.gptImageOutputFormat !== "svg" && normalizeBanana3Feature(config.banana3Feature) === "upscale";
  // gpt-image 系列不提供分辨率档位，展示它只会误导
  if (!isGptImageModel(model)) {
    const size = isUpscale ? normalizeBanana3UpscaleSize(config.outputSize) : config.outputSize;
    parts.push((!isUpscale && config.customSize) || getOutputSizeLabel(size));
  }
  parts.push(isUpscale ? translate("params.upscaleLockedRatio") : (config.aspectRatio === "auto" ? translate("canvas.autoAspect") : config.aspectRatio));
  parts.push(translate("canvas.countImages", { count: config.count }));
  return parts.join(" · ");
}

/** 图片模式的附加参数标签：只列当前模型真正生效的那些。 */
function describeImageExtras(config: CanvasGenerationConfig): string[] {
  const model = normalizeModel(config.model);
  const chips: string[] = [];
  if (supportsNativeSvgOutput(model) && config.gptImageOutputFormat === "svg") {
    chips.push(translate("canvas.svgFormatChip"));
  }
  if (supportsBanana3Features(model) && config.gptImageOutputFormat !== "svg") {
    const feature = normalizeBanana3Feature(config.banana3Feature);
    if (feature !== "standard") {
      const featureLabel = feature === "upscale"
        ? translate("imageGen.banana3Upscale")
        : feature === "transparent"
          ? translate("imageGen.banana3Transparent")
          : translate("imageGen.banana3MultiLayer");
      chips.push(translate("canvas.banana3ModeChip", { mode: featureLabel }));
    }
  }
  if (supportsGptImageAdvancedParams(model)) {
    const quality = getGptImageQualityOptions(model).find((option) => option.value === config.gptImageQuality)?.label || config.gptImageQuality;
    const background = getGptImageBackgroundOptions().find((option) => option.value === config.gptImageBackground)?.label || config.gptImageBackground;
    chips.push(translate("canvas.qualityChip", { quality }), translate("canvas.bgChip", { background }));
  }
  if (getSupportsTemperature(model)) chips.push(translate("canvas.tempChip", { temp: config.temperature.toFixed(2) }));
  return chips;
}

/** 视频模式的素材占用摘要：没有素材槽时退回 @ 引用图片数。 */
function describeVideoSlots(video: CanvasVideoPreviewInfo | null | undefined, context: NodeGenerationContext) {
  if (!video?.plugin) return translate("canvas.imagesNoPlugin", { count: context.imageCount });
  if (!video.slots.length) return translate("canvas.noMediaRequiredForCombo");
  return video.slots.map((slot) => `${slot.label} ${slot.count}/${slot.maxCount}`).join(" · ");
}

export type CanvasBatchPreviewItem = {
  node: CanvasNodeData;
  valid: boolean;
  reason?: string;
  imageCount: number;
  videoCharge?: { provider: string; model: string; estimatedCost: string | null } | null;
};

export function CanvasBatchGenerationDialog({
  open,
  onOpenChange,
  items,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CanvasBatchPreviewItem[];
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const validItems = items.filter((item) => item.valid);
  const totalImages = validItems.reduce((sum, item) => sum + item.imageCount, 0);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("canvas.batchGenTitle")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm">{t("canvas.batchGenSummary", { total: items.length, valid: validItems.length, results: totalImages })}</p>
          {validItems.some(item => item.videoCharge) && <p className="text-xs text-muted-foreground">{t("generationConfirm.description")}</p>}
          <div className="max-h-64 space-y-1 overflow-auto rounded-md border border-border p-2">
            {items.map((item) => (
              <div key={item.node.id} className="space-y-1 rounded px-2 py-2 text-xs transition-colors hover:bg-muted/60">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-medium">{item.node.title}</span>
                  <span className={item.valid ? "shrink-0 text-muted-foreground" : "text-right text-destructive"}>{item.valid ? t("canvas.batchResultCount", { count: item.imageCount }) : item.reason}</span>
                </div>
                {item.valid && item.videoCharge && <div className="space-y-1 break-words text-muted-foreground">
                  <div>{item.videoCharge.provider} · {item.videoCharge.model}</div>
                  <div className="font-medium text-foreground">{item.videoCharge.estimatedCost ? `${t("generationConfirm.estimatedCost")} ${item.videoCharge.estimatedCost}` : t("generationConfirm.unknownCost")}</div>
                </div>}
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button disabled={!validItems.length} onClick={onConfirm}>{t("canvas.batchStartBtn", { count: validItems.length })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewMeta({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border p-2 transition-colors hover:bg-muted/40">
      <span className="mb-1 flex items-center gap-1 text-muted-foreground [&_svg]:size-3.5">{icon}{label}</span>
      <span className="block truncate font-medium" title={value}>{value}</span>
    </div>
  );
}
