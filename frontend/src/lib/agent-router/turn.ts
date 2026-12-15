import type { AgentImageRecord, AgentMessage } from '@/lib/agent-chat-config';
import { getPluginRegistrySnapshot } from '@/lib/plugin-registry-client';
import { getCompleteImageModels, loadRegistry } from '@/lib/nova-models';
import type { DrawArtifact } from '@/lib/draw-agent/types';
import type { AgentIntentContext, AgentIntentResult } from './types';
import type { AgentWorkbenchTask } from '@/lib/agent-workbench';
import { isAgentWorkbenchIntent } from '@/lib/agent-workbench';

export function agentMessageText(message: AgentMessage): string {
  const videoContext = message.videoContext?.trim();
  const baseText = videoContext ? `${message.text}\n\n${videoContext}` : message.text;
  if (!message.workbench) return baseText;
  const task = message.workbench;
  const query = task.query ? `\n检索：${task.query}` : '';
  return `${baseText}\n${task.intent} · ${task.status}${query}\n${task.prompt}${task.resourceId ? `\n资源 ID：${task.resourceId}` : ''}${task.result ? `\n${task.result}` : ''}${task.error ? `\n${task.error}` : ''}`;
}

export function sliceActiveContext(
  history: AgentMessage[],
  catalog: AgentImageRecord[],
): { history: AgentMessage[]; catalog: AgentImageRecord[] } {
  let dividerIndex = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'context-divider') { dividerIndex = i; break; }
  }
  if (dividerIndex === -1) return { history, catalog };

  const dividerAt = history[dividerIndex].createdAt;
  return {
    history: history.slice(dividerIndex + 1),
    catalog: catalog.filter(img => img.createdAt > dividerAt),
  };
}

export function prepareChatContext(history: AgentMessage[], catalog: AgentImageRecord[]) {
  const active = sliceActiveContext(history, catalog);
  return { history: active.history.map(message => message.workbench ? { ...message, text: agentMessageText(message) } : message), catalog: active.catalog };
}

export function buildAgentIntentContext(
  history: AgentMessage[],
  catalog: AgentImageRecord[],
  selectedImageIds: string[],
  drawArtifact: DrawArtifact | null,
): AgentIntentContext {
  const recent = history.slice(-10);
  const selected = new Set(selectedImageIds);
  const availableImages = catalog.filter((image, index) => selected.has(image.imgId) || index >= catalog.length - 24);
  const task = history.findLast(message => message.workbench || message.drawArtifact !== undefined)?.workbench;
  return {
    history: recent.map(message => ({ role: message.role, text: agentMessageText(message).slice(0, 2500) })),
    images: availableImages.map(image => ({ imgId: image.imgId, description: image.description.slice(0, 400) })),
    selectedImageIds,
    drawArtifact: drawArtifact ? { mode: drawArtifact.mode, motion: drawArtifact.motion, canvas: drawArtifact.canvas } : null,
    currentTask: task ? {
      id: task.id,
      intent: task.intent,
      status: task.status,
      prompt: task.prompt.slice(0, 2000),
      imageIds: task.imageIds,
      query: task.query,
      target: task.target,
      action: task.action,
      parameters: task.parameters,
    } : undefined,
    imageModels: getCompleteImageModels(loadRegistry()).map(model => ({ id: model.id, modelId: model.modelId, name: model.name })),
    videoModels: getPluginRegistrySnapshot().plugins.filter(plugin => plugin.uiSchema).map(plugin => ({
      id: plugin.id, name: plugin.name, models: plugin.models.map(model => model.id),
    })),
  };
}

export function createAgentWorkbenchTask(route: AgentIntentResult, id: string, selectedImageIds: string[], availableImageIds: string[]): AgentWorkbenchTask | null {
  if (!isAgentWorkbenchIntent(route.intent)) return null;
  const imageIds = [...new Set(route.imageIds?.length ? route.imageIds : selectedImageIds)].filter(imageId => availableImageIds.includes(imageId));
  return {
    id,
    intent: route.intent,
    prompt: route.prompt,
    query: route.query,
    target: route.target,
    action: route.action,
    parameters: route.parameters,
    imageIds,
    status: 'pending',
  };
}
