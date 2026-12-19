'use client';

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { FileAudio, Image as ImageIcon, Video } from 'lucide-react';
import { getLocale, useLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { limitPromptLength, promptReferenceToken, resolvePromptReferences, type PromptReference } from '@/lib/prompt-references';

export interface PromptReferenceEditorProps {
  value: string;
  references: readonly PromptReference[];
  onChange: (value: string) => void;
  onSubmit?: () => void;
  submitShortcut?: 'enter' | 'shift-enter';
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  containerClassName?: string;
  maxLength?: number;
}

const TOKEN_PATTERN = /@\[ref:[^\]]+\]/g;
const REFERENCE_CLIPBOARD_TYPE = 'application/x-nova-prompt-references';
const TRIGGER_PATTERN = /(?:^|[^a-zA-Z0-9_.@/\\])([@/])([^@/\s\u200b]*)$/;
const CHIP_CLASS = 'mx-0.5 inline-flex max-w-[min(100%,14rem)] items-center gap-1.5 rounded-lg bg-foreground/[0.065] py-0.5 pl-1 pr-1.5 align-middle text-xs font-medium text-foreground ring-1 ring-inset ring-foreground/5 select-none';
const PREVIEW_CLASS = 'size-5 shrink-0 rounded object-cover';

function fillChip(chip: HTMLElement, reference: PromptReference | undefined) {
  const english = getLocale() === 'en';
  chip.className = cn(CHIP_CLASS, !reference && 'bg-destructive/10 text-destructive ring-destructive/30');
  chip.title = reference ? `${reference.label} · ${reference.name}` : english ? 'Media removed. Delete this reference.' : '素材已移除，请删除此引用';
  const preview = document.createElement(reference?.previewUrl && reference.kind === 'image' ? 'img' : reference?.previewUrl && reference.kind === 'video' ? 'video' : 'span');
  preview.className = PREVIEW_CLASS;
  if (preview instanceof HTMLImageElement && reference?.previewUrl) {
    preview.src = reference.previewUrl;
    preview.alt = '';
  } else if (preview instanceof HTMLVideoElement && reference?.previewUrl) {
    preview.src = reference.previewUrl;
    preview.muted = true;
    preview.preload = 'metadata';
    preview.playsInline = true;
  } else {
    preview.className = `${PREVIEW_CLASS} flex items-center justify-center bg-muted text-[9px]`;
    preview.textContent = english ? reference?.kind[0].toUpperCase() || '–' : reference?.kind === 'audio' ? '音' : reference?.kind === 'video' ? '视' : '图';
  }
  const name = document.createElement('span');
  name.className = 'truncate';
  if (reference) chip.dataset.referenceName = reference.name;
  name.textContent = reference?.name || (chip.dataset.referenceName
    ? `${chip.dataset.referenceName}${english ? ' (removed)' : '（已移除）'}`
    : english ? 'Removed media' : '已移除素材');
  const index = document.createElement('span');
  index.className = 'shrink-0 text-muted-foreground';
  index.textContent = reference?.label || '';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.tabIndex = -1;
  remove.dataset.referenceRemove = '';
  remove.setAttribute('aria-label', `${english ? 'Remove reference' : '删除引用'} ${name.textContent}`);
  remove.className = 'shrink-0 rounded px-0.5 text-muted-foreground hover:bg-muted hover:text-foreground';
  remove.textContent = '×';
  chip.replaceChildren(preview, name, index, remove);
}

function createChip(token: string, reference?: PromptReference) {
  const chip = document.createElement('span');
  chip.contentEditable = 'false';
  chip.dataset.referenceToken = token;
  chip.dataset.referenceSignature = `${getLocale()}|${reference?.label}|${reference?.name}|${reference?.previewUrl}`;
  fillChip(chip, reference);
  return chip;
}

function renderValue(root: HTMLElement, value: string, references: ReadonlyMap<string, PromptReference>) {
  const fragment = document.createDocumentFragment();
  let offset = 0;
  for (const match of value.matchAll(TOKEN_PATTERN)) {
    fragment.append(document.createTextNode(value.slice(offset, match.index)));
    fragment.append(createChip(match[0], references.get(match[0])), document.createTextNode('\u200b'));
    offset = match.index + match[0].length;
  }
  fragment.append(document.createTextNode(value.slice(offset)));
  root.replaceChildren(fragment);
}

function serializeEditor(root: HTMLElement): string {
  function serializeChildren(parent: HTMLElement): string {
    let value = '';
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        value += node.textContent;
        continue;
      }
      if (!(node instanceof HTMLElement)) continue;
      if (node.dataset.referenceToken) {
        value += node.dataset.referenceToken;
      } else if (node.tagName === 'BR') {
        if (parent.childNodes.length > 1) value += '\n';
      } else {
        if ((node.tagName === 'DIV' || node.tagName === 'P') && node.previousSibling) value += '\n';
        value += serializeChildren(node);
      }
    }
    return value;
  }
  return serializeChildren(root).replace(/\u200b/g, '').replace(/\u00a0/g, ' ');
}

function selectCaret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function getCaret(root: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return root.contains(range.startContainer) ? range : null;
}

function getTrigger(root: HTMLElement) {
  const caret = getCaret(root);
  if (!caret) return null;
  let node = caret.startContainer;
  let offset = caret.startOffset;
  if (node.nodeType === Node.ELEMENT_NODE) {
    node = node.childNodes[offset - 1];
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    offset = node.textContent?.length ?? 0;
  }
  if (!(node instanceof Text)) return null;
  const match = TRIGGER_PATTERN.exec(node.data.slice(0, offset));
  if (!match) return null;
  const range = document.createRange();
  range.setStart(node, offset - match[2].length - 1);
  range.setEnd(node, offset);
  const rect = caret.getBoundingClientRect?.() ?? root.getBoundingClientRect();
  return { range, query: match[2], rect: rect.height ? rect : root.getBoundingClientRect() };
}

function adjacentChip(range: Range, backward: boolean): HTMLElement | null {
  let node = range.startContainer;
  if (node instanceof Text) {
    const remaining = backward ? node.data.slice(0, range.startOffset) : node.data.slice(range.startOffset);
    if (remaining.replace(/\u200b/g, '')) return null;
    node = backward ? node.previousSibling! : node.nextSibling!;
  } else {
    node = node.childNodes[range.startOffset - (backward ? 1 : 0)];
  }
  while (node instanceof Text && !node.data.replace(/\u200b/g, '')) {
    node = backward ? node.previousSibling! : node.nextSibling!;
  }
  return node instanceof HTMLElement && node.dataset.referenceToken ? node : null;
}

export const PromptReferenceEditor = forwardRef<HTMLDivElement, PromptReferenceEditorProps>(function PromptReferenceEditor({
  value, references, onChange, onSubmit, submitShortcut, disabled, placeholder, ariaLabel, className, containerClassName, maxLength,
}, ref) {
  const locale = useLocale();
  const editorRef = useRef<HTMLDivElement>(null);
  const clipboardPrefix = `${useId()}\n`;
  const lastValue = useRef<string | null>(null);
  const composing = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [mention, setMention] = useState<ReturnType<typeof getTrigger>>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const byToken = new Map(references.map(reference => [promptReferenceToken(reference.id), reference]));
  const candidates = mention ? references.filter(reference => `${reference.name} ${reference.label} ${reference.kind} ${reference.searchText || ''}`.toLowerCase().includes(mention.query.toLowerCase())) : [];
  const active = Math.min(activeIndex, candidates.length - 1);

  useImperativeHandle(ref, () => editorRef.current!, []);

  useLayoutEffect(() => {
    const root = editorRef.current;
    if (!root || composing.current) return;
    if (value !== lastValue.current) {
      renderValue(root, value, byToken);
      lastValue.current = value;
      return;
    }
    for (const chip of root.querySelectorAll<HTMLElement>('[data-reference-token]')) {
      const reference = byToken.get(chip.dataset.referenceToken!);
      const signature = `${locale}|${reference?.label}|${reference?.name}|${reference?.previewUrl}`;
      if (chip.dataset.referenceSignature === signature) continue;
      fillChip(chip, reference);
      chip.dataset.referenceSignature = signature;
    }
  });

  const closeMenu = useCallback(() => setMention(null), []);

  const refreshMenu = () => {
    if (!editorRef.current || composing.current || disabled || !references.length) return closeMenu();
    setMention(getTrigger(editorRef.current));
    setActiveIndex(0);
  };

  useEffect(() => {
    if (!mention) return;
    menuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, mention]);

  const emitChange = () => {
    const root = editorRef.current!;
    const raw = serializeEditor(root);
    const next = maxLength === undefined ? raw : limitPromptLength(raw, references, maxLength);
    if (raw !== next) {
      renderValue(root, next, byToken);
      selectCaret(root, root.childNodes.length);
    }
    lastValue.current = next;
    onChange(next);
  };

  const insertReference = (reference: PromptReference) => {
    const root = editorRef.current!;
    const trigger = getTrigger(root);
    if (!trigger) return closeMenu();
    const chip = createChip(promptReferenceToken(reference.id), reference);
    const spacer = document.createTextNode('\u200b');
    trigger.range.deleteContents();
    trigger.range.insertNode(spacer);
    trigger.range.insertNode(chip);
    selectCaret(spacer, spacer.length);
    closeMenu();
    emitChange();
  };

  const copyReferenceSelection = (event: ClipboardEvent<HTMLDivElement>, cut = false) => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const fragment = range.cloneContents();
    if (!fragment.querySelector('[data-reference-token]')) return;
    const container = document.createElement('div');
    container.append(fragment);
    const draft = serializeEditor(container);
    const resolved = resolvePromptReferences(draft, references);
    event.preventDefault();
    event.clipboardData.setData(REFERENCE_CLIPBOARD_TYPE, clipboardPrefix + draft);
    event.clipboardData.setData('text/plain', resolved.text.replace(TOKEN_PATTERN, locale === 'en' ? 'Removed media' : '已移除素材'));
    if (cut && !disabled) {
      range.deleteContents();
      selectCaret(range.startContainer, range.startOffset);
      emitChange();
      closeMenu();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (mention && event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (candidates.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setActiveIndex((active + (event.key === 'ArrowDown' ? 1 : candidates.length - 1)) % candidates.length);
      return;
    }
    if (candidates.length && (event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      insertReference(candidates[active]);
      return;
    }
    if (event.key === 'Enter' && onSubmit && !event.ctrlKey && !event.metaKey && !event.altKey && (
      submitShortcut === 'enter' && !event.shiftKey || submitShortcut === 'shift-enter' && (event.shiftKey || event.ctrlKey || event.metaKey)
    )) {
      event.preventDefault();
      closeMenu();
      onSubmit();
      return;
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      const caret = getCaret(editorRef.current!);
      const chip = caret && adjacentChip(caret, event.key === 'Backspace');
      if (chip) {
        event.preventDefault();
        const parent = chip.parentNode!;
        const index = Array.from(parent.childNodes).indexOf(chip);
        chip.remove();
        selectCaret(parent, index);
        emitChange();
        closeMenu();
      }
    }
  };

  return (
    <div className={cn('relative min-w-0 flex-1', containerClassName)}>
      <div
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-disabled={disabled || undefined}
        aria-placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className={cn('relative whitespace-pre-wrap break-words outline-none before:pointer-events-none before:absolute before:inset-0 before:p-[inherit] before:text-muted-foreground before:content-[attr(data-placeholder)]', disabled && 'cursor-not-allowed opacity-60', className)}
        data-placeholder={!value ? placeholder : undefined}
        onInput={() => {
          if (composing.current) return;
          emitChange();
          refreshMenu();
        }}
        onCompositionStart={() => { composing.current = true; closeMenu(); }}
        onCompositionEnd={() => { composing.current = false; emitChange(); refreshMenu(); }}
        onKeyDown={handleKeyDown}
        onKeyUp={event => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) refreshMenu();
        }}
        onMouseUp={refreshMenu}
        onBlur={closeMenu}
        onMouseDown={event => {
          if ((event.target as HTMLElement).closest('[data-reference-remove]')) event.preventDefault();
        }}
        onClick={event => {
          if (disabled) return;
          const target = (event.target as HTMLElement).closest<HTMLElement>('[data-reference-remove]');
          if (!target) return;
          target.closest('[data-reference-token]')?.remove();
          emitChange();
          closeMenu();
        }}
        onPaste={event => {
          event.preventDefault();
          const copied = event.clipboardData.getData(REFERENCE_CLIPBOARD_TYPE);
          const draft = copied.startsWith(clipboardPrefix) ? copied.slice(clipboardPrefix.length) : '';
          const text = draft || event.clipboardData.getData('text/plain');
          if (!text) return;
          if (!draft && !text.includes('@[ref:') && document.execCommand?.('insertText', false, text)) return;
          const selection = window.getSelection();
          if (!selection?.rangeCount) return;
          const range = selection.getRangeAt(0);
          range.deleteContents();
          const fragment = document.createElement('div');
          renderValue(fragment, text, byToken);
          const end = fragment.lastChild!;
          const content = document.createDocumentFragment();
          content.append(...Array.from(fragment.childNodes));
          range.insertNode(content);
          selectCaret(end, end.textContent?.length ?? 0);
          emitChange();
          refreshMenu();
        }}
        onCopy={event => copyReferenceSelection(event)}
        onCut={event => copyReferenceSelection(event, true)}
      />
      {!disabled && mention && candidates.length > 0 && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label={locale === 'en' ? 'Reference media' : '引用素材'}
          className="fixed z-[140] max-h-56 w-64 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover p-1 text-popover-foreground shadow-xl [scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]"
          style={{
            left: Math.max(8, Math.min(mention.rect.left, window.innerWidth - 264)),
            top: Math.max(8, mention.rect.bottom + 230 > window.innerHeight ? mention.rect.top - Math.min(224, candidates.length * 40 + 8) - 6 : mention.rect.bottom + 6),
          }}
          onMouseDown={event => event.preventDefault()}
        >
          {candidates.map((reference, index) => (
            <button
              key={reference.id}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => insertReference(reference)}
              className={cn('flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm transition-colors', index === active && 'bg-foreground/[0.065]')}
            >
              {reference.previewUrl && reference.kind === 'image'
                ? <img src={reference.previewUrl} alt="" className="size-7 shrink-0 rounded object-cover" />
                : reference.previewUrl && reference.kind === 'video'
                  ? <video src={reference.previewUrl} preload="metadata" muted playsInline className="size-7 shrink-0 rounded object-cover" />
                  : <span className="grid size-7 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
                    {reference.kind === 'audio' ? <FileAudio className="size-4" /> : reference.kind === 'video' ? <Video className="size-4" /> : <ImageIcon className="size-4" />}
                  </span>}
              <span className="min-w-0 flex-1 truncate">{reference.name}</span>
              <span className={cn('shrink-0 text-xs', index === active ? 'text-primary' : 'text-muted-foreground')}>{reference.label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
});
