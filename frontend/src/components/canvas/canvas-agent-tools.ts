import { nanoid } from 'nanoid';
import type { NovaAgentToolDef } from '@/lib/nova-agent-protocol';
import type { StreamAgentInput } from '@/lib/agent-chat-client';
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData } from './types';
import { useCanvasStore, type CanvasProject } from './stores/use-canvas-store';
import { defaultCanvasConfig } from './stores/use-canvas-config-store';

export const CANVAS_AGENT_TOOLS: NovaAgentToolDef[] = [
  {
    name: 'canvas_read',
    description: '读取当前画布的节点、提示词、配置与连接。修改现有节点前先读取，避免覆盖用户内容。',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'canvas_create_nodes',
    description: '批量创建文本提示词节点或图片生成配置节点。适合把创意方案直接铺到画布。',
    parameters: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['text', 'config'] },
              title: { type: 'string' },
              content: { type: 'string', description: '文本节点正文；配置节点可省略' },
              prompt: { type: 'string', description: '配置节点的生图提示词' },
              model: { type: 'string', description: '可选图片模型 id' },
              aspectRatio: { type: 'string', description: '如 1:1、16:9、9:16' },
            },
            required: ['type'],
          },
        },
      },
      required: ['nodes'],
    },
  },
  {
    name: 'canvas_update_node',
    description: '更新一个现有文本或配置节点的标题、提示词/正文。',
    parameters: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        prompt: { type: 'string' },
      },
      required: ['nodeId'],
    },
  },
  {
    name: 'canvas_connect',
    description: '连接两个节点，通常从文本提示词节点连到图片配置节点。',
    parameters: {
      type: 'object',
      properties: { fromNodeId: { type: 'string' }, toNodeId: { type: 'string' } },
      required: ['fromNodeId', 'toNodeId'],
    },
  },
  {
    name: 'canvas_layout',
    description: '把当前画布节点自动整理为网格，保留所有内容与连接。',
    parameters: { type: 'object', properties: { columns: { type: 'number', description: '每行节点数，默认 3' } } },
  },
  {
    name: 'canvas_finish',
    description: '画布操作完成后调用，message 简要说明创建或修改了什么。',
    parameters: {
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message'],
    },
  },
];

export function buildCanvasAgentPrompt(project: CanvasProject): string {
  return `你是遥星创悦的画布 Agent，直接协助用户编排当前无限画布。
当前项目：${project.title}（${project.id}），共有 ${project.nodes.length} 个节点、${project.connections.length} 条连接。
工作方式：
1. 需要了解现状时调用 canvas_read；需要修改时直接调用相应工具，不要只给操作教程。
2. 用户要求创意、提示词或分镜时，优先生成结构清晰的文本节点；要求生图编排时同时创建配置节点并连接。
3. 不擅自删除、清空或覆盖用户已有节点。配置节点只负责编排，最终生成由用户在画布上确认执行。
4. 工具调用完成后用 canvas_finish 收尾，再用一句中文总结结果。
5. 这是项目级 Agent，不要把任务转交给图片/视频工作台。`;
}

function snapshot(project: CanvasProject) {
  return {
    id: project.id,
    title: project.title,
    nodes: project.nodes.map(node => ({
      id: node.id,
      type: node.type,
      title: node.title,
      position: node.position,
      content: node.metadata?.content || node.metadata?.composerContent || '',
      prompt: node.metadata?.prompt || '',
      model: node.metadata?.genConfig?.model || node.metadata?.model || '',
    })),
    connections: project.connections,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function createCanvasToolExecutor(getProject: () => CanvasProject): NonNullable<StreamAgentInput['executeTool']> {
  return async call => {
    const project = getProject();
    const args = asRecord(call.arguments);
    if (call.name === 'canvas_read') return JSON.stringify(snapshot(project));
    if (call.name === 'canvas_finish') {
      const message = String(args.message || '画布已更新');
      return { output: message, stop: true, text: message };
    }
    if (call.name === 'canvas_create_nodes') {
      const source = Array.isArray(args.nodes) ? args.nodes.slice(0, 24) : [];
      if (!source.length) return 'nodes 至少需要一个节点';
      const created: CanvasNodeData[] = [];
      const startIndex = project.nodes.length;
      source.forEach((item, index) => {
        const input = asRecord(item);
        const type = input.type === 'config' ? CanvasNodeType.Config : CanvasNodeType.Text;
        const order = startIndex + index;
        const node: CanvasNodeData = {
          id: nanoid(12),
          type,
          title: String(input.title || (type === CanvasNodeType.Config ? '图片生成配置' : '创意提示词')),
          position: { x: 120 + (order % 3) * 400, y: 120 + Math.floor(order / 3) * 340 },
          width: type === CanvasNodeType.Config ? 340 : 320,
          height: type === CanvasNodeType.Config ? 300 : 220,
          metadata: type === CanvasNodeType.Config
            ? {
                prompt: String(input.prompt || input.content || ''),
                genConfig: {
                  ...defaultCanvasConfig,
                  ...(input.model ? { model: String(input.model) } : {}),
                  ...(input.aspectRatio ? { aspectRatio: String(input.aspectRatio) as typeof defaultCanvasConfig.aspectRatio } : {}),
                },
              }
            : { content: String(input.content || input.prompt || ''), renderMode: 'markdown' },
        };
        created.push(node);
      });
      useCanvasStore.getState().updateProject(project.id, { nodes: [...getProject().nodes, ...created] });
      return JSON.stringify({ created: created.map(node => ({ id: node.id, type: node.type, title: node.title })) });
    }
    if (call.name === 'canvas_update_node') {
      const nodeId = String(args.nodeId || '');
      const current = getProject();
      const target = current.nodes.find(node => node.id === nodeId);
      if (!target) return `节点不存在：${nodeId}`;
      const nodes = current.nodes.map(node => node.id !== nodeId ? node : {
        ...node,
        title: args.title === undefined ? node.title : String(args.title),
        metadata: {
          ...node.metadata,
          ...(args.content === undefined ? {} : { content: String(args.content) }),
          ...(args.prompt === undefined ? {} : { prompt: String(args.prompt) }),
        },
      });
      useCanvasStore.getState().updateProject(project.id, { nodes });
      return `已更新节点 ${nodeId}`;
    }
    if (call.name === 'canvas_connect') {
      const fromNodeId = String(args.fromNodeId || '');
      const toNodeId = String(args.toNodeId || '');
      const current = getProject();
      if (!current.nodes.some(node => node.id === fromNodeId) || !current.nodes.some(node => node.id === toNodeId)) {
        return '连接失败：fromNodeId 或 toNodeId 不存在';
      }
      if (current.connections.some(item => item.fromNodeId === fromNodeId && item.toNodeId === toNodeId)) return '连接已存在';
      const connection: CanvasConnection = { id: nanoid(12), fromNodeId, toNodeId };
      useCanvasStore.getState().updateProject(project.id, { connections: [...current.connections, connection] });
      return JSON.stringify(connection);
    }
    if (call.name === 'canvas_layout') {
      const current = getProject();
      const columns = Math.max(1, Math.min(6, Number(args.columns) || 3));
      const nodes = current.nodes.map((node, index) => ({
        ...node,
        position: { x: 120 + (index % columns) * 400, y: 120 + Math.floor(index / columns) * 340 },
      }));
      useCanvasStore.getState().updateProject(project.id, { nodes });
      return `已按每行 ${columns} 个节点整理画布`;
    }
    return `未知画布工具：${call.name}`;
  };
}
