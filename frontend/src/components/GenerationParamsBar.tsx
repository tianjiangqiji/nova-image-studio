'use client';

import { ComposerModelPicker, ComposerSettings } from '@/components/workspace/ComposerControls';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useModelRegistrySync } from '@/hooks/use-model-registry-sync';
import { Check, Copy, Maximize, RectangleHorizontal, Sparkles, Thermometer } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CustomSizeDialog } from '@/components/CustomSizeDialog';
import { GptImageAdvancedParamsControl } from '@/components/GptImageAdvancedParamsControl';
import { cn } from '@/lib/utils';
import { MODEL_OPTIONS, type ModelId } from '@/lib/gemini-config';
import {
  getAspectRatioOptions,
  getCustomSizeMaxSide,
  getGptImageAdvancedParamsForModel,
  getOutputSizeLabel,
  getSizeOptions,
  getSupportsTemperature,
  normalizeCustomImageSize,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  sanitizeLayoutForModel,
  supportsAutoLayout,
  supportsBanana3Features,
  supportsCustomSize,
  supportsGptImageAdvancedParams,
  PARALLEL_COUNT_VALUES,
  type Banana3Feature,
  type GptImageAdvancedParams,
  type ParallelCount,
} from '@/lib/model-capabilities';
import type { OutputSize, AspectRatio } from '@/lib/job-store';
import { useI18n } from '@/lib/i18n';

export type GenerationParamsValue = {
  model: ModelId;
  outputSize: OutputSize;
  customSize?: string;
  aspectRatio: AspectRatio;
  temperature: number;
  parallelCount: ParallelCount;
  gptImageAdvancedParams: GptImageAdvancedParams;
  banana3Feature?: Banana3Feature;
};

type ButtonSize = 'xs' | 'sm';

interface GenerationParamsBarProps {
  children?: ReactNode;
  value: GenerationParamsValue;
  onChange: (patch: Partial<GenerationParamsValue>) => void;
  size?: ButtonSize;
  className?: string;
}

/**
 * 共享的「模型 + 生成参数」控件条（自宿主 TextToImageForm 抽取）。受控：对外只发最终 patch，
 * 模型/分辨率联动级联在内部完成。文生图与无限画布编排节点共用，保证展示一致并支持自定义分辨率。
 */
export function GenerationParamsBar({ children, value, onChange, size = 'xs', className }: GenerationParamsBarProps) {
  useModelRegistrySync(); // 模型注册表更新时重渲染（MODEL_OPTIONS 就地替换，引用不变）
  const { t } = useI18n();
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [sizePopoverOpen, setSizePopoverOpen] = useState(false);
  const [aspectPopoverOpen, setAspectPopoverOpen] = useState(false);
  const [parallelPopoverOpen, setParallelPopoverOpen] = useState(false);
  const [temperaturePopoverOpen, setTemperaturePopoverOpen] = useState(false);
  const [customSizeDialogOpen, setCustomSizeDialogOpen] = useState(false);

  useEffect(() => () => {
    setModelPopoverOpen(false);
    setSizePopoverOpen(false);
    setAspectPopoverOpen(false);
    setParallelPopoverOpen(false);
    setTemperaturePopoverOpen(false);
  }, []);

  const model = value.model;
  const activeBanana3Feature = supportsBanana3Features(model) ? normalizeBanana3Feature(value.banana3Feature) : 'standard';
  const isBanana3Upscale = activeBanana3Feature === 'upscale';
  const allSizeOptions = getSizeOptions(model);
  const sizeOptions = isBanana3Upscale
    ? allSizeOptions.filter((option) => option.value === '2K' || option.value === '4K' || option.value === '8K')
    : allSizeOptions;
  const aspectRatioOptions = getAspectRatioOptions(model, value.outputSize);
  const supportsTemperature = getSupportsTemperature(model);
  const supportsAdvancedParams = supportsGptImageAdvancedParams(model);
  const autoLayoutAvailable = supportsAutoLayout(model) && !isBanana3Upscale;
  const autoLayoutLocked = autoLayoutAvailable && value.outputSize === 'auto';
  const showSizeControl = model !== 'gpt-image-2';
  const customSizeAvailable = supportsCustomSize(model) && !autoLayoutLocked && !isBanana3Upscale;
  const customSizeMaxSide = getCustomSizeMaxSide(model) || 2048;
  const displaySizeLabel = value.customSize || getOutputSizeLabel(value.outputSize);
  const handleModelChange = (newModel: ModelId) => {
    const nextGpt = getGptImageAdvancedParamsForModel(newModel, value.gptImageAdvancedParams);
    const nextFeature = supportsBanana3Features(newModel) ? normalizeBanana3Feature(value.banana3Feature) : 'standard';
    const sanitized = sanitizeLayoutForModel(newModel, value.outputSize, value.aspectRatio);
    const nextOutputSize = nextFeature === 'upscale' ? normalizeBanana3UpscaleSize(sanitized.outputSize) : sanitized.outputSize;
    const nextCustomSize = supportsCustomSize(newModel) && nextOutputSize !== 'auto'
      ? normalizeCustomImageSize(value.customSize, getCustomSizeMaxSide(newModel))
      : undefined;
    onChange({
      model: newModel,
      outputSize: nextOutputSize,
      customSize: nextCustomSize,
      aspectRatio: sanitized.aspectRatio,
      gptImageAdvancedParams: nextGpt,
      banana3Feature: nextFeature,
    });
  };

  const handleSizeChange = (newSize: OutputSize) => {
    const aspectOptions = getAspectRatioOptions(model, newSize);
    const nextAspectRatio: AspectRatio = aspectOptions.find(a => a.value === value.aspectRatio) ? value.aspectRatio : (aspectOptions[0]?.value || '1:1');
    onChange({ outputSize: newSize, customSize: undefined, aspectRatio: nextAspectRatio });
    setTimeout(() => setSizePopoverOpen(false), 0);
  };

  const handleAutoLayoutChange = (enabled: boolean) => {
    if (enabled) {
      onChange({ outputSize: 'auto', aspectRatio: 'auto', customSize: undefined });
      setSizePopoverOpen(false);
      setAspectPopoverOpen(false);
      return;
    }
    onChange({ outputSize: '1K', aspectRatio: '1:1' });
  };

  const handleAspectRatioChange = (newRatio: AspectRatio) => {
    onChange({ aspectRatio: newRatio, customSize: undefined });
    setTimeout(() => setAspectPopoverOpen(false), 0);
  };

  const handleParallelCountChange = (count: ParallelCount) => {
    onChange({ parallelCount: count });
    setTimeout(() => setParallelPopoverOpen(false), 0);
  };

  const options = (
    <div className="max-h-[55dvh] overflow-y-auto p-1">
          {MODEL_OPTIONS.map((option) => (
            <button
              key={option.value}
              title={option.label}
              onClick={() => {
                handleModelChange(option.value);
                setTimeout(() => setModelPopoverOpen(false), 0);
              }}
              className={cn('w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted', model === option.value && 'bg-muted font-medium')}
            >
              {option.label}
            </button>
          ))}
    </div>
  );
  const params = (
    <div className={children ? 'studio-settings-grid' : 'contents'}>
      {autoLayoutAvailable && (
        <button
          type="button"
          onClick={() => handleAutoLayoutChange(!autoLayoutLocked)}
          className={cn(buttonVariants({ variant: 'outline', size }), 'gap-1', autoLayoutLocked && 'border-primary text-primary')}
          title={t('params.autoLayoutTitle')}
        >
          <span className={cn('flex h-3 w-3 items-center justify-center rounded-[3px] border', autoLayoutLocked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50')}>
            {autoLayoutLocked && <Check className="h-2.5 w-2.5" />}
          </span>
          <span className="text-[11px]">{t('params.auto')}</span>
        </button>
      )}

      {showSizeControl && (
        <Popover open={sizePopoverOpen && !autoLayoutLocked} onOpenChange={(open) => setSizePopoverOpen(autoLayoutLocked ? false : open)}>
          <PopoverTrigger className={cn(buttonVariants({ variant: 'outline', size }), 'gap-1')} title={autoLayoutLocked ? t('params.autoLockedSize') : t('params.outputResolution')} disabled={autoLayoutLocked}>
            <Maximize className="h-3 w-3" />
            <span className="text-[11px]">{displaySizeLabel}</span>
          </PopoverTrigger>
          <PopoverContent className="w-48 p-1" align="start">
            {sizeOptions.map((option) => (
              <button
                key={option.value}
                onClick={() => handleSizeChange(option.value)}
                className={cn('w-full text-left px-2.5 py-1.5 rounded-md text-sm hover:bg-muted', value.outputSize === option.value && !value.customSize && 'bg-muted font-medium')}
              >
                {option.label}
              </button>
            ))}
            {customSizeAvailable && (
              <button
                type="button"
                onClick={() => { setAspectPopoverOpen(false); setCustomSizeDialogOpen(true); }}
                className={cn('mt-1 flex w-full items-center gap-1.5 rounded-md border-t px-2.5 py-1.5 text-sm hover:bg-muted', value.customSize && 'bg-muted font-medium')}
              >
                <Maximize className="h-3.5 w-3.5" />
                {value.customSize ? t('params.customSizeWithVal', { size: value.customSize }) : t('params.customSize')}
              </button>
            )}
          </PopoverContent>
        </Popover>
      )}

      <Popover open={aspectPopoverOpen && !autoLayoutLocked && !isBanana3Upscale} onOpenChange={(open) => setAspectPopoverOpen(autoLayoutLocked || isBanana3Upscale ? false : open)}>
        <PopoverTrigger
          className={cn(buttonVariants({ variant: 'outline', size }), 'gap-1')}
          title={isBanana3Upscale ? t('params.upscaleLockedRatioTitle') : (autoLayoutLocked ? t('params.autoLockedRatio') : t('params.aspectRatio'))}
          disabled={autoLayoutLocked || isBanana3Upscale}
        >
          <RectangleHorizontal className="h-3 w-3" />
          <span className="text-[11px]">{isBanana3Upscale ? t('params.upscaleLockedRatio') : value.aspectRatio}</span>
        </PopoverTrigger>
        <PopoverContent className="w-52 p-1" align="start">
          <div className="grid grid-cols-2 gap-1">
            {aspectRatioOptions.map((option) => (
              <button
                key={option.value}
                onClick={() => handleAspectRatioChange(option.value)}
                className={cn('text-left px-2 py-1.5 rounded-md text-xs hover:bg-muted', value.aspectRatio === option.value && 'bg-muted font-medium')}
              >
                {option.value}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <Popover open={parallelPopoverOpen} onOpenChange={setParallelPopoverOpen}>
        <PopoverTrigger className={cn(buttonVariants({ variant: 'outline', size }), 'gap-1')} title={t('params.parallelCount')}>
          <Copy className="h-3 w-3" />
          <span className="text-[11px]">x{value.parallelCount}</span>
        </PopoverTrigger>
        <PopoverContent className="w-36 p-1" align="start">
          {PARALLEL_COUNT_VALUES.map((count) => (
            <button
              key={count}
              onClick={() => handleParallelCountChange(count as ParallelCount)}
              className={cn('flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-sm hover:bg-muted', value.parallelCount === count && 'bg-muted font-medium')}
            >
              {t('params.generateCount', { count })}
              {value.parallelCount === count && <Check className="h-3.5 w-3.5" />}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      {supportsAdvancedParams && (
        <GptImageAdvancedParamsControl value={value.gptImageAdvancedParams} onChange={(next) => onChange({ gptImageAdvancedParams: next })} model={value.model} variant="outline" size={size} />
      )}

      {supportsTemperature && (
        <Popover open={temperaturePopoverOpen} onOpenChange={setTemperaturePopoverOpen}>
          <PopoverTrigger className={cn(buttonVariants({ variant: 'outline', size }), 'gap-1')} title={t('params.temperatureTitle')}>
            <Thermometer className="h-3 w-3" />
            <span className="text-[11px]">{value.temperature.toFixed(2)}</span>
          </PopoverTrigger>
          <PopoverContent className="w-56" align="start">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">{t('params.temperature')}</label>
                <span className="text-sm text-muted-foreground">{value.temperature.toFixed(2)}</span>
              </div>
              <Slider value={[value.temperature]} onValueChange={(v) => onChange({ temperature: v[0] })} min={0} max={2} step={0.01} className="w-full" />
              <div className="flex justify-between gap-2">
                <Button variant="outline" size="xs" onClick={() => onChange({ temperature: 0 })} className="flex-1">{t('params.tempPrecise')}</Button>
                <Button variant="outline" size="xs" onClick={() => onChange({ temperature: 1 })} className="flex-1">{t('params.tempBalanced')}</Button>
                <Button variant="outline" size="xs" onClick={() => onChange({ temperature: 2 })} className="flex-1">{t('params.tempCreative')}</Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );

  return (
    <>
      {children ? (
        <>
          <ComposerModelPicker title={t('params.selectModel')} label={MODEL_OPTIONS.find(option => option.value === model)?.label || t('params.selectModel')} open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
            {options}
          </ComposerModelPicker>
          <ComposerSettings inline={<>{params}{children}</>}>
            {params}
            {children}
          </ComposerSettings>
        </>
      ) : (
        <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <Popover modal={false} open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
        <PopoverTrigger
          className={cn(buttonVariants({ variant: 'outline', size }), 'max-w-full min-w-0 gap-1')}
          title={MODEL_OPTIONS.find(o => o.value === model)?.label || t('params.selectModel')}
        >
          <Sparkles className="h-3 w-3 shrink-0" />
          <span className="min-w-0 truncate text-[11px]">{MODEL_OPTIONS.find(o => o.value === model)?.label}</span>
        </PopoverTrigger>
        <PopoverContent className="max-h-72 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto p-1" align="start">
          {options}
        </PopoverContent>
      </Popover>
          {params}
        </div>
      )}
      <CustomSizeDialog open={customSizeDialogOpen} value={value.customSize} maxSide={customSizeMaxSide} onOpenChange={setCustomSizeDialogOpen} onApply={(cs) => onChange({ customSize: cs })} />
    </>
  );
}
