import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AgentInputEditor, type AgentInputEditorHandle } from '../AgentInputEditor';

const TEMPLATE = '围绕{{product}}设计三个镜头：外观特写、手部使用、效果展示。避免改变{{product}}结构。';

describe('AgentInputEditor 模板变量', () => {
  it('把 {{变量}} 渲染成内联输入框并序列化回模板', () => {
    const ref = createRef<AgentInputEditorHandle>();
    render(<AgentInputEditor ref={ref} images={[]} onSubmit={vi.fn()} />);

    act(() => {
      ref.current?.setText(TEMPLATE);
    });

    const inputs = screen.getAllByPlaceholderText('product') as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(ref.current?.getText()).toBe(TEMPLATE);

    fireEvent.input(inputs[0], { target: { value: '咖啡机' } });
    expect(ref.current?.getText()).toBe('围绕咖啡机设计三个镜头：外观特写、手部使用、效果展示。避免改变{{product}}结构。');
  });

  it('在空的变量输入框按 Backspace 会回退成字面文本', () => {
    const ref = createRef<AgentInputEditorHandle>();
    render(<AgentInputEditor ref={ref} images={[]} onSubmit={vi.fn()} />);

    act(() => {
      ref.current?.setText(TEMPLATE);
    });

    const inputs = screen.getAllByPlaceholderText('product') as HTMLInputElement[];
    fireEvent.keyDown(inputs[0], { key: 'Backspace' });

    expect(ref.current?.getText()).toBe(TEMPLATE);
    expect(screen.getAllByPlaceholderText('product')).toHaveLength(1);
  });

  it('Enter 提交时带上变量值与图片引用', () => {
    const ref = createRef<AgentInputEditorHandle>();
    const onSubmit = vi.fn();
    const { container } = render(<AgentInputEditor ref={ref} images={[]} onSubmit={onSubmit} />);

    act(() => {
      ref.current?.setText('主体：{{product}}');
    });

    const editor = container.querySelector('div[contenteditable="true"]') as HTMLElement;
    const tag = document.createElement('span');
    tag.className = 'mention-tag';
    tag.setAttribute('data-img-id', 'img_1');
    tag.textContent = '@img_1';
    act(() => {
      editor.appendChild(tag);
    });

    const input = screen.getByPlaceholderText('product') as HTMLInputElement;
    fireEvent.input(input, { target: { value: '咖啡机' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith('主体：咖啡机@img_1', ['img_1']);
  });

  it('没有变量的普通文本保持原样', () => {
    const ref = createRef<AgentInputEditorHandle>();
    render(<AgentInputEditor ref={ref} images={[]} onSubmit={vi.fn()} />);

    act(() => {
      ref.current?.setText('普通提示词');
    });

    expect(ref.current?.getText()).toBe('普通提示词');
  });
});
