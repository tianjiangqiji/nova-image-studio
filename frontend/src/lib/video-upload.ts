import { getLocale } from '@/lib/i18n';

export const MAX_AGENT_VIDEO_SIZE = 100 * 1024 * 1024;

export interface VideoFrame {
  seconds: number;
  dataUrl: string;
}

const MAX_FRAMES = 8;
const FRAME_MAX_SIDE = 512;
const MEDIA_TIMEOUT_MS = 15_000;

function waitForVideoEvent(video: HTMLVideoElement, event: string, signal: AbortSignal, start?: () => void): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener(event, onReady);
      video.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => {
      cleanup();
      reject(new Error(getLocale() === 'en' ? 'Unable to decode the video in this browser.' : '当前浏览器无法解码该视频。'));
    };
    const onAbort = () => { cleanup(); reject(signal.reason); };
    const timeout = window.setTimeout(onError, MEDIA_TIMEOUT_MS);
    video.addEventListener(event, onReady);
    video.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort, { once: true });
    start?.();
  });
}

export async function extractVideoFrames(file: File, signal: AbortSignal): Promise<{ duration: number; frames: VideoFrame[] }> {
  signal.throwIfAborted();
  const english = getLocale() === 'en';
  if (!file.type.startsWith('video/') || file.size === 0 || file.size > MAX_AGENT_VIDEO_SIZE) {
    throw new Error(english ? 'Select a video file up to 100 MB.' : '请选择不超过 100 MB 的视频文件。');
  }
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await waitForVideoEvent(video, 'loadedmetadata', signal, () => { video.src = url; });
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error(english ? 'The video has no readable frames or duration.' : '无法读取视频画面或时长。');
    }
    if (video.readyState < 2) await waitForVideoEvent(video, 'loadeddata', signal);

    const canvas = document.createElement('canvas');
    const scale = Math.min(1, FRAME_MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error(english ? 'Unable to create a video frame canvas.' : '无法创建视频抽帧画布。');

    const count = Math.min(MAX_FRAMES, Math.max(1, Math.ceil(duration)));
    const frames: VideoFrame[] = [];
    for (let index = 0; index < count; index++) {
      signal.throwIfAborted();
      const seconds = duration * (index + 0.5) / count;
      if (Math.abs(video.currentTime - seconds) > 0.001) {
        await waitForVideoEvent(video, 'seeked', signal, () => { video.currentTime = seconds; });
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      if (dataUrl.length > 600_000) {
        throw new Error(english ? 'Video frames exceed the request size limit.' : '视频抽帧超过请求大小限制。');
      }
      frames.push({ seconds, dataUrl });
    }
    return { duration, frames };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
