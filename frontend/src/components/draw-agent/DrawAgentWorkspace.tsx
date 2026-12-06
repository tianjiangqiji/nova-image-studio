'use client';

import { useCallback } from 'react';
import { Plus, Settings2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { useDrawAgent } from '@/hooks/use-draw-agent';
import type { DrawMode, DrawMotion } from '@/lib/draw-agent/types';
import { DrawChatPanel } from '@/components/draw-agent/DrawChatPanel';
import { DrawPreviewPanel } from '@/components/draw-agent/DrawPreviewPanel';

interface DrawAgentWorkspaceProps {
  wideMode?: boolean;
  onOpenSettings?: () => void;
}

const SVG_SIZES = [256, 512, 768, 1024];
const PIXEL_SIZES = [32, 64, 96, 128];

export function DrawAgentWorkspace({ wideMode = false, onOpenSettings }: DrawAgentWorkspaceProps) {
  const { t } = useI18n();
  const agent = useDrawAgent();
  const {
    settings, artifact, messages, running, live, liveSvg, livePixel, ask, finishMessage, stopReason,
    compactedCount, contextTokens, contextRatio, error, models, model, modelId,
    send, stop, reset, updateSettings, selectModel,
  } = agent;

  const handleSend = useCallback((text: string) => {
    void send(text);
  }, [send]);

  const handleQuickStart = useCallback((prompt: string, mode: DrawMode, motion: DrawMotion) => {
    updateSettings({ mode, motion });
    void send(prompt);
  }, [send, updateSettings]);

  const sizeOptions = settings.mode === 'pixel' ? PIXEL_SIZES : SVG_SIZES;
  const currentSize = settings.mode === 'pixel' ? settings.pixelSize : settings.svgWidth;

  const handleSizeChange = (size: number) => {
    if (settings.mode === 'pixel') updateSettings({ pixelSize: size });
    else updateSettings({ svgWidth: size, svgHeight: size });
  };

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', wideMode && 'xl:h-full')}>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-2 py-1.5">
        <div className="flex items-center gap-1 rounded-full bg-muted p-0.5">
          {(['svg', 'pixel'] as DrawMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              disabled={running}
              onClick={() => updateSettings({ mode })}
              className={cn(
                'rounded-full px-2.5 py-1 text-xs transition',
                settings.mode === mode ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground',
              )}
            >
              {mode === 'svg' ? t('drawAgent.modeSvg') : t('drawAgent.modePixel')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-full bg-muted p-0.5">
          {(['static', 'animated'] as DrawMotion[]).map((motion) => (
            <button
              key={motion}
              type="button"
              disabled={running}
              onClick={() => updateSettings({ motion })}
              className={cn(
                'rounded-full px-2.5 py-1 text-xs transition',
                settings.motion === motion ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground',
              )}
            >
              {motion === 'static' ? t('drawAgent.static') : t('drawAgent.animated')}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t('drawAgent.canvas')}
          <select
            value={currentSize}
            disabled={running}
            onChange={(event) => handleSizeChange(Number(event.target.value))}
            className="h-7 rounded-md border border-border bg-background px-1.5 text-xs text-foreground"
          >
            {sizeOptions.map((size) => (
              <option key={size} value={size}>
                {settings.mode === 'pixel' ? size + ' x ' + size : size + ' x ' + size}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-[160px] items-center gap-1.5 text-xs text-muted-foreground">
          {t('drawAgent.model')}
          <select
            value={modelId}
            disabled={running || models.length === 0}
            onChange={(event) => selectModel(event.target.value)}
            className="h-7 max-w-[220px] min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-xs text-foreground"
          >
            {models.length === 0 && <option value="">{t('drawAgent.noModelShort')}</option>}
            {models.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name || item.modelId}
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-1.5">
          {onOpenSettings && (
            <Button type="button" variant="ghost" size="sm" onClick={onOpenSettings}>
              <Settings2 className="size-3.5" />
              {t('drawAgent.openSettings')}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={reset} disabled={running}>
            <Plus className="size-3.5" />
            {t('drawAgent.newCanvas')}
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(340px,460px)]">
        <DrawChatPanel
          messages={messages}
          running={running}
          live={live}
          error={error}
          stopReason={stopReason}
          ask={ask}
          finishMessage={finishMessage}
          compactedCount={compactedCount}
          contextTokens={contextTokens}
          contextRatio={contextRatio}
          disabled={!model}
          onSend={handleSend}
          onStop={stop}
          onClear={reset}
          onQuickStart={handleQuickStart}
          className="min-h-[440px] lg:min-h-0"
        />
        <DrawPreviewPanel artifact={artifact} liveSvg={liveSvg} livePixel={livePixel} className="min-h-[360px] lg:min-h-0" />
      </div>

      {settings.motion === 'animated' && settings.mode === 'svg' && (
        <p className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
          <Sparkles className="size-3" />
          {t('drawAgent.animatedHint')}
        </p>
      )}
    </div>
  );
}
