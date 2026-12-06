'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function DrawZoomViewport({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  const { t } = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setZoom(current => Math.min(800, Math.max(25, Math.round(current * Math.exp(-event.deltaY * 0.002)))));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" variant="outline" size="icon-sm" aria-label={t('drawAgent.zoomOut')} disabled={zoom <= 25} onClick={() => setZoom(current => Math.max(25, current - 25))}><Minus className="size-4" /></Button>
        <input type="range" min={25} max={800} value={zoom} onChange={event => setZoom(Number(event.target.value))} aria-label={t('drawAgent.zoom')} className="h-2 min-w-0 max-w-32 flex-1 accent-primary" />
        <Button type="button" variant="outline" size="icon-sm" aria-label={t('drawAgent.zoomIn')} disabled={zoom >= 800} onClick={() => setZoom(current => Math.min(800, current + 25))}><Plus className="size-4" /></Button>
        <Button type="button" variant="ghost" size="sm" title={t('drawAgent.resetView')} aria-label={t('drawAgent.resetView')} onClick={() => { setZoom(100); setPan({ x: 0, y: 0 }); }} className="min-w-20 gap-1 tabular-nums"><RotateCcw className="size-3.5" />{zoom}%</Button>
      </div>
      <div ref={viewport} className="relative flex h-[clamp(15rem,42vh,27rem)] min-w-0 touch-none select-none items-center justify-center overflow-hidden rounded-xl border border-border/60 p-3 cursor-grab active:cursor-grabbing" style={style}
        onPointerDown={event => {
          if (event.button !== 0 || dragOrigin.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          dragOrigin.current = { pointerId: event.pointerId, x: event.clientX - pan.x, y: event.clientY - pan.y };
        }}
        onPointerMove={event => {
          const origin = dragOrigin.current;
          if (origin?.pointerId !== event.pointerId) return;
          setPan({ x: event.clientX - origin.x, y: event.clientY - origin.y });
        }}
        onLostPointerCapture={() => { dragOrigin.current = null; }}
      >
        <div className="flex size-full min-w-0 items-center justify-center [&>canvas]:max-h-full [&>img]:max-h-full" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})` }}>
          {children}
        </div>
      </div>
    </div>
  );
}
