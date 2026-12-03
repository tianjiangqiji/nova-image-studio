'use client';

// 构图规范主弹窗
// 三条产出路径共用同一份 LayoutSpec：AI 生成 / 图形化手动框选 / 内置模板 + 素材库导入。
// 打开时通过 key 重建内部状态，避免在 effect 里同步 setState。

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronUp, LayoutTemplate, Loader2, Plus, Save, Sparkles, Trash2 } from 'lucide-react';

import { AgentTextAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { addTextAsset, updateTextAssetContent, type TextAsset } from '@/lib/asset-store';
import { dispatchImageActionToast } from '@/lib/image-actions';
import {
  createEmptyLayoutSpec,
  deriveLayoutRelations,
  getLayoutBoxColor,
  isLayoutSpecEmpty,
  nextLayoutObjectId,
  nextLayoutLabel,
  parseLayoutSpec,
  stringifyLayoutSpec,
  type LayoutObject,
  type LayoutSpec,
} from '@/lib/layout-spec';
import { getLocalizedLayoutTemplates, type LocalizedLayoutTemplate } from '@/lib/layout-spec-templates';
import { cn } from '@/lib/utils';

import { LayoutSketchCanvas, useLayoutDeleteKey } from './LayoutSketchCanvas';
import { LayoutSpecPreview } from './LayoutSpecPreview';
import { t as translate, useI18n } from '@/lib/i18n';
import {
  canGenerateLayoutSpec,
  generateLayoutSpec,
  LAYOUT_SPEC_MISSING_KEY_MESSAGE,
  type LayoutSpecGenerateHandle,
} from './layout-spec-ai-client';

const ASPECT_RATIO_OPTIONS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;

interface LayoutSpecDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 打开时带入的既有规范 */
  initialSpec?: LayoutSpec | null;
  /** 可选底图，手动框选时作为对齐参考 */
  backgroundImageUrl?: string;
  /** 默认画布比例（来自生图参数） */
  defaultAspectRatio?: string;
  /** 构图来源素材 id：从素材库带入时用于「存入素材库」直接更新原素材 */
  initialAssetId?: string;
  onConfirm: (spec: LayoutSpec) => void;
}

type BuildMode = 'ai' | 'sketch' | 'template';

function cloneSpec(spec: LayoutSpec | null | undefined, fallbackRatio?: string): LayoutSpec {
  if (!spec) return createEmptyLayoutSpec(fallbackRatio);
  return { ...spec, objects: spec.objects.map((item) => ({ ...item, box: { ...item.box } })) };
}

/** 内部实现：只在 open 时挂载，状态由 props 初始值直接构造 */
function LayoutSpecDialogBody({
  initialSpec,
  backgroundImageUrl,
  defaultAspectRatio,
  initialAssetId,
  onConfirm,
  onCancel,
}: {
  initialSpec?: LayoutSpec | null;
  backgroundImageUrl?: string;
  defaultAspectRatio?: string;
  initialAssetId?: string;
  onConfirm: (spec: LayoutSpec) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<BuildMode>(() =>
    initialSpec && initialSpec.objects.length > 0 ? 'sketch' : 'ai',
  );
  const [spec, setSpec] = useState<LayoutSpec>(() => cloneSpec(initialSpec, defaultAspectRatio));
  const [selectedId, setSelectedId] = useState('');
  // 供异步回调（AI onDone）读取最新构图，避免闭包捕获旧值
  const specRef = useRef(spec);

  // AI 生成
  const [intent, setIntent] = useState('');
  const [rawOutput, setRawOutput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const generateHandleRef = useRef<LayoutSpecGenerateHandle | null>(null);

  // 素材库
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);

  // 右上角悬浮预览窗（可折叠）
  const [previewOpen, setPreviewOpen] = useState(true);
  // 待替换的构图：AI 生成 / 模板导入 / 素材导入产出，已有内容时先确认
  const [pendingSpec, setPendingSpec] = useState<LayoutSpec | null>(null);
  // 当前构图的来源素材（从素材库导入时记录，再次保存走更新而不是新建）
  const [sourceAssetId, setSourceAssetId] = useState(initialAssetId || '');
  const [pendingSourceAssetId, setPendingSourceAssetId] = useState('');

  const aspectRatio = spec.aspectRatio || defaultAspectRatio || '1:1';

  useEffect(() => {
    specRef.current = spec;
  }, [spec]);

  const setObjects = useCallback((objects: LayoutObject[]) => {
    setSpec((prev) => ({ ...prev, objects, relations: deriveLayoutRelations(objects) }));
  }, []);

  const handleDeleteObject = useCallback((id: string) => {
    setSpec((prev) => {
      const objects = prev.objects.filter((item) => item.id !== id);
      return { ...prev, objects, relations: deriveLayoutRelations(objects) };
    });
    setSelectedId((prev) => (prev === id ? '' : prev));
  }, []);

  useLayoutDeleteKey(selectedId || undefined, handleDeleteObject);

  const handleRenameObject = useCallback((id: string, label: string) => {
    setSpec((prev) => ({
      ...prev,
      objects: prev.objects.map((item) => (item.id === id ? { ...item, label } : item)),
    }));
  }, []);

  const handleAddObject = useCallback(() => {
    setSpec((prev) => {
      const objects: LayoutObject[] = [
        ...prev.objects,
        {
          id: nextLayoutObjectId(prev.objects),
          label: nextLayoutLabel(prev.objects),
          box: { x: 0.35, y: 0.35, w: 0.3, h: 0.3 },
        },
      ];
      return { ...prev, objects, relations: deriveLayoutRelations(objects) };
    });
  }, []);

  const handleAspectRatioChange = useCallback((next: string) => {
    setSpec((prev) => ({ ...prev, aspectRatio: next }));
  }, []);

  /** 已有内容时先征求替换确认，空构图则直接应用；fromAssetId 记录构图来源素材 */
  const applySpecOrConfirm = useCallback((next: LayoutSpec, fromAssetId = '') => {
    if (isLayoutSpecEmpty(specRef.current)) {
      setSpec(next);
      setSelectedId('');
      setMode('sketch');
      setSourceAssetId(fromAssetId);
      return;
    }
    setPendingSpec(next);
    setPendingSourceAssetId(fromAssetId);
  }, []);

  const handleReplaceConfirm = useCallback(() => {
    if (!pendingSpec) return;
    setSpec(pendingSpec);
    setSelectedId('');
    setMode('sketch');
    setSourceAssetId(pendingSourceAssetId);
    setPendingSpec(null);
  }, [pendingSourceAssetId, pendingSpec]);

  const handleReplaceCancel = useCallback(() => {
    setPendingSpec(null);
    setPendingSourceAssetId('');
  }, []);

  const handleGenerate = useCallback(() => {
    const trimmed = intent.trim();
    if (!trimmed || generating) return;

    if (!canGenerateLayoutSpec()) {
      setGenerateError(LAYOUT_SPEC_MISSING_KEY_MESSAGE);
      return;
    }

    generateHandleRef.current?.abort();
    setRawOutput('');
    setGenerateError(null);
    setGenerating(true);

    let buffer = '';
    generateHandleRef.current = generateLayoutSpec(trimmed, {
      onDelta(token) {
        buffer += token;
        setRawOutput(buffer);
      },
      onDone(fullText) {
        const text = fullText?.trim() ? fullText : buffer;
        setRawOutput(text);
        setGenerating(false);
        const parsed = parseLayoutSpec(text);
        if (!parsed) {
          setGenerateError(translate('layoutSpec.invalidJsonError'));
          return;
        }
        applySpecOrConfirm({ ...parsed, aspectRatio: parsed.aspectRatio || aspectRatio });
      },
      onError(err) {
        setGenerating(false);
        setGenerateError(err.message);
      },
    });
  }, [applySpecOrConfirm, aspectRatio, generating, intent]);

  const handleGenerateCancel = useCallback(() => {
    generateHandleRef.current?.abort();
    generateHandleRef.current = null;
    setGenerating(false);
  }, []);

  const handleApplyTemplate = useCallback((template: LocalizedLayoutTemplate) => {
    applySpecOrConfirm(cloneSpec(template.spec, aspectRatio));
  }, [applySpecOrConfirm, aspectRatio]);

  const handleAssetConfirm = useCallback((asset: TextAsset) => {
    const parsed = parseLayoutSpec(asset.content);
    if (!parsed) {
      dispatchImageActionToast(translate('layoutSpec.invalidJsonError'), 'error');
      return;
    }
    applySpecOrConfirm(parsed, asset.id);
  }, [applySpecOrConfirm]);

  const handleSaveAsset = useCallback(async () => {
    if (isLayoutSpecEmpty(spec)) {
      dispatchImageActionToast(translate('layoutSpec.needOneObject'), 'error');
      return;
    }
    const content = stringifyLayoutSpec(spec);
    try {
      if (sourceAssetId) {
        // 来源素材还在：直接更新原素材内容，避免同一构图在素材库里堆出多份
        await updateTextAssetContent(sourceAssetId, content);
        dispatchImageActionToast(translate('layoutSpec.updatedSourceAsset'), 'success');
        return;
      }
      const saved = await addTextAsset({
        content,
        sourceKind: 'layout',
        sourceLabel: translate('layoutSpec.sourceLabel'),
      });
      setSourceAssetId(saved.id);
      dispatchImageActionToast(translate('layoutSpec.savedToAssets'), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : translate('layoutSpec.saveFailed'), 'error');
    }
  }, [sourceAssetId, spec]);

  const handleConfirm = useCallback(() => {
    if (isLayoutSpecEmpty(spec)) {
      dispatchImageActionToast(translate('layoutSpec.needOneObject'), 'error');
      return;
    }
    onConfirm(spec);
  }, [onConfirm, spec]);

  const { locale, t } = useI18n();
  const templates = getLocalizedLayoutTemplates(locale);
  const empty = isLayoutSpecEmpty(spec);

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">{t('layoutSpec.aspectRatio')}</span>
        <div className="flex flex-wrap gap-1">
          {ASPECT_RATIO_OPTIONS.map((option) => (
            <Button
              key={option}
              type="button"
              size="xs"
              variant={aspectRatio === option ? 'default' : 'outline'}
              onClick={() => handleAspectRatioChange(option)}
            >
              {option}
            </Button>
          ))}
        </div>
      </div>

      <Tabs value={mode} onValueChange={(value) => setMode(value as BuildMode)} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="self-start">
          <TabsTrigger value="ai">
            <Sparkles className="mr-1 size-3.5" />
            {t('layoutSpec.tabAi')}
          </TabsTrigger>
          <TabsTrigger value="sketch">
            <LayoutTemplate className="mr-1 size-3.5" />
            {t('layoutSpec.tabManual')}
          </TabsTrigger>
          <TabsTrigger value="template">
            <LayoutTemplate className="mr-1 size-3.5" />
            {t('layoutSpec.tabTemplate')}
          </TabsTrigger>
        </TabsList>

        <div className="relative mt-3 flex min-h-0 flex-1">
          <div
            className={cn(
              'flex min-h-0 flex-1 flex-col',
              mode === 'sketch' ? 'overflow-hidden' : 'overflow-y-auto',
              mode !== 'sketch' && previewOpen && 'md:pr-[21rem]',
            )}
          >
            <TabsContent value="ai" className="mt-0 flex flex-col gap-2">
              <Textarea
                value={intent}
                onChange={(event) => setIntent(event.target.value)}
                placeholder={t('layoutSpec.intentPlaceholder')}
                rows={4}
                className="field-sizing-fixed resize-none"
              />
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" onClick={handleGenerate} disabled={!intent.trim() || generating}>
                  {generating ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Sparkles className="mr-1 size-3.5" />}
                  {generating ? t('layoutSpec.generating') : t('layoutSpec.generate')}
                </Button>
                {generating && (
                  <Button type="button" size="sm" variant="ghost" onClick={handleGenerateCancel}>
                    {t('layoutSpec.abort')}
                  </Button>
                )}
                {generateError && (
                  <span className="flex items-center gap-1 text-xs text-destructive">
                    <AlertCircle className="size-3.5 shrink-0" />
                    {generateError}
                  </span>
                )}
              </div>
              {rawOutput && (
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-2 text-[11px] leading-relaxed text-muted-foreground">
                  {rawOutput}
                </pre>
              )}
            </TabsContent>

            <TabsContent value="sketch" className="mt-0 flex min-h-0 flex-1 flex-col gap-2">
              <LayoutSketchCanvas
                objects={spec.objects}
                aspectRatio={aspectRatio}
                backgroundImageUrl={backgroundImageUrl}
                selectedId={selectedId}
                onChange={setObjects}
                onSelect={setSelectedId}
                className="min-h-0 flex-1"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" size="xs" variant="outline" onClick={handleAddObject}>
                  <Plus className="mr-1 size-3" />
                  {t('layoutSpec.addObject')}
                </Button>
                <span className="text-[11px] text-muted-foreground">
                  {t('layoutSpec.manualHelp')}
                </span>
              </div>
            </TabsContent>

            <TabsContent value="template" className="mt-0 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t('layoutSpec.builtinTemplates')}</span>
                <Button type="button" size="xs" variant="outline" onClick={() => setAssetPickerOpen(true)}>
                  {t('layoutSpec.importFromAssets')}
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => handleApplyTemplate(template)}
                    className={cn(
                      'rounded-lg border border-border bg-card p-2.5 text-left transition-colors',
                      'hover:border-primary/60 hover:bg-muted',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{template.title}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {template.category}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{template.description}</p>
                  </button>
                ))}
              </div>
            </TabsContent>
          </div>

          {/* 右上角悬浮预览窗：默认展开，可折叠，不占用框选画布空间 */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-end px-1 md:inset-x-auto md:right-0 md:w-80">
            <div className="pointer-events-auto flex max-h-[min(70dvh,32rem)] w-full flex-col overflow-hidden rounded-lg border border-border bg-popover/95 shadow-lg backdrop-blur-sm md:w-80">
              <button
                type="button"
                onClick={() => setPreviewOpen((prev) => !prev)}
                className="flex shrink-0 items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-muted"
                aria-expanded={previewOpen}
              >
                <span className="truncate text-xs font-medium text-muted-foreground">
                  {!previewOpen && spec.objects.length > 0
                    ? t('layoutSpec.previewWithCount', { count: spec.objects.length })
                    : t('layoutSpec.previewAndPrompt')}
                </span>
                {previewOpen
                  ? <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" />
                  : <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
              </button>

              {previewOpen && (
                <div className="min-h-0 flex-1 overflow-y-auto border-t border-border/60 p-2.5">
                  <LayoutSpecPreview spec={spec} />

                  {spec.objects.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground">{t('layoutSpec.objectList')}</span>
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-border">
                        {spec.objects.map((object, index) => (
                          <div
                            key={object.id}
                            className={cn(
                              'flex items-center gap-1.5 border-b border-border/60 px-2 py-1 last:border-b-0',
                              object.id === selectedId ? 'bg-muted' : '',
                            )}
                            onClick={() => setSelectedId(object.id)}
                          >
                            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: getLayoutBoxColor(index) }} />
                            <Input
                              value={object.label}
                              onChange={(event) => handleRenameObject(object.id, event.target.value)}
                              className="h-6 flex-1 rounded-md border border-transparent bg-transparent px-1 text-xs shadow-none transition-colors hover:border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-xs"
                            />
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleDeleteObject(object.id);
                              }}
                              aria-label={t('layoutSpec.deleteObject', { label: object.label })}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </Tabs>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" size="sm" variant="ghost" onClick={() => void handleSaveAsset()} disabled={empty}>
          <Save className="mr-1 size-3.5" />
          {sourceAssetId ? t('layoutSpec.updateSourceAsset') : t('layoutSpec.saveToAssets')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="button" size="sm" onClick={handleConfirm} disabled={empty}>
          <Check className="mr-1 size-3.5" />
          {t('layoutSpec.apply')}
        </Button>
      </div>

      <AgentTextAssetPickerDialog
        open={assetPickerOpen}
        onOpenChange={setAssetPickerOpen}
        onConfirm={handleAssetConfirm}
        sourceKindFilter="layout"
      />

      {pendingSpec && (
        <ConfirmDialog
          title={t('layoutSpec.replaceTitle')}
          message={t('layoutSpec.replaceMessage', { count: spec.objects.length })}
          confirmText={t('layoutSpec.replaceConfirm')}
          cancelText={t('common.cancel')}
          onConfirm={handleReplaceConfirm}
          onCancel={handleReplaceCancel}
        />
      )}
    </>
  );
}

export function LayoutSpecDialog({
  open,
  onOpenChange,
  initialSpec,
  backgroundImageUrl,
  defaultAspectRatio,
  initialAssetId,
  onConfirm,
}: LayoutSpecDialogProps) {
  const { t } = useI18n();
  const handleConfirm = useCallback(
    (spec: LayoutSpec) => {
      onConfirm(spec);
      onOpenChange(false);
    },
    [onConfirm, onOpenChange],
  );

  const handleCancel = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-none flex-col overflow-hidden sm:inset-0 sm:h-[100dvh] sm:max-h-none sm:w-full sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayoutTemplate className="size-4" />
            {t('layoutSpec.title')}
          </DialogTitle>
          <DialogDescription>
            {t('layoutSpec.description')}
          </DialogDescription>
        </DialogHeader>

        {/* DialogContent 在关闭时不渲染子树，因此每次打开都是全新挂载，状态天然重置 */}
        <LayoutSpecDialogBody
          initialSpec={initialSpec}
          backgroundImageUrl={backgroundImageUrl}
          defaultAspectRatio={defaultAspectRatio}
          initialAssetId={initialAssetId}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
        />
      </DialogContent>
    </Dialog>
  );
}
