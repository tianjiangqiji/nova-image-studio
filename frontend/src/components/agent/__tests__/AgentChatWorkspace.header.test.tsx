import { fireEvent, render, screen, within } from '@testing-library/react';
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
  it('在 Agent 标题左侧渲染侧边栏触发按钮并支持点击', () => {
    const onToggleSidebar = vi.fn();
    render(
      <AgentChatWorkspace
        activeSessionId="default"
        onToggleSidebar={onToggleSidebar}
      />
    );

    const toggleButton = screen.getByRole('button', { name: '打开会话列表' });
    expect(toggleButton).toBeInTheDocument();
    expect(toggleButton).toHaveClass('md:hidden');

    fireEvent.click(toggleButton);
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('renders the text model and reasoning effort selectors', () => {
    render(<AgentChatWorkspace activeSessionId="default" />);

    expect(screen.getByTitle('选择 Agent 使用的文本模型')).toBeInTheDocument();
    expect(screen.getByTitle('思考程度（越高越慢，推理更充分）')).toBeInTheDocument();
    expect(screen.getByText('跟随默认 · GPT')).toBeInTheDocument();
    expect(screen.getByText('思考：中')).toBeInTheDocument();
  });

  it('renders the space composer and inserts a skill prompt while retaining model controls', () => {
    render(<AgentChatWorkspace activeSessionId="draft" space spaceModeSwitch={<button>图片创作</button>} />);

    expect(screen.getByRole('heading', { name: '今天想要创作什么？' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '图片创作' })).toBeInTheDocument();
    expect(screen.getByTitle('选择 Agent 使用的文本模型')).toBeInTheDocument();
    const skill = screen.getByRole('heading', { name: '产品主视觉' }).closest('article')!;
    fireEvent.click(within(skill).getByRole('button', { name: '使用' }));
    expect(screen.getByRole('textbox')).toHaveTextContent('以{{product}}为主体');
    expect(skill).toHaveAttribute('data-selected', 'true');
    fireEvent.click(screen.getByTitle('提示词工程与上下文工程'));
    expect(screen.getByRole('complementary', { name: '工程面板' })).toBeInTheDocument();
  });
});
