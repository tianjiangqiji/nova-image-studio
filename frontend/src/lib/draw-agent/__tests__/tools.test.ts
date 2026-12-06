import { describe, expect, it } from 'vitest';
import { getDrawToolDefs, getDrawToolNames, runDrawTool } from '../tools';
import { createPixelDocument } from '../pixel-canvas';
import type { DrawArtifact } from '../types';
import { DEFAULT_PIXEL_FPS } from '../types';

const CANVAS = { width: 64, height: 64 };
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect width="8" height="8" fill="#fff"/></svg>';

function svgArtifact(svg = ''): DrawArtifact {
  return {
    mode: 'svg',
    motion: 'static',
    canvas: CANVAS,
    svg,
    pixel: createPixelDocument(64, 64, DEFAULT_PIXEL_FPS),
    updatedAt: new Date().toISOString(),
  };
}

function pixelArtifact(): DrawArtifact {
  return { ...svgArtifact(), mode: 'pixel', motion: 'static' };
}

function parse(output: string): Record<string, unknown> {
  return JSON.parse(output) as Record<string, unknown>;
}

describe('工具清单', () => {
  it('两种模式给出对应的工具', () => {
    const svgTools = getDrawToolNames('svg');
    expect(svgTools).toContain('emit_svg');
    expect(svgTools).not.toContain('pixel_draw');
    const pixelTools = getDrawToolNames('pixel');
    expect(pixelTools).toContain('pixel_draw');
    expect(pixelTools).not.toContain('emit_svg');
  });

  it('定义里每个工具都有 parameters', () => {
    for (const mode of ['svg', 'pixel'] as const) {
      for (const def of getDrawToolDefs(mode)) {
        expect(def.name.length).toBeGreaterThan(0);
        expect(def.parameters.type).toBe('object');
      }
    }
  });
});

describe('emit_svg', () => {
  it('校验通过后写回画布', () => {
    const outcome = runDrawTool('emit_svg', JSON.stringify({ svg: GOOD, note: '方块' }), svgArtifact());
    expect(outcome.ok).toBe(true);
    expect(outcome.artifact?.svg).toBe(GOOD);
    expect(outcome.summary).toContain('emit_svg');
  });

  it('从围栏里兜底提取', () => {
    const outcome = runDrawTool('emit_svg', JSON.stringify({ svg: '```svg\n' + GOOD + '\n```' }), svgArtifact());
    expect(outcome.ok).toBe(true);
  });

  it('校验失败时不改画布并回传问题', () => {
    const bad = GOOD.replace('viewBox="0 0 64 64"', 'viewBox="0 0 10 10"');
    const outcome = runDrawTool('emit_svg', JSON.stringify({ svg: bad }), svgArtifact());
    expect(outcome.ok).toBe(false);
    expect(outcome.artifact).toBeUndefined();
    const payload = parse(outcome.output);
    expect(payload.ok).toBe(false);
    expect(Array.isArray(payload.issues)).toBe(true);
  });

  it('参数不是 JSON 时报错', () => {
    const outcome = runDrawTool('emit_svg', '{oops', svgArtifact());
    expect(outcome.ok).toBe(false);
    expect(outcome.output).toContain('JSON');
  });
});

describe('edit_svg', () => {
  it('替换成功后校验', () => {
    const outcome = runDrawTool(
      'edit_svg',
      JSON.stringify({ oldText: 'width="8"', newText: 'width="12"' }),
      svgArtifact(GOOD),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.artifact?.svg).toContain('width="12"');
  });

  it('空画布提示先 emit_svg', () => {
    const outcome = runDrawTool('edit_svg', JSON.stringify({ oldText: 'a', newText: 'b' }), svgArtifact());
    expect(outcome.ok).toBe(false);
    expect(outcome.output).toContain('emit_svg');
  });

  it('忽略的模式返回错误', () => {
    const outcome = runDrawTool('emit_svg', JSON.stringify({ svg: GOOD }), pixelArtifact());
    expect(outcome.ok).toBe(false);
    expect(outcome.output).toContain('像素模式');
  });
});

describe('像素工具', () => {
  it('pixel_draw 写回画布并报告改动', () => {
    const outcome = runDrawTool(
      'pixel_draw',
      JSON.stringify({ ops: [{ op: 'rect', x: 0, y: 0, w: 4, h: 4, color: '#ff004d' }] }),
      pixelArtifact(),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.artifact?.pixel.palette).toContain('#ff004d');
    expect(parse(outcome.output).changed).toBe(16);
  });

  it('空 ops 报错', () => {
    const outcome = runDrawTool('pixel_draw', JSON.stringify({ ops: [] }), pixelArtifact());
    expect(outcome.ok).toBe(false);
  });

  it('pixel_inspect 返回矩阵与帧列表', () => {
    const outcome = runDrawTool('pixel_inspect', '{}', pixelArtifact());
    expect(outcome.ok).toBe(true);
    const payload = parse(outcome.output);
    expect(payload.frames).toHaveLength(1);
    expect((payload.matrix as Record<string, unknown>).rows).toBeTruthy();
  });

  it('pixel_frame_op duplicate 后切换到动图', () => {
    const outcome = runDrawTool('pixel_frame_op', JSON.stringify({ action: 'duplicate' }), pixelArtifact());
    expect(outcome.ok).toBe(true);
    expect(outcome.artifact?.pixel.frames).toHaveLength(2);
    expect(outcome.artifact?.motion).toBe('animated');
  });

  it('pixel_read_region 返回 legend', () => {
    const outcome = runDrawTool(
      'pixel_read_region',
      JSON.stringify({ x: 0, y: 0, w: 4, h: 4 }),
      pixelArtifact(),
    );
    expect(outcome.ok).toBe(true);
    expect(parse(outcome.output).legend).toBeTruthy();
  });
});

describe('收尾工具', () => {
  it('finish 返回结束语', () => {
    const outcome = runDrawTool('finish', JSON.stringify({ message: '画好了' }), svgArtifact());
    expect(outcome.ok).toBe(true);
    expect(outcome.finish).toBe('画好了');
  });

  it('ask_user 透传问题', () => {
    const outcome = runDrawTool('ask_user', JSON.stringify({ question: '要什么风格？', options: ['扁平', '写实'] }), svgArtifact());
    expect(outcome.ask?.options).toEqual(['扁平', '写实']);
  });

  it('未知工具给出错误', () => {
    const outcome = runDrawTool('nope', '{}', svgArtifact());
    expect(outcome.ok).toBe(false);
  });
});
