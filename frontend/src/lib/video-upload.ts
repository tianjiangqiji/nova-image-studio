'use client';

const VIDEO_PREVIEW_MAX_SIDE = 512;

export interface VideoPreview {
  /** 首帧缩略图 dataURL；无法取帧时为空串 */
  preview: string;
  width: number;
  height: number;
  duration: number;
}

/** 取视频首帧生成缩略图（仅用于附件预览，不转码、不改动原文件）。 */
export function prepareVideoUpload(file: File): Promise<VideoPreview> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ preview: '', width: 0, height: 0, duration: 0 });
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    let timer: number | null = null;

    const finish = (result: VideoPreview) => {
      if (settled) return;
      settled = true;
      if (timer !== null) window.clearTimeout(timer);
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
      resolve(result);
    };

    const capture = () => {
      try {
        const width = video.videoWidth || 0;
        const height = video.videoHeight || 0;
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (!width || !height) {
          finish({ preview: '', width, height, duration });
          return;
        }
        const scale = Math.min(1, VIDEO_PREVIEW_MAX_SIDE / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({ preview: '', width, height, duration });
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish({ preview: canvas.toDataURL('image/jpeg', 0.78), width, height, duration });
      } catch {
        finish({ preview: '', width: 0, height: 0, duration: 0 });
      }
    };

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = () => {
      try {
        const target = Math.min(0.1, (Number.isFinite(video.duration) ? video.duration : 0) / 2);
        video.currentTime = target > 0 ? target : 0;
      } catch {
        capture();
      }
    };
    video.onseeked = () => capture();
    video.onerror = () => finish({ preview: '', width: 0, height: 0, duration: 0 });
    timer = window.setTimeout(() => finish({ preview: '', width: 0, height: 0, duration: 0 }), 6000);
    video.src = url;
    video.load();
  });
}
