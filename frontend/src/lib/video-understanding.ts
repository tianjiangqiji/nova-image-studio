'use client';

import {
  deleteAgentVideoTemp,
  describeVideoClientReads,
  describeVideoFrames,
  readAgentVideoFrames,
  transcribeAgentVideoAudio,
  uploadAgentVideoToTemp,
} from '@/lib/agent-chat-client';
import { getDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { loadRegistry } from '@/lib/nova-models';
import { t } from '@/lib/i18n';

const VIDEO_UNDERSTANDING_MODEL_ID = 'gpt-6.3-astra';

/** 中转/网关未实现 video_read 工具时，回退到本地抽帧 + 视觉模型。 */
function isVideoReadUnsupported(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return /unsupported tool type/.test(message)
    || /video_read.*(?:unsupported|not supported)/.test(message)
    || /(?:unsupported|not supported).*video_read/.test(message);
}

/** 独立的视频理解模型配置：固定优先 GPT 6.3 Astra，与用户当前选择的 Agent 模型无关 */
export function getVideoUnderstandingModel() {
  const astra = loadRegistry().textModels.find(model =>
    model.modelId === VIDEO_UNDERSTANDING_MODEL_ID && model.apiKey && model.baseUrl);
  if (astra) return astra;
  const configured = getDefaultConfiguredTextModel('videoUnderstanding');
  if (!configured?.apiKey || !configured.baseUrl || !configured.modelId) return undefined;
  return configured;
}

/**
 * 视频理解：视频先临时存到本机后端，再用官方 client 模式的 video_read 协议，
 * 让模型按需指定时间段/帧率/音频片段，本地抽帧后回报，多轮完成推理。
 * 先上屏的用户消息不会等待这里，失败只影响本轮的视频上下文。
 */
export async function analyzeVideoWithUnderstandingModel(
  file: File,
  question: string,
  signal?: AbortSignal,
): Promise<string> {
  const configured = getVideoUnderstandingModel();
  if (!configured) throw new Error(t('agent.errors.needVideoModel'));
  const video = await uploadAgentVideoToTemp(file, signal);
  try {
    let text = '';
    try {
      text = await describeVideoClientReads({
        apiKey: configured.apiKey,
        model: configured.modelId,
        baseUrl: configured.baseUrl,
        video,
        question,
        signal,
      });
    } catch (error) {
      if (!isVideoReadUnsupported(error)) throw error;
      // 上游不支持 video_read：用本地 ffmpeg 抽帧，按普通图片输入分析。
      const [frames, transcript] = await Promise.all([
        readAgentVideoFrames(video, signal),
        transcribeAgentVideoAudio(configured.apiKey, configured.baseUrl, video, signal)
          .catch(() => ''),
      ]);
      if (frames.length === 0) throw new Error(t('agent.errors.videoDescribeEmpty'));
      text = await describeVideoFrames(
        configured.apiKey,
        configured.modelId,
        configured.baseUrl,
        configured.protocol,
        frames,
        question,
        transcript,
        signal,
      );
    }
    text = text.trim();
    if (!text) throw new Error(t('agent.errors.videoDescribeEmpty'));
    return text.length > 8000 ? `${text.slice(0, 8000)}…` : text;
  } finally {
    void deleteAgentVideoTemp(video.id);
  }
}
