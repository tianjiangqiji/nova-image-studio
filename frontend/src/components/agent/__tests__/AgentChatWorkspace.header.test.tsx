import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentChatWorkspace } from '../AgentChatWorkspace';

vi.mock('@/hooks/useAgentChat', () => ({
  useAgentChat: () => ({
    messages: [],
    images: [],
    phase: 'idle',
    ready: true,
    hasApiKey: true,
    sendMessage: vi.fn(async () => null),
    clearContext: vi.fn(),
    textModels: [{ id: 'one', protocol: 'openai-responses', modelId: 'gpt-5.4', name: 'GPT', apiKey: 'test', baseUrl: 'https://example.com' }],
    effectiveTextModel: { id: 'one', protocol: 'openai-responses', modelId: 'gpt-5.4', name: 'GPT', apiKey: 'test', baseUrl: 'https://example.com' },
    textModelId: '',
    setTextModelId: vi.fn(),
    reasoningEffort: 'medium',
    setReasoningEffort: vi.fn(),
  }),
}));

vi.mock('@/lib/gemini-config', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/gemini-config')>();
  return {
    ...actual,
    loadGeminiConfig: () => ({}),
  };
});

vi.mock('@/lib/agent-context-store', () => ({
  getAgentImageBytes: vi.fn(),
  getAgentSessionGeneration: () => 0,
}));

describe('AgentChatWorkspace Header', () => {
  it('不在 Agent 顶部单独渲染多余的顶栏行，保持与图片/视频模式统一', () => {
    const onToggleSidebar = vi.fn();
    render(
      <AgentChatWorkspace
        activeSessionId="default"
        onToggleSidebar={onToggleSidebar}
      />
    );

    expect(screen.queryByRole('button', { name: '打开会话列表' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '今天想要创作什么？' })).toBeInTheDocument();
  });

  it('renders the text model and reasoning effort selectors', () => {
    render(<AgentChatWorkspace activeSessionId="default" />);

    expect(screen.getByTitle('选择 Agent 使用的文本模型')).toBeInTheDocument();
    expect(screen.getByTitle('思考程度（越高越慢，推理更充分）')).toBeInTheDocument();
    expect(screen.getByText('跟随默认 · GPT')).toBeInTheDocument();
    expect(screen.getByText('思考：中')).toBeInTheDocument();
  });
});
