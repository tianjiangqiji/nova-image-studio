'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileArchive,
  FileText,
  Grid3X3,
  ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HistoryImagePreview } from '@/components/workspace/results/HistoryImagePreview';
import { ImageHoverActions } from '@/components/workspace/results/ImageHoverActions';
import { getAgentImageBytes } from '@/lib/agent-context-store';
import {
  getAgentImageSourceBadge,
  getAgentImageSourceLabel,
  getUsableAgentImageDescription,
  isPlaceholderAgentDescription,
  type AgentImageRecord,
} from '@/lib/agent-chat-config';
import type { ImageActionPayload } from '@/lib/image-actions';
import { useI18n } from '@/lib/i18n';
import { cn, clampIndex } from '@/lib/utils';
import { createPortal } from 'react-dom';

interface AgentImageGalleryProps {
  images: AgentImageRecord[];
  sessionId: string;
  /** 重新生成图片描述，传入 imgId 返回新描述文本 */
  onRedescribe?: (imgId: string) => Promise<string>;
}

export function AgentImageGallery({ images, sessionId, onRedescribe }: AgentImageGalleryProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewImages, setPreviewImages] = useState<string[] | null>(null);
  const [previewSourceImages, setPreviewSourceImages] = useState<AgentImageRecord[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [descDialogImg, setDescDialogImg] = useState<{ imgId: string; description: string } | null>(null);
  const [descCopied, setDescCopied] = useState(false);
  const [isRedescribing, setIsRedescribing] = useState(false);
  const previewObjectUrlsRef = useRef<string[]>([]);
  const previewTokenRef = useRef(0);

  const revokePreviewUrls = useCallback(() => {
    for (const url of previewObjectUrlsRef.current) URL.revokeObjectURL(url);
    previewObjectUrlsRef.current = [];
  }, []);

  const openPreview = useCallback(async (imgs: AgentImageRecord[], startIndex = 0) => {
    revokePreviewUrls();
    const token = ++previewTokenRef.current;
    const thumbs = imgs.map(i => i.thumbnail);
    setPreviewSourceImages(imgs);
    setPreviewIndex(clampIndex(startIndex, thumbs.length));
    setPreviewImages(thumbs);

    const blobs = await Promise.all(imgs.map(i => getAgentImageBytes(i.imgId, sessionId)));
    if (token !== previewTokenRef.current) return;

    const objectUrls: string[] = [];
    const fullSrcs = thumbs.map((thumb, idx) => {
      const blob = blobs[idx];
      if (!blob) return thumb;
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      return url;
    });
    previewObjectUrlsRef.current = objectUrls;
    setPreviewImages(fullSrcs);
  }, [revokePreviewUrls, sessionId]);

  const closePreview = useCallback(() => {
    previewTokenRef.current++;
    revokePreviewUrls();
    setPreviewImages(null);
    setPreviewSourceImages([]);
  }, [revokePreviewUrls]);

  useEffect(() => revokePreviewUrls, [revokePreviewUrls]);

  const makeActionPayload = useCallback((img: AgentImageRecord): ImageActionPayload => ({
    id: img.imgId,
    name: img.imgId,
    agentImageId: img.imgId,
    sourceKind: 'agent',
    sourceLabel: getAgentImageSourceLabel(img.source),
    sourceRef: img.imgId,
    prompt: getUsableAgentImageDescription(img.description) || img.description,
    note: getUsableAgentImageDescription(img.description),
    sessionId,
  }), [sessionId]);

  // 搜索过滤
  const filteredImages = useMemo(() => {
    if (!searchQuery.trim()) return images;
    const q = searchQuery.toLowerCase();
    return images.filter(img =>
      img.imgId.toLowerCase().includes(q) ||
      img.description.toLowerCase().includes(q)
    );
  }, [images, searchQuery]);

  // 选择 / 取消选择
  const toggleSelect = useCallback((imgId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(imgId)) next.delete(imgId);
      else next.add(imgId);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds(prev => {
      if (prev.size === filteredImages.length) return new Set();
      return new Set(filteredImages.map(i => i.imgId));
    });
  }, [filteredImages]);

  // 打包下载 ZIP
  const handleDownloadSelected = useCallback(async () => {
    if (selectedIds.size === 0) return;
    setDownloading(true);
    try {
      const zip = new JSZip();
      const entries = await Promise.all(
        Array.from(selectedIds).map(async (imgId) => {
          const record = images.find(i => i.imgId === imgId);
          const blob = await getAgentImageBytes(imgId, sessionId);
          if (!blob || !record) return null;
          const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          return { imgId, blob, ext, description: record.description };
        }),
      );
      const validEntries = entries.filter(Boolean);
      // 添加描述文件
      let readme = t('agent.galleryExportHeader');
      for (const entry of validEntries) {
        readme += `${entry!.imgId}.${entry!.ext}\n`;
        readme += t('agent.galleryExportDesc', { desc: entry!.description });
        zip.file(`${entry!.imgId}.${entry!.ext}`, entry!.blob);
      }
      zip.file('README.txt', readme);
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      link.download = `agent-images-${Date.now()}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloading(false);
    }
  }, [selectedIds, images, sessionId, t]);

  // 关闭对话框时清空选择
  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSelectedIds(new Set());
      setSearchQuery('');
    }
  }, []);

  const selectedCount = selectedIds.size;

  return (
    <>
      <Button
        variant="ghost"
        size="xs"
        className="gap-1 text-muted-foreground"
        disabled={images.length === 0}
        onClick={() => setOpen(true)}
        title={t('agent.galleryTriggerTitle')}
      >
        <ImageIcon className="h-3.5 w-3.5" />
        {t('agent.galleryTitle')}
        {images.length > 0 && (
          <span className="ml-0.5 rounded-full bg-muted-foreground/10 px-1 text-[10px] tabular-nums">
            {images.length}
          </span>
        )}
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-4xl sm:h-auto max-h-[90dvh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Grid3X3 className="h-4 w-4" />
              {t('agent.galleryTitle')}
              <span className="text-xs font-normal text-muted-foreground">
                {t('agent.galleryCount', { count: images.length })}
              </span>
            </DialogTitle>
          </DialogHeader>

          {/* 工具栏 */}
          <div className="flex items-center gap-2 border-b pb-3">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={t('agent.gallerySearchPlaceholder')}
                className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={toggleSelectAll}
              className="shrink-0 gap-1.5"
            >
              <Check className="h-3.5 w-3.5" />
              {selectedCount === filteredImages.length && filteredImages.length > 0
                ? t('agent.galleryDeselectAll')
                : t('agent.gallerySelectAll')}
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleDownloadSelected}
              disabled={selectedCount === 0 || downloading}
              className="shrink-0 gap-1.5"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileArchive className="h-3.5 w-3.5" />
              )}
              {downloading
                ? t('agent.galleryZipping')
                : selectedCount > 0
                  ? t('agent.galleryZipSelected', { count: selectedCount })
                  : t('agent.galleryZipAll')}
            </Button>
          </div>

          {/* 图片网格 */}
          {filteredImages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <ImageIcon className="mb-2 h-8 w-8 opacity-40" />
              <p className="text-sm">
                {searchQuery ? t('agent.galleryNoMatch') : t('agent.galleryEmpty')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 overflow-y-auto py-3 sm:grid-cols-3 md:grid-cols-4">
              {filteredImages.map((img, index) => (
                <div
                  key={img.imgId}
                  className={cn(
                    'group relative flex flex-col overflow-hidden rounded-lg border transition-colors',
                    selectedIds.has(img.imgId)
                      ? 'border-primary ring-1 ring-primary/30'
                      : 'border-border hover:border-muted-foreground/30'
                  )}
                >
                  {/* 缩略图 */}
                  <div className="relative aspect-square w-full overflow-hidden bg-muted">
                    <button
                      type="button"
                      onClick={() => void openPreview(filteredImages, index)}
                      className="block h-full w-full"
                    >
                      <img
                        src={img.thumbnail}
                        alt={img.imgId}
                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                      />
                      {/* imgId 角标 */}
                      <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1 text-[9px] text-white">
                        {img.imgId}
                      </span>
                      {/* 来源标签 */}
                      <span className={cn(
                        'absolute right-1.5 top-1.5 rounded px-1 text-[9px] font-medium',
                        img.source === 'generated'
                          ? 'bg-green-500/70 text-white'
                          : img.source === 'asset'
                            ? 'bg-violet-500/70 text-white'
                            : 'bg-blue-500/70 text-white'
                      )}>
                        {getAgentImageSourceBadge(img.source)}
                      </span>
                    </button>
                    <ImageHoverActions
                      payload={makeActionPayload(img)}
                      onPreview={() => void openPreview(filteredImages, index)}
                      showDownload
                      showCopy
                      showAddToAssets
                      showUseAsReference
                      className="grid grid-cols-3 place-content-center place-items-center gap-1.5 p-2 [&>button]:mx-auto [&>div]:mx-auto"
                      extraActions={(
                        <button
                          type="button"
                          onClick={event => {
                            event.preventDefault();
                            event.stopPropagation();
                            setDescDialogImg({ imgId: img.imgId, description: img.description || t('agent.noDesc') });
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                          title={t('agent.viewDescTitle')}
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                      )}
                    />
                  </div>

                  {/* 描述 + 复选框 */}
                  <div className="flex items-start gap-1.5 px-2 py-1.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(img.imgId)}
                      onChange={() => toggleSelect(img.imgId)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                      title={t('agent.selectImageTitle')}
                    />
                    <p className="line-clamp-2 min-w-0 text-[11px] leading-relaxed text-muted-foreground">
                      {img.description || t('agent.noDesc')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 全屏预览 */}
      {previewImages && createPortal(
        <HistoryImagePreview
          images={previewImages}
          alt={t('agent.agentImageAlt')}
          initialIndex={previewIndex}
          onClose={closePreview}
          actionPayloads={previewSourceImages.map(makeActionPayload)}
        />,
        document.body
      )}

      {/* 图片描述对话框 */}
      {descDialogImg && (
        <Dialog open={!!descDialogImg} onOpenChange={(open) => { if (!open) { setDescDialogImg(null); setDescCopied(false); } }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t('agent.descDialogTitle', { imgId: descDialogImg.imgId })}</DialogTitle>
            </DialogHeader>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {descDialogImg.description}
            </div>
            <div className="mt-2 flex items-center justify-end gap-2 border-t pt-3">
              {isPlaceholderAgentDescription(descDialogImg.description) && onRedescribe && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  disabled={isRedescribing}
                  onClick={async () => {
                    setIsRedescribing(true);
                    try {
                      const newDesc = await onRedescribe(descDialogImg.imgId);
                      setDescDialogImg(prev => prev ? { ...prev, description: newDesc || t('agent.noDesc') } : null);
                    } catch {
                      // redescribeImage 内部已处理异常
                    } finally {
                      setIsRedescribing(false);
                    }
                  }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRedescribing ? 'animate-spin' : ''}`} />
                  {isRedescribing ? t('agent.redescribing') : t('agent.redescribeBtn')}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={() => {
                  navigator.clipboard.writeText(descDialogImg.description).catch(() => {});
                  setDescCopied(true);
                  setTimeout(() => setDescCopied(false), 2000);
                }}
              >
                {descCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {descCopied ? t('agent.copiedShort') : t('agent.copyDescBtn')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
