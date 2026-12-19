export type PromptReferenceKind = 'image' | 'video' | 'audio';

export function getAgentUploadKind(upload: { kind?: PromptReferenceKind; mimeType: string }): PromptReferenceKind {
  return upload.kind ?? (upload.mimeType.startsWith('video/') ? 'video' : upload.mimeType.startsWith('audio/') ? 'audio' : 'image');
}

export interface PromptReference {
  id: string;
  kind: PromptReferenceKind;
  name: string;
  previewUrl?: string;
  label: string;
  searchText?: string;
}

const REFERENCE_TOKEN = /@\[ref:([^\]]+)\]/g;

export function promptReferenceToken(id: string): string {
  return `@[ref:${encodeURIComponent(id)}]`;
}

export function promptReferenceTokens(value: string): string[] {
  return Array.from(value.matchAll(REFERENCE_TOKEN), match => match[0]);
}

export function resolvePromptReferences(value: string, references: readonly PromptReference[]) {
  const byToken = new Map(references.map(reference => [promptReferenceToken(reference.id), reference]));
  const referenceIds = new Set<string>();
  const missingIds = new Set<string>();
  const text = value.replace(REFERENCE_TOKEN, (token, encodedId: string) => {
    const reference = byToken.get(token);
    if (!reference) {
      missingIds.add(encodedId);
      return token;
    }
    referenceIds.add(reference.id);
    return reference.label;
  });
  return { text, referenceIds: [...referenceIds], missingIds: [...missingIds] };
}

export function restorePromptReferences(value: string, references: readonly PromptReference[]): string {
  const byLabel = new Map<string, PromptReference>();
  for (const reference of references) {
    byLabel.set(reference.label, reference);
    if (!reference.label.startsWith('@')) byLabel.set(`@${reference.label}`, reference);
  }
  const labels = [...byLabel.keys()].sort((left, right) => right.length - left.length);
  if (!labels.length) return value;
  const alternatives = labels.map(label => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp(`${REFERENCE_TOKEN.source}|(?:${alternatives})(?![0-9])`, 'g');
  return value.replace(pattern, label => byLabel.has(label) ? promptReferenceToken(byLabel.get(label)!.id) : label);
}

export function buildAgentPromptReferences(
  images: readonly { imgId: string; name?: string; thumbnail: string; description: string }[],
  uploads: readonly { id: string; name: string; preview: string; kind?: PromptReferenceKind; mimeType: string }[],
): PromptReference[] {
  let imageIndex = 0;
  let videoIndex = 0;
  let audioIndex = 0;
  const uploaded = uploads.map((upload): PromptReference => {
    const kind = getAgentUploadKind(upload);
    const label = kind === 'video' ? `@视频${++videoIndex}` : kind === 'audio' ? `@音频${++audioIndex}` : `@图${++imageIndex}`;
    return {
      id: `upload:${upload.id}`,
      kind,
      name: upload.name,
      previewUrl: upload.preview || undefined,
      label,
    };
  });
  return [...uploaded, ...images.map(image => ({
    id: `history:${image.imgId}`,
    kind: 'image' as const,
    name: image.name || image.imgId,
    previewUrl: image.thumbnail,
    label: `@${image.imgId}`,
    searchText: image.description,
  }))];
}

export function buildImagePromptReferences(
  files: readonly { id: string; name: string; preview?: string; dataUrl: string }[],
): PromptReference[] {
  return files.map((file, index) => ({
    id: file.id,
    kind: 'image',
    name: file.name,
    previewUrl: file.preview || file.dataUrl,
    label: `图${index + 1}`,
  }));
}

export function buildVideoPromptReferences(
  media: readonly { id: string; slot: string; kind: 'images' | 'videos' | 'audios'; file: File; originalName?: string; previewUrl?: string }[],
): PromptReference[] {
  let imageIndex = 0;
  let videoIndex = 0;
  let audioIndex = 0;
  return media.map(item => ({
    id: item.id,
    kind: item.kind === 'images' ? 'image' : item.kind === 'videos' ? 'video' : 'audio',
    name: item.originalName ?? item.file.name,
    previewUrl: item.previewUrl || undefined,
    label: item.slot === 'firstFrame' ? '@图1' : item.slot === 'lastFrame' ? '@图2'
      : item.kind === 'images' ? `@图${++imageIndex}` : item.kind === 'videos' ? `@视频${++videoIndex}` : `@音频${++audioIndex}`,
  }));
}

export function limitPromptLength(value: string, references: readonly PromptReference[], maxLength: number): string {
  const byToken = new Map(references.map(reference => [promptReferenceToken(reference.id), reference.label]));
  let result = '';
  let remaining = maxLength;
  let offset = 0;
  for (const match of value.matchAll(REFERENCE_TOKEN)) {
    const text = value.slice(offset, match.index);
    result += text.slice(0, remaining);
    remaining -= text.length;
    if (remaining < 0) return result;
    const length = (byToken.get(match[0]) ?? '已移除素材').length;
    if (length > remaining) return result;
    result += match[0];
    remaining -= length;
    offset = match.index + match[0].length;
  }
  return result + value.slice(offset, offset + remaining);
}
