'use client';

import { useSyncExternalStore } from 'react';
import { Plus, Settings2, X } from 'lucide-react';
import { PromptReferenceEditor } from '@/components/PromptReferenceEditor';
import { Button, buttonVariants } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { getPluginJobsServerSnapshot, getPluginJobsSnapshot, subscribePluginJobs } from '@/lib/plugin-job-store';
import { visibleOptions, type FieldValues, type PluginField, type PluginShot } from '@/lib/plugin-schema';
import type { PromptReference } from '@/lib/prompt-references';

const inputStyle = 'w-full min-w-0 rounded-lg border border-input bg-background px-2.5 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

function TaskIdInput({ pluginId, model, field, value, onChange }: {
  pluginId: string;
  model: string | null;
  field: PluginField;
  value: string;
  onChange: (value: string) => void;
}) {
  const { locale } = useI18n();
  const jobs = useSyncExternalStore(subscribePluginJobs, getPluginJobsSnapshot, getPluginJobsServerSnapshot);
  const choices = jobs.filter(job => job.pluginId === pluginId && job.model === model && job.status === 'completed')
    .flatMap(job => job.assets?.flatMap(asset => asset.taskId ? [{ id: asset.taskId, prompt: job.prompt }] : []) ?? []);
  return (
    <div className="grid gap-1.5">
      {field.label}
      {choices.length > 0 && (
        <select className={inputStyle} aria-label={locale === 'en' ? 'Previous video' : '历史视频'}
          value={choices.some(item => item.id === value) ? value : ''} onChange={event => onChange(event.target.value)}>
          <option value="">{locale === 'en' ? 'Select a previous video' : '选择历史视频'}</option>
          {choices.map(item => <option key={item.id} value={item.id}>{item.prompt.slice(0, 32)} · {item.id}</option>)}
        </select>
      )}
      <input className={inputStyle} aria-label={field.label} placeholder={field.placeholder} value={value} onChange={event => onChange(event.target.value)} />
    </div>
  );
}

function ShotList({ field, shots, seconds, references, onChange }: {
  field: PluginField;
  shots: PluginShot[];
  seconds: number;
  references: PromptReference[];
  onChange: (value: PluginShot[]) => void;
}) {
  const { locale } = useI18n();
  const english = locale === 'en';
  const scenes = field.type === 'scenes';
  const last = shots.at(-1);
  const nextTime = scenes ? field.min! : last ? Math.min(Math.floor(last.time) + 1, seconds - 0.1) : 0;
  const full = (typeof field.maxCount === 'number' && shots.length >= field.maxCount) || (!scenes && last && nextTime <= last.time);
  const update = (index: number, patch: Partial<PluginShot>) => onChange(shots.map((item, position) => position === index ? { ...item, ...patch } : item));
  return (
    <div className="grid min-w-0 gap-3">
      <p className="text-muted-foreground">{scenes
        ? `${shots.length}${field.maxCount ? `/${field.maxCount}` : ''} · ${field.min}–${field.max}s · ${english ? 'Total' : '共'} ${shots.reduce((total, shot) => total + shot.time, 0)}s`
        : english ? `Increasing timestamps below ${seconds}s` : `时间点依次递增，须小于 ${seconds} 秒`}</p>
      {shots.map((shot, index) => (
        <div key={index} className="grid min-w-0 gap-1.5">
          <div className="flex items-center gap-2">
            <span className="flex-1">{field.label} {index + 1}</span>
            <input type="number" className={`${inputStyle} max-w-20 py-1`} aria-label={`${field.label} ${index + 1} (s)`}
              min={scenes ? field.min : 0} max={scenes ? field.max : seconds - 0.1} step={scenes ? 1 : 0.1}
              value={shot.time} onChange={event => update(index, { time: Number(event.target.value) })} />
            <span>{english ? 's' : '秒'}</span>
            <Button type="button" variant="ghost" size="icon-xs" disabled={field.required && shots.length === 1}
              aria-label={`${english ? 'Remove ' : '删除'}${field.label} ${index + 1}`} onClick={() => onChange(shots.filter((_, position) => position !== index))}>
              <X className="size-3.5" />
            </Button>
          </div>
          <PromptReferenceEditor ariaLabel={`${field.label} ${index + 1}`} value={shot.prompt} maxLength={field.maxLength}
            references={references} placeholder={english ? 'Describe the shot' : '描述镜头画面'}
            className={`${inputStyle} min-h-16`} onChange={prompt => update(index, { prompt })} />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={full}
        onClick={() => onChange([...shots, { prompt: '', time: nextTime }])}><Plus />{english ? 'Add ' : '添加'}{field.label}</Button>
    </div>
  );
}

export function SchemaAdvancedFields({ definitions, fields, scope, pluginId, model, references = [], onFieldChange, inline }: {
  definitions: PluginField[];
  fields: FieldValues;
  scope: Record<string, unknown>;
  pluginId: string;
  model: string | null;
  references?: PromptReference[];
  onFieldChange: (key: string, value: FieldValues[string]) => void;
  inline: boolean;
}) {
  const { locale } = useI18n();
  if (!definitions.length) return null;
  const controls = definitions.map(field => {
    const value = fields[field.key] ?? field.default ?? '';
    const change = (next: FieldValues[string]) => onFieldChange(field.key, next);
    if (field.type === 'switch') return (
      <label key={field.key} className="flex items-center justify-between gap-2">{field.label}
        <Switch size="sm" aria-label={field.label} checked={value === true} onCheckedChange={change} />
      </label>
    );
    if (field.type === 'scenes' || field.type === 'keyframes') return (
      <ShotList key={field.key} field={field} shots={Array.isArray(value) ? value : []} references={references}
        seconds={Number(fields[field.durationField!])} onChange={change} />
    );
    if (field.type === 'task-id') return (
      <TaskIdInput key={field.key} field={field} pluginId={pluginId} model={model} value={String(value)} onChange={change} />
    );
    const options = visibleOptions(field, scope);
    return (
      <label key={field.key} className="grid min-w-0 gap-1.5">{field.label}
        {field.options ? (
          <select className={inputStyle} value={String(value)} onChange={event => change(options[event.target.selectedIndex].value)}>
            {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ) : field.type === 'textarea' ? (
          <textarea rows={field.rows ?? 3} className={inputStyle} value={String(value)} maxLength={field.maxLength}
            placeholder={field.placeholder} onChange={event => change(event.target.value)} />
        ) : (
          <input className={inputStyle} type={field.type === 'integer' ? 'number' : 'text'} min={field.min} max={field.max}
            value={String(value)} placeholder={field.placeholder} maxLength={field.maxLength}
            onChange={event => change(field.type === 'integer' && event.target.value ? event.target.valueAsNumber : event.target.value)} />
        )}
      </label>
    );
  });
  if (inline) return <div className="mt-4 grid min-w-0 gap-3 border-t border-border pt-4 text-[13px]">{controls}</div>;
  const choice = definitions.find(field => field.options);
  const label = choice?.options?.find(item => item.value === fields[choice.key])?.label;
  return (
    <Popover>
      <PopoverTrigger className={`${buttonVariants({ variant: 'outline', size: 'xs' })} max-w-36 gap-1`}>
        <Settings2 className="size-3.5" /><span className="truncate text-[11px]">{label || (locale === 'en' ? 'Advanced' : '高级设置')}</span>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} data-canvas-no-zoom onPointerDown={event => event.stopPropagation()}
        className="grid max-h-[min(70dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw_-_1rem))] gap-3 overflow-y-auto p-4 text-xs">
        {controls}
      </PopoverContent>
    </Popover>
  );
}
