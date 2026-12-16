import { beforeEach, describe, expect, it } from 'vitest';
import { createCanvasToolExecutor } from '../canvas-agent-tools';
import { useCanvasStore, type CanvasProject } from '../stores/use-canvas-store';

const project: CanvasProject = {
  id: 'project-agent-test',
  title: 'Agent 测试画布',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  nodes: [],
  connections: [],
  backgroundMode: 'lines',
  showImageInfo: false,
  viewport: { x: 0, y: 0, k: 1 },
};

function currentProject() {
  return useCanvasStore.getState().projects.find(item => item.id === project.id)!;
}

describe('canvas agent tools', () => {
  beforeEach(() => {
    useCanvasStore.setState({ projects: [{ ...project, nodes: [], connections: [] }] });
  });

  it('创建提示词与配置节点，并建立真实连接', async () => {
    const execute = createCanvasToolExecutor(currentProject);
    const created = await execute({
      id: 'call-1',
      name: 'canvas_create_nodes',
      arguments: {
        nodes: [
          { type: 'text', title: '海报提示词', content: '雨后赛博朋克城市' },
          { type: 'config', title: '海报配置', prompt: '雨后赛博朋克城市', aspectRatio: '16:9' },
        ],
      },
    });
    const createdIds = JSON.parse(String(created)).created as Array<{ id: string }>;
    expect(currentProject().nodes).toHaveLength(2);
    expect(currentProject().nodes[1].metadata?.genConfig?.aspectRatio).toBe('16:9');

    await execute({
      id: 'call-2',
      name: 'canvas_connect',
      arguments: { fromNodeId: createdIds[0].id, toNodeId: createdIds[1].id },
    });
    expect(currentProject().connections).toHaveLength(1);
    expect(currentProject().connections[0].fromNodeId).toBe(createdIds[0].id);
  });

  it('更新现有节点而不覆盖其它内容', async () => {
    const execute = createCanvasToolExecutor(currentProject);
    const created = await execute({
      id: 'call-1',
      name: 'canvas_create_nodes',
      arguments: { nodes: [{ type: 'text', title: '原标题', content: '原始提示词' }] },
    });
    const nodeId = JSON.parse(String(created)).created[0].id as string;
    await execute({ id: 'call-2', name: 'canvas_update_node', arguments: { nodeId, content: '更新后的提示词' } });
    expect(currentProject().nodes[0].title).toBe('原标题');
    expect(currentProject().nodes[0].metadata?.content).toBe('更新后的提示词');
  });

  it('拒绝连接不存在的节点', async () => {
    const execute = createCanvasToolExecutor(currentProject);
    const result = await execute({ id: 'call-1', name: 'canvas_connect', arguments: { fromNodeId: 'a', toNodeId: 'b' } });
    expect(String(result)).toContain('不存在');
    expect(currentProject().connections).toHaveLength(0);
  });
});
