// 绘图 Agent 的工具集：定义（给模型看）+ 执行（纯函数，便于测试）。
//
// 关键设计：执行器不碰 React 状态，只接收当前 artifact、返回变更后的 artifact，
// 因此每一类工具都能单测；agent 循环负责把结果写回 store。
// 校验失败不回滚成静默通过，而是把问题原文回给模型 —— 它必须自己改对。

import type { DrawArtifact, DrawMode } from './types';
import type { NovaAgentToolDef } from '@/lib/nova-agent-protocol';
import {
  countSvgFrames,
  extractSvg,
  patchSvgText,
  svgWithLineNumbers,
  validateSvg,
  type SvgIssue,
} from './svg-doc';
import {
  applyFrameOp,
  applyPixelOps,
  frameStats,
  overviewMatrix,
  readRegionMatrix,
  type PixelFrameOp,
  type PixelOp,
} from './pixel-canvas';

export type DrawToolName =
  | 'emit_svg'
  | 'edit_svg'
  | 'pixel_draw'
  | 'pixel_read_region'
  | 'pixel_inspect'
  | 'pixel_frame_op'
  | 'read_canvas'
  | 'finish'
  | 'ask_user';

export interface DrawToolOutcome {
  ok: boolean;
  /** 回传给模型的内容 */
  output: string;
  /** 面板上显示的一行摘要 */
  summary: string;
  /** 画布被改动时返回新 artifact */
  artifact?: DrawArtifact;
  /** 触发收尾 */
  finish?: string;
  /** 需要用户回答 */
  ask?: { question: string; options: string[] };
}

const SVG_TOOLS: DrawToolName[] = ['emit_svg', 'edit_svg', 'read_canvas', 'finish', 'ask_user'];
const PIXEL_TOOLS: DrawToolName[] = [
  'pixel_draw',
  'pixel_read_region',
  'pixel_inspect',
  'pixel_frame_op',
  'read_canvas',
  'finish',
  'ask_user',
];

export function getDrawToolNames(mode: DrawMode): DrawToolName[] {
  return mode === 'svg' ? SVG_TOOLS : PIXEL_TOOLS;
}

const SVG_HINT = '完整的 SVG 源码，从 <svg 开始到 </svg> 结束';

const PIXEL_OP_ENUM = [
  'clear',
  'pixel',
  'rect',
  'line',
  'ellipse',
  'polygon',
  'flood_fill',
  'erase_rect',
  'blit',
  'dither_rect',
  'outline',
  'replace_color',
  'mirror',
];

function pixelOpSchema(): Record<string, unknown> {
  return {
    type: 'array',
    description:
      '按顺序执行的操作列表。坐标单位是像素，原点左上角。例如 [{"op":"rect","x":0,"y":40,"w":64,"h":24,"color":"#ab5236"},{"op":"blit","x":8,"y":16,"legend":{"K":"#000000"},"rows":["..KK.."]}]',
    items: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: PIXEL_OP_ENUM, description: '操作类型' },
        x: { type: 'number' },
        y: { type: 'number' },
        w: { type: 'number' },
        h: { type: 'number' },
        x0: { type: 'number' },
        y0: { type: 'number' },
        x1: { type: 'number' },
        y1: { type: 'number' },
        cx: { type: 'number' },
        cy: { type: 'number' },
        rx: { type: 'number' },
        ry: { type: 'number' },
        color: { type: 'string', description: '#rrggbb；不在调色板里会自动加入' },
        colorB: { type: 'string', description: 'dither 的第二个颜色，省略表示透明' },
        fill: { type: 'boolean', description: 'rect/ellipse/polygon 是否填充，默认 true' },
        thickness: { type: 'number', description: '线宽，默认 1' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: '[[x,y],…]' },
        legend: { type: 'object', description: 'blit 的字符到颜色映射，如 {"K":"#000000"}' },
        rows: { type: 'array', items: { type: 'string' }, description: 'blit 的字符行，"." 表示透明；行首 "rle:" 支持 3.2K1. 压缩' },
        pattern: { type: 'string', enum: ['checker', 'bayer2', 'bayer4', 'hgrad', 'vgrad'] },
        ratio: { type: 'number', description: 'dither 中 color 的占比 0–1，默认 0.5' },
        tolerance: { type: 'number', description: 'flood_fill 的颜色容差，默认 0' },
        contiguous: { type: 'boolean', description: 'flood_fill 是否只填连通区域，默认 true' },
        connectivity: { type: 'number', enum: [4, 8], description: 'outline 的邻接方式，默认 4' },
        from: { type: 'string', description: 'replace_color 的源色' },
        to: { type: 'string', description: 'replace_color 的目标色' },
        axis: { type: 'string', enum: ['x', 'y'], description: 'mirror 的镜像轴' },
      },
      required: ['op'],
    },
  };
}

export function getDrawToolDefs(mode: DrawMode): NovaAgentToolDef[] {
  const common: NovaAgentToolDef[] = [
    {
      name: 'read_canvas',
      description:
        mode === 'svg'
          ? '读取当前 SVG 源码（带行号）。改图前必须先用它把要替换的片段原样读出来。'
          : '读取当前像素画布：整幅缩略矩阵 + 用色统计 + 帧列表。不确定现状时先看这里。',
      parameters: {
        type: 'object',
        properties: {
          offset: { type: 'number', description: 'SVG 源码起始行号，从 1 开始' },
          limit: { type: 'number', description: '最多返回多少行，默认 400' },
        },
      },
    },
    {
      name: 'finish',
      description: '画面完成时调用，结束本轮。message 用一句话说明最终结果。',
      parameters: {
        type: 'object',
        properties: { message: { type: 'string', description: '一句话交付说明' } },
        required: ['message'],
      },
    },
    {
      name: 'ask_user',
      description: '只有在需求确实含糊、且猜错代价很大时才问用户；能自己决定就别问。',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' }, description: '可选的候选项' },
        },
        required: ['question'],
      },
    },
  ];

  if (mode === 'svg') {
    return [
      {
        name: 'emit_svg',
        description: '交付一幅完整的 SVG：整幅替换画布内容。会做结构与画布尺寸校验，未通过会把问题返回给你重画。',
        parameters: {
          type: 'object',
          properties: {
            svg: { type: 'string', description: SVG_HINT },
            note: { type: 'string', description: '一句话说明这次画了什么' },
          },
          required: ['svg'],
        },
      },
      {
        name: 'edit_svg',
        description:
          '局部修改当前 SVG：把 oldText 原样替换为 newText。oldText 必须在源码里唯一出现，否则会报错——先 read_canvas 复制准确片段。',
        parameters: {
          type: 'object',
          properties: {
            oldText: { type: 'string', description: '要被替换的原文（含缩进，必须唯一）' },
            newText: { type: 'string', description: '替换后的内容' },
            note: { type: 'string' },
          },
          required: ['oldText', 'newText'],
        },
      },
      ...common,
    ];
  }

  return [
    {
      name: 'pixel_draw',
      description: '在当前帧上批量执行像素操作。一次尽量多给几个 op，从背景到前景依次画。',
      parameters: {
        type: 'object',
        properties: {
          ops: pixelOpSchema(),
          frameId: { type: 'string', description: '目标帧 id，省略表示当前帧' },
        },
        required: ['ops'],
      },
    },
    {
      name: 'pixel_read_region',
      description: '读回一块区域的像素矩阵（单边 ≤48）。矩阵字符对应的颜色见返回的 legend，"." 是透明。',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          frameId: { type: 'string' },
        },
        required: ['x', 'y', 'w', 'h'],
      },
    },
    {
      name: 'pixel_inspect',
      description: '整幅缩略矩阵 + 用色统计 + 全部帧列表。用来确认构图与检查帧间差异。',
      parameters: {
        type: 'object',
        properties: { frameId: { type: 'string' } },
      },
    },
    {
      name: 'pixel_frame_op',
      description: '帧操作：create 新建空帧 / duplicate 复制当前帧 / delete 删除 / set 改名改帧率 / reorder 调整顺序。做动画时先 duplicate 再改。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'duplicate', 'delete', 'set', 'reorder'] },
          frameId: { type: 'string' },
          sourceFrameId: { type: 'string' },
          name: { type: 'string' },
          fps: { type: 'number', description: '1–30' },
          index: { type: 'number', description: 'reorder 的目标帧号，从 1 开始' },
          active: { type: 'boolean', description: '是否切换为当前帧，默认 true' },
        },
        required: ['action'],
      },
    },
    ...common,
  ];
}

function okOutput(payload: Record<string, unknown>): string {
  return JSON.stringify(payload);
}

function failOutput(message: string, extra?: Record<string, unknown>): string {
  return JSON.stringify({ ok: false, error: message, ...extra });
}

function issueList(issues: SvgIssue[]): Array<{ level: string; message: string }> {
  return issues.map((issue) => ({ level: issue.level, message: issue.message }));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  return `${(bytes / 1024).toFixed(1)}KB`;
}

function touch(artifact: DrawArtifact, patch: Partial<DrawArtifact>): DrawArtifact {
  return { ...artifact, ...patch, updatedAt: new Date().toISOString() };
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readArgs(argsJson: string): { args: Record<string, unknown> } | { error: string } {
  if (!argsJson.trim()) return { args: {} };
  try {
    const parsed: unknown = JSON.parse(argsJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: '工具参数必须是 JSON 对象' };
    }
    return { args: parsed as Record<string, unknown> };
  } catch (error) {
    return { error: `工具参数不是合法 JSON：${error instanceof Error ? error.message : String(error)}` };
  }
}

function canvasLine(artifact: DrawArtifact): string {
  const { width, height } = artifact.mode === 'svg' ? artifact.canvas : artifact.pixel;
  return `${width}×${height}`;
}

export function runDrawTool(name: string, argsJson: string, artifact: DrawArtifact): DrawToolOutcome {
  const parsed = readArgs(argsJson);
  if ('error' in parsed) {
    return { ok: false, output: failOutput(parsed.error), summary: `${name} · 参数错误` };
  }
  const args = parsed.args;

  switch (name) {
    case 'emit_svg': {
      if (artifact.mode !== 'svg') {
        return { ok: false, output: failOutput('当前是像素模式，不能交付 SVG'), summary: 'emit_svg · 模式不符' };
      }
      const raw = asString(args.svg) ?? '';
      const svg = raw.trim().startsWith('<svg') ? raw.trim() : extractSvg(raw);
      if (!svg) {
        return { ok: false, output: failOutput('没有从参数里解析出 <svg>…</svg>'), summary: 'emit_svg · 缺少 SVG' };
      }
      const report = validateSvg(svg, artifact.canvas);
      if (!report.ok) {
        const errors = report.issues.filter((issue) => issue.level === 'error');
        return {
          ok: false,
          output: failOutput(`校验未通过（${errors.length} 个错误），修正后重新 emit_svg`, {
            issues: issueList(report.issues),
          }),
          summary: `emit_svg · 校验失败 ${errors.length}`,
        };
      }
      const next = touch(artifact, { svg });
      const warnings = report.issues.filter((issue) => issue.level === 'warn');
      return {
        ok: true,
        output: okOutput({
          ok: true,
          bytes: report.bytes,
          elements: report.elements,
          frames: report.frames,
          warnings: issueList(warnings),
        }),
        summary: `emit_svg · ${formatBytes(report.bytes)} · ${report.elements} 元素`,
        artifact: next,
      };
    }

    case 'edit_svg': {
      if (artifact.mode !== 'svg') {
        return { ok: false, output: failOutput('当前是像素模式，没有 SVG 可改'), summary: 'edit_svg · 模式不符' };
      }
      if (!artifact.svg.trim()) {
        return { ok: false, output: failOutput('画布还是空的，先用 emit_svg 交付完整 SVG'), summary: 'edit_svg · 空画布' };
      }
      const oldText = asString(args.oldText) ?? '';
      const newText = asString(args.newText) ?? '';
      const patched = patchSvgText(artifact.svg, oldText, newText);
      if (!patched.ok) {
        return { ok: false, output: failOutput(patched.error ?? '替换失败'), summary: 'edit_svg · 未命中' };
      }
      const report = validateSvg(patched.svg, artifact.canvas);
      if (!report.ok) {
        const errors = report.issues.filter((issue) => issue.level === 'error');
        return {
          ok: false,
          output: failOutput('替换后的 SVG 校验未通过，画布保持不变', { issues: issueList(report.issues) }),
          summary: `edit_svg · 校验失败 ${errors.length}`,
        };
      }
      return {
        ok: true,
        output: okOutput({ ok: true, bytes: report.bytes, elements: report.elements }),
        summary: `edit_svg · 替换 ${oldText.length}→${newText.length} 字符`,
        artifact: touch(artifact, { svg: patched.svg }),
      };
    }

    case 'pixel_draw': {
      if (artifact.mode !== 'pixel') {
        return { ok: false, output: failOutput('当前是 SVG 模式，不能直接画像素'), summary: 'pixel_draw · 模式不符' };
      }
      const ops = Array.isArray(args.ops) ? (args.ops as PixelOp[]) : [];
      if (!ops.length) {
        return { ok: false, output: failOutput('ops 为空'), summary: 'pixel_draw · 空操作' };
      }
      const { doc, changed } = applyPixelOps(artifact.pixel, asString(args.frameId), ops);
      if (!changed) {
        return {
          ok: true,
          output: okOutput({ ok: true, changed: 0, note: '这些操作没有改变任何像素，检查坐标是否在画布内' }),
          summary: 'pixel_draw · 无变化',
        };
      }
      const frame = doc.frames.find((item) => item.id === doc.activeFrameId);
      return {
        ok: true,
        output: okOutput({
          ok: true,
          changed,
          canvas: `${doc.width}×${doc.height}`,
          frame: frame?.name,
          frames: doc.frames.length,
          palette: doc.palette.length,
        }),
        summary: `pixel_draw · ${ops.length} 个操作 · 改动 ${changed} px`,
        artifact: touch(artifact, { pixel: doc }),
      };
    }

    case 'pixel_read_region': {
      if (artifact.mode !== 'pixel') {
        return { ok: false, output: failOutput('当前是 SVG 模式'), summary: 'pixel_read_region · 模式不符' };
      }
      const x = asNumber(args.x) ?? 0;
      const y = asNumber(args.y) ?? 0;
      const w = Math.max(1, Math.round(asNumber(args.w) ?? artifact.pixel.width));
      const h = Math.max(1, Math.round(asNumber(args.h) ?? artifact.pixel.height));
      const matrix = readRegionMatrix(artifact.pixel, asString(args.frameId), { x, y, w, h });
      return {
        ok: true,
        output: JSON.stringify(matrix),
        summary: `pixel_read_region · ${matrix.w}×${matrix.h}`,
      };
    }

    case 'pixel_inspect': {
      if (artifact.mode !== 'pixel') {
        return { ok: false, output: failOutput('当前是 SVG 模式'), summary: 'pixel_inspect · 模式不符' };
      }
      const frameId = asString(args.frameId);
      const matrix = overviewMatrix(artifact.pixel, frameId, 32);
      const stats = frameStats(artifact.pixel, matrix.frameId);
      return {
        ok: true,
        output: JSON.stringify({
          canvas: `${artifact.pixel.width}×${artifact.pixel.height}`,
          fps: artifact.pixel.fps,
          frames: artifact.pixel.frames.map((frame) => ({ id: frame.id, name: frame.name })),
          frameId: matrix.frameId,
          stats,
          matrix,
        }),
        summary: `pixel_inspect · ${stats.filled} px · ${stats.colors.length} 色`,
      };
    }

    case 'pixel_frame_op': {
      if (artifact.mode !== 'pixel') {
        return { ok: false, output: failOutput('当前是 SVG 模式'), summary: 'pixel_frame_op · 模式不符' };
      }
      const action = asString(args.action);
      if (!action || !['create', 'duplicate', 'delete', 'set', 'reorder'].includes(action)) {
        return { ok: false, output: failOutput('action 必须是 create/duplicate/delete/set/reorder'), summary: 'pixel_frame_op · 未知动作' };
      }
      const op: PixelFrameOp = {
        action: action as PixelFrameOp['action'],
        frameId: asString(args.frameId),
        name: asString(args.name),
        fps: asNumber(args.fps),
        active: typeof args.active === 'boolean' ? args.active : undefined,
        index: asNumber(args.index) ?? 1,
        sourceFrameId: asString(args.sourceFrameId),
      } as PixelFrameOp;
      const result = applyFrameOp(artifact.pixel, op);
      if (!result.changed) {
        return { ok: false, output: failOutput(result.message), summary: `pixel_frame_op · ${result.message}` };
      }
      const next = touch(artifact, {
        pixel: result.doc,
        motion: result.doc.frames.length > 1 ? 'animated' : artifact.motion,
      });
      return {
        ok: true,
        output: okOutput({
          ok: true,
          message: result.message,
          frames: result.doc.frames.map((frame) => ({ id: frame.id, name: frame.name })),
          activeFrameId: result.doc.activeFrameId,
          fps: result.doc.fps,
        }),
        summary: `pixel_frame_op · ${result.message}`,
        artifact: next,
      };
    }

    case 'read_canvas': {
      if (artifact.mode === 'svg') {
        if (!artifact.svg.trim()) {
          return {
            ok: true,
            output: okOutput({ canvas: canvasLine(artifact), svg: '', note: '画布为空，先用 emit_svg 交付' }),
            summary: 'read_canvas · 空画布',
          };
        }
        const offset = Math.max(1, Math.round(asNumber(args.offset) ?? 1));
        const limit = Math.min(400, Math.max(1, Math.round(asNumber(args.limit) ?? 400)));
        const numbered = svgWithLineNumbers(artifact.svg, offset, limit);
        return {
          ok: true,
          output: JSON.stringify({
            canvas: canvasLine(artifact),
            total: numbered.total,
            end: numbered.end,
            truncated: numbered.truncated,
            source: numbered.text,
          }),
          summary: `read_canvas · 第 ${offset}–${numbered.end} 行`,
        };
      }
      const matrix = overviewMatrix(artifact.pixel, undefined, 32);
      const stats = frameStats(artifact.pixel, matrix.frameId);
      return {
        ok: true,
        output: JSON.stringify({
          canvas: `${artifact.pixel.width}×${artifact.pixel.height}`,
          fps: artifact.pixel.fps,
          frames: artifact.pixel.frames.map((frame) => ({ id: frame.id, name: frame.name })),
          activeFrameId: matrix.frameId,
          stats,
          matrix,
        }),
        summary: `read_canvas · ${artifact.pixel.frames.length} 帧`,
      };
    }

    case 'finish': {
      const message = asString(args.message) ?? '完成';
      return { ok: true, output: okOutput({ ok: true }), summary: 'finish', finish: message };
    }

    case 'ask_user': {
      const question = asString(args.question) ?? '';
      if (!question.trim()) {
        return { ok: false, output: failOutput('question 不能为空'), summary: 'ask_user · 缺少问题' };
      }
      const options = Array.isArray(args.options)
        ? args.options.filter((item): item is string => typeof item === 'string').slice(0, 6)
        : [];
      return { ok: true, output: okOutput({ ok: true, ask: question }), summary: 'ask_user', ask: { question, options } };
    }

    default:
      return { ok: false, output: failOutput(`未知工具 ${name}`), summary: `${name} · 未知工具` };
  }
}

/** 供 UI 直接调用的画布检查（无模型参与）。 */
export function inspectArtifact(artifact: DrawArtifact): {
  ok: boolean;
  lines: string[];
} {
  if (artifact.mode === 'svg') {
    const report = validateSvg(artifact.svg, artifact.canvas);
    return {
      ok: report.ok,
      lines: [
        `画布 ${artifact.canvas.width}×${artifact.canvas.height}`,
        `${formatBytes(report.bytes)} · ${report.elements} 元素 · ${countSvgFrames(artifact.svg)} 标注帧`,
        ...report.issues.map((issue) => `${issue.level === 'error' ? '错误' : '提示'}：${issue.message}`),
      ],
    };
  }
  const stats = frameStats(artifact.pixel);
  return {
    ok: true,
    lines: [
      `画布 ${artifact.pixel.width}×${artifact.pixel.height}`,
      `${artifact.pixel.frames.length} 帧 · ${artifact.pixel.fps}fps · ${stats.filled} px 已画`,
    ],
  };
}
