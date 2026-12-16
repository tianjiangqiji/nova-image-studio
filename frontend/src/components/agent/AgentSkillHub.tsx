'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bookmark, FileText, Image as ImageIcon, Plus, Search, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  NOVA_BUILTIN_SKILLS,
  NOVA_SKILL_CATEGORIES,
  loadCustomSkills,
  loadFavoriteSkillIds,
  saveCustomSkills,
  saveFavoriteSkillIds,
  type NovaSkill,
  type NovaSkillMediaType,
} from '@/lib/nova-skills';

type SkillScope = 'all' | 'mine' | 'favorites';

export function AgentSkillHub({
  onUseSkill,
  selectedSkillId,
  mediaFilter,
}: {
  onUseSkill: (skill: NovaSkill) => void;
  selectedSkillId?: string;
  mediaFilter?: NovaSkillMediaType;
}) {
  const [mounted, setMounted] = useState(false);
  const [customSkills, setCustomSkills] = useState<NovaSkill[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [scope, setScope] = useState<SkillScope>('all');
  const [category, setCategory] = useState('全部');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    setCustomSkills(loadCustomSkills());
    setFavoriteIds(loadFavoriteSkillIds());
    setMounted(true);
  }, []);

  const allSkills = useMemo(() => [...NOVA_BUILTIN_SKILLS, ...customSkills], [customSkills]);

  const visibleSkills = useMemo(() => {
    let list = allSkills;
    if (mediaFilter) list = list.filter((s) => s.mediaType === mediaFilter);
    if (scope === 'mine') list = list.filter((s) => !s.builtin);
    else if (scope === 'favorites') list = list.filter((s) => favoriteIds.includes(s.id));
    if (category !== '全部') list = list.filter((s) => s.category === category);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((s) =>
        [s.title, s.description, s.promptTemplate, s.slug, s.category]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    return list;
  }, [allSkills, favoriteIds, scope, category, query, mediaFilter]);

  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) => {
      const next = prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id];
      saveFavoriteSkillIds(next);
      return next;
    });
  };

  const handleCreate = (draft: {
    title: string;
    description: string;
    category: string;
    mediaType: NovaSkillMediaType;
    promptTemplate: string;
  }) => {
    const stamp = Date.now().toString(36);
    const skill: NovaSkill = {
      id: `custom-${stamp}`,
      slug: `custom-${stamp}`,
      category: draft.category,
      mediaType: draft.mediaType,
      title: draft.title.trim(),
      description: draft.description.trim(),
      promptTemplate: draft.promptTemplate.trim(),
      coverUrl: '',
      builtin: false,
    };
    setCustomSkills((prev) => {
      const next = [skill, ...prev];
      saveCustomSkills(next);
      return next;
    });
    setScope('mine');
    setCategory('全部');
    setQuery('');
    setCreateOpen(false);
  };

  const scopes: Array<{ key: SkillScope; label: string }> = [
    { key: 'all', label: '全部' },
    { key: 'mine', label: '我的' },
    { key: 'favorites', label: '收藏' },
  ];

  return (
    <section className="nova-skill-section" aria-label="技能">
      <div className="nova-skill-title-row">
        <h2>技能</h2>
        {scopes.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={scope === s.key}
            onClick={() => setScope(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="nova-skill-filter-row">
        <nav className="nova-skill-categories" aria-label="技能分类">
          {NOVA_SKILL_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className="nova-skill-category"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </nav>
        <div className="nova-skill-search">
          <label className="nova-skill-search-field">
            <Search className="size-4 shrink-0" />
            <input
              type="search"
              value={query}
              placeholder="搜索 Skill"
              onChange={(e) => setQuery(e.target.value)}
              aria-label="搜索 Skill"
            />
          </label>
          <button
            type="button"
            className="nova-skill-create"
            onClick={() => setCreateOpen(true)}
            aria-label="创建技能"
          >
            <Plus className="size-4 shrink-0" />
            <span>创建技能</span>
          </button>
        </div>
      </div>

      {!mounted ? (
        <div className="nova-skill-grid">
          {NOVA_BUILTIN_SKILLS.slice(0, 6).map((s) => (
            <div key={s.id} className="nova-panel nova-skill-card">
              <div className="nova-skill-cover nova-shimmer" />
              <div className="nova-skill-body">
                <h3 className="nova-skill-card-title">{s.title}</h3>
                <p className="nova-skill-card-desc">{s.description}</p>
              </div>
            </div>
          ))}
        </div>
      ) : visibleSkills.length === 0 ? (
        <div className="nova-panel flex min-h-[160px] flex-col items-center justify-center gap-3 px-6 py-8 text-center text-muted-foreground">
          {scope === 'favorites' ? (
            <Bookmark className="size-6" />
          ) : scope === 'mine' ? (
            <FileText className="size-6" />
          ) : (
            <Sparkles className="size-6" />
          )}
          <p className="text-sm">
            {scope === 'favorites'
              ? '还没有收藏的技能，悬停卡片点右下角收藏。'
              : scope === 'mine'
                ? '还没有自己的技能，点击右上角 + 创建提示词技能。'
                : '没有找到匹配的技能。'}
          </p>
        </div>
      ) : (
        <div className="nova-skill-grid">
          {visibleSkills.map((skill) => {
            const isFavorite = favoriteIds.includes(skill.id);
            return (
              <article
                key={skill.id}
                className="nova-panel nova-reveal-in nova-skill-card"
                data-selected={selectedSkillId === skill.id || undefined}
              >
                <div className="nova-skill-cover relative overflow-hidden">
                  {skill.coverUrl ? (
                    <img
                      src={skill.coverUrl}
                      alt={skill.title}
                      className="size-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex size-full items-center justify-center bg-[color-mix(in_srgb,var(--primary)_16%,var(--muted))] text-sm font-medium text-foreground">
                      {skill.title.slice(0, 2)}
                    </span>
                  )}
                  <span className="nova-skill-kind">
                    {skill.mediaType === 'video' ? '视频' : '图片'}
                  </span>
                  <span className="nova-skill-slug">{skill.slug}</span>
                </div>
                <div className="nova-skill-body">
                  <h3 className="nova-skill-card-title">{skill.title}</h3>
                  <p className="nova-skill-card-desc">{skill.description}</p>
                </div>
                <div className="nova-skill-actions">
                  <button
                    type="button"
                    className="nova-skill-favorite"
                    aria-pressed={isFavorite}
                    aria-label={isFavorite ? '取消收藏' : '收藏'}
                    onClick={() => toggleFavorite(skill.id)}
                  >
                    <Bookmark className="size-3.5" fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    className="nova-skill-use"
                    onClick={() => onUseSkill(skill)}
                  >
                    使用
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CreateSkillDialog open={createOpen} onOpenChange={setCreateOpen} onSubmit={handleCreate} />
    </section>
  );
}

function CreateSkillDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (draft: {
    title: string;
    description: string;
    category: string;
    mediaType: NovaSkillMediaType;
    promptTemplate: string;
  }) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('通用技能');
  const [mediaType, setMediaType] = useState<NovaSkillMediaType>('image');
  const [promptTemplate, setPromptTemplate] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTitle('');
      setDescription('');
      setCategory('通用技能');
      setMediaType('image');
      setPromptTemplate('');
      setError('');
    }
  }, [open]);

  const submit = () => {
    if (!title.trim()) {
      setError('请填写技能名称');
      return;
    }
    if (!promptTemplate.trim()) {
      setError('请填写提示词');
      return;
    }
    onSubmit({ title, description, category, mediaType, promptTemplate });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nova-panel sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {mediaType === 'video' ? (
              <ImageIcon className="size-4" />
            ) : (
              <Sparkles className="size-4" />
            )}
            创建技能
          </DialogTitle>
          <DialogDescription>
            技能就是一段可复用的提示词模板，使用时会把提示词填入创作输入框。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-title">
              名称
            </label>
            <Input
              id="nova-skill-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：产品详情页主图"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-desc">
              简介
            </label>
            <Input
              id="nova-skill-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="一句话说明这个技能的用途"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-cat">
                分类
              </label>
              <select
                id="nova-skill-cat"
                className="nova-field block h-10 w-full min-w-0 px-3 text-sm"
                style={{ minHeight: 40 }}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {NOVA_SKILL_CATEGORIES.filter((c) => c !== '全部').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-type">
                类型
              </label>
              <select
                id="nova-skill-type"
                className="nova-field block h-10 w-full min-w-0 px-3 text-sm"
                style={{ minHeight: 40 }}
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as NovaSkillMediaType)}
              >
                <option value="image">图片</option>
                <option value="video">视频</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-prompt">
              提示词模板
            </label>
            <textarea
              id="nova-skill-prompt"
              className="nova-field block h-28 w-full min-w-0 resize-y px-3 py-2 text-sm"
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              placeholder="以 {{product}} 为主体，……"
            />
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button className={cn('nova-primary')} onClick={submit}>
            保存技能
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
