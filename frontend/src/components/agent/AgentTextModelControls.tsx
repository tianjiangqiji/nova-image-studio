'use client';

import { useState } from 'react';
import { Bot, Brain, Check, ChevronDown } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { TextModelConfig } from '@/lib/nova-models';
import { getAgentReasoningEfforts, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

interface AgentTextModelControlsProps {
  models: TextModelConfig[];
  modelId: string;
  effectiveModel?: TextModelConfig;
  onModelChange: (id: string) => void;
  effort: AgentReasoningEffort;
  onEffortChange: (effort: AgentReasoningEffort) => void;
  disabled: boolean;
  onConfigure?: () => void;
}

const EFFORT_KEYS = { low: 'agent.effortLow', medium: 'agent.effortMedium', high: 'agent.effortHigh' } as const;

export function AgentTextModelControls({ models, modelId, effectiveModel, onModelChange, effort, onEffortChange, disabled, onConfigure }: AgentTextModelControlsProps) {
  const { t } = useI18n();
  const [modelOpen, setModelOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const efforts = effectiveModel ? getAgentReasoningEfforts(effectiveModel.protocol, effectiveModel.modelId) : [];
  const modelLabel = modelId ? effectiveModel?.name || modelId : effectiveModel?.name ? `${t('agent.textModelDefault')} · ${effectiveModel.name}` : t('agent.textModelDefault');
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Popover open={modelOpen} onOpenChange={setModelOpen}>
        <PopoverTrigger className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-8 min-w-0 max-w-[min(13rem,55vw)] gap-1.5 sm:max-w-[18rem]')} disabled={disabled} title={t('agent.textModelTitle')} aria-label={t('agent.textModelTitle')}>
          <Bot className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate text-xs">{modelLabel}</span>
          <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden />
        </PopoverTrigger>
        <PopoverContent side="top" align="start" collisionPadding={12} className="max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto p-1.5">
          <button type="button" aria-pressed={!modelId} className={cn('mb-1 flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted', !modelId && 'bg-muted font-medium')} onClick={() => { onModelChange(''); setModelOpen(false); }}>
            <span className="min-w-0 truncate">{t('agent.textModelDefault')}</span>
            {!modelId && <Check className="size-4 shrink-0 text-primary" />}
          </button>
          {models.map(model => (
            <button key={model.id} type="button" aria-pressed={modelId === model.id} title={model.modelId} onClick={() => { onModelChange(model.id); setModelOpen(false); }} className={cn('flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-muted', modelId === model.id && 'bg-muted')}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{model.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{model.modelId}</span>
              </span>
              {modelId === model.id && <Check className="size-4 shrink-0 text-primary" />}
            </button>
          ))}
          {models.length === 0 && <div className="space-y-2 px-2.5 py-2 text-xs text-muted-foreground"><p>{t('agent.textModelEmpty')}</p>{onConfigure && <Button size="sm" variant="outline" onClick={() => { setModelOpen(false); onConfigure(); }}>{t('agent.workbench.configureModels')}</Button>}</div>}
        </PopoverContent>
      </Popover>
      <Popover open={effortOpen} onOpenChange={setEffortOpen}>
        <PopoverTrigger className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-8 shrink-0 gap-1.5')} disabled={disabled || efforts.length === 0} title={efforts.length ? t('agent.reasoningEffortTitle') : t('agent.reasoningUnavailable')} aria-label={t('agent.reasoningEffortTitle')}>
          <Brain className="size-3.5 shrink-0" aria-hidden />
          <span className="text-xs">{t('agent.effortLabel')}{t(efforts.length ? EFFORT_KEYS[effort] : 'agent.effortDefault')}</span>
          <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden />
        </PopoverTrigger>
        <PopoverContent side="top" align="start" collisionPadding={12} className="w-40 p-1.5">
          {efforts.map(option => (
            <button key={option} type="button" aria-pressed={effort === option} onClick={() => { onEffortChange(option); setEffortOpen(false); }} className={cn('flex min-h-9 w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted', effort === option && 'bg-muted font-medium')}>
              {t(EFFORT_KEYS[option])}{effort === option && <Check className="size-4 shrink-0 text-primary" />}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}
