import { nanoid } from "nanoid";
import type { NovaAgentToolDef } from "@/lib/nova-agent-protocol";
import type { StreamAgentInput } from "@/lib/agent-chat-client";
import type { CanvasProject } from "./stores/use-canvas-store";
import { useCanvasConfigStore } from "./stores/use-canvas-config-store";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata } from "./types";
import { getNodeSpec } from "./constants";
import { arrangeCanvasNodes, layoutCanvasGraph } from "./utils/canvas-layout";

export type CanvasAgentGraph = Pick<CanvasProject, "nodes" | "connections">;

export type CanvasAgentEditorHandle = {
  read: () => CanvasProject | null;
  apply: (graph: CanvasAgentGraph) => boolean;
  deleteNodes: (ids: string[]) => boolean;
};

const NODE_TYPES = {
  text: CanvasNodeType.Text,
  config: CanvasNodeType.Config,
  image: CanvasNodeType.Image,
  video: CanvasNodeType.Video,
  audio: CanvasNodeType.Audio,
  annotation: CanvasNodeType.TextAnnotation,
} as const;

const MAX_NODES = 60;
const IDS_SCHEMA = { type: "array", items: { type: "string" } };

export const CANVAS_AGENT_TOOLS: NovaAgentToolDef[] = [
  {
    name: "canvas_read",
    description: "Read the current canvas nodes, prompts, configuration and connections before editing.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "canvas_create_nodes",
    description: "Create up to 60 text, generation configuration, media placeholder or annotation nodes.",
    parameters: {
      type: "object",
      properties: {
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: Object.keys(NODE_TYPES) },
              title: { type: "string" },
              content: { type: "string" },
              prompt: { type: "string" },
              generationMode: { type: "string", enum: ["image", "video"] },
            },
            required: ["type"],
          },
        },
      },
      required: ["nodes"],
    },
  },
  {
    name: "canvas_update_node",
    description: "Update a specific node title, text or generation prompt by its ID. Preserve all other metadata.",
    parameters: {
      type: "object",
      properties: {
        nodeId: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
        prompt: { type: "string" },
      },
      required: ["nodeId"],
    },
  },
  {
    name: "canvas_connect",
    description: "Connect two existing nodes by ID.",
    parameters: { type: "object", properties: { fromNodeId: { type: "string" }, toNodeId: { type: "string" } }, required: ["fromNodeId", "toNodeId"] },
  },
  {
    name: "canvas_delete_nodes",
    description: "Request deletion of explicit node IDs only when the user asks. The user must confirm the listed nodes.",
    parameters: { type: "object", properties: { nodeIds: IDS_SCHEMA }, required: ["nodeIds"] },
  },
  {
    name: "canvas_layout",
    description: "Arrange the specified nodes using a connected left-to-right layout or grid. Other nodes retain their positions.",
    parameters: {
      type: "object",
      properties: { nodeIds: IDS_SCHEMA, mode: { type: "string", enum: ["chain", "grid"] } },
      required: ["nodeIds", "mode"],
    },
  },
  {
    name: "canvas_finish",
    description: "Finish the canvas operation with a short summary of the actual result.",
    parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
  },
];

export function buildCanvasAgentPrompt(project: CanvasProject, en: boolean): string {
  return en
    ? `You are the dedicated assistant for canvas "${project.title}". Read the canvas before modifying existing nodes. Use tools to create text or storyboard nodes, generation configurations, placeholders and connections as requested. Preserve existing content, metadata, provider settings and positions unless the user asks to modify them. Never delete nodes without an explicit user request and confirmation. Use Markdown with real line breaks for text nodes. Arrange only the nodes that the user has requested to arrange or that you have just created. Generation configurations prepare workflows; the user runs generation in the canvas. Finish with canvas_finish and summarize in English.`
    : `你是「${project.title}」的专用画布 Agent。修改现有节点前先读取画布。按用户要求调用工具创建文字、分镜、生成配置、素材占位和连接。保留用户已有的内容、元数据、供应商配置及位置，除非用户明确要求修改。只有用户明确要求删除且确认具体节点后才能删除。文本节点使用 Markdown 和真实换行。仅整理用户要求整理或刚创建的节点。生成配置用于编排工作流，实际生成由用户在画布中执行。使用 canvas_finish 收尾，并用中文总结。`;
}

function readNodeIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_NODES || !value.every(id => typeof id === "string" && id.length > 0)) return null;
  return [...new Set<string>(value)];
}

export function createCanvasToolExecutor(
  getEditor: () => CanvasAgentEditorHandle | null,
  confirmDelete: (nodes: CanvasNodeData[]) => Promise<boolean>,
  en: boolean,
  isActive: () => boolean,
): NonNullable<StreamAgentInput["executeTool"]> {
  const text = (zh: string, english: string) => en ? english : zh;
  const unavailable = () => text("画布正在编辑或已关闭，请稍后重试。", "The canvas is being edited or is closed. Please retry.");
  const invalid = () => text("工具参数无效，请先读取画布并确认节点。", "Invalid tool arguments. Read the canvas and verify the nodes.");
  const apply = (graph: CanvasAgentGraph) => isActive() && getEditor()?.apply(graph);

  return async (call) => {
    if (!isActive()) return unavailable();
    const project = getEditor()?.read();
    if (!project) return unavailable();
    const args = call.arguments;

    switch (call.name) {
      case "canvas_read":
        return JSON.stringify({
          id: project.id,
          title: project.title,
          nodes: project.nodes.map(node => ({
            id: node.id,
            type: node.type,
            title: node.title,
            position: node.position,
            content: node.type === CanvasNodeType.Text || node.type === CanvasNodeType.TextAnnotation ? node.metadata?.content : undefined,
            prompt: node.metadata?.composerContent ?? node.metadata?.prompt,
            generationMode: node.metadata?.generationMode,
            model: node.metadata?.genConfig?.model,
            videoPluginId: node.metadata?.videoPluginId,
            videoFrameRefs: node.metadata?.videoFrameRefs,
            videoMediaRefs: node.metadata?.videoMediaRefs,
            status: node.metadata?.status,
          })),
          connections: project.connections,
        });
      case "canvas_create_nodes": {
        if (!Array.isArray(args.nodes) || !args.nodes.length || args.nodes.length > MAX_NODES) return invalid();
        const baseY = project.nodes.length ? Math.max(...project.nodes.map(node => node.position.y + node.height)) + 120 : 120;
        const created: CanvasNodeData[] = [];
        for (const value of args.nodes) {
          if (!value || typeof value !== "object") return invalid();
          const input = value as Record<string, unknown>;
          if (typeof input.type !== "string" || !Object.hasOwn(NODE_TYPES, input.type)) return invalid();
          const type = NODE_TYPES[input.type as keyof typeof NODE_TYPES];
          const spec = getNodeSpec(type);
          const content = typeof input.content === "string" ? input.content : "";
          const metadata: CanvasNodeMetadata = type === CanvasNodeType.Config
            ? {
              ...spec.metadata,
              composerContent: typeof input.prompt === "string" ? input.prompt : content,
              generationMode: input.generationMode === "video" ? "video" : "image",
              genConfig: useCanvasConfigStore.getState().config,
            }
            : type === CanvasNodeType.Text || type === CanvasNodeType.TextAnnotation
              ? { ...spec.metadata, content, renderMode: "markdown" }
              : { ...spec.metadata };
          created.push({
            ...spec,
            id: nanoid(),
            type,
            title: typeof input.title === "string" && input.title.trim() ? input.title.trim() : spec.title,
            position: { x: 120 + created.length % 3 * 480, y: baseY + Math.floor(created.length / 3) * 560 },
            metadata,
          });
        }
        return apply({ nodes: [...project.nodes, ...created], connections: project.connections })
          ? JSON.stringify({ created: created.map(node => ({ id: node.id, title: node.title, type: node.type })) })
          : unavailable();
      }
      case "canvas_update_node": {
        const node = project.nodes.find(item => item.id === args.nodeId);
        if (!node) return invalid();
        const metadata = { ...node.metadata };
        const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : node.title;
        if (node.type === CanvasNodeType.Config) {
          const prompt = typeof args.prompt === "string" ? args.prompt : args.content;
          if (typeof prompt === "string") metadata.composerContent = prompt;
        } else if (node.type === CanvasNodeType.Text || node.type === CanvasNodeType.TextAnnotation) {
          const content = typeof args.content === "string" ? args.content : args.prompt;
          if (typeof content === "string") metadata.content = content;
        } else if (args.content !== undefined || args.prompt !== undefined) {
          return invalid();
        }
        if (title === node.title && metadata.content === node.metadata?.content && metadata.composerContent === node.metadata?.composerContent) return text("节点内容无需修改。", "The node is already up to date.");
        const updated = { ...node, title, metadata };
        return apply({ nodes: project.nodes.map(item => item === node ? updated : item), connections: project.connections })
          ? text("已更新节点。", "Node updated.") : unavailable();
      }
      case "canvas_connect": {
        const fromNodeId = typeof args.fromNodeId === "string" ? args.fromNodeId : "";
        const toNodeId = typeof args.toNodeId === "string" ? args.toNodeId : "";
        if (fromNodeId === toNodeId || !project.nodes.some(node => node.id === fromNodeId) || !project.nodes.some(node => node.id === toNodeId)) return invalid();
        if (project.connections.some(connection => connection.fromNodeId === fromNodeId && connection.toNodeId === toNodeId)) return text("连接已存在。", "Connection already exists.");
        const connection = { id: nanoid(), fromNodeId, toNodeId };
        return apply({ nodes: project.nodes, connections: [...project.connections, connection] }) ? JSON.stringify(connection) : unavailable();
      }
      case "canvas_delete_nodes": {
        const ids = readNodeIds(args.nodeIds);
        if (!ids || ids.some(id => !project.nodes.some(node => node.id === id))) return invalid();
        const targets = project.nodes.filter(node => ids.includes(node.id));
        if (!await confirmDelete(targets)) return text("用户取消了删除，保留所有节点。", "Deletion cancelled. All nodes were preserved.");
        if (!isActive()) return unavailable();
        const current = getEditor()?.read();
        if (!current || ids.some(id => !current.nodes.some(node => node.id === id))) return unavailable();
        return getEditor()?.deleteNodes(ids) ? JSON.stringify({ deleted: ids }) : unavailable();
      }
      case "canvas_layout": {
        const ids = readNodeIds(args.nodeIds);
        if (!ids || ids.some(id => !project.nodes.some(node => node.id === id)) || (args.mode !== "chain" && args.mode !== "grid")) return invalid();
        const nodes = args.mode === "grid"
          ? arrangeCanvasNodes(project.nodes, ids, "grid")
          : layoutCanvasGraph(project.nodes, project.connections, ids);
        return apply({ nodes, connections: project.connections }) ? text("已整理指定节点。", "Selected nodes arranged.") : unavailable();
      }
      case "canvas_finish": {
        if (typeof args.message !== "string" || !args.message.trim()) return invalid();
        return { output: args.message, stop: true, text: args.message };
      }
      default:
        return invalid();
    }
  };
}
