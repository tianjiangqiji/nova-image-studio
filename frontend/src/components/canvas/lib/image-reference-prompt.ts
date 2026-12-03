import type { ReferenceImage } from "../types-media";
import { getLocale, t } from "@/lib/i18n";

export function imageReferenceLabel(index: number) {
  return t("canvas.imageRefLabel", { index: index + 1 });
}

export function buildImageReferencePromptText(prompt: string, references: ReferenceImage[]) {
  const text = prompt.trim();
  if (!references.length) return text;
  const labels = references.map((_, index) => imageReferenceLabel(index));
  const sep = getLocale() === "en" ? ", " : "、";
  return t("canvas.refPromptHeader", { labels: labels.join(sep), text });
}
