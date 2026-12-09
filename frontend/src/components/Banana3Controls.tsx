'use client';

import { Layers, Sparkles } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import {
  normalizeBanana3Feature,
  supportsBanana3Features,
  supportsNativeSvgOutput,
  type Banana3Feature,
  type GptImageBackground,
  type GptImageOutputFormat,
} from '@/lib/model-capabilities';

export interface Banana3ControlsProps {
  model: string;
  outputFormat: GptImageOutputFormat;
  banana3Feature: Banana3Feature;
  gptImageBackground?: GptImageBackground;
  hasReferenceImages?: boolean;
  compact?: boolean;
  showHint?: boolean;
  disabled?: boolean;
  onOutputFormatChange: (format: 'png' | 'svg') => void;
  onBanana3FeatureChange: (feature: Banana3Feature) => void;
  onBackgroundChange?: (bg: GptImageBackground) => void;
  onResetOutputSizeForUpscale?: () => void;
}

/**
 * Shared controls for SVG vector output (GPT Image 2.6 + Banana 3) and
 * Banana 3 exclusive capabilities (lossless upscale, transparent background, multi-layer).
 */
export function Banana3Controls({
  model,
  outputFormat,
  banana3Feature,
  gptImageBackground,
  hasReferenceImages = false,
  compact = false,
  showHint = true,
  disabled = false,
  onOutputFormatChange,
  onBanana3FeatureChange,
  onBackgroundChange,
  onResetOutputSizeForUpscale,
}: Banana3ControlsProps) {
  const { t } = useI18n();
  const svgSupported = supportsNativeSvgOutput(model);
  const banana3Supported = supportsBanana3Features(model);
  if (!svgSupported && !banana3Supported) return null;

  const activeFeature = banana3Supported ? normalizeBanana3Feature(banana3Feature) : 'standard';
  const isSvg = svgSupported && outputFormat === 'svg';
  const isUpscale = activeFeature === 'upscale';
  const isTransparent = activeFeature === 'transparent' || (!isSvg && !isUpscale && activeFeature === 'standard' && gptImageBackground === 'transparent' && banana3Supported);
  const isMultiLayer = activeFeature === 'multi-layer';

  const handleSvgToggle = (checked: boolean) => {
    if (disabled) return;
    if (checked) {
      onOutputFormatChange('svg');
      if (activeFeature !== 'standard') onBanana3FeatureChange('standard');
      return;
    }
    onOutputFormatChange('png');
  };

  const handleUpscaleToggle = (checked: boolean) => {
    if (disabled || !banana3Supported) return;
    if (checked) {
      if (outputFormat !== 'png') onOutputFormatChange('png');
      if (gptImageBackground === 'transparent') onBackgroundChange?.('auto');
      onBanana3FeatureChange('upscale');
      onResetOutputSizeForUpscale?.();
      return;
    }
    onBanana3FeatureChange('standard');
  };

  const handleTransparentToggle = () => {
    if (disabled || !banana3Supported) return;
    if (isTransparent) {
      onBanana3FeatureChange('standard');
      onBackgroundChange?.('auto');
      return;
    }
    if (outputFormat !== 'png') onOutputFormatChange('png');
    onBanana3FeatureChange('transparent');
    onBackgroundChange?.('transparent');
  };

  const handleMultiLayerToggle = () => {
    if (disabled || !banana3Supported) return;
    if (isMultiLayer) {
      onBanana3FeatureChange('standard');
      return;
    }
    if (outputFormat !== 'png') onOutputFormatChange('png');
    if (gptImageBackground === 'transparent') onBackgroundChange?.('auto');
    onBanana3FeatureChange('multi-layer');
  };

  const hint = (() => {
    if (!showHint || !banana3Supported) return null;
    if (isUpscale) {
      return {
        tone: hasReferenceImages ? 'info' : 'warn',
        text: hasReferenceImages ? t('imageGen.banana3UpscaleHint') : `${t('imageGen.banana3UpscaleHint')} ${t('imageGen.banana3UpscaleNeedRef')}`,
      };
    }
    if (isSvg) return { tone: 'info', text: t('imageGen.banana3SvgHint') };
    if (isTransparent) return { tone: 'info', text: t('imageGen.banana3TransparentHint') };
    if (isMultiLayer) return { tone: 'info', text: t('imageGen.banana3MultiLayerHint') };
    return null;
  })();

  return (
    <div className={cn('flex flex-col gap-1.5', compact && 'gap-1')}>
      <div className="flex flex-wrap items-center gap-2">
        {svgSupported && (
          <label className={cn('flex h-6 items-center gap-1.5 whitespace-nowrap px-1 text-[11px] text-foreground', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}>
            <Switch
              size="sm"
              variant="neutral"
              checked={isSvg}
              disabled={disabled}
              onCheckedChange={handleSvgToggle}
              aria-label={t('imageGen.svgAriaLabel')}
            />
            {t('imageGen.svgAriaLabel')}
          </label>
        )}

        {banana3Supported && (
          <>
            <label className={cn('flex h-6 items-center gap-1.5 whitespace-nowrap px-1 text-[11px] text-foreground', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}>
              <Switch
                size="sm"
                variant="neutral"
                checked={isUpscale}
                disabled={disabled}
                onCheckedChange={handleUpscaleToggle}
                aria-label={t('imageGen.banana3UpscaleAria')}
              />
              {t('imageGen.banana3Upscale')}
            </label>

            <button
              type="button"
              disabled={disabled}
              aria-pressed={isTransparent}
              onClick={handleTransparentToggle}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                isTransparent
                  ? 'border-primary/60 bg-primary/10 font-medium text-primary'
                  : 'border-border/70 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              <Sparkles className="h-3 w-3" />
              {t('imageGen.banana3Transparent')}
            </button>

            <button
              type="button"
              disabled={disabled}
              aria-pressed={isMultiLayer}
              onClick={handleMultiLayerToggle}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                isMultiLayer
                  ? 'border-primary/60 bg-primary/10 font-medium text-primary'
                  : 'border-border/70 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              <Layers className="h-3 w-3" />
              {t('imageGen.banana3MultiLayer')}
            </button>
          </>
        )}
      </div>

      {hint && (
        <div
          role="status"
          className={cn(
            'rounded-lg border px-2.5 py-1.5 text-[11px] leading-relaxed',
            hint.tone === 'warn'
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border-border/60 bg-muted/40 text-muted-foreground',
          )}
        >
          {hint.text}
        </div>
      )}
    </div>
  );
}
