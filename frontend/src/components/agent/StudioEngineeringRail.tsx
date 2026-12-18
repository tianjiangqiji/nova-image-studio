'use client';

import { useEffect, useState } from 'react';
import { BookOpenText, Braces, ChevronRight, Copy, Database, Eraser, Images, MessageSquareText, ScrollText, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AgentRequestSnapshot } from '@/lib/agent-chat-client';
import { useI18n } from '@/lib/i18n';
import { getBuiltinSkills } from '@/lib/nova-skills';
import { cn } from '@/lib/utils';

export interface SystemContextSnapshot {
  instructions: string;
  tokens: number;
  images: number;
  messages: ReadonlyArray<{ id: string; role: string; text: string }>;
}

interface StudioEngineeringRailProps {
  onClose: () => void;
  onInsertPrompt: (prompt: string) => void;
  onClearContext: () => void;
  canClearContext: boolean;
  disabled?: boolean;
  systemContext?: SystemContextSnapshot;
  lastRequest?: AgentRequestSnapshot;
}

type RailTab = 'prompts' | 'context' | 'system';

const PROMPT_LAYERS = {
  'zh-CN': ['主体与任务', '场景与动作', '构图与镜头', '光线与材质', '风格与约束', '输出规格'],
  en: ['Subject and task', 'Scene and action', 'Composition and camera', 'Lighting and materials', 'Style and constraints', 'Output specification'],
};

const CONTEXT_LAYERS = {
  'zh-CN': ['系统指令与工具约束', '图片目录与识别结果', '按预算裁剪的会话历史', '用户消息与生成参数'],
  en: ['System instructions and tool constraints', 'Image catalog and descriptions', 'History fitted to token budget', 'User message and generation parameters'],
};

export function StudioEngineeringRail({ onClose, onInsertPrompt, onClearContext, canClearContext, disabled, systemContext, lastRequest }: StudioEngineeringRailProps) {
  const { locale, t } = useI18n();
  const english = locale === 'en';
  const [activeTab, setActiveTab] = useState<RailTab>('prompts');
  const [systemView, setSystemView] = useState<'current' | 'request'>('current');
  const [copied, setCopied] = useState(false);
  const recipes = getBuiltinSkills(locale).filter(skill => ['product-hero', 'cinematic-shot', 'character-sheet', 'campaign-poster'].includes(skill.slug));
  const tabs = [
    { id: 'prompts' as const, label: english ? 'Prompts' : '提示词', icon: BookOpenText },
    { id: 'context' as const, label: english ? 'Context' : '上下文', icon: Braces },
    { id: 'system' as const, label: english ? 'System' : '系统', icon: ScrollText },
  ];

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const copyContext = () => {
    const text = systemView === 'request' ? lastRequest?.body : systemContext && [systemContext.instructions, ...systemContext.messages.map(message => `${message.role}: ${message.text}`)].join('\n\n');
    if (text) void navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => {});
  };

  const selectSystemView = (view: 'current' | 'request') => {
    setSystemView(view);
    setCopied(false);
  };

  return (
    <>
      <button type="button" className="fixed inset-0 z-40 bg-black/45 lg:hidden" onClick={onClose} aria-label={english ? 'Close engineering panel' : '关闭工程面板'} />
      <aside aria-label={english ? 'Engineering panel' : '工程面板'} className={cn(
        'fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden border-l border-border/70 bg-card/95 shadow-2xl backdrop-blur-md sm:w-[340px] lg:inset-y-4 lg:right-4 lg:h-[calc(100dvh-2rem)] lg:w-[272px] lg:rounded-xl lg:border lg:bg-card/95',
        activeTab === 'system' && 'lg:w-[340px]'
      )}>
        <div className="flex items-center gap-1 border-b border-border/60 p-2">
          <div className="grid flex-1 grid-cols-3 gap-1">
            {tabs.map(tab => (
              <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className={cn('flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground', activeTab === tab.id && 'bg-muted font-medium text-foreground')}>
                <tab.icon className={cn('size-3.5', activeTab === tab.id && 'text-primary')} />{tab.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label={english ? 'Close panel' : '收起工程面板'} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted">
            <X className="size-3.5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {activeTab === 'prompts' && <>
            <p className="mb-4 flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-primary" />{english ? 'Prompt engineering' : '提示词工程'}</p>
            <div className="mb-5 space-y-1.5">
              {PROMPT_LAYERS[locale].map(layer => <div key={layer} className="flex items-center rounded-lg border border-border/70 bg-muted/35 px-2.5 py-2 text-xs">{layer}</div>)}
            </div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">{english ? 'Structured templates' : '结构化模板'}</p>
            <div className="space-y-2">
              {recipes.map(recipe => (
                <button key={recipe.id} type="button" disabled={disabled} onClick={() => { onInsertPrompt(recipe.promptTemplate); onClose(); }} className="group w-full rounded-xl border border-border/70 bg-muted/35 p-3 text-left hover:border-primary/40 hover:bg-primary/[0.06] disabled:opacity-50">
                  <span className="flex items-center gap-2 text-xs font-medium">{recipe.title}<ChevronRight className="ml-auto size-3.5 text-muted-foreground" /></span>
                  <span className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground">{recipe.promptTemplate}</span>
                </button>
              ))}
            </div>
          </>}
          {activeTab === 'context' && <>
            <p className="mb-4 flex items-center gap-2 text-sm font-semibold"><Database className="size-4 text-primary" />{english ? 'Context engineering' : '上下文工程'}</p>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: english ? 'Messages' : '消息', value: systemContext?.messages.length ?? 0, icon: MessageSquareText },
                { label: english ? 'Images' : '图片', value: systemContext?.images ?? 0, icon: Images },
                { label: 'Tokens', value: systemContext?.tokens ?? 0, icon: Braces },
              ].map(item => (
                <div key={item.label} className="rounded-xl border border-border/70 bg-muted/35 p-2 text-center">
                  <item.icon className="mx-auto size-3.5 text-muted-foreground" />
                  <p className="mt-1.5 break-all text-sm font-semibold tabular-nums">{item.value}</p>
                  <p className="text-[10px] text-muted-foreground">{item.label}</p>
                </div>
              ))}
            </div>
            <div className="my-4 rounded-xl border border-border/70 bg-muted/35 p-3">
              <p className="text-xs font-medium">{english ? 'Context pipeline' : '本轮上下文管线'}</p>
              <div className="mt-3 space-y-3">
                {CONTEXT_LAYERS[locale].map(layer => <div key={layer} className="flex items-center gap-2 text-[11px] text-muted-foreground"><span className="size-1.5 shrink-0 rounded-full bg-primary/80" />{layer}</div>)}
              </div>
            </div>
            <div className="space-y-2">
              <Button type="button" variant="outline" size="sm" className="w-full justify-start gap-2 text-xs" onClick={() => setActiveTab('system')}><ScrollText className="size-3.5" />{english ? 'View full context' : '查看完整上下文'}</Button>
              <Button type="button" variant="ghost" size="sm" className="w-full justify-start gap-2 text-xs text-muted-foreground" disabled={!canClearContext} onClick={onClearContext}><Eraser className="size-3.5" />{t('agent.clearContextBtn')}</Button>
            </div>
          </>}
          {activeTab === 'system' && <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold"><ScrollText className="size-4 text-primary" />{t('agent.systemContextTitle')}</p>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant={systemView === 'current' ? 'default' : 'outline'} className="h-7 px-2 text-[11px]" onClick={() => selectSystemView('current')}>{t('agent.systemContextCurrent')}</Button>
              <Button type="button" size="sm" variant={systemView === 'request' ? 'default' : 'outline'} className="h-7 px-2 text-[11px]" onClick={() => selectSystemView('request')}>{t('agent.systemContextRequest')}</Button>
              <Button type="button" variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-[11px]" disabled={systemView === 'request' ? !lastRequest : !systemContext} onClick={copyContext}><Copy className="size-3" />{copied ? t('agent.copiedClipboard') : t('common.copy')}</Button>
            </div>
            {systemView === 'current' ? systemContext && <div className="space-y-3">
              <p className="text-xs text-muted-foreground">{t('agent.systemContextStats', { count: systemContext.messages.length, images: systemContext.images, tokens: systemContext.tokens })}</p>
              <p className="text-xs font-medium">{t('agent.systemContextPrompt')}</p>
              <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-[11px]">{systemContext.instructions}</pre>
              <p className="text-xs font-medium">{t('agent.systemContextRecent')}</p>
              {systemContext.messages.length === 0 && <p className="text-xs text-muted-foreground">{t('agent.systemContextEmpty')}</p>}
              {systemContext.messages.map(message => (
                <div key={message.id} className="rounded-lg border bg-muted/25 p-2 text-[11px]">
                  <p className="mb-1 font-medium">{message.role === 'user' ? t('agent.roleUser') : t('agent.roleAssistant')}</p>
                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                </div>
              ))}
            </div> : lastRequest ? <div className="space-y-2">
              <p className="break-words text-xs text-muted-foreground">{lastRequest.model} · {lastRequest.protocol} · ~{lastRequest.tokens} tokens</p>
              <p className="text-xs font-medium">{t('agent.systemContextPrompt')}</p>
              <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-[11px]">{lastRequest.instructions}</pre>
              <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-[11px]">{lastRequest.body}</pre>
            </div> : <p className="text-xs text-muted-foreground">{t('agent.systemContextNoRequest')}</p>}
          </div>}
        </div>
      </aside>
    </>
  );
}
