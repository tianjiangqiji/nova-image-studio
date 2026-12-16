'use client';

import { useState, type ReactNode } from 'react';
import {
  BookOpenText,
  Braces,
  Check,
  ChevronRight,
  Copy,
  Database,
  Eraser,
  History,
  Images,
  MessageSquareText,
  ScrollText,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AgentRequestSnapshot } from '@/lib/agent-chat-client';
import { cn } from '@/lib/utils';

export type StudioRailTab = 'history' | 'prompts' | 'context' | 'system';

export interface SystemContextSnapshot {
  instructions: string;
  tokens: number;
  images: number;
  messages: ReadonlyArray<{ id: string; role: string; text: string }>;
}

const PROMPT_RECIPES = [
  {
    title: '商业产品主视觉',
    tag: '电商',
    prompt: '为【产品】设计一张商业主视觉。主体：【产品外观与卖点】；场景：【使用场景】；构图：主体居中偏下，保留标题留白；光线：柔和影棚光与真实接触阴影；材质：还原产品真实质感；风格：高级、克制、可投放；输出：4 个视觉方向。',
  },
  {
    title: '电影感分镜',
    tag: '视频',
    prompt: '把【故事或产品卖点】规划为 6 镜头短片。逐镜输出：时长、景别、机位、运镜、主体动作、场景光线、转场和旁白。整体节奏先建立环境，再突出核心卖点，最后以品牌画面收尾。画幅【9:16】，总时长【15 秒】。',
  },
  {
    title: '人物一致性方案',
    tag: '形象',
    prompt: '以参考图人物为唯一身份来源，保持五官、发型、年龄和体型一致。生成【场景】中的半身形象，动作【动作】，表情【表情】，服装【服装】；采用自然皮肤纹理、柔和轮廓光和浅景深，不改变人物身份，不添加额外人物。',
  },
  {
    title: '品牌视觉探索',
    tag: '设计',
    prompt: '为【品牌】建立一套视觉方向。品牌气质：【关键词】；目标用户：【人群】；核心色彩：【颜色】；应用场景：【海报/社媒/包装】。先提出 3 个差异化方向，每个方向给出主视觉提示词、排版原则、材质与摄影风格。',
  },
];

const PROMPT_LAYERS = ['主体与任务', '场景与动作', '构图与镜头', '光线与材质', '风格与约束', '输出规格'];

interface StudioEngineeringRailProps {
  activeTab: StudioRailTab;
  onTabChange: (tab: StudioRailTab) => void;
  sessions?: ReactNode;
  tabs?: readonly StudioRailTab[];
  side?: 'left' | 'right';
  onClose?: () => void;
  onInsertPrompt: (prompt: string) => void;
  onOpenContext: () => void;
  onClearContext: () => void;
  canClearContext: boolean;
  contextStats: { messages: number; images: number; tokens: number };
  systemContext?: SystemContextSnapshot;
  lastRequest?: AgentRequestSnapshot;
}

const TAB_DEFS = {
  history: { id: 'history' as const, label: '记录', icon: History },
  prompts: { id: 'prompts' as const, label: '提示词', icon: BookOpenText },
  context: { id: 'context' as const, label: '上下文', icon: Braces },
  system: { id: 'system' as const, label: '系统', icon: ScrollText },
};

export function StudioEngineeringRail({
  activeTab,
  onTabChange,
  sessions,
  tabs = ['history', 'prompts', 'context'],
  side = 'left',
  onClose,
  onInsertPrompt,
  onOpenContext,
  onClearContext,
  canClearContext,
  contextStats,
  systemContext,
  lastRequest,
}: StudioEngineeringRailProps) {
  const visibleTabs = tabs.map(id => TAB_DEFS[id]);
  const [systemView, setSystemView] = useState<'current' | 'request'>('current');
  const [copiedSystem, setCopiedSystem] = useState(false);

  const handleCopySystem = () => {
    const text = systemView === 'request'
      ? lastRequest?.body
      : systemContext
        ? [systemContext.instructions, ...systemContext.messages.map(m => `${m.role}: ${m.text}`)].join('\n\n')
        : '';
    if (!text) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedSystem(true);
      setTimeout(() => setCopiedSystem(false), 1800);
    }).catch(() => {});
  };

  return (
    <aside
      className={cn(
        'hidden h-full shrink-0 flex-col overflow-hidden border-border/70 bg-card/80 backdrop-blur-md lg:flex transition-[width] duration-200',
        activeTab === 'system' ? 'w-[300px] xl:w-[340px]' : 'w-[252px] xl:w-[272px]',
        side === 'right' ? 'border-l' : 'border-r',
      )}
    >
      <div className="flex items-center gap-1 border-b border-border/60 p-2">
        <div
          className={cn(
            'grid flex-1 gap-1',
            visibleTabs.length === 2 ? 'grid-cols-2' : visibleTabs.length === 1 ? 'grid-cols-1' : 'grid-cols-3',
          )}
        >
          {visibleTabs.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground',
                activeTab === item.id && 'bg-muted font-medium text-foreground shadow-xs',
              )}
            >
              <item.icon className={cn('size-3.5', activeTab === item.id && 'text-primary')} />
              {item.label}
            </button>
          ))}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="收起工程面板"
            title="收起工程面板"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'history' && sessions && (
          <div className="h-full [&>aside]:w-full [&>aside]:rounded-none [&>aside]:border-0 [&>aside]:bg-transparent">
            {sessions}
          </div>
        )}

        {activeTab === 'prompts' && (
          <div className="h-full overflow-y-auto p-3">
            <div className="mb-4">
              <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-primary" />提示词工程</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">把创意拆成可复用的结构，再交给 Agent 执行。</p>
            </div>
            <div className="mb-5 space-y-1.5">
              {PROMPT_LAYERS.map((layer, index) => (
                <div key={layer} className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/35 px-2.5 py-2 text-[11px]">
                  <span className="grid size-4 place-items-center rounded-full bg-muted text-[9px] text-muted-foreground">{index + 1}</span>
                  <span>{layer}</span>
                  <Check className="ml-auto size-3 text-emerald-500/80" />
                </div>
              ))}
            </div>
            <p className="mb-2 text-[11px] font-medium text-muted-foreground">结构化模板</p>
            <div className="space-y-2">
              {PROMPT_RECIPES.map(recipe => (
                <button
                  key={recipe.title}
                  type="button"
                  onClick={() => onInsertPrompt(recipe.prompt)}
                  className="group w-full rounded-xl border border-border/70 bg-muted/35 p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    <span className="text-xs font-medium">{recipe.title}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground">{recipe.tag}</span>
                    <ChevronRight className="ml-auto size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-[10px] leading-4 text-muted-foreground">{recipe.prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'context' && (
          <div className="h-full overflow-y-auto p-3">
            <div className="mb-4">
              <p className="flex items-center gap-2 text-sm font-semibold"><Database className="size-4 text-primary" />上下文工程</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">查看本轮对话真正送入模型的上下文规模。</p>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: '消息', value: contextStats.messages, icon: MessageSquareText },
                { label: '图片', value: contextStats.images, icon: Images },
                { label: 'Tokens', value: contextStats.tokens, icon: Braces },
              ].map(item => (
                <div key={item.label} className="rounded-xl border border-border/70 bg-muted/35 p-2 text-center">
                  <item.icon className="mx-auto size-3.5 text-muted-foreground" />
                  <p className="mt-1.5 truncate text-sm font-semibold tabular-nums">{item.value}</p>
                  <p className="mt-0.5 text-[9px] text-muted-foreground">{item.label}</p>
                </div>
              ))}
            </div>
            <div className="my-4 rounded-xl border border-border/70 bg-muted/35 p-3">
              <p className="text-[11px] font-medium">本轮上下文管线</p>
              <div className="mt-3 space-y-3">
                {['系统指令与工具约束', '图片目录与隐藏识别结果', '按预算裁剪的会话历史', '用户消息与生成参数'].map((item, index) => (
                  <div key={item} className="relative flex items-center gap-2 pl-1 text-[10px] text-muted-foreground">
                    {index < 3 && <span className="absolute left-[6px] top-4 h-4 w-px bg-border" />}
                    <span className="size-[7px] rounded-full bg-primary/80" />
                    {item}
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Button type="button" variant="outline" size="sm" className="w-full justify-start gap-2 text-xs" onClick={onOpenContext}>
                <ScrollText className="size-3.5" />查看完整上下文
              </Button>
              <Button type="button" variant="ghost" size="sm" className="w-full justify-start gap-2 text-xs text-muted-foreground" disabled={!canClearContext} onClick={onClearContext}>
                <Eraser className="size-3.5" />清理当前上下文
              </Button>
            </div>
          </div>
        )}

        {activeTab === 'system' && (
          <div className="h-full overflow-y-auto p-3 space-y-3">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold">
                <ScrollText className="size-4 text-primary" />
                系统与上下文
              </p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                查看本轮完整系统指令与最近一次发送给模型的真实请求。
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={systemView === 'current' ? 'default' : 'outline'}
                className="h-7 px-2.5 text-[11px]"
                onClick={() => setSystemView('current')}
              >
                当前上下文
              </Button>
              <Button
                type="button"
                size="sm"
                variant={systemView === 'request' ? 'default' : 'outline'}
                className="h-7 px-2.5 text-[11px]"
                onClick={() => setSystemView('request')}
              >
                真实请求
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="ml-auto h-7 gap-1 px-2 text-[11px]"
                disabled={systemView === 'request' ? !lastRequest : !systemContext}
                onClick={handleCopySystem}
              >
                {copiedSystem ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                {copiedSystem ? '已复制' : '复制'}
              </Button>
            </div>

            {systemView === 'current' ? (
              systemContext ? (
                <div className="space-y-3">
                  <p className="text-[11px] text-muted-foreground">
                    消息 {systemContext.messages.length} 条 · 图片 {systemContext.images} 张 · 约 {systemContext.tokens} tokens
                  </p>
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium">系统指令</p>
                    <pre className="whitespace-pre-wrap break-words rounded-lg border border-border/70 bg-muted/40 p-2 text-[11px] leading-5">
                      {systemContext.instructions}
                    </pre>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium">最近切片消息</p>
                    {systemContext.messages.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">当前还没有可发送的对话消息。</p>
                    ) : (
                      systemContext.messages.map((message) => (
                        <div key={message.id} className="rounded-lg border border-border/70 bg-muted/25 p-2 text-[11px]">
                          <p className="mb-1 font-medium text-foreground/85">
                            {message.role === 'user' ? '用户' : '助手'}
                          </p>
                          <p className="whitespace-pre-wrap break-words text-muted-foreground">{message.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">暂无上下文快照。</p>
              )
            ) : lastRequest ? (
              <div className="space-y-2.5">
                <p className="break-words text-[11px] text-muted-foreground">
                  {lastRequest.model} · {lastRequest.protocol} · ~{lastRequest.tokens} tokens
                </p>
                <div className="space-y-1">
                  <p className="text-[11px] font-medium">系统指令</p>
                  <pre className="whitespace-pre-wrap break-words rounded-lg border border-border/70 bg-muted/40 p-2 text-[11px] leading-5">
                    {lastRequest.instructions}
                  </pre>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-medium">请求体</p>
                  <pre className="whitespace-pre-wrap break-words rounded-lg border border-border/70 bg-muted/40 p-2 text-[11px] leading-5">
                    {lastRequest.body}
                  </pre>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">发送一条消息后可查看最近一次真实请求。</p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
