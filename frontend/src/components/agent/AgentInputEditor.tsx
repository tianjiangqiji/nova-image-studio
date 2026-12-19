'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';
import { PromptReferenceEditor } from '@/components/PromptReferenceEditor';
import { buildAgentPromptReferences, resolvePromptReferences, restorePromptReferences } from '@/lib/prompt-references';
import type { AgentImageRecord } from '@/lib/agent-chat-config';
import type { PendingUpload } from '@/hooks/useAgentChat';

export interface AgentInputEditorHandle {
  getText(): string;
  getDraft(): string;
  getImageReferences(): string[];
  setText(text: string): void;
  setDraft(text: string): void;
  clear(): void;
  focus(): void;
}

interface AgentInputEditorProps {
  value: string;
  onChange: (value: string) => void;
  images: AgentImageRecord[];
  uploads?: PendingUpload[];
  disabled?: boolean;
  placeholder?: string;
  onSubmit: () => void;
}

export const AgentInputEditor = forwardRef<AgentInputEditorHandle, AgentInputEditorProps>(function AgentInputEditor({
  value, onChange, images, uploads = [], disabled = false, placeholder = '', onSubmit,
}, ref) {
  const editorRef = useRef<HTMLDivElement>(null);
  const references = buildAgentPromptReferences(images, uploads);

  useImperativeHandle(ref, () => ({
    getText: () => resolvePromptReferences(value, references).text.trim(),
    getDraft: () => value,
    getImageReferences: () => {
      const resolved = resolvePromptReferences(value, references);
      const mentioned = new Set(Array.from(resolved.text.matchAll(/@img_\d+/g), match => match[0]));
      return [...new Set([
        ...resolved.referenceIds.filter(id => id.startsWith('history:')).map(id => id.slice('history:'.length)),
        ...images.filter(image => mentioned.has(`@${image.imgId}`)).map(image => image.imgId),
      ])];
    },
    setText: text => onChange(restorePromptReferences(text, references)),
    setDraft: onChange,
    clear: () => onChange(''),
    focus: () => editorRef.current?.focus(),
  }));

  return (
    <PromptReferenceEditor
      ref={editorRef}
      value={value}
      references={references}
      onChange={onChange}
      onSubmit={onSubmit}
      submitShortcut="enter"
      disabled={disabled}
      placeholder={placeholder}
      className="min-h-9 max-h-[7rem] overflow-y-auto border-0 bg-transparent px-1 py-1.5"
    />
  );
});
