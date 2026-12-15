'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { cn } from '@/lib/utils';
import type { AgentImageRecord } from '@/lib/agent-chat-config';

export interface AgentInputEditorHandle {
  getText(): string;
  getImageReferences(): string[];
  setText(text: string): void;
  clear(): void;
  focus(): void;
}

interface AgentInputEditorProps {
  images: AgentImageRecord[];
  disabled?: boolean;
  placeholder?: string;
  onSubmit: (text: string, imageRefs: string[]) => void;
  onInputChange?: (hasContent: boolean) => void;
}

const VARIABLE_PATTERN = /\{\{([^{}\n]+)\}\}/g;

/** 按当前值或占位文字估算变量输入框宽度（ch 为单位的近似值）。 */
function resizeVariableInput(input: HTMLInputElement): void {
  const content = input.value || input.placeholder || '';
  const chars = Array.from(content).length + 1;
  input.style.width = `${Math.min(24, Math.max(2, chars))}ch`;
}

/** 创建一个内联变量控件，空值时序列化回 `{{name}}`。 */
function createPromptVarWidget(name: string, doc: Document): HTMLElement {
  const wrapper = doc.createElement('span');
  wrapper.className = 'prompt-var';
  wrapper.contentEditable = 'false';
  wrapper.dataset.var = name;

  const input = doc.createElement('input');
  input.type = 'text';
  input.className = 'prompt-var-input';
  input.placeholder = name;
  input.setAttribute('aria-label', name);
  input.autocomplete = 'off';
  input.spellcheck = false;
  resizeVariableInput(input);
  input.addEventListener('input', () => resizeVariableInput(input));

  wrapper.appendChild(input);
  return wrapper;
}

/** 把模板文字渲染进编辑器：`{{name}}` 变成内联输入框，其余保持普通文字。 */
function renderTemplateInto(editor: HTMLElement, text: string): void {
  editor.innerHTML = '';
  const fragment = editor.ownerDocument.createDocumentFragment();
  const pattern = new RegExp(VARIABLE_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const name = match[1].trim();
    if (!name) {
      pattern.lastIndex = match.index + match[0].length;
      continue;
    }
    if (match.index > lastIndex) {
      fragment.appendChild(editor.ownerDocument.createTextNode(text.slice(lastIndex, match.index)));
    }
    fragment.appendChild(createPromptVarWidget(name, editor.ownerDocument));
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    fragment.appendChild(editor.ownerDocument.createTextNode(text.slice(lastIndex)));
  }
  editor.appendChild(fragment);
}

/** 序列化编辑器内容：mention→@imgId，变量→输入值或 `{{name}}`。 */
function serializeEditor(root: HTMLElement): string {
  const parts: string[] = [];

  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.textContent ?? '').replace(/\u200B/g, ''));
      return;
    }
    if (!(node instanceof HTMLElement)) return;

    if (node.classList.contains('mention-tag')) {
      parts.push(`@${node.dataset.imgId ?? ''}`);
      return;
    }

    if (node.classList.contains('prompt-var')) {
      const input = node.querySelector<HTMLInputElement>('.prompt-var-input');
      const name = node.dataset.var ?? '';
      const value = input?.value.trim() ?? '';
      parts.push(value || `{{${name}}}`);
      return;
    }

    if (node.tagName === 'BR') {
      parts.push('\n');
      return;
    }

    const isBlock = node !== root && (node.tagName === 'DIV' || node.tagName === 'P' || node.tagName === 'LI');
    if (isBlock && parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) parts.push('\n');
    for (const child of Array.from(node.childNodes)) visit(child);
    if (isBlock && node.nextSibling && !parts[parts.length - 1]?.endsWith('\n')) parts.push('\n');
  };

  for (const child of Array.from(root.childNodes)) visit(child);
  return parts.join('').replace(/\u200B/g, '').trim();
}

function collectImageReferences(root: HTMLElement): string[] {
  const ids: string[] = [];
  const tags = root.querySelectorAll('.mention-tag');
  for (const tag of tags) {
    const id = tag.getAttribute('data-img-id');
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** 删除操作：把变量控件还原成字面文本 `{{name}}`，并把光标放在其后。 */
function replaceWidgetWithLiteral(widget: HTMLElement): void {
  const literal = `{{${widget.dataset.var ?? ''}}}`;
  const textNode = widget.ownerDocument.createTextNode(literal);
  widget.replaceWith(textNode);
  const selection = window.getSelection();
  if (selection) {
    const range = widget.ownerDocument.createRange();
    range.setStart(textNode, literal.length);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

/** 查找光标紧邻的变量控件。 */
function findAdjacentWidget(container: Node, offset: number, direction: 'before' | 'after'): HTMLElement | null {
  if (container.nodeType === Node.TEXT_NODE) {
    const length = container.textContent?.length ?? 0;
    if (direction === 'before' && offset === 0) {
      const prev = container.previousSibling;
      if (prev instanceof HTMLElement && prev.classList.contains('prompt-var')) return prev;
    }
    if (direction === 'after' && offset === length) {
      const next = container.nextSibling;
      if (next instanceof HTMLElement && next.classList.contains('prompt-var')) return next;
    }
    return null;
  }

  if (container instanceof HTMLElement) {
    if (direction === 'before' && offset > 0) {
      const candidate = container.childNodes[offset - 1];
      if (candidate instanceof HTMLElement && candidate.classList.contains('prompt-var')) return candidate;
    }
    if (direction === 'after' && offset < container.childNodes.length) {
      const candidate = container.childNodes[offset];
      if (candidate instanceof HTMLElement && candidate.classList.contains('prompt-var')) return candidate;
    }
  }
  return null;
}

export const AgentInputEditor = forwardRef<AgentInputEditorHandle, AgentInputEditorProps>(
  function AgentInputEditor({ images, disabled = false, placeholder = '', onSubmit, onInputChange }, ref) {
    const editorRef = useRef<HTMLDivElement>(null);
    const [showMentionPopup, setShowMentionPopup] = useState(false);
    const [mentionSearch, setMentionSearch] = useState('');
    const mentionStartPosRef = useRef<number | null>(null);
    const mentionPopupRef = useRef<HTMLDivElement>(null);

    const filteredImages = mentionSearch
      ? images.filter(img => img.imgId.includes(mentionSearch) || img.description.includes(mentionSearch))
      : images;

    const hasContent = useCallback((): boolean => {
      if (!editorRef.current) return false;
      return serializeEditor(editorRef.current).length > 0;
    }, []);

    const notifyInputChange = useCallback(() => {
      const element = editorRef.current;
      const empty = !hasContent();
      if (element) element.dataset.empty = empty ? 'true' : 'false';
      onInputChange?.(!empty);
    }, [hasContent, onInputChange]);

    // 暴露给父组件的方法
    useImperativeHandle(ref, () => ({
      getText(): string {
        if (!editorRef.current) return '';
        return serializeEditor(editorRef.current);
      },
      getImageReferences(): string[] {
        if (!editorRef.current) return [];
        return collectImageReferences(editorRef.current);
      },
      clear(): void {
        if (editorRef.current) {
          editorRef.current.innerHTML = '';
        }
        setShowMentionPopup(false);
        notifyInputChange();
      },
      setText(text: string): void {
        if (editorRef.current) {
          renderTemplateInto(editorRef.current, text);
        }
        notifyInputChange();
      },
      focus(): void {
        if (disabled) return;
        const firstInput = editorRef.current?.querySelector<HTMLInputElement>('.prompt-var-input');
        if (firstInput) {
          firstInput.focus();
          return;
        }
        editorRef.current?.focus();
      },
    }), [disabled, notifyInputChange]);

    // 处理内容变化
    const handleInput = useCallback((e: React.FormEvent<HTMLDivElement>) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.classList.contains('prompt-var-input')) {
        resizeVariableInput(target);
      }
      notifyInputChange();
    }, [notifyInputChange]);

    // 插入提及标签
    const insertMentionTag = useCallback((imgId: string) => {
      if (!editorRef.current) return;
      // 从 @ 到当前输入之间删除
      const selection = window.getSelection();
      if (!selection) return;

      // 移除之前输入的@搜索文本
      const range = selection.getRangeAt(0);
      if (mentionStartPosRef.current !== null) {
        // 找到 @ 字符所在的文本节点
        const walker = document.createTreeWalker(editorRef.current, NodeFilter.SHOW_TEXT, null);
        let node: Text | null;
        let accumulated = 0;
        let foundNode: Text | null = null;
        let foundOffset = 0;
        while ((node = walker.nextNode() as Text | null)) {
          const len = node.textContent?.length ?? 0;
          if (accumulated + len >= mentionStartPosRef.current) {
            foundNode = node;
            foundOffset = mentionStartPosRef.current - accumulated;
            break;
          }
          accumulated += len;
        }
        if (foundNode && foundNode.textContent) {
          const before = foundNode.textContent.slice(0, foundOffset);
          const after = foundNode.textContent.slice(foundOffset + (mentionSearch.length > 0 ? mentionSearch.length + 1 : 1));
          foundNode.textContent = before + after;
          // 将光标移动到删除后的位置
          const newRange = document.createRange();
          newRange.setStart(foundNode, before.length);
          newRange.collapse(true);
          selection.removeAllRanges();
          selection.addRange(newRange);
        }
      }
      mentionStartPosRef.current = null;

      // 插入提及标签
      const tag = document.createElement('span');
      tag.className = 'mention-tag';
      tag.contentEditable = 'false';
      tag.dataset.imgId = imgId;
      tag.textContent = `@${imgId}`;

      // 样式
      tag.style.cssText = `
        display: inline-block;
        background: rgba(99, 102, 241, 0.12);
        color: rgb(99, 102, 241);
        border-radius: 4px;
        padding: 0 4px;
        font-size: inherit;
        cursor: pointer;
        white-space: nowrap;
      `;

      range.deleteContents();
      range.insertNode(tag);

      // 在 tag 后加一个空格，并设置光标
      const spacer = document.createTextNode('\u00A0');
      tag.parentNode?.insertBefore(spacer, tag.nextSibling);
      const newRange = document.createRange();
      newRange.setStartAfter(spacer);
      newRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(newRange);

      setShowMentionPopup(false);
      setMentionSearch('');
      notifyInputChange();
    }, [mentionSearch, notifyInputChange]);

    // 键盘事件
    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
      const target = e.target;
      if (e.key === 'Enter' && !e.shiftKey) {
        // 中文输入法确认候选词时也会触发 Enter，不能当作发送
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (!editorRef.current) return;
        const text = serializeEditor(editorRef.current);
        if (text.length === 0) return;
        setShowMentionPopup(false);
        onSubmit(text, collectImageReferences(editorRef.current));
        return;
      }

      if (showMentionPopup) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          return;
        }
        if (e.key === 'Escape') {
          setShowMentionPopup(false);
          mentionStartPosRef.current = null;
          e.preventDefault();
          return;
        }
      }

      // 变量输入框内的删除操作：回退成字面文本 {{name}}
      if (target instanceof HTMLElement) {
        const widget = target.closest<HTMLElement>('.prompt-var');
        if (target instanceof HTMLInputElement && target.classList.contains('prompt-var-input') && widget) {
          if (e.key === 'Backspace' && (target.selectionStart ?? 0) === 0 && (target.selectionEnd ?? 0) === 0) {
            e.preventDefault();
            replaceWidgetWithLiteral(widget);
            notifyInputChange();
            return;
          }
          if (
            e.key === 'Delete'
            && (target.selectionStart ?? 0) === target.value.length
            && (target.selectionEnd ?? 0) === target.value.length
          ) {
            e.preventDefault();
            replaceWidgetWithLiteral(widget);
            notifyInputChange();
            return;
          }
        }
      }

      // Backspace：光标紧邻变量控件或 mention-tag 时删除整个控件
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          if (range.collapsed) {
            if (e.key === 'Backspace') {
              const prevWidget = findAdjacentWidget(range.startContainer, range.startOffset, 'before');
              if (prevWidget) {
                e.preventDefault();
                replaceWidgetWithLiteral(prevWidget);
                notifyInputChange();
                return;
              }
            } else {
              const nextWidget = findAdjacentWidget(range.startContainer, range.startOffset, 'after');
              if (nextWidget) {
                e.preventDefault();
                replaceWidgetWithLiteral(nextWidget);
                notifyInputChange();
                return;
              }
            }

            if (e.key === 'Backspace' && range.startOffset === 0) {
              const prev = range.startContainer.previousSibling;
              if (prev instanceof HTMLElement && prev.classList.contains('mention-tag')) {
                e.preventDefault();
                prev.remove();
                notifyInputChange();
                return;
              }
            }
          }
        }
      }
    }, [showMentionPopup, onSubmit, notifyInputChange]);

    // 按键抬起检测 @ 符号
    const handleKeyUp = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === '@') {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        const textNode = range.startContainer;
        if (textNode.nodeType === Node.TEXT_NODE) {
          const offset = range.startOffset;
          const text = (textNode.textContent ?? '');
          // 向前搜索最近的 @
          const atIdx = text.lastIndexOf('@', offset - 1);
          if (atIdx >= 0) {
            // 检查 @ 前面没有字母（不是 email 等情况）
            const charBefore = text[atIdx - 1];
            if (charBefore === undefined || charBefore === ' ' || charBefore === '\u00A0' || charBefore === '\n') {
              // 计算全局位置
              mentionStartPosRef.current = getGlobalOffset(editorRef.current!, textNode, atIdx);
              setMentionSearch('');
              setShowMentionPopup(true);
            }
          }
        }
      }

      // 如果在提及弹出框打开时输入，更新搜索词
      if (showMentionPopup) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const textNode = sel.getRangeAt(0).startContainer;
          if (textNode.nodeType === Node.TEXT_NODE) {
            const text = textNode.textContent ?? '';
            const offset = sel.getRangeAt(0).startOffset;
            if (mentionStartPosRef.current !== null) {
              // 获取 @ 后的文本
              const globalOffset = getGlobalOffset(editorRef.current!, textNode, 0);
              const searchLen = globalOffset !== null && mentionStartPosRef.current !== null
                ? Math.max(0, globalOffset + offset - mentionStartPosRef.current - 1)
                : 0;
              const searchText = offset >= 0 ? text.slice(Math.max(0, offset - searchLen), offset) : '';
              setMentionSearch(searchText);
            }
          }
        }
      }
    }, [showMentionPopup]);

    // 点击空白区域关闭弹出框
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (
          mentionPopupRef.current &&
          !mentionPopupRef.current.contains(e.target as Node) &&
          editorRef.current &&
          !editorRef.current.contains(e.target as Node)
        ) {
          setShowMentionPopup(false);
          mentionStartPosRef.current = null;
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // 粘贴时只插入纯文本，丢弃 HTML 格式
    const handlePaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      // 用 insertText 命令插入，保留 undo 栈且只插入纯文本
      document.execCommand('insertText', false, text);
    }, []);

    // 初始化占位符：保持编辑器为空，占位符由 :before 在同一行渲染
    useEffect(() => {
      if (editorRef.current && !editorRef.current.textContent) {
        editorRef.current.innerHTML = '';
      }
      if (editorRef.current) editorRef.current.dataset.empty = 'true';
    }, []);

    return (
      <div className="relative flex-1">
        <div
          ref={editorRef}
          contentEditable={!disabled}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onPaste={handlePaste}
          role="textbox"
          aria-multiline="true"
          aria-placeholder={placeholder}
          className={cn(
            'min-h-9 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 shadow-none focus-visible:outline-none max-h-[7rem] overflow-y-auto whitespace-pre-wrap break-words',
            disabled && 'cursor-not-allowed opacity-50'
          )}
          data-placeholder={placeholder}
          style={{ wordBreak: 'break-word' }}
          suppressContentEditableWarning
        />
        {/* 提及弹出框 */}
        {showMentionPopup && filteredImages.length > 0 && (
          <div
            ref={mentionPopupRef}
            className="absolute bottom-full left-0 z-50 mb-1 w-56 rounded-lg border bg-popover p-1 shadow-lg"
          >
            <div className="max-h-40 overflow-y-auto space-y-0.5">
              {filteredImages.slice(0, 20).map(img => (
                <button
                  key={img.imgId}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => insertMentionTag(img.imgId)}
                  title={img.description}
                >
                  <img
                    src={img.thumbnail}
                    alt={img.imgId}
                    className="h-6 w-6 flex-shrink-0 rounded object-cover"
                  />
                  <span className="truncate font-medium">{img.imgId}</span>
                  <span className="truncate text-xs text-muted-foreground">{img.description}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <style jsx>{`
          div[contenteditable][data-empty="true"]:before {
            content: attr(data-placeholder);
            color: var(--muted-foreground);
            pointer-events: none;
          }
        `}</style>
      </div>
    );
  }
);

/** 计算 textNode 中 offset 位置的全局字符偏移 */
function getGlobalOffset(root: Node, targetNode: Node, offset: number): number {
  let globalIdx = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    if (node === targetNode) return globalIdx + offset;
    globalIdx += (node.textContent ?? '').length;
  }
  return globalIdx + offset;
}
