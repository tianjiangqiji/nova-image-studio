import { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';
import { Search, Loader2, AlertCircle, ExternalLink, ChevronUp } from 'lucide-react';
import {
  PromptCard,
  PromptDetailModal,
  PromptGalleryImagePreviewModal,
} from '@/components/prompt-gallery/PromptGallerySubcomponents';
import {
  ALL_CATEGORY,
  DEFAULT_CATEGORIES,
  PROMPT_SOURCE_CREDITS,
  fetchAllPromptSources,
  type PromptWithKey,
} from '@/lib/prompt-gallery-data';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { seededShuffle } from '@/lib/seeded-shuffle';
import { useI18n } from '@/lib/i18n';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import {
  formatPromptGalleryRecommendations,
  resolveAgentGalleryTextModel,
  scoreSimilarPromptsLocal,
  selectSimilarPrompts,
  SIMILARITY_CANDIDATE_LIMIT,
  SIMILARITY_TOP_N,
} from '@/lib/prompt-gallery-similarity';
import { Button } from '@/components/ui/button';

const runningRecommendations = new Set<string>();
const PROMPT_GALLERY_STEP = 24;
const PROMPT_GALLERY_WIDE_STEP = 30;

const CATEGORY_LABEL_KEYS: Record<string, string> = {
  '全部': 'promptGallery.categories.全部',
  '电商': 'promptGallery.categories.电商',
  '角色': 'promptGallery.categories.角色',
  '海报': 'promptGallery.categories.海报',
  '角色卡': 'promptGallery.categories.角色卡',
  '古装': 'promptGallery.categories.古装',
  '穿搭': 'promptGallery.categories.穿搭',
  '发型': 'promptGallery.categories.发型',
  '姿势': 'promptGallery.categories.姿势',
  '其他': 'promptGallery.categories.其他',
};

const PromptGallery = memo(function PromptGallery({ wideMode = false, agentTask, scrollContainer }: { wideMode?: boolean; agentTask?: AgentWorkbenchBinding; scrollContainer?: React.RefObject<HTMLDivElement | null> }) {
  const { t, locale } = useI18n();
  const pageStep = wideMode ? PROMPT_GALLERY_WIDE_STEP : PROMPT_GALLERY_STEP;
  const [allPrompts, setAllPrompts] = useState<PromptWithKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(agentTask?.task.query || '');
  useEffect(() => {
    if (!agentTask || loading || agentTask.task.status === 'completed' || agentTask.task.status === 'cancelled') return;
    if (error && agentTask.task.error !== error) agentTask.onUpdate({ status: 'failed', error });
    else if (!error && agentTask.task.status === 'pending' && !(agentTask.task.query?.trim() && agentTask.task.action !== 'save')) agentTask.onUpdate({ status: 'review' });
  }, [agentTask, error, loading]);
  const [blacklist, setBlacklist] = useState<string[]>([]);
  const [blacklistReady, setBlacklistReady] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORY);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [detailPrompt, setDetailPrompt] = useState<PromptWithKey | null>(null);
  const [imagePreview, setImagePreview] = useState<{ prompt: PromptWithKey; initialIndex: number } | null>(null);
  const [imageCache, setImageCache] = useState<Set<string>>(new Set());
  const [displayCount, setDisplayCount] = useState(pageStep);
  const [showScrollTop, setShowScrollTop] = useState(false);
  // Agent 检索任务的 AI 推荐结果：最多 3 条，按相似度降序；null 表示尚未运行
  const recommended = agentTask?.task.recommendations ?? null;
  const recommending = agentTask?.task.status === 'running';
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/nova/blacklist')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.keywords)) {
          setBlacklist(data.keywords.map((keyword: string) => keyword.toLowerCase()));
        }
      })
      .catch(() => {
        setBlacklist([]);
      }).finally(() => setBlacklistReady(true));

    fetchAllPromptSources()
      .then((result) => {
        setCategories(result.categories);
        setAllPrompts(result.prompts);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : t('promptGallery.loadFailed'));
        setLoading(false);
      });
  }, [t]);

  const handleShowDetail = useCallback((prompt: PromptWithKey) => {
    setDetailPrompt(prompt);
    // AI 推荐流程已把 3 条结果写入任务上下文；此时点开详情只展示，不覆盖推荐结果
    if (agentTask?.task.action !== 'save' && !agentTask?.task.query?.trim() && !recommended) agentTask?.onUpdate({ status: 'completed', result: prompt.content, resourceId: prompt.uniqueKey });
  }, [agentTask, recommended]);

  const handleShowImages = useCallback((prompt: PromptWithKey, initialIndex = 0) => {
    setImagePreview({ prompt, initialIndex });
  }, []);

  const handleImageLoad = useCallback((url: string) => {
    setImageCache((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const localeFilteredPrompts = useMemo(() => {
    let prompts = allPrompts;

    if (blacklist.length > 0) {
      prompts = prompts.filter((prompt) => {
        const contentToCheck = [
          prompt.title.toLowerCase(),
          prompt.content.toLowerCase(),
          prompt.contributor?.toLowerCase() || '',
          prompt.notes?.toLowerCase() || '',
          ...prompt.tags.map((tag) => tag.toLowerCase()),
        ].join(' ');

        return !blacklist.some((keyword) => contentToCheck.includes(keyword));
      });
    }

    if (locale === 'zh-CN') {
      const hasChinese = (text: string) => /[\u4e00-\u9fa5]/.test(text);
      prompts = prompts.filter((prompt) => hasChinese(prompt.title) || hasChinese(prompt.content));
    }

    return prompts;
  }, [allPrompts, blacklist, locale]);

  const baseFilteredPrompts = useMemo(() => {
    let prompts = localeFilteredPrompts;

    if (selectedCategory !== ALL_CATEGORY) {
      prompts = prompts.filter((prompt) => prompt.category === selectedCategory);
    }

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      prompts = prompts.filter((prompt) => (
        prompt.title.toLowerCase().includes(query)
        || prompt.content.toLowerCase().includes(query)
        || (prompt.contributor && prompt.contributor.toLowerCase().includes(query))
      ));
    }

    return prompts;
  }, [localeFilteredPrompts, searchQuery, selectedCategory]);

  const filteredPrompts = useMemo(() => {
    const seed = `${searchQuery}\0${blacklist.join('\0')}\0${baseFilteredPrompts.map((prompt) => prompt.uniqueKey).join('\0')}`;
    return seededShuffle(baseFilteredPrompts, seed);
  }, [baseFilteredPrompts, blacklist, searchQuery]);

  // Agent 检索任务：数据就绪后自动用文本模型挑选与 query 最相似的最多 3 条，
  // 写入任务 result（随 agentMessageText 进入后续模型上下文），失败退回本地关键词匹配。
  const recommendQuery = agentTask?.task.query?.trim() || '';
  const recommendActive = Boolean(agentTask && recommendQuery && agentTask.task.action !== 'save');
  useEffect(() => {
    if (!agentTask || !recommendActive || loading || !blacklistReady || error) return;
    if (['completed', 'cancelled', 'failed'].includes(agentTask.task.status)) return;
    const taskKey = `${agentTask.sessionId}:${agentTask.task.id}`;
    if (runningRecommendations.has(taskKey)) return;
    runningRecommendations.add(taskKey);
    const byKey = new Map(localeFilteredPrompts.map(prompt => [prompt.uniqueKey, prompt]));
    const matched = scoreSimilarPromptsLocal(recommendQuery, localeFilteredPrompts, SIMILARITY_CANDIDATE_LIMIT);
    const candidates = matched.flatMap(key => {
      const prompt = byKey.get(key);
      return prompt ? [prompt] : [];
    });
    const run = async () => {
      try {
        await agentTask.onUpdate({ status: 'running' });
        const model = resolveAgentGalleryTextModel();
        let keys: string[];
        let recommendationSource: 'ai' | 'local' = 'local';
        if (model && candidates.length > 0) {
          try {
            keys = await selectSimilarPrompts(model, recommendQuery, candidates, SIMILARITY_TOP_N);
            recommendationSource = 'ai';
          } catch {
            keys = scoreSimilarPromptsLocal(recommendQuery, candidates);
          }
        } else {
          keys = scoreSimilarPromptsLocal(recommendQuery, candidates);
        }
        const picks = keys.map((key) => byKey.get(key)).filter((prompt): prompt is PromptWithKey => Boolean(prompt));
        await agentTask.onUpdate({ status: 'completed', recommendations: picks, recommendationSource, result: formatPromptGalleryRecommendations(picks, recommendQuery) });
      } catch (error) {
        await agentTask.onUpdate({ status: 'failed', error: error instanceof Error ? error.message : t('promptGallery.loadFailed') });
      } finally {
        runningRecommendations.delete(taskKey);
      }
    };
    void run();
  }, [agentTask, recommendActive, recommendQuery, loading, blacklistReady, error, localeFilteredPrompts, t]);


  useEffect(() => {
    queueMicrotask(() => setDisplayCount(pageStep));
  }, [pageStep, searchQuery, selectedCategory]);

  useEffect(() => {
    if (!loadMoreRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && displayCount < filteredPrompts.length) {
          setDisplayCount((prev) => Math.min(prev + pageStep, filteredPrompts.length));
        }
      },
      { rootMargin: '400px' },
    );

    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [displayCount, filteredPrompts.length, pageStep]);

  useEffect(() => {
    const target = scrollContainer?.current ?? window;
    const handleScroll = () => {
      setShowScrollTop((target instanceof HTMLElement ? target.scrollTop : window.scrollY) > 500);
    };
    target.addEventListener('scroll', handleScroll, { passive: true });
    return () => target.removeEventListener('scroll', handleScroll);
  }, [scrollContainer]);

  const recommendedKeys = useMemo(() => new Set((recommended ?? []).map((prompt) => prompt.uniqueKey)), [recommended]);
  const displayedPrompts = useMemo(
    () => filteredPrompts.filter((prompt) => !recommendedKeys.has(prompt.uniqueKey)).slice(0, displayCount),
    [filteredPrompts, recommendedKeys, displayCount],
  );
  const hasMore = displayCount < filteredPrompts.filter(prompt => !recommendedKeys.has(prompt.uniqueKey)).length;

  if (loading) {
    return (
      <div className={`nova-gallery-grid ${wideMode ? 'nova-gallery-wide' : ''}`} aria-busy="true">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="nova-gallery-card">
            <div className="nova-shimmer aspect-[4/5]" />
            <div className="grid gap-2 p-3">
              <div className="nova-shimmer h-3 w-3/4 rounded" />
              <div className="nova-shimmer h-3 w-1/2 rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <p className="text-destructive">{error}</p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6">
        <div className="nova-library-toolbar !mb-0">
          <div className="nova-library-filters" role="group" aria-label={t('promptGallery.searchPlaceholder')}>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={selectedCategory === category}
                className="nova-skill-category"
                onClick={() => setSelectedCategory(category)}
              >
                {CATEGORY_LABEL_KEYS[category] ? t(CATEGORY_LABEL_KEYS[category] as 'promptGallery.categories.全部') : category}
              </button>
            ))}
          </div>
          <label className="nova-library-search !w-56">
            <Search size={16} />
            <input
              type="search"
              aria-label={t('promptGallery.searchPlaceholder')}
              placeholder={t('promptGallery.searchPlaceholder')}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {t('promptGallery.countSummary', {
              total: filteredPrompts.length,
              shown: displayedPrompts.length < filteredPrompts.length
                ? t('promptGallery.shownSuffix', { count: displayedPrompts.length })
                : '',
            })}
          </span>
          <Popover>
            <PopoverTrigger className="flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground cursor-pointer">
              <span>{t('promptGallery.sourcesBtn')}</span>
              <ExternalLink className="w-3 h-3" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-2 max-h-96 overflow-y-auto">
              <p className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">
                {t('promptGallery.sourcesHeader', { count: PROMPT_SOURCE_CREDITS.length })}
              </p>
              <div className="space-y-0.5">
                {PROMPT_SOURCE_CREDITS.map((source) => (
                  <a
                    key={source.id}
                    href={source.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{source.label}</span>
                      <ExternalLink className="w-3 h-3 flex-shrink-0 text-muted-foreground" />
                    </div>
                    {source.note && (
                      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{source.note}</p>
                    )}
                  </a>
                ))}
              </div>
              <p className="mt-1.5 border-t px-2 pt-1.5 text-[11px] text-muted-foreground">
                {t('promptGallery.sfwNotice')}
              </p>
            </PopoverContent>
          </Popover>
        </div>

        {recommendActive && (recommending || recommended) && (
          <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
            <p className="mb-2 text-sm font-medium">
              {recommending
                ? t('promptGallery.agentRecommendSearching')
                : t(agentTask?.task.recommendationSource === 'local' ? 'promptGallery.agentRecommendLocalTitle' : 'promptGallery.agentRecommendTitle', { query: recommendQuery })}
            </p>
            {recommending ? (
              <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
              </div>
            ) : recommended && recommended.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('promptGallery.agentRecommendEmpty', { query: recommendQuery })}
              </p>
            ) : (
              <div className="space-y-2">
                {(recommended ?? []).map((prompt, index) => (
                  <div key={prompt.uniqueKey} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{index + 1}. {prompt.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{prompt.content}</p>
                    </div>
                    <Button size="xs" variant="outline" className="shrink-0" onClick={() => handleShowDetail(prompt)}>
                      {t('promptGallery.agentRecommendViewDetail')}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={`nova-gallery-grid ${wideMode ? 'nova-gallery-wide' : ''}`}>
          {displayedPrompts.map((prompt) => (
            <PromptCard
              key={prompt.uniqueKey}
              prompt={prompt}
              onShowDetail={() => handleShowDetail(prompt)}
              onShowImages={(initialIndex) => handleShowImages(prompt, initialIndex)}
              imageCache={imageCache}
              onImageLoad={handleImageLoad}
            />
          ))}
        </div>

        {hasMore && (
          <div ref={loadMoreRef} className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {filteredPrompts.length === 0 && (
          <div className="py-12 text-center text-muted-foreground">
            {t('promptGallery.noMatches')}
          </div>
        )}
      </div>

      {showScrollTop && (
        <button
          onClick={() => (scrollContainer?.current ?? window).scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-6 right-6 z-40 flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 active:scale-95"
          aria-label={t('promptGallery.scrollToTopAria')}
        >
          <ChevronUp className="h-5 w-5" />
        </button>
      )}

      {detailPrompt && (
        <PromptDetailModal
          prompt={detailPrompt}
          onClose={() => setDetailPrompt(null)}
          onSaved={(resourceId) => { if (agentTask?.task.action === 'save') agentTask.onUpdate({ status: 'completed', resourceId, result: detailPrompt.content }); }}
          onSaveError={(error) => { if (agentTask?.task.action === 'save') agentTask.onUpdate({ status: 'failed', error }); }}
        />
      )}

      {imagePreview && (
        <PromptGalleryImagePreviewModal
          images={imagePreview.prompt.images}
          title={imagePreview.prompt.title}
          prompt={imagePreview.prompt}
          initialIndex={imagePreview.initialIndex}
          onDetail={() => { setImagePreview(null); handleShowDetail(imagePreview.prompt); }}
          onClose={() => setImagePreview(null)}
        />
      )}
    </>
  );
});

export { PromptGallery };
