'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  ChevronDown,
  Copy,
  FileArchive,
  FileText,
  Folder,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  Music,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Video,
  Wand2,
} from 'lucide-react';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { HistoryImagePreview } from '@/components/workspace/results/HistoryImagePreview';
import { useImageLazyLoad } from '@/hooks/useImageLazyLoad';
import {
  ASSET_CHARACTER_TAG,
  ASSET_PROMPT_TAG,
  ASSET_STYLE_TAG,
  addImageAsset,
  addTextAsset,
  createAssetFolder,
  deleteAsset,
  deleteAssetFolder,
  emptyAssetTrash,
  formatAssetSize,
  getAssetBlob,
  getAssetThumbnailBlob,
  listAssetFolders,
  listAssets,
  patchAssetItem,
  updateTextAssetContent,
  type AssetFolder,
  type AssetItem,
  type AssetKind,
  type ImageAsset,
  type TextAsset,
} from '@/lib/asset-store';
import { generateAssetMetadata } from '@/lib/asset-metadata-client';
import { dispatchImageActionToast, runImageAction, type ImageActionPayload } from '@/lib/image-actions';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { requireDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { svgBlobToPngDataUrl } from '@/lib/svg-raster';
import { prepareUploadImage } from '@/lib/upload-image-cache';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

interface AssetsWorkspaceProps {
  wideMode?: boolean;
  active?: boolean;
  agentTask?: AgentWorkbenchBinding;
}

type LibraryTab = 'all' | 'characters' | 'prompts' | 'styles' | 'favorite' | 'trash';
type SortKey = 'newest' | 'oldest' | 'used';

const SETTINGS_KEY = 'nova-assets-settings';
const PAGE_SIZE = 48;
const CHARACTER_TAG = ASSET_CHARACTER_TAG;
const PROMPT_TAG = ASSET_PROMPT_TAG;
const STYLE_TAG = ASSET_STYLE_TAG;

const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'all', label: '我的资产' },
  { id: 'characters', label: '角色库' },
  { id: 'prompts', label: '提示词' },
  { id: 'styles', label: '风格' },
  { id: 'favorite', label: '我的收藏' },
  { id: 'trash', label: '回收站' },
];

const KIND_OPTIONS: { value: '' | AssetKind; label: string }[] = [
  { value: '', label: '全部类型' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
  { value: 'text', label: '文本' },
];

export function loadAssetSettings(): { sort: SortKey; viewSize: 'compact' | 'normal' | 'large' } {
  if (typeof window === 'undefined') return { sort: 'newest', viewSize: 'normal' };
  const saved = loadJsonFromStorage<{ sort?: SortKey; viewSize?: 'compact' | 'normal' | 'large' }>(SETTINGS_KEY);
  return {
    sort: saved.sort === 'oldest' || saved.sort === 'used' ? saved.sort : 'newest',
    viewSize: saved.viewSize === 'compact' || saved.viewSize === 'large' ? saved.viewSize : 'normal',
  };
}

function isTextAsset(asset: AssetItem): asset is TextAsset {
  return asset.kind === 'text';
}

function isMediaAsset(asset: AssetItem): asset is ImageAsset {
  return asset.kind !== 'text';
}

function getMediaKind(asset: AssetItem): AssetKind {
  if (isTextAsset(asset)) return 'text';
  return asset.kind || 'image';
}

function getAssetTitle(asset: AssetItem): string {
  if (isTextAsset(asset)) {
    return asset.title?.trim() || asset.content.split(/\r?\n/)[0]?.slice(0, 48) || '提示词模板';
  }
  return asset.name || '未命名素材';
}

function getAssetTags(asset: AssetItem): string[] {
  return asset.tags || [];
}

function splitTags(input: string): string[] {
  return input.split(/[,\s，、]+/).map(tag => tag.trim()).filter(Boolean);
}

function makePayload(asset: ImageAsset): ImageActionPayload {
  return {
    id: asset.id,
    name: asset.name,
    assetId: asset.id,
    mimeType: asset.mimeType,
    sourceKind: asset.sourceKind,
    sourceLabel: asset.sourceLabel,
    sourceRef: asset.sourceRef || asset.id,
    prompt: asset.prompt,
    note: asset.note,
  };
}

function getZipEntryName(asset: ImageAsset): string {
  const safeName = (asset.name || asset.id).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80) || asset.id;
  const ext = asset.mimeType.includes('jpeg') ? 'jpg' : asset.mimeType.split('/')[1] || 'png';
  return safeName.toLowerCase().endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
}

async function prepareAssetMetadataImage(asset: ImageAsset, blob: Blob): Promise<string> {
  const svgPng = await svgBlobToPngDataUrl(blob, 1024);
  if (svgPng) return svgPng;
  const prepared = await prepareUploadImage(new File([blob], getZipEntryName(asset), { type: asset.mimeType || blob.type || 'image/png' }));
  return prepared.dataUrl;
}

function MediaCardPreview({ asset }: { asset: AssetItem }) {
  const lazyLoad = useImageLazyLoad<HTMLDivElement>({ rootMargin: '300px' });
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const kind = getMediaKind(asset);

  useEffect(() => {
    if (kind === 'text' || !lazyLoad.isVisible || !isMediaAsset(asset)) return;
    let cancelled = false;
    let url: string | null = null;

    const loader = kind === 'image' ? getAssetThumbnailBlob(asset) : getAssetBlob(asset.id);
    void loader.then(blob => {
      if (!blob || cancelled) return;
      url = URL.createObjectURL(blob);
      setObjectUrl(url);
    });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset, kind, lazyLoad.isVisible]);

  if (kind === 'text' && isTextAsset(asset)) {
    return (
      <div className="flex size-full items-center justify-center bg-muted/35 p-4 text-center">
        <p className="line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/85">
          {asset.content}
        </p>
      </div>
    );
  }

  return (
    <div ref={lazyLoad.elementRef} className="relative grid size-full place-items-center bg-muted/50">
      {kind === 'image' && objectUrl && (
        <img
          src={objectUrl}
          alt={getAssetTitle(asset)}
          onLoad={lazyLoad.handleImageLoad}
          className="size-full object-cover"
        />
      )}
      {kind === 'image' && !objectUrl && <ImageIcon size={30} strokeWidth={1.4} className="text-muted-foreground" />}
      {kind === 'video' && (
        objectUrl ? (
          <video src={objectUrl} muted playsInline preload="metadata" className="size-full object-cover" />
        ) : (
          <Video size={32} strokeWidth={1.4} className="text-muted-foreground" />
        )
      )}
      {kind === 'audio' && <Music size={34} strokeWidth={1.4} className="text-muted-foreground" />}
    </div>
  );
}

function FullMediaPreview({ asset }: { asset: AssetItem }) {
  const [url, setUrl] = useState<string | null>(null);
  const kind = getMediaKind(asset);

  useEffect(() => {
    if (kind === 'text') return;
    let cancelled = false;
    let created: string | null = null;
    void getAssetBlob(asset.id).then(blob => {
      if (!blob || cancelled) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [asset.id, kind]);

  if (isTextAsset(asset)) {
    return (
      <div className="max-h-[70vh] w-full overflow-y-auto rounded-xl border border-border bg-muted/60 p-5 text-sm leading-7 whitespace-pre-wrap break-words select-text">
        {asset.content}
      </div>
    );
  }

  if (!url) {
    return (
      <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />加载中...
      </div>
    );
  }

  if (kind === 'video') return <video src={url} controls className="max-h-[72vh] w-full rounded-xl bg-black" />;
  if (kind === 'audio') return <audio src={url} controls className="w-full py-6" />;
  return <img src={url} alt={getAssetTitle(asset)} className="max-h-[72vh] w-full rounded-xl object-contain" />;
}

export function AssetsWorkspace({ active = true, agentTask }: AssetsWorkspaceProps) {
  const { t: tr } = useI18n();
  const [tab, setTab] = useState<LibraryTab>('all');
  const [kindFilter, setKindFilter] = useState<'' | AssetKind>('');
  const [folderId, setFolderId] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>(() => loadAssetSettings().sort);
  const [offset, setOffset] = useState(0);

  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [folders, setFolders] = useState<AssetFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftRefFile, setDraftRefFile] = useState<File | null>(null);

  const [editTarget, setEditTarget] = useState<AssetItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editFolderId, setEditFolderId] = useState('');
  const [generatingMeta, setGeneratingMeta] = useState(false);

  const [previewAsset, setPreviewAsset] = useState<AssetItem | null>(null);
  const [previewImageOpen, setPreviewImageOpen] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [emptyTrashConfirm, setEmptyTrashConfirm] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [allRows, folderRows] = await Promise.all([
        listAssets(undefined, { includeTrashed: true }),
        Promise.resolve(listAssetFolders()),
      ]);
      setAssets(allRows);
      setFolders(folderRows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  useEffect(() => {
    const saved = loadAssetSettings();
    saveJsonToStorage(SETTINGS_KEY, { ...saved, sort });
  }, [sort]);

  const totalBytes = useMemo(
    () => assets.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [assets],
  );

  const libraryMode = tab === 'prompts' || tab === 'styles';
  const createLabel = tab === 'styles' ? '新建风格' : tab === 'prompts' ? '新建提示词' : '新建角色';

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = assets.filter(asset => {
      const trashed = Boolean(asset.trashedAt);
      if (tab === 'trash') {
        if (!trashed) return false;
      } else {
        if (trashed) return false;
      }

      const tags = getAssetTags(asset);
      const kind = getMediaKind(asset);

      if (tab === 'characters' && !tags.includes(CHARACTER_TAG)) return false;
      if (tab === 'prompts' && kind !== 'text' && !tags.includes(PROMPT_TAG)) return false;
      if (tab === 'styles' && !tags.includes(STYLE_TAG)) return false;
      if (tab === 'favorite' && !asset.isFavorite) return false;

      if (!libraryMode && kindFilter && kind !== kindFilter) return false;
      if (!libraryMode && folderId && asset.folderId !== folderId) return false;

      if (!q) return true;
      const haystack = [
        getAssetTitle(asset),
        isTextAsset(asset) ? asset.content : asset.note,
        isMediaAsset(asset) ? asset.prompt || '' : '',
        tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    rows.sort((a, b) => {
      if (sort === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0);
      if (sort === 'used') return (b.lastUsedAt || b.createdAt || 0) - (a.lastUsedAt || a.createdAt || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    return rows;
  }, [assets, folderId, kindFilter, libraryMode, search, sort, tab]);

  const pageAssets = useMemo(
    () => filteredAssets.slice(offset, offset + PAGE_SIZE),
    [filteredAssets, offset],
  );

  const imagePayloads = useMemo(
    () => filteredAssets.filter(a => isMediaAsset(a) && getMediaKind(a) === 'image').map(a => makePayload(a as ImageAsset)),
    [filteredAssets],
  );

  const changeTab = (next: LibraryTab) => {
    if (next === tab) return;
    setTab(next);
    setOffset(0);
    setKindFilter('');
    setFolderId('');
    setSearch('');
  };

  const handleFilesUpload = async (fileList: FileList | null) => {
    if (!fileList?.length || libraryMode || tab === 'trash' || busy) return;
    const files = Array.from(fileList).filter(
      f => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type.startsWith('audio/'),
    );
    if (files.length === 0) {
      dispatchImageActionToast('请选择图片、视频或音频文件', 'info');
      return;
    }

    const targetTask = agentTask;
    setBusy(true);
    try {
      const tags = tab === 'characters' ? [CHARACTER_TAG] : [];
      let lastSavedId: string | undefined;
      for (const file of files) {
        let blob: Blob = file;
        if (file.type.startsWith('image/')) {
          try {
            const prepared = await prepareUploadImage(file);
            const res = await fetch(prepared.dataUrl);
            blob = await res.blob();
          } catch {
            blob = file;
          }
        }
        const saved = await addImageAsset({
          blob,
          name: file.name,
          tags,
          folderId: folderId || undefined,
          isFavorite: tab === 'favorite' ? true : undefined,
          sourceKind: 'upload',
          sourceLabel: '本地上传',
        });
        if (saved?.id) lastSavedId = saved.id;
      }
      if (targetTask) {
        targetTask.onUpdate({
          status: 'completed',
          ...(lastSavedId ? { resourceId: lastSavedId } : {}),
        });
      }
      dispatchImageActionToast(`已导入 ${files.length} 个素材`, 'success');
      await reload();
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : '导入失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAgentTaskImages = async () => {
    if (!agentTask || agentTask.images.length === 0 || busy) return;
    const targetTask = agentTask;
    setBusy(true);
    try {
      let lastSavedId: string | undefined;
      for (const img of targetTask.images) {
        const res = await fetch(img.dataUrl);
        const blob = await res.blob();
        const saved = await addImageAsset({
          blob,
          name: img.name,
          folderId: folderId || undefined,
          sourceKind: 'agent',
          sourceLabel: 'Agent 保存',
        });
        if (saved?.id) lastSavedId = saved.id;
      }
      targetTask.onUpdate({
        status: 'completed',
        ...(lastSavedId ? { resourceId: lastSavedId } : {}),
      });
      dispatchImageActionToast(`已保存 ${targetTask.images.length} 张素材`, 'success');
      await reload();
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = draftTitle.trim();
    const trimmedPrompt = draftPrompt.trim();
    if (!trimmedTitle) {
      dispatchImageActionToast('请输入名称', 'info');
      return;
    }
    if (tab !== 'prompts' && !draftRefFile) {
      dispatchImageActionToast('请先上传参考图', 'info');
      return;
    }
    if (libraryMode && !trimmedPrompt) {
      dispatchImageActionToast('请输入提示词内容', 'info');
      return;
    }

    setBusy(true);
    try {
      if (tab === 'prompts') {
        await addTextAsset({
          title: trimmedTitle,
          content: trimmedPrompt,
          tags: [PROMPT_TAG],
          folderId: folderId || undefined,
          sourceKind: 'manual',
          sourceLabel: '新建提示词',
        });
      } else if (draftRefFile) {
        await addImageAsset({
          blob: draftRefFile,
          name: trimmedTitle,
          prompt: trimmedPrompt || undefined,
          note: trimmedPrompt || '',
          tags: [tab === 'styles' ? STYLE_TAG : CHARACTER_TAG],
          folderId: folderId || undefined,
          sourceKind: 'upload',
          sourceLabel: tab === 'styles' ? '新建风格' : '新建角色',
        });
      }
      setCreateOpen(false);
      setDraftTitle('');
      setDraftPrompt('');
      setDraftRefFile(null);
      await reload();
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : '创建失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEditDialog = (asset: AssetItem) => {
    setEditTarget(asset);
    setEditTitle(getAssetTitle(asset));
    setEditTags(getAssetTags(asset).join(', '));
    setEditNote(isMediaAsset(asset) ? asset.note : '');
    setEditContent(isTextAsset(asset) ? asset.content : '');
    setEditFolderId(asset.folderId || '');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editTitle.trim()) return;
    setBusy(true);
    try {
      if (isTextAsset(editTarget) && editContent.trim() && editContent.trim() !== editTarget.content) {
        await updateTextAssetContent(editTarget.id, editContent.trim());
      }
      await patchAssetItem(editTarget.id, {
        name: editTitle.trim(),
        title: editTitle.trim(),
        tags: splitTags(editTags),
        note: editNote,
        folderId: editFolderId || null,
      });
      setEditTarget(null);
      await reload();
      dispatchImageActionToast('已更新素材信息', 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : '更新失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateMeta = async () => {
    if (!editTarget || !isMediaAsset(editTarget) || getMediaKind(editTarget) !== 'image' || generatingMeta) return;
    setGeneratingMeta(true);
    try {
      const textConfig = requireDefaultConfiguredTextModel('imageDescribe');
      const blob = await getAssetBlob(editTarget.id);
      if (!blob) throw new Error('找不到原图文件');
      const dataUrl = await prepareAssetMetadataImage(editTarget, blob);
      const suggestion = await generateAssetMetadata({
        apiKey: textConfig.apiKey,
        model: textConfig.modelId,
        baseUrl: textConfig.baseUrl,
        imageDataUrl: dataUrl,
        currentName: editTitle,
        currentTags: splitTags(editTags),
        currentNote: editNote,
      });
      if (suggestion.name) setEditTitle(suggestion.name);
      if (suggestion.tags?.length) setEditTags(suggestion.tags.join(', '));
      if (suggestion.note) setEditNote(suggestion.note);
      dispatchImageActionToast('AI 已补全标签与备注', 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : 'AI 生成失败', 'error');
    } finally {
      setGeneratingMeta(false);
    }
  };

  const handleDownloadAsset = async (asset: AssetItem) => {
    if (isTextAsset(asset)) {
      const blob = new Blob([asset.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${getAssetTitle(asset)}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const blob = await getAssetBlob(asset.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getZipEntryName(asset);
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = async () => {
    const mediaRows = filteredAssets.filter(isMediaAsset);
    if (mediaRows.length === 0) return;
    setBusy(true);
    try {
      const zip = new JSZip();
      for (const item of mediaRows) {
        const blob = await getAssetBlob(item.id);
        if (blob) zip.file(getZipEntryName(item), blob);
      }
      const out = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(out);
      const a = document.createElement('a');
      a.href = url;
      a.download = `yaoxing-assets-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      dispatchImageActionToast(`已导出 ${mediaRows.length} 个素材`, 'success');
    } finally {
      setBusy(false);
    }
  };

  const openAssetPreview = (asset: AssetItem) => {
    if (previewImageUrl) {
      URL.revokeObjectURL(previewImageUrl);
      setPreviewImageUrl(null);
    }
    if (isMediaAsset(asset) && getMediaKind(asset) === 'image') {
      setPreviewAsset(asset);
      setPreviewImageOpen(true);
      void getAssetBlob(asset.id).then(blob => {
        if (!blob) return;
        setPreviewImageUrl(URL.createObjectURL(blob));
      });
      return;
    }
    setPreviewImageOpen(false);
    setPreviewAsset(asset);
  };

  const activeFolder = folders.find(f => f.id === folderId);

  return (
    <>
      <section
        className="nova-library-page nova-page-enter"
        onDragOver={e => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDrag(true);
          }
        }}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
        }}
        onDrop={e => {
          e.preventDefault();
          setDrag(false);
          void handleFilesUpload(e.dataTransfer.files);
        }}
      >
        <div className="nova-library-tabs asset-tabs">
          {TABS.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => changeTab(item.id)}
            >
              {item.label}
            </button>
          ))}
          <div className="ml-auto hidden shrink-0 items-center gap-2 text-xs text-muted-foreground lg:flex">
            <span>本地存储：{formatAssetSize(totalBytes)}</span>
            <span>·</span>
            <span>共 {assets.filter(a => !a.trashedAt).length} 项</span>
          </div>
        </div>

        {agentTask?.task.action === 'save' && agentTask.images.length > 0 && agentTask.task.status !== 'completed' && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {agentTask.images.map(image => (
                <img key={image.id} src={image.dataUrl} alt={image.name} className="size-12 rounded-lg border border-border object-cover" />
              ))}
            </div>
            <Button size="sm" onClick={() => void handleSaveAgentTaskImages()} disabled={busy || agentTask.task.status === 'running'}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <ImagePlus className="mr-1.5 size-4" />}
              {tr('agent.workbench.saveAttachments', { count: agentTask.images.length })}
            </Button>
          </div>
        )}

        <div className="nova-library-toolbar asset-toolbar">
          <div className="nova-library-filters">
            {(['newest', 'oldest', 'used'] as const).map(s => (
              <button
                key={s}
                type="button"
                className={cn(
                  'nova-pill !h-8 !text-xs',
                  sort === s ? '!bg-foreground !text-background' : '!bg-transparent !border-transparent text-muted-foreground',
                )}
                onClick={() => setSort(s)}
              >
                {s === 'newest' ? '最新' : s === 'oldest' ? '最早' : '常用'}
              </button>
            ))}
          </div>

          <div className="nova-library-actions ml-auto">
            {!libraryMode && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger className="nova-pill">
                    {KIND_OPTIONS.find(k => k.value === kindFilter)?.label || '类型'}
                    <ChevronDown size={13} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-36">
                    {KIND_OPTIONS.map(option => (
                      <DropdownMenuItem key={option.value || 'all'} onClick={() => { setKindFilter(option.value); setOffset(0); }}>
                        {option.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Popover open={folderPickerOpen} onOpenChange={setFolderPickerOpen}>
                  <PopoverTrigger asChild>
                    <button type="button" className="nova-pill">
                      <Folder size={15} />
                      <span className="max-w-24 truncate">{activeFolder?.name ?? '全部文件夹'}</span>
                      <ChevronDown size={13} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64 p-2">
                    <button
                      type="button"
                      className="nova-menu-row"
                      data-active={!folderId}
                      onClick={() => { setFolderId(''); setOffset(0); setFolderPickerOpen(false); }}
                    >
                      <Folder size={16} />全部文件夹
                    </button>
                    <div className="max-h-56 overflow-auto">
                      {folders.map(item => (
                        <div key={item.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            data-active={folderId === item.id}
                            className="nova-menu-row min-w-0 flex-1"
                            onClick={() => { setFolderId(item.id); setOffset(0); setFolderPickerOpen(false); }}
                          >
                            <Folder size={15} />
                            <span className="truncate">{item.name}</span>
                          </button>
                          <button
                            type="button"
                            className="nova-icon-btn !size-8"
                            title="删除文件夹"
                            onClick={() => {
                              void deleteAssetFolder(item.id).then(() => {
                                if (folderId === item.id) setFolderId('');
                                void reload();
                              });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="nova-menu-row mt-1 rounded-none! border-t"
                      onClick={() => { setFolderPickerOpen(false); setNewFolderName(''); setNewFolderOpen(true); }}
                    >
                      <FolderPlus size={16} />新建文件夹
                    </button>
                  </PopoverContent>
                </Popover>

                {filteredAssets.some(isMediaAsset) && (
                  <button type="button" className="nova-pill" disabled={busy} onClick={() => void handleExportZip()}>
                    <FileArchive size={15} />导出
                  </button>
                )}

                {tab === 'trash' ? (
                  <button
                    type="button"
                    className="nova-pill text-destructive"
                    disabled={busy || filteredAssets.length === 0}
                    onClick={() => setEmptyTrashConfirm(true)}
                  >
                    <Trash2 size={15} />清空回收站
                  </button>
                ) : (
                  <>
                    {tab === 'characters' && (
                      <button
                        type="button"
                        className="nova-pill"
                        onClick={() => { setDraftTitle(''); setDraftPrompt(''); setDraftRefFile(null); setCreateOpen(true); }}
                      >
                        <Plus size={16} />{createLabel}
                      </button>
                    )}
                    <label className="nova-pill cursor-pointer" aria-disabled={busy}>
                      <Plus size={16} />
                      {tab === 'characters' ? '上传角色' : '新建素材'}
                      <input
                        ref={uploadInputRef}
                        type="file"
                        accept="image/*,video/*,audio/*"
                        multiple
                        className="sr-only"
                        disabled={busy}
                        onChange={e => {
                          void handleFilesUpload(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </>
                )}
              </>
            )}

            {libraryMode && (
              <button
                type="button"
                className="nova-pill"
                onClick={() => { setDraftTitle(''); setDraftPrompt(''); setDraftRefFile(null); setCreateOpen(true); }}
              >
                <Plus size={16} />{createLabel}
              </button>
            )}

            <label className="nova-library-search">
              <input
                type="search"
                placeholder={tab === 'prompts' ? '搜索提示词' : tab === 'styles' ? '搜索风格' : '搜索资产...'}
                value={search}
                onChange={e => { setSearch(e.target.value); setOffset(0); }}
              />
              <Search size={16} />
            </label>
          </div>
        </div>

        {loading && assets.length === 0 ? (
          <div className="nova-empty-state">
            <Loader2 className="size-6 animate-spin" />
            <p>正在加载本地资产...</p>
          </div>
        ) : libraryMode ? (
          <div key={tab} className="nova-tab-enter grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pageAssets.length === 0 ? (
              <div className="nova-empty-state nova-tab-enter col-span-full">
                <FileText size={38} strokeWidth={1.3} />
                <p>
                  {search
                    ? '没有匹配结果'
                    : tab === 'styles'
                      ? '还没有保存的风格预设。保存参考图与提示词后可在创作台快速取用。'
                      : '还没有保存的提示词模板。点击「新建提示词」或从创作台保存即可复用。'}
                </p>
                {!search && (
                  <button
                    type="button"
                    className="nova-pill"
                    onClick={() => { setDraftTitle(''); setDraftPrompt(''); setDraftRefFile(null); setCreateOpen(true); }}
                  >
                    <Plus size={16} />{createLabel}
                  </button>
                )}
              </div>
            ) : (
              pageAssets.map(item => {
                const textBody = isTextAsset(item) ? item.content : (item.prompt || item.note || '');
                const itemTitle = getAssetTitle(item);
                return (
                  <article key={item.id} className="nova-panel nova-card-hover min-w-0 overflow-hidden text-left">
                    {tab === 'styles' && isMediaAsset(item) && (
                      <button
                        type="button"
                        className="block h-40 w-full overflow-hidden bg-muted/40"
                        aria-label={itemTitle}
                        onClick={() => openAssetPreview(item)}
                      >
                        <MediaCardPreview asset={item} />
                      </button>
                    )}
                    <div className="p-4">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <span className="min-w-0 flex-1 truncate">{itemTitle}</span>
                        <button
                          type="button"
                          className="nova-icon-btn size-7!"
                          title="复制提示词"
                          onClick={() => {
                            void navigator.clipboard.writeText(textBody).then(() => {
                              setCopiedId(item.id);
                              dispatchImageActionToast('已复制提示词', 'success');
                              setTimeout(() => setCopiedId(c => (c === item.id ? '' : c)), 1800);
                            });
                          }}
                        >
                          {copiedId === item.id ? '✓' : <Copy size={14} />}
                        </button>
                        <button
                          type="button"
                          className="nova-icon-btn size-7!"
                          title="编辑"
                          onClick={() => openEditDialog(item)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="nova-icon-btn size-7!"
                          title="移入回收站"
                          onClick={() => void patchAssetItem(item.id, { trashedAt: Date.now() }).then(() => reload())}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      {textBody && <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-muted-foreground">{textBody}</p>}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        ) : (
          <div data-dragging={drag} className="nova-library-content">
            {pageAssets.length === 0 ? (
              <div className="nova-empty-state nova-tab-enter">
                <ImageIcon size={38} strokeWidth={1.3} />
                <p>
                  {tab === 'all' && !search
                    ? '暂无素材。点击「新建素材」或直接拖入图片 / 视频 / 音频，支持批量导入。'
                    : tab === 'trash'
                      ? '回收站为空'
                      : '当前分类下暂无匹配素材'}
                </p>
                {!search && tab !== 'trash' && tab !== 'favorite' && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {tab === 'characters' && (
                      <button
                        type="button"
                        className="nova-pill"
                        onClick={() => { setDraftTitle(''); setDraftPrompt(''); setDraftRefFile(null); setCreateOpen(true); }}
                      >
                        <Plus size={16} />{createLabel}
                      </button>
                    )}
                    <button type="button" className="nova-pill" onClick={() => uploadInputRef.current?.click()}>
                      <Plus size={16} />{tab === 'characters' ? '上传角色' : '新建素材'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="nova-media-grid">
                {pageAssets.map((asset, index) => {
                  const kind = getMediaKind(asset);
                  const title = getAssetTitle(asset);
                  const tags = getAssetTags(asset);
                  const kindLabel = kind === 'image' ? '图片' : kind === 'video' ? '视频' : kind === 'audio' ? '音频' : '文本';
                  return (
                    <article
                      key={asset.id}
                      className="nova-media-card group nova-reveal-in"
                      style={{ animationDelay: `${Math.min(index, 5) * 25}ms` }}
                    >
                      <div className="nova-media-cover">
                        <button
                          type="button"
                          className="nova-media-preview"
                          aria-label={title}
                          onClick={() => openAssetPreview(asset)}
                        >
                          <MediaCardPreview asset={asset} />
                        </button>
                        <span className="nova-media-kind">{kindLabel}</span>
                        {tab !== 'trash' && (
                          <button
                            type="button"
                            className="nova-media-hover-action"
                            aria-label="收藏"
                            aria-pressed={Boolean(asset.isFavorite)}
                            disabled={busy}
                            onClick={() => void patchAssetItem(asset.id, { isFavorite: !asset.isFavorite }).then(() => reload())}
                          >
                            <Heart size={16} fill={asset.isFavorite ? 'currentColor' : 'none'} />
                          </button>
                        )}
                      </div>
                      <div className="nova-media-caption">
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            className="block max-w-full truncate text-left text-sm font-medium"
                            title={title}
                            onClick={() => openAssetPreview(asset)}
                          >
                            {title}
                          </button>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {formatAssetSize(asset.sizeBytes)}
                            {tags.length > 0 ? ` · ${tags.join(' / ')}` : ''}
                          </p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger className="nova-icon-btn !size-8" aria-label="更多操作">
                            <MoreHorizontal size={18} />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="w-44 p-1.5" align="end">
                            {tab === 'trash' ? (
                              <>
                                <DropdownMenuItem onClick={() => void patchAssetItem(asset.id, { trashedAt: null }).then(() => reload())}>
                                  <RotateCcw className="size-3.5" />恢复
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => void deleteAsset(asset.id).then(() => reload())}
                                >
                                  <Trash2 className="size-3.5" />彻底删除
                                </DropdownMenuItem>
                              </>
                            ) : (
                              <>
                                <DropdownMenuItem onClick={() => openEditDialog(asset)}>
                                  <Pencil className="size-3.5" />编辑标签与分类
                                </DropdownMenuItem>
                                {isMediaAsset(asset) && kind === 'image' && (
                                  <DropdownMenuItem onClick={() => void runImageAction('use-as-reference', makePayload(asset))}>
                                    <ArrowUpRight className="size-3.5" />用于参考生图
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onClick={() => void handleDownloadAsset(asset)}>
                                  <ArrowDownToLine className="size-3.5" />下载
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => void patchAssetItem(asset.id, { trashedAt: Date.now() }).then(() => reload())}
                                >
                                  <Trash2 className="size-3.5" />移入回收站
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {(offset > 0 || filteredAssets.length > PAGE_SIZE) && (
          <div className="mt-6 flex items-center justify-center gap-3">
            <button type="button" className="nova-pill" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE_SIZE))}>
              上一页
            </button>
            <span className="nova-tabular text-sm text-muted-foreground">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, filteredAssets.length)} / {filteredAssets.length}
            </span>
            <button
              type="button"
              className="nova-pill"
              disabled={offset + PAGE_SIZE >= filteredAssets.length}
              onClick={() => setOffset(o => o + PAGE_SIZE)}
            >
              下一页
            </button>
          </div>
        )}
      </section>

      {/* 新建角色 / 风格 / 提示词 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{createLabel}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={e => void handleCreateSubmit(e)}>
            <label className="grid gap-1.5 text-xs">
              <span>名称</span>
              <Input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} maxLength={120} placeholder="输入名称" />
            </label>
            {tab !== 'prompts' && (
              <label className="grid gap-1.5 text-xs">
                <span>参考图</span>
                <span className="relative flex min-h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground">
                  <ImageIcon size={15} />
                  <span className="truncate">{draftRefFile?.name || '点击上传参考图'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={e => setDraftRefFile(e.target.files?.[0] || null)}
                  />
                </span>
              </label>
            )}
            <label className="grid gap-1.5 text-xs">
              <span>{tab === 'characters' ? '角色描述（选填）' : tab === 'styles' ? '风格提示词' : '提示词内容'}</span>
              <Textarea
                rows={4}
                value={draftPrompt}
                onChange={e => setDraftPrompt(e.target.value)}
                placeholder={tab === 'prompts' ? '支持 {{变量}} 占位符模板...' : '输入描述或提示词'}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>取消</Button>
              <Button type="submit" disabled={busy}>保存</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 编辑资产 */}
      <Dialog open={Boolean(editTarget)} onOpenChange={open => { if (!open) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>编辑资产与分类</DialogTitle>
          </DialogHeader>
          {editTarget && (
            <form className="grid gap-3" onSubmit={e => void handleEditSubmit(e)}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">名称</span>
                {isMediaAsset(editTarget) && getMediaKind(editTarget) === 'image' && (
                  <Button type="button" variant="ghost" size="xs" className="gap-1 text-primary" disabled={generatingMeta} onClick={() => void handleGenerateMeta()}>
                    {generatingMeta ? <Loader2 className="size-3 animate-spin" /> : <Wand2 className="size-3" />}
                    <Sparkles className="size-3" />AI 补全标签
                  </Button>
                )}
              </div>
              <Input value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder="名称" />
              <label className="grid gap-1 text-xs">
                <span className="text-muted-foreground">标签（逗号分隔，含「角色 / 风格预设 / 提示词模板」可归入对应分类）</span>
                <Input value={editTags} onChange={e => setEditTags(e.target.value)} placeholder="如：角色, 赛博朋克" />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="text-muted-foreground">文件夹</span>
                <select
                  value={editFolderId}
                  onChange={e => setEditFolderId(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">根目录（未分组）</option>
                  {folders.map(f => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </label>
              {isTextAsset(editTarget) ? (
                <label className="grid gap-1 text-xs">
                  <span className="text-muted-foreground">提示词正文</span>
                  <Textarea rows={4} value={editContent} onChange={e => setEditContent(e.target.value)} />
                </label>
              ) : (
                <label className="grid gap-1 text-xs">
                  <span className="text-muted-foreground">备注</span>
                  <Textarea rows={3} value={editNote} onChange={e => setEditNote(e.target.value)} />
                </label>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>取消</Button>
                <Button type="submit" disabled={busy || !editTitle.trim()}>保存</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 新建文件夹 */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>新建文件夹</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={e => {
              e.preventDefault();
              if (!newFolderName.trim()) return;
              createAssetFolder(newFolderName);
              setNewFolderOpen(false);
              setNewFolderName('');
              void reload();
            }}
          >
            <Input autoFocus value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder="输入文件夹名称" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setNewFolderOpen(false)}>取消</Button>
              <Button type="submit" disabled={!newFolderName.trim()}>创建</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 图片全屏预览 */}
      {previewImageOpen && previewAsset && previewImageUrl && isMediaAsset(previewAsset) && getMediaKind(previewAsset) === 'image' && (
        <HistoryImagePreview
          images={[previewImageUrl]}
          alt={getAssetTitle(previewAsset)}
          onClose={() => {
            setPreviewImageOpen(false);
            setPreviewAsset(null);
            if (previewImageUrl) {
              URL.revokeObjectURL(previewImageUrl);
              setPreviewImageUrl(null);
            }
          }}
          initialIndex={0}
          actionPayloads={imagePayloads.length > 0 ? imagePayloads : [makePayload(previewAsset)]}
          showAddToAssets={false}
        />
      )}

      {/* 视频 / 音频 / 文本预览 */}
      <Dialog
        open={Boolean(previewAsset && (isTextAsset(previewAsset) || getMediaKind(previewAsset) !== 'image'))}
        onOpenChange={open => { if (!open) setPreviewAsset(null); }}
      >
        <DialogContent className={previewAsset && isTextAsset(previewAsset) ? 'sm:max-w-2xl' : 'sm:max-w-4xl'}>
          <DialogHeader>
            <DialogTitle>{previewAsset ? getAssetTitle(previewAsset) : ''}</DialogTitle>
          </DialogHeader>
          {previewAsset && <FullMediaPreview asset={previewAsset} />}
        </DialogContent>
      </Dialog>

      {/* 清空回收站确认 */}
      {emptyTrashConfirm && (
        <ConfirmDialog
          title="清空回收站"
          message="确认永久删除回收站内的全部素材？此操作不可撤销。"
          confirmText="清空"
          onConfirm={() => {
            setEmptyTrashConfirm(false);
            void emptyAssetTrash().then(() => reload());
          }}
          onCancel={() => setEmptyTrashConfirm(false)}
        />
      )}
    </>
  );
}
