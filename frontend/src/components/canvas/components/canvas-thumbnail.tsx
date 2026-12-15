"use client";

import { cn } from "@/lib/utils";
import { computeMinimapLayout, nodeMinimapColor } from "../utils/canvas-minimap-layout";
import { type CanvasNodeData } from "../types";
import { useI18n } from "@/lib/i18n";

const THUMB_W = 300;
const THUMB_H = 200;

/** 列表卡片用的静态缩略图：复用小地图的极简彩色矩形渲染；空画布占位但尺寸不变。bare 模式铺满容器（画布记录卡片背景层）。 */
export function CanvasThumbnail({ nodes, className, bare = false }: { nodes: CanvasNodeData[]; className?: string; bare?: boolean }) {
  const { t } = useI18n();
  const boxClass = cn(
    bare ? "pointer-events-none absolute inset-0 h-full w-full overflow-hidden" : "relative aspect-[3/2] w-full overflow-hidden rounded-xl border border-border bg-muted/40",
    className,
  );

  if (!nodes.length) {
    if (bare) return null;
    return (
      <div className={boxClass}>
        <div className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">{t("canvas.emptyCanvasThumb")}</div>
      </div>
    );
  }

  const layout = computeMinimapLayout(nodes, THUMB_W, THUMB_H);

  return (
    <div className={boxClass}>
      {nodes.map((node) => {
        const pos = layout.toMinimap(node.position.x, node.position.y);
        const color = nodeMinimapColor(node.type, "var(--muted-foreground)");
        const width = Math.max(node.width * layout.scale, 2);
        const height = Math.max(node.height * layout.scale, 2);
        return (
          <div
            key={node.id}
            className="absolute rounded-[1px]"
            style={{
              left: `${(pos.x / THUMB_W) * 100}%`,
              top: `${(pos.y / THUMB_H) * 100}%`,
              width: `${(width / THUMB_W) * 100}%`,
              height: `${(height / THUMB_H) * 100}%`,
              backgroundColor: color,
              opacity: 0.85,
            }}
          />
        );
      })}
    </div>
  );
}
