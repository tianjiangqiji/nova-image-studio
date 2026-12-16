'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Check,
  FileText,
  Folder,
  Grid3X3,
  Heart,
  ImageIcon,
  LayoutTemplate,
  Loader2,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import {
  ASSET_CHARACTER_TAG,
  ASSET_PROMPT_TAG,
  ASSET_STYLE_TAG,
  getAssetThumbnailBlob,
  listAssetFolders,
  listImageAssets,
  listTextAssets,
  touchAsset,
  type AssetFolder,
  type ImageAsset,
  type TextAsset,
} from '@/lib/asset-store';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type AssetPickerCategory = 'all' | 'characters' | 'styles' | 'favorite';
export type TextAssetPickerCategory = 'all' | 'prompts' | 'layout' | 'favorite';
type PickerSortKey = 'newest' | 'used' | 'oldest';

interface PickerTabItem<T extends string> {
  id: T;
  label: string;
  count: number;
}

interface AgentAssetPickerDialogProps {
  open: boolean;
  maxSelected?: number;
  defaultCategory?: AssetPickerCategory;
  onOpenChange: (open: boolean) => void;
  onConfirm: (assets: ImageAsset[]) => void;
}

interface AgentTextAssetPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (asset: TextAsset) => void;
  /** 传入后只显示该来源的文本素材（如构图弹窗只看 'layout'），避免选到普通提示词导致解析失败 */
  sourceKindFilter?: 'layout';
  defaultCategory?: TextAssetPickerCategory;
}

const COLS = { mobile: 2, sm: 3, md: 4, lg: 5 } as const;
const CARD_GAP = 10;
const CARD_META_HEIGHT = 96;
const ALL_FOLDERS_VALUE = '__all__';

function matchesAsset(asset: ImageAsset, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    asset.name,
    asset.note,
    asset.sourceLabel,
    asset.prompt || '',
    asset.tags.join(' '),
  ].some(value => value.toLowerCase().includes(q));
}

function matchesTextAsset(asset: TextAsset, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    asset.title || '',
    asset.content,
    asset.sourceLabel,
    asset.sourceRef || '',
    (asset.tags || []).join(' '),
  ].some(value => value.toLowerCase().includes(q));
}

function sortAssets<T extends { createdAt: number; lastUsedAt?: number }>(items: T[], sort: PickerSortKey): T[] {
  return [...items].sort((a, b) => {
    if (sort === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0);
    if (sort === 'used') return (b.lastUsedAt || b.createdAt || 0) - (a.lastUsedAt || a.createdAt || 0);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function matchesImageCategory(asset: ImageAsset, category: AssetPickerCategory): boolean {
  if (category === 'characters') return asset.tags.includes(ASSET_CHARACTER_TAG);
  if (category === 'styles') return asset.tags.includes(ASSET_STYLE_TAG);
  if (category === 'favorite') return Boolean(asset.isFavorite);
  return true;
}

function matchesTextCategory(asset: TextAsset, category: TextAssetPickerCategory): boolean {
  if (category === 'layout') return asset.sourceKind === 'layout';
  if (category === 'prompts') return asset.sourceKind !== 'layout' || Boolean(asset.tags?.includes(ASSET_PROMPT_TAG));
  if (category === 'favorite') return Boolean(asset.isFavorite);
  return true;
}

function PickerCategoryTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: PickerTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="nova-library-tabs !mb-0 !gap-5 border-b border-border/70 px-5" role="tablist">
      {tabs.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          aria-pressed={value === tab.id}
          onClick={() => onChange(tab.id)}
          className="!h-10 !text-[13px]"
        >
          <span>{tab.label}</span>
          <span className={cn('text-[11px] tabular-nums', value === tab.id ? 'opacity-85' : 'opacity-55')}>
            {tab.count}
          </span>
        </button>
      ))}
    </div>
  );
}

function PickerFilterToolbar({
  folders,
  folderId,
  onFolderChange,
  sort,
  onSortChange,
  query,
  onQueryChange,
  searchPlaceholder,
}: {
  folders: AssetFolder[];
  folderId: string;
  onFolderChange: (next: string) => void;
  sort: PickerSortKey;
  onSortChange: (next: PickerSortKey) => void;
  query: string;
  onQueryChange: (next: string) => void;
  searchPlaceholder: string;
}) {
  const { t } = useI18n();
  const folderOptions = useMemo(
    () => [
      { value: ALL_FOLDERS_VALUE, label: t('agent.pickerAllFolders') },
      ...folders.map(folder => ({ value: folder.id, label: folder.name })),
    ],
    [folders, t],
  );

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-5 py-2.5">
      {folders.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          <Select
            ariaLabel={t('agent.pickerFolderAria')}
            size="sm"
            value={folderId || ALL_FOLDERS_VALUE}
            onValueChange={val => onFolderChange(val === ALL_FOLDERS_VALUE ? '' : val)}
            className="h-8 w-36 rounded-xl border-border/70 bg-muted/40 px-2.5 text-xs"
            contentClassName="min-w-[168px]"
            options={folderOptions}
          />
        </div>
      )}

      <div className="inline-flex items-center rounded-xl border border-border/60 bg-muted/30 p-0.5">
        {([
          { id: 'newest', label: t('agent.pickerSortNewest') },
          { id: 'used', label: t('agent.pickerSortUsed') },
          { id: 'oldest', label: t('agent.pickerSortOldest') },
        ] as const).map(option => (
          <button
            key={option.id}
            type="button"
            onClick={() => onSortChange(option.id)}
            className={cn(
              'rounded-lg px-2.5 py-1 text-xs transition-colors',
              sort === option.id
                ? 'bg-background font-medium text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="nova-library-search ml-auto !h-8 !w-full sm:!w-64">
        <Search className="size-3.5 shrink-0" />
        <input
          type="text"
          value={query}
          onChange={event => onQueryChange(event.target.value)}
          placeholder={searchPlaceholder}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            className="text-muted-foreground hover:text-foreground"
            title={t('canvas.clearSearch')}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function AssetThumb({ asset }: { asset: ImageAsset }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    void getAssetThumbnailBlob(asset).then(blob => {
      if (!blob || cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setThumbUrl(objectUrl);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset]);

  if (!thumbUrl) {
    return (
      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
        <ImageIcon className="h-5 w-5 opacity-45" />
      </div>
    );
  }

  return (
    <img
      src={thumbUrl}
      alt={asset.name}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      loading="lazy"
    />
  );
}

export function AgentTextAssetPickerDialog({
  open,
  onOpenChange,
  onConfirm,
  sourceKindFilter,
  defaultCategory = 'all',
}: AgentTextAssetPickerDialogProps) {
  const { t } = useI18n();
  const [assets, setAssets] = useState<TextAsset[]>([]);
  const [folders, setFolders] = useState<AssetFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<TextAssetPickerCategory>(sourceKindFilter === 'layout' ? 'layout' : defaultCategory);
  const [folderId, setFolderId] = useState('');
  const [sort, setSort] = useState<PickerSortKey>('newest');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      if (prevOpenRef.current) {
        setQuery('');
        setFolderId('');
        setSelectedId('');
        setSort('newest');
      }
      prevOpenRef.current = false;
      return;
    }
    if (!prevOpenRef.current) {
      prevOpenRef.current = true;
      setCategory(sourceKindFilter === 'layout' ? 'layout' : defaultCategory);
      setFolderId('');
      setSort('newest');
      setQuery('');
      setSelectedId('');
      setFolders(listAssetFolders());
      setLoading(true);
      void listTextAssets()
        .then(nextAssets => setAssets(nextAssets))
        .finally(() => setLoading(false));
    }
  }, [defaultCategory, open, sourceKindFilter]);

  const scopedAssets = useMemo(
    () => (sourceKindFilter ? assets.filter(asset => asset.sourceKind === sourceKindFilter) : assets),
    [assets, sourceKindFilter],
  );

  const tabs = useMemo<PickerTabItem<TextAssetPickerCategory>[]>(() => {
    if (sourceKindFilter === 'layout') {
      return [
        { id: 'layout', label: t('agent.pickerCatLayout'), count: scopedAssets.length },
        { id: 'favorite', label: t('agent.pickerCatFavorite'), count: scopedAssets.filter(a => a.isFavorite).length },
      ];
    }
    return [
      { id: 'all', label: t('agent.pickerCatAll'), count: scopedAssets.length },
      { id: 'prompts', label: t('agent.pickerCatPrompts'), count: scopedAssets.filter(a => matchesTextCategory(a, 'prompts')).length },
      { id: 'layout', label: t('agent.pickerCatLayout'), count: scopedAssets.filter(a => matchesTextCategory(a, 'layout')).length },
      { id: 'favorite', label: t('agent.pickerCatFavorite'), count: scopedAssets.filter(a => a.isFavorite).length },
    ];
  }, [scopedAssets, sourceKindFilter, t]);

  const folderMap = useMemo(() => new Map(folders.map(f => [f.id, f.name])), [folders]);

  const filteredAssets = useMemo(
    () =>
      sortAssets(
        scopedAssets.filter(asset => {
          if (!matchesTextCategory(asset, category)) return false;
          if (folderId && asset.folderId !== folderId) return false;
          return matchesTextAsset(asset, query);
        }),
        sort,
      ),
    [category, folderId, query, scopedAssets, sort],
  );

  const selectedAsset = useMemo(
    () => scopedAssets.find(asset => asset.id === selectedId) || null,
    [scopedAssets, selectedId],
  );

  const handleConfirm = useCallback(() => {
    if (!selectedAsset) return;
    onConfirm(selectedAsset);
    void touchAsset(selectedAsset.id);
    onOpenChange(false);
  }, [onConfirm, onOpenChange, selectedAsset]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nova-panel flex h-[100dvh] max-h-[100dvh] w-screen flex-col gap-0 overflow-hidden p-0 sm:h-[84dvh] sm:max-h-[760px] sm:w-[calc(100vw-2rem)] sm:max-w-3xl sm:rounded-2xl">
        <DialogHeader className="shrink-0 px-5 pt-4 pb-2">
          <DialogTitle className="flex items-center gap-2 text-base">
            {sourceKindFilter === 'layout' ? <LayoutTemplate className="size-4 text-primary" /> : <FileText className="size-4 text-primary" />}
            {sourceKindFilter === 'layout' ? t('agent.pickerImportLayout') : t('agent.pickerImportPrompt')}
          </DialogTitle>
        </DialogHeader>

        <PickerCategoryTabs tabs={tabs} value={category} onChange={setCategory} />

        <PickerFilterToolbar
          folders={folders}
          folderId={folderId}
          onFolderChange={setFolderId}
          sort={sort}
          onSortChange={setSort}
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder={t('agent.pickerSearchPrompt')}
        />

        {loading ? (
          <div className="flex min-h-48 flex-1 items-center justify-center text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center text-muted-foreground">
            <FileText className="size-8 opacity-45" />
            <p className="text-sm">{scopedAssets.length === 0 ? t('agent.pickerNoPrompts') : t('agent.pickerNoMatchPrompts')}</p>
            {scopedAssets.length > 0 && category !== 'all' && sourceKindFilter !== 'layout' && (
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => { setCategory('all'); setFolderId(''); setQuery(''); }}>
                {t('agent.pickerSwitchToAll', { count: scopedAssets.length })}
              </Button>
            )}
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-3">
            {filteredAssets.map(asset => {
              const selected = selectedId === asset.id;
              const folderName = asset.folderId ? folderMap.get(asset.folderId) : undefined;
              const heading = asset.title?.trim();
              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => setSelectedId(asset.id)}
                  onDoubleClick={() => {
                    onConfirm(asset);
                    void touchAsset(asset.id);
                    onOpenChange(false);
                  }}
                  className={cn(
                    'w-full rounded-xl border bg-card/80 p-3 text-left transition-colors',
                    selected ? 'border-primary bg-primary/[0.04] ring-1 ring-primary/30' : 'border-border/80 hover:border-foreground/20',
                  )}
                  title={asset.content}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                        selected ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
                      )}
                    >
                      {selected && <Check className="size-3" />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {heading && <span className="truncate text-sm font-medium text-foreground">{heading}</span>}
                        {asset.sourceKind === 'layout' && (
                          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                            {t('agent.pickerCatLayout')}
                          </Badge>
                        )}
                        {folderName && (
                          <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px] text-muted-foreground">
                            <Folder className="size-2.5" />
                            {folderName}
                          </Badge>
                        )}
                        {asset.isFavorite && <Heart className="ml-auto size-3.5 fill-primary text-primary" />}
                      </div>
                      <p className="line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                        {asset.content}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/60 px-5 py-3">
          <span className="text-xs text-muted-foreground">{t('agent.pickerTextHint')}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={handleConfirm} disabled={!selectedAsset}>
              {t('agent.pickerImportSelected')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 根据容器宽度计算列数：手机端 2 列，桌面端按可用宽度自适应 */
function calcCols(width: number): number {
  if (width >= 880) return COLS.lg;
  if (width >= 680) return COLS.md;
  if (width >= 480) return COLS.sm;
  return COLS.mobile;
}

export function AgentAssetPickerDialog({
  open,
  maxSelected = 5,
  defaultCategory = 'all',
  onOpenChange,
  onConfirm,
}: AgentAssetPickerDialogProps) {
  const { t } = useI18n();
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [folders, setFolders] = useState<AssetFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<AssetPickerCategory>(defaultCategory);
  const [folderId, setFolderId] = useState('');
  const [sort, setSort] = useState<PickerSortKey>('newest');
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const tagDragRef = useRef({ pointerId: -1, startX: 0, scrollLeft: 0, dragged: false });
  const prevOpenRef = useRef(false);
  const [cols, setCols] = useState<number>(COLS.mobile);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (!open) {
      if (prevOpenRef.current) {
        setQuery('');
        setSelectedTag('');
        setFolderId('');
        setSort('newest');
        setSelectedIds(new Set());
      }
      prevOpenRef.current = false;
      return;
    }

    if (!prevOpenRef.current) {
      prevOpenRef.current = true;
      setCategory(defaultCategory);
      setFolderId('');
      setSelectedTag('');
      setSort('newest');
      setQuery('');
      setSelectedIds(new Set());
      setFolders(listAssetFolders());
      setLoading(true);
      void listImageAssets()
        .then(nextAssets => setAssets(nextAssets))
        .finally(() => setLoading(false));
    }
  }, [defaultCategory, open]);

  const tabs = useMemo<PickerTabItem<AssetPickerCategory>[]>(
    () => [
      { id: 'all', label: t('agent.pickerCatAll'), count: assets.length },
      { id: 'characters', label: t('agent.pickerCatCharacters'), count: assets.filter(a => matchesImageCategory(a, 'characters')).length },
      { id: 'styles', label: t('agent.pickerCatStyles'), count: assets.filter(a => matchesImageCategory(a, 'styles')).length },
      { id: 'favorite', label: t('agent.pickerCatFavorite'), count: assets.filter(a => a.isFavorite).length },
    ],
    [assets, t],
  );

  const categoryAssets = useMemo(
    () =>
      assets.filter(asset => {
        if (!matchesImageCategory(asset, category)) return false;
        if (folderId && asset.folderId !== folderId) return false;
        return true;
      }),
    [assets, category, folderId],
  );

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const asset of categoryAssets) {
      for (const tag of asset.tags) tagSet.add(tag);
    }
    return Array.from(tagSet).sort();
  }, [categoryAssets]);

  const folderMap = useMemo(() => new Map(folders.map(f => [f.id, f.name])), [folders]);

  const filteredAssets = useMemo(
    () =>
      sortAssets(
        categoryAssets.filter(asset => {
          if (selectedTag && !asset.tags.includes(selectedTag)) return false;
          return matchesAsset(asset, query);
        }),
        sort,
      ),
    [categoryAssets, query, selectedTag, sort],
  );

  const selectedAssets = useMemo(
    () => assets.filter(asset => selectedIds.has(asset.id)),
    [assets, selectedIds],
  );

  const handleCategoryChange = (next: AssetPickerCategory) => {
    setCategory(next);
    setSelectedTag('');
  };

  // 监听容器宽度变化以动态计算列数。列表容器在加载/空状态不会渲染，需要等结果出现后再绑定。
  useEffect(() => {
    if (!open || loading || filteredAssets.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;
    const applyWidth = (width: number) => {
      setContainerWidth(width);
      setCols(calcCols(width));
    };
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        applyWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    applyWidth(el.clientWidth);
    return () => observer.disconnect();
  }, [filteredAssets.length, loading, open]);

  const rowCount = Math.ceil(filteredAssets.length / cols);
  const rowHeight = useMemo(() => {
    if (!containerWidth) return 248;
    const totalGap = CARD_GAP * Math.max(0, cols - 1);
    const cardWidth = Math.floor((containerWidth - totalGap) / cols);
    return Math.max(0, cardWidth) + CARD_META_HEIGHT + CARD_GAP;
  }, [cols, containerWidth]);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 3,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [cols, filteredAssets.length, rowVirtualizer]);

  const toggleAsset = useCallback((assetId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
        return next;
      }
      if (next.size >= maxSelected) return next;
      next.add(assetId);
      return next;
    });
  }, [maxSelected]);

  const handleConfirm = useCallback(() => {
    if (selectedAssets.length === 0) return;
    onConfirm(selectedAssets);
    onOpenChange(false);
  }, [onConfirm, onOpenChange, selectedAssets]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nova-panel flex h-[100dvh] max-h-[100dvh] w-screen flex-col gap-0 overflow-hidden p-0 sm:h-[88dvh] sm:max-h-[820px] sm:w-[calc(100vw-2rem)] sm:max-w-5xl sm:rounded-2xl">
        <DialogHeader className="shrink-0 px-5 pt-4 pb-2">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            <Grid3X3 className="size-4 text-primary" />
            <span>{t('agent.pickerImportFromAssets')}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal tabular-nums text-muted-foreground">
              {t('agent.pickerSelectedRatio', { selected: selectedIds.size, max: maxSelected })}
            </span>
          </DialogTitle>
        </DialogHeader>

        <PickerCategoryTabs tabs={tabs} value={category} onChange={handleCategoryChange} />

        <PickerFilterToolbar
          folders={folders}
          folderId={folderId}
          onFolderChange={setFolderId}
          sort={sort}
          onSortChange={setSort}
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder={t('agent.pickerSearchImage')}
        />

        {allTags.length > 0 && (
          <div
            className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border/60 px-5 py-2 touch-pan-x select-none overscroll-x-contain [&::-webkit-scrollbar]:hidden"
            style={{ scrollbarWidth: 'none' }}
            onPointerDown={event => {
              const el = event.currentTarget;
              if (!el || (event.pointerType === 'mouse' && event.button !== 0) || el.scrollWidth <= el.clientWidth) return;
              tagDragRef.current = { pointerId: event.pointerId, startX: event.clientX, scrollLeft: el.scrollLeft, dragged: false };
            }}
            onPointerMove={event => {
              const el = event.currentTarget;
              const state = tagDragRef.current;
              if (state.pointerId !== event.pointerId) return;
              const deltaX = event.clientX - state.startX;
              if (Math.abs(deltaX) > 4) state.dragged = true;
              if (state.dragged) { el.scrollLeft = state.scrollLeft - deltaX; event.preventDefault(); }
            }}
            onPointerUp={() => {
              tagDragRef.current.pointerId = -1;
            }}
            onPointerLeave={() => {
              tagDragRef.current.pointerId = -1;
              tagDragRef.current.dragged = false;
            }}
            onClickCapture={event => {
              if (!tagDragRef.current.dragged) return;
              event.preventDefault();
              event.stopPropagation();
              tagDragRef.current.dragged = false;
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className={cn(
                'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-[11px] transition-colors',
                !selectedTag ? 'border-primary bg-primary text-primary-foreground' : 'border-border/80 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {t('agent.pickerAllTag')}
            </button>
            {allTags.map(tag => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag)}
                className={cn(
                  'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-[11px] transition-colors',
                  selectedTag === tag ? 'border-primary bg-primary text-primary-foreground' : 'border-border/80 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex min-h-48 flex-1 items-center justify-center text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
            <ImageIcon className="size-8 opacity-45" />
            <p className="text-sm">{assets.length === 0 ? t('agent.pickerNoImages') : t('agent.pickerNoMatchImages')}</p>
            {assets.length > 0 && (category !== 'all' || folderId || selectedTag || query) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setCategory('all');
                  setFolderId('');
                  setSelectedTag('');
                  setQuery('');
                }}
              >
                {t('agent.pickerSwitchToAll', { count: assets.length })}
              </Button>
            )}
          </div>
        ) : (
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-3"
            style={{ scrollbarGutter: 'stable' }}
          >
            <div
              className="relative w-full"
              style={{ height: rowVirtualizer.getTotalSize() }}
            >
              {rowVirtualizer.getVirtualItems().map(virtualRow => {
                const rowStart = virtualRow.index * cols;
                const rowItems = filteredAssets.slice(rowStart, rowStart + cols);
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    className="absolute left-0 top-0 w-full"
                    style={{
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <div className="grid gap-2.5 pb-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                      {rowItems.map(asset => {
                        const selected = selectedIds.has(asset.id);
                        const disabled = !selected && selectedIds.size >= maxSelected;
                        const isChar = asset.tags.includes(ASSET_CHARACTER_TAG);
                        const isStyle = !isChar && asset.tags.includes(ASSET_STYLE_TAG);
                        const folderName = asset.folderId ? folderMap.get(asset.folderId) : undefined;
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => toggleAsset(asset.id)}
                            onDragStart={(e) => e.preventDefault()}
                            disabled={disabled}
                            className={cn(
                              'group flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors',
                              selected ? 'border-primary ring-1 ring-primary/40' : 'border-border/80 hover:border-foreground/25',
                              disabled && 'cursor-not-allowed opacity-45',
                            )}
                            title={asset.name}
                          >
                            <div className="relative aspect-square w-full overflow-hidden bg-muted/60">
                              <AssetThumb asset={asset} />
                              {(isChar || isStyle) && (
                                <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                                  {isChar ? <UserRound className="size-2.5" /> : <Sparkles className="size-2.5" />}
                                  {isChar ? t('agent.pickerCatCharacters') : t('agent.pickerCatStyles')}
                                </span>
                              )}
                              <span
                                className={cn(
                                  'absolute right-2 top-2 flex size-5 items-center justify-center rounded-full border shadow-xs transition-colors',
                                  selected ? 'border-primary bg-primary text-primary-foreground' : 'border-white/75 bg-black/40 text-white',
                                )}
                              >
                                {selected && <Check className="size-3" />}
                              </span>
                              {asset.isFavorite && (
                                <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-full bg-black/55 p-1 text-primary">
                                  <Heart className="size-3 fill-current" />
                                </span>
                              )}
                            </div>
                            <div className="flex min-h-[96px] flex-col gap-1 p-2.5">
                              <p className="truncate text-xs font-medium text-foreground">{asset.name}</p>
                              <div className="flex min-h-5 flex-wrap items-center gap-1 overflow-hidden">
                                {folderName && (
                                  <Badge variant="outline" className="h-4.5 gap-0.5 px-1.5 text-[9px] text-muted-foreground">
                                    <Folder className="size-2.5" />
                                    {folderName}
                                  </Badge>
                                )}
                                {asset.tags.slice(0, 2).map(tag => (
                                  <Badge key={tag} variant="outline" className="h-4.5 max-w-full px-1.5 text-[9px] leading-tight">
                                    {tag}
                                  </Badge>
                                ))}
                                {!folderName && asset.tags.length === 0 && (
                                  <span className="text-[10px] text-muted-foreground">{t('canvas.noTags')}</span>
                                )}
                              </div>
                              <p className="line-clamp-2 min-w-0 text-[11px] leading-relaxed text-muted-foreground">
                                {asset.note || asset.prompt || t('agent.pickerNoNote')}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/60 px-5 py-3">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>{t('agent.pickerMultiHint', { max: maxSelected })}</span>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {t('agent.pickerClearSelection')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={handleConfirm} disabled={selectedIds.size === 0}>
              {t('agent.pickerImportSelected')}
              {selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
