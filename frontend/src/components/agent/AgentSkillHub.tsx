'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Bookmark, FileText, Image as ImageIcon, Plus, Search, Sparkles, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { generateUUID } from '@/lib/uuid';
import {
  getBuiltinSkills,
  getSkillCategoryLabel,
  NOVA_CUSTOM_SKILLS_KEY,
  NOVA_FAVORITE_SKILLS_KEY,
  NOVA_SKILL_CATEGORIES,
  loadCustomSkills,
  loadFavoriteSkillIds,
  saveCustomSkills,
  saveFavoriteSkillIds,
  type NovaSkill,
  type NovaSkillMediaType,
} from '@/lib/nova-skills';

type SkillScope = 'all' | 'mine' | 'favorites';
type SkillDraft = Pick<NovaSkill, 'title' | 'description' | 'category' | 'mediaType' | 'promptTemplate'>;

export interface AgentSkillHubProps {
  onUseSkill: (skill: NovaSkill) => void;
  selectedSkillId?: string;
  mediaFilter?: NovaSkillMediaType;
  disabled?: boolean;
}

export function AgentSkillHub({ onUseSkill, selectedSkillId, mediaFilter, disabled }: AgentSkillHubProps) {
  const { locale } = useI18n();
  const english = locale === 'en';
  const [customSkills, setCustomSkills] = useState<NovaSkill[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [scope, setScope] = useState<SkillScope>('all');
  const [category, setCategory] = useState('全部');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    function refreshSkills(event?: StorageEvent) {
      if (event?.key && event.key !== NOVA_CUSTOM_SKILLS_KEY && event.key !== NOVA_FAVORITE_SKILLS_KEY) return;
      setCustomSkills(loadCustomSkills());
      setFavoriteIds(loadFavoriteSkillIds());
    }
    refreshSkills();
    window.addEventListener('storage', refreshSkills);
    return () => window.removeEventListener('storage', refreshSkills);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleSkills = [...getBuiltinSkills(locale), ...customSkills].filter(skill => {
    if (mediaFilter && skill.mediaType !== mediaFilter) return false;
    if (scope === 'mine' && skill.builtin) return false;
    if (scope === 'favorites' && !favoriteIds.includes(skill.id)) return false;
    if (category !== '全部' && skill.category !== category) return false;
    return [skill.title, skill.description, skill.promptTemplate, skill.slug, skill.category, getSkillCategoryLabel(skill.category, locale)]
      .join(' ').toLowerCase().includes(normalizedQuery);
  });

  const toggleFavorite = (id: string) => {
    const current = loadFavoriteSkillIds();
    setError(!saveFavoriteSkillIds(current.includes(id) ? current.filter(value => value !== id) : [...current, id]));
  };

  const handleCreate = (draft: SkillDraft): boolean => {
    const id = `custom-${generateUUID()}`;
    const skill: NovaSkill = {
      ...draft,
      id,
      slug: id,
      title: draft.title.trim(),
      description: draft.description.trim(),
      promptTemplate: draft.promptTemplate.trim(),
      coverUrl: '',
      builtin: false,
    };
    if (!saveCustomSkills([skill, ...loadCustomSkills()])) return false;
    setScope('mine');
    setCategory('全部');
    setQuery('');
    setCreateOpen(false);
    return true;
  };

  const scopes: Array<{ key: SkillScope; label: string }> = [
    { key: 'all', label: english ? 'All' : '全部' },
    { key: 'mine', label: english ? 'Mine' : '我的' },
    { key: 'favorites', label: english ? 'Favorites' : '收藏' },
  ];
  const skillLabel = english ? 'Skills' : '技能';
  const searchLabel = english ? 'Search skills' : '搜索技能';
  const createLabel = english ? 'Create skill' : '创建技能';

  return (
    <section className="nova-skill-section" aria-label={skillLabel}>
      <div className="nova-skill-title-row">
        <h2>{skillLabel}</h2>
        {scopes.map(item => (
          <button key={item.key} type="button" aria-pressed={scope === item.key} onClick={() => setScope(item.key)}>{item.label}</button>
        ))}
      </div>
      <div className="nova-skill-filter-row">
        <nav className="nova-skill-categories" aria-label={english ? 'Skill categories' : '技能分类'}>
          {NOVA_SKILL_CATEGORIES.map(item => (
            <button key={item} type="button" className="nova-skill-category" aria-pressed={category === item} onClick={() => setCategory(item)}>{getSkillCategoryLabel(item, locale)}</button>
          ))}
        </nav>
        <div className="nova-skill-search">
          <label className="nova-skill-search-field">
            <Search className="size-4 shrink-0" />
            <input type="search" value={query} placeholder={searchLabel} onChange={event => setQuery(event.target.value)} aria-label={searchLabel} />
          </label>
          <button type="button" className="nova-skill-create" onClick={() => setCreateOpen(true)} aria-label={createLabel}>
            <Plus className="size-4 shrink-0" /><span>{createLabel}</span>
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mb-2 text-xs text-destructive">{english ? 'Could not save favorites.' : '无法保存收藏。'}</p>}
      {visibleSkills.length === 0 ? (
        <div className="nova-panel flex min-h-[160px] flex-col items-center justify-center gap-3 px-6 py-8 text-center text-muted-foreground">
          {scope === 'favorites' ? <Bookmark className="size-6" /> : scope === 'mine' ? <FileText className="size-6" /> : <Sparkles className="size-6" />}
          <p className="text-sm">
            {scope === 'favorites'
              ? (english ? 'Bookmark a skill to find it here.' : '收藏技能后就可以在这里找到。')
              : scope === 'mine'
                ? (english ? 'Create a reusable prompt with the + button.' : '点击 + 创建自己的提示词技能。')
                : (english ? 'No matching skills.' : '没有找到匹配的技能。')}
          </p>
        </div>
      ) : (
        <div className="nova-skill-grid">
          {visibleSkills.map(skill => {
            const isFavorite = favoriteIds.includes(skill.id);
            return (
              <article key={skill.id} className="nova-panel nova-reveal-in nova-skill-card" data-selected={selectedSkillId === skill.id || undefined}>
                <div className="nova-skill-cover relative overflow-hidden">
                  {skill.coverUrl ? (
                    <img src={skill.coverUrl} alt={skill.title} className="size-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex size-full items-center justify-center bg-[color-mix(in_srgb,var(--primary)_16%,var(--muted))] text-sm font-medium text-foreground">{skill.title.slice(0, 2)}</span>
                  )}
                  <span className="nova-skill-kind">{skill.mediaType === 'video' ? (english ? 'Video' : '视频') : (english ? 'Image' : '图片')}</span>
                  <span className="nova-skill-slug">{skill.slug}</span>
                </div>
                <div className="nova-skill-body">
                  <h3 className="nova-skill-card-title" title={skill.title}>{skill.title}</h3>
                  <p className="nova-skill-card-desc">{skill.description}</p>
                </div>
                <div className="nova-skill-actions">
                  <button type="button" className="nova-skill-favorite" aria-pressed={isFavorite} aria-label={isFavorite ? (english ? 'Remove favorite' : '取消收藏') : (english ? 'Favorite' : '收藏')} onClick={() => toggleFavorite(skill.id)}>
                    <Bookmark className="size-3.5" fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                  <button type="button" className="nova-skill-use disabled:opacity-50" disabled={disabled} onClick={() => onUseSkill(skill)}>{english ? 'Use' : '使用'}</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {createOpen && <CreateSkillDialog mediaFilter={mediaFilter} onOpenChange={setCreateOpen} onSubmit={handleCreate} />}
    </section>
  );
}

function CreateSkillDialog({ mediaFilter, onOpenChange, onSubmit }: {
  mediaFilter?: NovaSkillMediaType;
  onOpenChange: (open: boolean) => void;
  onSubmit: (draft: SkillDraft) => boolean;
}) {
  const { locale, t } = useI18n();
  const english = locale === 'en';
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('通用技能');
  const [mediaType, setMediaType] = useState<NovaSkillMediaType>(mediaFilter ?? 'image');
  const [promptTemplate, setPromptTemplate] = useState('');
  const [error, setError] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || !promptTemplate.trim()) return;
    setError(!onSubmit({ title, description, category, mediaType, promptTemplate }));
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="nova-panel sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {mediaType === 'video' ? <Video className="size-4" /> : <ImageIcon className="size-4" />}
            {english ? 'Create skill' : '创建技能'}
          </DialogTitle>
          <DialogDescription>{english ? 'Save a reusable prompt template to insert into your creation.' : '保存可复用的提示词模板，使用时填入创作输入框。'}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-title">{english ? 'Name' : '名称'}</label>
            <Input id="nova-skill-title" required value={title} onChange={event => setTitle(event.target.value)} placeholder={english ? 'Product listing hero' : '例如：产品详情页主图'} />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-desc">{english ? 'Description' : '简介'}</label>
            <Input id="nova-skill-desc" value={description} onChange={event => setDescription(event.target.value)} placeholder={english ? 'What is this skill for?' : '一句话说明这个技能的用途'} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-cat">{english ? 'Category' : '分类'}</label>
              <select id="nova-skill-cat" className="nova-field block h-10 w-full min-w-0 px-3 text-sm" value={category} onChange={event => setCategory(event.target.value)}>
                {NOVA_SKILL_CATEGORIES.filter(item => item !== '全部').map(item => <option key={item} value={item}>{getSkillCategoryLabel(item, locale)}</option>)}
              </select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-type">{english ? 'Type' : '类型'}</label>
              <select id="nova-skill-type" disabled={Boolean(mediaFilter)} className="nova-field block h-10 w-full min-w-0 px-3 text-sm" value={mediaType} onChange={event => setMediaType(event.target.value as NovaSkillMediaType)}>
                <option value="image">{english ? 'Image' : '图片'}</option>
                <option value="video">{english ? 'Video' : '视频'}</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="nova-skill-prompt">{english ? 'Prompt template' : '提示词模板'}</label>
            <textarea id="nova-skill-prompt" required className="nova-field block h-28 w-full min-w-0 resize-y px-3 py-2 text-sm" value={promptTemplate} onChange={event => setPromptTemplate(event.target.value)} placeholder={english ? 'Feature {{product}}…' : '以 {{product}} 为主体，……'} />
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{english ? 'Could not save the skill.' : '无法保存技能。'}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" className="nova-primary" disabled={!title.trim() || !promptTemplate.trim()}>{english ? 'Save skill' : '保存技能'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
