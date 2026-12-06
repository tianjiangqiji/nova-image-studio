import { describe, expect, it } from 'vitest';
import {
  applyFrameOp,
  applyPixelOps,
  decodeRuns,
  deserializePixelDocument,
  encodeRuns,
  expandBlitRow,
  extractCompletePixelOps,
  frameStats,
  normalizeHexColor,
  overviewMatrix,
  readRegionMatrix,
  renderFrameRgba,
  serializePixelDocument,
  createPixelDocument,
} from '../pixel-canvas';

describe('normalizeHexColor', () => {
  it('补齐三位简写并统一小写', () => {
    expect(normalizeHexColor('#ABC')).toBe('#aabbcc');
    expect(normalizeHexColor('ff004d')).toBe('#ff004d');
    expect(normalizeHexColor('red')).toBeNull();
    expect(normalizeHexColor('')).toBeNull();
  });
});

describe('像素绘制', () => {
  it('rect 填充并统计改动', () => {
    const doc = createPixelDocument(16, 16);
    const { doc: next, changed } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 2, y: 2, w: 4, h: 4, color: '#ff004d' },
    ]);
    expect(changed).toBe(16);
    expect(frameStats(next).filled).toBe(16);
    expect(frameStats(next).colors[0]).toEqual({ color: '#ff004d', count: 16 });
  });

  it('越界坐标被裁剪且不报错', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: next } = applyPixelOps(doc, undefined, [
      { op: 'pixel', x: -5, y: 100, color: '#000000' },
      { op: 'line', x0: -4, y0: 0, x1: 20, y1: 7, color: '#000000' },
    ]);
    expect(frameStats(next).filled).toBe(8);
  });

  it('flood_fill 只填连通区域', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: withWall } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 0, y: 0, w: 8, h: 8, color: '#000000' },
      { op: 'rect', x: 3, y: 0, w: 2, h: 8, color: '#ffffff' },
    ]);
    const { doc: filled } = applyPixelOps(withWall, undefined, [
      { op: 'flood_fill', x: 0, y: 0, color: '#ff004d' },
    ]);
    const matrix = readRegionMatrix(filled, undefined, { x: 0, y: 0, w: 8, h: 1 });
    const row = matrix.rows[0];
    expect(row).toHaveLength(8);
    const fillChar = row[0];
    expect(row.slice(0, 3)).toBe(fillChar.repeat(3));
    expect(row.slice(5)).toBe(row[5].repeat(3));
    expect(row[5]).not.toBe(fillChar);
    expect(row[3]).not.toBe(fillChar);
  });

  it('blit 支持 legend 与 rle', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: next, changed } = applyPixelOps(doc, undefined, [
      { op: 'blit', x: 0, y: 0, legend: { K: '#000000', R: '#ff004d' }, rows: ['rle:2.1K1R', '..KR'] },
    ]);
    expect(changed).toBe(4);
    const matrix = readRegionMatrix(next, undefined, { x: 0, y: 0, w: 4, h: 2 });
    const charFor = (color: string) => Object.entries(matrix.legend).find(([, value]) => value === color)?.[0] ?? '?';
    const black = charFor('#000000');
    const red = charFor('#ff004d');
    expect(black).not.toBe('?');
    expect(red).not.toBe('?');
    expect(matrix.rows[0]).toBe('..' + black + red);
    expect(matrix.rows[1]).toBe('..' + black + red);
  });

  it('expandBlitRow 展开 rle', () => {
    expect(expandBlitRow('rle:3.2K1.')).toEqual(['.', '.', '.', 'K', 'K', '.']);
    expect(expandBlitRow('K.R')).toEqual(['K', '.', 'R']);
  });

  it('outline 在外部描一圈', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: body } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 3, y: 3, w: 2, h: 2, color: '#ff004d' },
    ]);
    const { doc: outlined, changed } = applyPixelOps(body, undefined, [{ op: 'outline', color: '#000000' }]);
    expect(changed).toBe(8);
    expect(frameStats(outlined).filled).toBe(12);
    const { doc: thick } = applyPixelOps(body, undefined, [{ op: 'outline', color: '#000000', connectivity: 8 }]);
    expect(frameStats(thick).filled).toBe(16);
  });

  it('replace_color 与 mirror', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: block } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 0, y: 0, w: 2, h: 8, color: '#ff004d' },
    ]);
    const { doc: mirrored } = applyPixelOps(block, undefined, [{ op: 'mirror', axis: 'x' }]);
    expect(frameStats(mirrored).filled).toBe(32);
    const { doc: recolored } = applyPixelOps(mirrored, undefined, [
      { op: 'replace_color', from: '#ff004d', to: '#29adff' },
    ]);
    expect(frameStats(recolored).colors[0].color).toBe('#29adff');
  });

  it('renderFrameRgba 输出不透明像素', () => {
    const doc = createPixelDocument(2, 1);
    const { doc: next } = applyPixelOps(doc, undefined, [{ op: 'pixel', x: 0, y: 0, color: '#ff0000' }]);
    const rgba = renderFrameRgba(next);
    expect(Array.from(rgba.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(rgba[7]).toBe(0);
  });
});

describe('读取矩阵', () => {
  it('legend 把字符映射回颜色', () => {
    const doc = createPixelDocument(16, 16);
    const { doc: next } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 0, y: 0, w: 2, h: 2, color: '#00e436' },
    ]);
    const matrix = readRegionMatrix(next, undefined, { x: 0, y: 0, w: 4, h: 4 });
    expect(matrix.legend['.']).toBe('transparent');
    expect(Object.values(matrix.legend)).toContain('#00e436');
    expect(matrix.rows[0].slice(0, 2)).not.toBe('..');
  });

  it('超界区域被裁剪', () => {
    const doc = createPixelDocument(8, 8);
    const matrix = readRegionMatrix(doc, undefined, { x: 6, y: 6, w: 48, h: 48 });
    expect(matrix.w).toBe(2);
    expect(matrix.h).toBe(2);
  });

  it('整幅矩阵按步长降采样', () => {
    const doc = createPixelDocument(64, 64);
    const matrix = overviewMatrix(doc, undefined, 32);
    expect(matrix.rows.length).toBe(32);
    expect(matrix.rows[0].length).toBe(32);
    expect(matrix.note).toContain('2×2');
  });
});

describe('帧操作', () => {
  it('create / duplicate / delete / reorder', () => {
    const doc = createPixelDocument(8, 8);
    const created = applyFrameOp(doc, { action: 'create', name: '帧 2' });
    expect(created.doc.frames).toHaveLength(2);
    expect(created.doc.activeFrameId).toBe(created.doc.frames[1].id);

    const duplicated = applyFrameOp(created.doc, { action: 'duplicate', sourceFrameId: created.doc.frames[0].id });
    expect(duplicated.doc.frames).toHaveLength(3);
    expect(duplicated.doc.frames[1].name).toContain('副本');

    const reordered = applyFrameOp(duplicated.doc, { action: 'reorder', frameId: duplicated.doc.frames[2].id, index: 1 });
    expect(reordered.doc.frames[0].id).toBe(duplicated.doc.frames[2].id);

    const deleted = applyFrameOp(reordered.doc, { action: 'delete', frameId: reordered.doc.frames[0].id });
    expect(deleted.doc.frames).toHaveLength(2);
  });

  it('拒绝删掉最后一帧', () => {
    const doc = createPixelDocument(8, 8);
    const result = applyFrameOp(doc, { action: 'delete', frameId: doc.frames[0].id });
    expect(result.changed).toBe(false);
    expect(result.doc.frames).toHaveLength(1);
  });

  it('set 修改 fps 并夹在合法区间', () => {
    const doc = createPixelDocument(8, 8);
    const result = applyFrameOp(doc, { action: 'set', fps: 99, name: '待机' });
    expect(result.doc.fps).toBe(30);
    expect(result.doc.frames[0].name).toBe('待机');
  });
});

describe('序列化', () => {
  it('runs 编解码可逆', () => {
    const doc = createPixelDocument(8, 8);
    const { doc: drawn } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 0, y: 0, w: 4, h: 4, color: '#ff004d' },
    ]);
    const runs = encodeRuns(drawn.frames[0].pixels);
    expect(decodeRuns(runs, 64)).toEqual(drawn.frames[0].pixels);
  });

  it('整份文档往返一致', () => {
    const doc = createPixelDocument(16, 16);
    const { doc: drawn } = applyPixelOps(doc, undefined, [
      { op: 'rect', x: 2, y: 2, w: 4, h: 4, color: '#29adff' },
    ]);
    const restored = deserializePixelDocument(JSON.parse(JSON.stringify(serializePixelDocument(drawn))));
    expect(restored.width).toBe(16);
    expect(restored.palette).toEqual(drawn.palette);
    expect(Array.from(restored.frames[0].pixels)).toEqual(Array.from(drawn.frames[0].pixels));
  });
});
describe('extractCompletePixelOps', () => {
  it('只取已经闭合的 op，遇到半截对象就停住', () => {
    const partial = '{"ops":[{"op":"clear","color":"#000000"},{"op":"pixel","x":1,"y":2,"color":"#ff004d"},{"op":"rect","x":0';
    const ops = extractCompletePixelOps(partial);
    expect(ops).toHaveLength(2);
    expect(ops[1]).toMatchObject({ op: 'pixel', x: 1, y: 2, color: '#ff004d' });
  });

  it('字符串里的括号不会打乱层级', () => {
    const json = '{"ops":[{"op":"pixel","x":0,"y":0,"color":"#fff","note":"a}b{c"}]}';
    expect(extractCompletePixelOps(json)).toHaveLength(1);
  });
});
