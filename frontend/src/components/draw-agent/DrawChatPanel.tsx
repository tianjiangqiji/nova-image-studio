'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import type { DrawChatMessage, DrawMode, DrawMotion, DrawStopReason } from '@/lib/draw-agent/types';
import type { DrawAskState, DrawLiveState } from '@/hooks/use-draw-agent';

interface DrawChatPanelProps {
  messages: DrawChatMessage[];
  running: boolean;
  live: DrawLiveState | null;
  error: string | null;
  stopReason: DrawStopReason | null;
  ask: DrawAskState | null;
  finishMessage: string | null;
  compactedCount: number;
  contextTokens: number;
  contextRatio: number;
  disabled: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onClear: () => void;
  onQuickStart: (prompt: string, mode: DrawMode, motion: DrawMotion) => void;
  className?: string;
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + '…';
}

export function DrawChatPanel(props: DrawChatPanelProps) {
  const {
    messages, running, live, error, stopReason, ask, finishMessage,
    compactedCount, contextTokens, contextRatio, disabled,
    onSend, onStop, onClear, onQuickStart, className,
  } = props;
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, live, error]);

  const submit = () => {
    const text = draft.trim();
    if (!text || running || disabled) return;
    setDraft('');
    onSend(text);
  };

  const quickPrompts: Array<{ label: string; prompt: string; mode: DrawMode; motion: DrawMotion }> = [
    { label: t('drawAgent.quickSvgStatic'), prompt: t('drawAgent.quickSvgStaticPrompt'), mode: 'svg', motion: 'static' },
    { label: t('drawAgent.quickSvgAnimated'), prompt: t('drawAgent.quickSvgAnimatedPrompt'), mode: 'svg', motion: 'animated' },
    { label: t('drawAgent.quickPixelAnimated'), prompt: t('drawAgent.quickPixelAnimatedPrompt'), mode: 'pixel', motion: 'animated' },
  ];

  return (
    <div className={cn('flex min-h-0 flex-col rounded-2xl border border-border bg-card', className)}>
      <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
        <span className="text-sm font-medium">{t('drawAgent.chatTitle')}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {t('drawAgent.context')} {contextTokens > 0 ? Math.round(contextTokens / 100) / 10 + 'K' : '0'}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={running || messages.length === 0}>
            <Trash2 className="size-3.5" />
            {t('drawAgent.clear')}
          </Button>
        </div>
      </div>

      <div className="h-1 w-full bg-muted">
        <div
          className={cn('h-full transition-all', contextRatio > 0.85 ? 'bg-amber-500' : 'bg-primary/60')}
          style={{ width: Math.max(2, Math.round(contextRatio * 100)) + '%' }}
        />
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 && !running && (
          <div className="rounded-xl border border-dashed border-border/80 p-3">
            <p className="text-sm font-medium">{t('drawAgent.emptyTitle')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('drawAgent.emptyHint')}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {quickPrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => onQuickStart(item.prompt, item.mode, item.motion)}
                  className="rounded-full border border-border bg-background px-2.5 py-1 text-left text-[11px] text-muted-foreground transition hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => {
          if (message.role === 'user') {
            return (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-primary px-3 py-2 text-sm text-primary-foreground">
                  {message.text}
                </div>
              </div>
            );
          }
          if (message.role === 'compaction') {
            return (
              <div key={message.id} className="flex justify-center">
                <span className="rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] text-muted-foreground">
                  {t('drawAgent.compacted', { count: message.compaction?.messageCount ?? 0 })}
                </span>
              </div>
            );
          }
          if (message.role === 'assistant') {
            const calls = message.toolCalls ?? [];
            return (
              <div key={message.id} className="space-y-1.5">
                {message.reasoning && (
                  <details className="rounded-lg bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">
                    <summary className="cursor-pointer select-none">{t('drawAgent.reasoning')}</summary>
                    <div className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap">{message.reasoning}</div>
                  </details>
                )}
                {message.text && (
                  <div className="max-w-[92%] whitespace-pre-wrap rounded-2xl bg-muted/60 px-3 py-2 text-sm">
                    {message.text}
                  </div>
                )}
                {calls.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {calls.map((call) => (
                      <span
                        key={call.callId}
                        title={clip(call.argumentsJson, 400)}
                        className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                      >
                        {call.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          }
          const results = message.toolResults ?? [];
          return (
            <details key={message.id} className="rounded-lg border border-border/70 bg-background/60 px-2 py-1">
              <summary className="cursor-pointer select-none text-[11px] text-muted-foreground">
                {t('drawAgent.toolCalls')} · {results.length}
              </summary>
              <div className="mt-1 space-y-1">
                {results.map((result) => (
                  <div key={result.callId} className="text-[11px]">
                    <span className={cn('font-mono', result.ok ? 'text-emerald-600' : 'text-red-600')}>
                      {result.name} {result.ok ? t('drawAgent.toolOk') : t('drawAgent.toolFail')}
                    </span>
                    <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/50 p-1.5 text-[11px] text-muted-foreground">
                      {clip(result.output, 1200)}
                    </pre>
                  </div>
                ))}
              </div>
            </details>
          );
        })}

        {running && live && (live.text || live.reasoning) && (
          <div className="space-y-1.5">
            {live.reasoning && (
              <details className="rounded-lg bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">
                <summary className="cursor-pointer select-none">{t('drawAgent.reasoning')}</summary>
                <div className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap">{live.reasoning}</div>
              </details>
            )}
            {live.text && (
              <div className="max-w-[92%] whitespace-pre-wrap rounded-2xl bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                {live.text}
              </div>
            )}
          </div>
        )}

        {running && (!live || (!live.text && !live.reasoning)) && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t('drawAgent.thinking')}
          </div>
        )}

        {ask && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
            <p className="font-medium text-primary">{t('drawAgent.askTitle')}</p>
            <p className="mt-1 whitespace-pre-wrap">{ask.question}</p>
            {ask.options.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {ask.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="rounded-full border border-primary/40 bg-background px-2 py-0.5 text-[11px] transition hover:bg-primary/10"
                    onClick={() => onSend(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {finishMessage && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
            {finishMessage}
          </div>
        )}

        {stopReason === 'max-steps' && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {t('drawAgent.noticeMaxSteps')}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-600 dark:text-red-400">
            {error === 'CONTEXT_FULL' ? t('drawAgent.noticeContextFull') : t('drawAgent.error') + '：' + error}
          </div>
        )}

        {compactedCount > 0 && (
          <p className="text-center text-[11px] text-muted-foreground">
            {t('drawAgent.compactedTotal', { count: compactedCount })}
          </p>
        )}
      </div>

      <div className="border-t border-border/70 p-2">
        {disabled && (
          <p className="mb-1.5 rounded-lg bg-amber-500/10 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-400">
            {t('drawAgent.noModel')}
          </p>
        )}
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={t('drawAgent.placeholder')}
          rows={3}
          disabled={disabled}
          className="min-h-[72px] resize-none border-none bg-muted/40 focus-visible:ring-1"
        />
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{t('drawAgent.composerHint')}</span>
          <div className="flex items-center gap-1.5">
            {running ? (
              <Button type="button" size="sm" variant="outline" onClick={onStop}>
                <Square className="size-3.5" />
                {t('drawAgent.stop')}
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={submit} disabled={disabled || !draft.trim()}>
                <Send className="size-3.5" />
                {t('drawAgent.send')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
