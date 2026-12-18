import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentSkillHub } from '../AgentSkillHub';
import { setLocale } from '@/lib/i18n';
import { listAgentSessions, createDraftAgentSessionId, materializeAgentSession, getActiveAgentSessionId, getAgentSessionActivity } from '@/lib/agent-sessions';

describe('Agent skill hub', () => {
  beforeEach(() => {
    localStorage.clear();
    setLocale('zh-CN');
  });

  afterEach(() => {
    cleanup();
    setLocale('zh-CN');
    localStorage.clear();
  });

  it('filters image skills, saves a favorite, and shares it with the video-filtered hub', () => {
    const onUseSkill = vi.fn();
    const { rerender } = render(<AgentSkillHub mediaFilter="image" onUseSkill={onUseSkill} />);

    const product = screen.getByRole('heading', { name: '产品主视觉' }).closest('article')!;
    expect(screen.queryByRole('heading', { name: '商品使用演示' })).not.toBeInTheDocument();
    fireEvent.click(within(product).getByRole('button', { name: '收藏' }));
    fireEvent.click(within(product).getByRole('button', { name: '使用' }));
    expect(onUseSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 'builtin-product-hero', promptTemplate: expect.stringContaining('{{product}}') }));

    fireEvent.click(screen.getByText('收藏', { selector: 'button' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    rerender(<AgentSkillHub mediaFilter="video" onUseSkill={onUseSkill} />);
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('creates a local skill and restores it after remounting', () => {
    const onUseSkill = vi.fn();
    const { unmount } = render(<AgentSkillHub mediaFilter="video" onUseSkill={onUseSkill} />);
    fireEvent.click(screen.getByRole('button', { name: '创建技能' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('名称'), { target: { value: '片头' } });
    fireEvent.change(within(dialog).getByLabelText('提示词模板'), { target: { value: '生成动态片头' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存技能' }));
    expect(screen.getByRole('heading', { name: '片头' })).toBeInTheDocument();
    unmount();

    render(<AgentSkillHub mediaFilter="video" onUseSkill={onUseSkill} />);
    const custom = screen.getByRole('heading', { name: '片头' }).closest('article')!;
    fireEvent.click(within(custom).getByRole('button', { name: '使用' }));
    expect(onUseSkill).toHaveBeenCalledWith(expect.objectContaining({ mediaType: 'video', promptTemplate: '生成动态片头' }));
  });

  it('localizes the built-in card and prompt together', () => {
    setLocale('en');
    const onUseSkill = vi.fn();
    render(<AgentSkillHub mediaFilter="video" onUseSkill={onUseSkill} />);
    const card = screen.getByRole('heading', { name: 'Product demo' }).closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Use' }));
    expect(onUseSkill).toHaveBeenCalledWith(expect.objectContaining({ title: 'Product demo', promptTemplate: expect.stringContaining('Design three shots') }));
  });

  it('creates a draft without a history entry, then records its first message and activity', () => {
    const id = createDraftAgentSessionId();
    expect(listAgentSessions().some(session => session.id === id)).toBe(false);
    expect(getAgentSessionActivity(id)).toBe(0);
    const session = materializeAgentSession(id, '  第一条消息  ');
    expect(session).toEqual({ id, name: '第一条消息' });
    expect(getActiveAgentSessionId()).toBe(id);
    expect(getAgentSessionActivity(id)).toBeGreaterThan(0);
    materializeAgentSession(id, '第二条消息');
    expect(listAgentSessions().filter(session => session.id === id)).toEqual([session]);
  });
});
