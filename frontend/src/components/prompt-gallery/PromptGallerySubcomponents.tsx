'use client';

import { useState, useEffect, useRef, useCallback, memo } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Copy, Check, ChevronLeft, ChevronRight, Maximize2, X, Tag, Download, ImagePlus, Wand2, Save, ImageOff, ScanText, ArrowUpRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { runImageAction, dispatchImageActionToast, type ImageActionPayload } from '@/lib/image-actions';
import { addTextAsset } from '@/lib/asset-store';
import { useBodyScrollLock } from '@/lib/scroll-lock';
import { t, useI18n } from '@/lib/i18n';
import type { PromptGalleryItem } from '@/lib/prompt-gallery-types';

export type { PromptGalleryItem };

function translateGalleryTag(tag: string): string {
  return tag === '需要参考图' ? t('promptGallery.needsRefTag') : tag;
}

function makePromptGalleryImagePayload(
  prompt: PromptGalleryItem & { uniqueKey: string },
  imageUrl: string,
  index: number,
): ImageActionPayload {
  return {
    id: `${prompt.uniqueKey}-${index}`,
    name: `${prompt.title || t('promptGallery.imageNameFallback')}-${index + 1}`,
    src: imageUrl,
    sourceKind: 'prompt-gallery',
    sourceLabel: t('promptGallery.sourceLabel'),
    sourceRef: `${prompt.uniqueKey}:${index}`,
    prompt: prompt.content,
  };
}

export const PromptCard = memo(function PromptCard({
  prompt,
  onShowDetail,
  onShowImages,
  imageCache,
  onImageLoad,
}: {
  prompt: PromptGalleryItem & { uniqueKey: string };
  onShowDetail: () => void;
  onShowImages: (initialIndex?: number) => void;
  imageCache: Set<string>;
  onImageLoad: (url: string) => void;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failedSrc, setFailedSrc] = useState('');
  const [isVisible, setIsVisible] = useState(false);
  const cardRef = useRef<HTMLElement>(null);

  const total = prompt.images.length;
  const currentImageUrl = prompt.images[imageIndex];
  const cardImageUrl = imageIndex === 0 && prompt.thumbnail ? prompt.thumbnail : currentImageUrl;
  const imageLoaded = Boolean(cardImageUrl) && imageCache.has(cardImageUrl);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px', threshold: 0.01 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(prompt.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      dispatchImageActionToast(t('promptGallery.copyFailed'), 'error');
    }
  };

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (saving) return;
    setSaving(true);
    try {
      await addTextAsset({
        content: prompt.content,
        sourceKind: 'prompt-gallery',
        sourceLabel: t('promptGallery.sourceLabel'),
        sourceRef: prompt.uniqueKey,
      });
      setSaved(true);
      dispatchImageActionToast(t('promptGallery.saveAssetToast'), 'success');
      setTimeout(() => setSaved(false), 1800);
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : t('promptGallery.saveAssetFailedToast'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const categoryLabel = prompt.category && ['全部', '电商', '角色', '海报', '角色卡', '古装', '穿搭', '发型', '其他'].includes(prompt.category)
    ? t(`promptGallery.categories.${prompt.category}` as 'promptGallery.categories.全部')
    : prompt.category;

  return (
    <article ref={cardRef} className="nova-gallery-card nova-reveal-in">
      {cardImageUrl && (
        <div className="nova-gallery-image relative bg-muted">
          <button
            type="button"
            className="absolute inset-0 grid place-items-center cursor-pointer"
            title={prompt.title}
            onClick={() => onShowImages(imageIndex)}
          >
            {isVisible ? (
              failedSrc === cardImageUrl ? (
                <ImageOff size={24} className="text-muted-foreground" />
              ) : (
                <img
                  src={cardImageUrl}
                  alt={prompt.title}
                  loading="lazy"
                  className={`absolute inset-0 size-full object-cover ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
                  onLoad={() => onImageLoad(cardImageUrl)}
                  onError={() => setFailedSrc(cardImageUrl)}
                />
              )
            ) : (
              <div className="nova-shimmer absolute inset-0" />
            )}
          </button>

          {total > 1 && (
            <div className="gallery-pager">
              <button
                type="button"
                title={t('promptGallery.prevImage')}
                onClick={(e) => { e.stopPropagation(); setImageIndex((imageIndex + total - 1) % total); }}
              >
                <ChevronLeft size={15} />
              </button>
              <span>{imageIndex + 1} / {total}</span>
              <button
                type="button"
                title={t('promptGallery.nextImage')}
                onClick={(e) => { e.stopPropagation(); setImageIndex((imageIndex + 1) % total); }}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="gallery-peek"
            onClick={(e) => { e.stopPropagation(); onShowDetail(); }}
          >
            <ScanText size={15} />
            {t('promptGallery.viewPrompt')}
          </button>
        </div>
      )}

      <div className="nova-gallery-caption">
        <button type="button" className="grid min-w-0 gap-1 text-left cursor-pointer" onClick={onShowDetail}>
          <span className="truncate text-sm font-medium" title={prompt.title}>
            {prompt.title}
          </span>
          <span className="line-clamp-2 break-all text-xs leading-5 text-muted-foreground">
            {prompt.content}
          </span>
        </button>

        <div className="flex items-center justify-between gap-1">
          <span className="gallery-meta-label min-w-0 truncate text-xs text-muted-foreground">
            {prompt.contributor || categoryLabel || t('promptGallery.unknownAuthor')}
          </span>
          <div className="gallery-actions">
            <button
              type="button"
              className="nova-icon-btn"
              title={saved ? t('promptGallery.savedBtn') : t('promptGallery.saveAssetBtn')}
              disabled={saving}
              onClick={(e) => void handleSave(e)}
            >
              {saved ? <Check size={15} /> : <Save size={15} />}
            </button>
            <button
              type="button"
              className="nova-icon-btn"
              title={copied ? t('promptGallery.copied') : t('promptGallery.copyPromptTitle')}
              onClick={(e) => void handleCopy(e)}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
            <button
              type="button"
              className="nova-pill nova-primary"
              title={t('promptGallery.viewPrompt')}
              onClick={onShowDetail}
            >
              {t('promptGallery.viewDetailBtn')}
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
});

export function PromptDetailModal({ 
  prompt, 
  onClose,
  onSaved,
  onSaveError,
}: { 
  prompt: PromptGalleryItem & { uniqueKey: string };
  onClose: () => void;
  onSaved?: (resourceId: string) => void;
  onSaveError?: (error: string) => void;
}) {
  const { t: tr } = useI18n();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  useBodyScrollLock();

  // Trigger mount animation
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      setIsMounted(true);
    });
    return () => cancelAnimationFrame(frameId);
  }, []);

  const handleCopy = () => {
    navigator.clipboard.writeText(prompt.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveToAssets = async () => {
    try {
      const asset = await addTextAsset({
        content: prompt.content,
        sourceKind: 'prompt-gallery',
        sourceLabel: tr('promptGallery.sourceLabel'),
        sourceRef: prompt.uniqueKey,
      });
      onSaved?.(asset.id);
      setSaved(true);
      dispatchImageActionToast(tr('promptGallery.saveAssetToast'), 'success');
      setTimeout(() => setSaved(false), 2000);
    } catch (error) {
      onSaveError?.(error instanceof Error ? error.message : tr('promptGallery.saveAssetFailedToast'));
      dispatchImageActionToast(error instanceof Error ? error.message : tr('promptGallery.saveAssetFailedToast'), 'error');
    }
  };

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
    }, 150); // Match animation duration
  };

  return createPortal(
    <div 
      className={`fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 transition-opacity duration-150 ${
        isMounted && !isClosing ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ 
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100dvh',
        overflow: 'auto',
        willChange: 'opacity'
      }}
      onClick={handleClose}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div 
        className={`bg-card border border-border rounded-xl max-w-3xl min-w-0 w-full max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-lg transition-all duration-150 ${
          isMounted && !isClosing ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        style={{ willChange: 'transform, opacity' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-card border-b border-border p-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{prompt.title}</h2>
          <button
            onClick={handleClose}
            className="w-8 h-8 rounded-full hover:bg-muted flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {/* Tags */}
          <div className="flex flex-wrap gap-2">
            {prompt.tags.map(tag => (
              <Badge key={tag} variant="secondary">
                <Tag className="w-3 h-3 mr-1" />
                {translateGalleryTag(tag)}
              </Badge>
            ))}
          </div>

          {/* Prompt */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{tr('promptGallery.promptLabel')}</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSaveToAssets()}
                  className="h-7"
                >
                  {saved ? (
                    <>
                      <Check className="w-3.5 h-3.5 mr-1.5 text-success" />
                      {tr('promptGallery.savedBtn')}
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 mr-1.5" />
                      {tr('promptGallery.saveAssetBtn')}
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCopy}
                  className="h-7"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 mr-1.5 text-success" />
                      {tr('common.copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 mr-1.5" />
                      {tr('common.copy')}
                    </>
                  )}
                </Button>
              </div>
            </div>
            <div className="bg-muted/50 rounded-lg p-3 text-sm whitespace-pre-wrap">
              {prompt.content}
            </div>
          </div>

          {/* Notes */}
          {prompt.notes && (
            <div className="space-y-2">
              <span className="text-sm font-medium">{tr('promptGallery.notesLabel')}</span>
              <div className="bg-muted/50 rounded-lg p-3 text-sm">
                {prompt.notes}
              </div>
            </div>
          )}

          {/* Contributor */}
          {prompt.contributor && (
            <div className="text-sm text-muted-foreground">
              {tr('promptGallery.contributorLine', { name: prompt.contributor })}
            </div>
          )}

          {/* Source */}
          {prompt.sourceUrl && (
            <div className="text-sm text-muted-foreground flex items-center gap-1.5">
              <span>{tr('promptGallery.sourceLine')}</span>
              <a
                href={prompt.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline flex items-center gap-1"
              >
                {prompt.source || 'GitHub'}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {/* Category */}
          {prompt.category && (
            <div className="text-sm text-muted-foreground">
              {tr('promptGallery.categoryLine', {
                name: (['全部', '电商', '角色', '海报', '角色卡', '古装', '穿搭', '发型', '其他'].includes(prompt.category)
                  ? tr(`promptGallery.categories.${prompt.category}` as 'promptGallery.categories.全部')
                  : prompt.category),
              })}
            </div>
          )}
        </div>
      </div>
    </div>, document.body
  );
}

export function PromptGalleryImagePreviewModal({
  images,
  title,
  prompt,
  initialIndex = 0,
  onDetail,
  onClose
}: {
  images: string[];
  title: string;
  prompt: PromptGalleryItem & { uniqueKey: string };
  initialIndex?: number;
  onDetail?: () => void;
  onClose: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(() => (
    images.length > 0 ? Math.min(Math.max(initialIndex, 0), images.length - 1) : 0
  ));
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const posStartRef = useRef({ x: 0, y: 0 });
  const closeRef = useRef<() => void>(() => undefined);
  const currentIndexRef = useRef(currentIndex);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  const currentSrc = images[currentIndex];
  const isMultiple = images.length > 1;
  const currentPayload = makePromptGalleryImagePayload(prompt, currentSrc, currentIndex);

  const resetView = () => { 
    setScale(1); 
    setPos({ x: 0, y: 0 }); 
  };

  const zoomIn = () => setScale(s => Math.min(s + 0.5, 10));
  const zoomOut = () => setScale(s => { const n = s - 0.5; return n <= 1 ? 1 : n; });

  const nextImage = () => {
    if (currentIndex < images.length - 1) {
      setCurrentIndex(i => i + 1);
      resetView();
    }
  };

  const prevImage = () => {
    if (currentIndex > 0) {
      setCurrentIndex(i => i - 1);
      resetView();
    }
  };

  const handleClose = useCallback(() => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
    }, 150); // Match animation duration
  }, [onClose]);
  useEffect(() => {
    closeRef.current = handleClose;
  }, [handleClose]);

  useBodyScrollLock();

  // Trigger mount animation and handle keyboard events
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      setIsMounted(true);
    });
    
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && currentIndexRef.current > 0) {
        setCurrentIndex(i => i - 1);
        setScale(1);
        setPos({ x: 0, y: 0 });
      }
      if (e.key === 'ArrowRight' && currentIndexRef.current < images.length - 1) {
        setCurrentIndex(i => i + 1);
        setScale(1);
        setPos({ x: 0, y: 0 });
      }
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [images.length]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    posStartRef.current = { x: pos.x, y: pos.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPos({
      x: posStartRef.current.x + dx,
      y: posStartRef.current.y + dy,
    });
  };

  const handleMouseUp = () => setDragging(false);

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex touch-none select-none items-center justify-center bg-black/80 transition-opacity duration-150 ${
        isMounted && !isClosing ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ 
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100dvh',
        overflow: 'hidden',
        touchAction: 'none',
        willChange: 'opacity'
      }}
      onWheel={handleWheel}
      onTouchMove={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {/* Close */}
      <button
        onClick={handleClose}
        className={`absolute top-4 right-4 w-9 h-9 rounded-full bg-black/40 text-white/70 hover:text-white hover:bg-black/60 flex items-center justify-center transition-all duration-150 z-10 ${
          isMounted && !isClosing ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
        }`}
        style={{ willChange: 'opacity, transform' }}
      >
        <X className="w-5 h-5" />
      </button>

      {/* Navigation arrows */}
      {isMultiple && (
        <>
          <button
            onClick={prevImage}
            disabled={currentIndex === 0}
            className={`absolute left-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-black/40 text-white/70 hover:text-white hover:bg-black/60 flex items-center justify-center transition-all duration-150 z-10 disabled:opacity-30 disabled:cursor-not-allowed ${
              isMounted && !isClosing ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4'
            }`}
            style={{ willChange: 'opacity, transform' }}
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            onClick={nextImage}
            disabled={currentIndex === images.length - 1}
            className={`absolute right-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-black/40 text-white/70 hover:text-white hover:bg-black/60 flex items-center justify-center transition-all duration-150 z-10 disabled:opacity-30 disabled:cursor-not-allowed ${
              isMounted && !isClosing ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-4'
            }`}
            style={{ willChange: 'opacity, transform' }}
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}

      {/* Image counter */}
      {isMultiple && (
        <div className={`absolute top-4 left-1/2 -translate-x-1/2 bg-black/70 rounded-full px-4 py-1.5 z-10 transition-all duration-150 ${
          isMounted && !isClosing ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
        }`}
        style={{ willChange: 'opacity, transform' }}>
          <span className="text-white/80 text-sm tabular-nums">{currentIndex + 1} / {images.length}</span>
        </div>
      )}

      {/* Toolbar */}
      <div className={`absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/70 rounded-full px-2 py-1.5 z-10 transition-all duration-150 ${
        isMounted && !isClosing ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      }`}
      style={{ willChange: 'opacity, transform' }}>
        <button onClick={zoomOut} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('promptGallery.zoomOut')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/></svg>
        </button>
        <span className="text-white/80 text-xs min-w-[44px] text-center tabular-nums">{Math.round(scale * 100)}%</span>
        <button onClick={zoomIn} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('promptGallery.zoomIn')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/></svg>
        </button>
        <div className="w-px h-4 bg-white/20 mx-1" />
        <button onClick={resetView} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('promptGallery.resetView')}>
          <Maximize2 className="w-4 h-4" />
        </button>
        <div className="w-px h-4 bg-white/20 mx-1" />
        <button onClick={() => void runImageAction('download', currentPayload)} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('common.download')}>
          <Download className="w-4 h-4" />
        </button>
        <button onClick={() => void runImageAction('copy', currentPayload)} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('assets.copyImageTitle')}>
          <Copy className="w-4 h-4" />
        </button>
        <button onClick={() => void runImageAction('add-to-assets', currentPayload)} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('promptGallery.addToAssets')}>
          <ImagePlus className="w-4 h-4" />
        </button>
        <button onClick={() => void runImageAction('use-as-reference', currentPayload)} className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors" title={t('assets.useAsRefTitle')}>
          <Wand2 className="w-4 h-4" />
        </button>
        {onDetail && (
          <>
            <div className="w-px h-4 bg-white/20 mx-1" />
            <button onClick={onDetail} className="h-8 rounded-full px-3 flex items-center gap-1.5 text-xs text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer" title={t('promptGallery.viewPrompt')}>
              <ScanText className="w-3.5 h-3.5" />
              {t('promptGallery.viewDetailBtn')}
            </button>
          </>
        )}
      </div>

      {/* Image container */}
      <div
        className={`h-full w-full touch-none overflow-hidden transition-all duration-150 ${
          isMounted && !isClosing ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ cursor: dragging ? 'grabbing' : 'grab', willChange: 'transform, opacity' }}
      >
        <img
          src={currentSrc}
          alt={title}
          draggable={false}
          className="w-full h-full object-contain origin-center transition-transform duration-75"
          style={{ transform: `scale(${scale}) translate(${pos.x / scale}px, ${pos.y / scale}px)` }}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    </div>, document.body
  );
}
