// 绘图 Agent 的共享类型。
//
// 这里的结构同时承担三件事：画布状态（artifact）、对话历史（messages）、
// 面板上的工具活动（toolCalls / toolResults）。刻意保持扁平，
// 后续把 agent 模式扩展到其它 tab 时，可以把 artifact 换成对应 tab 的状态。

import type { NovaAgentUsage } from '@/lib/nova-agent-protocol';

export type DrawMode = 'svg' | 'pixel';
export type DrawMotion = 'static' | 'animated';

export interface DrawCanvasSpec {
  width: number;
  height: number;
}

export interface DrawToolCall {
  callId: string;
  name: string;
  argumentsJson: string;
}

export interface DrawToolResult {
  callId: string;
  name: string;
  /** 回传给模型的工具输出（JSON 字符串或文本） */
  output: string;
  ok: boolean;
  /** 面板上显示的一行摘要，例如 `pixel_draw · 3 个操作 · 改动 128 px` */
  summary: string;
}

/** 一段被折叠的早期对话。摘要由模型自己写，压缩后仍然留在上下文里。 */
export interface DrawCompaction {
  summary: string;
  messageCount: number;
}

export interface DrawChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'compaction';
  createdAt: string;
  text?: string;
  reasoning?: string;
  toolCalls?: DrawToolCall[];
  toolResults?: DrawToolResult[];
  compaction?: DrawCompaction;
}

export interface PixelFrame {
  id: string;
  name: string;
  /** 每个像素一个调色板下标，0 固定为透明 */
  pixels: Uint8Array;
}

export interface PixelDocument {
  width: number;
  height: number;
  /** palette[0] 固定是 'transparent'，其余是 #rrggbb */
  palette: string[];
  frames: PixelFrame[];
  activeFrameId: string;
  fps: number;
}

export interface DrawArtifact {
  mode: DrawMode;
  motion: DrawMotion;
  canvas: DrawCanvasSpec;
  svg: string;
  pixel: PixelDocument;
  updatedAt: string;
}

/** SVG 画布的默认尺寸，也是系统提示里写死的唯一硬约束。 */
export const DEFAULT_SVG_CANVAS: DrawCanvasSpec = { width: 512, height: 512 };
/** 像素画布边长：够画角色与场景，又能让文字矩阵读得回来。 */
export const DEFAULT_PIXEL_SIZE = 64;
export const MAX_PIXEL_FRAMES = 24;
export const DEFAULT_PIXEL_FPS = 8;
export const MIN_PIXEL_FPS = 1;
export const MAX_PIXEL_FPS = 30;

export interface DrawUsageSnapshot {
  usage: NovaAgentUsage | null;
}

/** 一轮对话的结束原因：正常收尾、步数用尽、上下文满。 */
export type DrawStopReason = 'done' | 'max-steps' | 'context-full' | 'aborted';
