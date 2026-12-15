'use client';

import { describeVideo, uploadAgentVideoFile } from '@/lib/agent-chat-client';
import { getDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { t } from '@/lib/i18n';

/** 独立的视频理解模型配置（与 Agent 文本/图片模型分开） */
export function getVideoUnderstandingModel() {
  const configured = getDefaultConfiguredTextModel('videoUnderstanding');
  if (!configured?.apiKey || !configured.baseUrl || !configured.modelId) return undefined;
  return configured;
}

/**
 * 上传视频并交给视频理解模型分析：
 * 1) Files API 上传拿 file_id；2) Responses API + video_read 生成综合理解结果。
 */
export async function analyzeVideoWithUnderstandingModel(
  file: File,
  question: string,
  signal?: AbortSignal,
): Promise<string> {
  const configured = getVideoUnderstandingModel();
  if (!configured) throw new Error(t('agent.errors.needVideoModel'));
  const fileId = await uploadAgentVideoFile(configured.apiKey, configured.baseUrl, file, signal);
  const text = (await describeVideo(
    configured.apiKey,
    configured.modelId,
    configured.baseUrl,
    fileId,
    question,
    signal,
  )).trim();
  if (!text) throw new Error(t('agent.errors.videoDescribeEmpty'));
  return text.length > 8000 ? `${text.slice(0, 8000)}…` : text;
}
