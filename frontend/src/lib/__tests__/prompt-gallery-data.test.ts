import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  PROMPT_DATA_SOURCES,
  PROMPT_SOURCE_CREDITS,
  fetchAllPromptSources,
  inferCategory,
} from '@/lib/prompt-gallery-data';

describe('prompt-gallery-data (open source direct links)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses updated categories, deduplicated credits, and direct upstream links without proxy', () => {
    expect(DEFAULT_CATEGORIES).toEqual(['全部', '电商', '角色', '海报', '角色卡', '古装', '穿搭', '发型', '姿势', '其他']);
    expect(PROMPT_SOURCE_CREDITS.map(item => item.sourceUrl)).toEqual(
      Array.from(new Set(PROMPT_SOURCE_CREDITS.map(item => item.sourceUrl)))
    );
    for (const source of PROMPT_DATA_SOURCES) {
      expect(source.url).not.toContain('proxy.ccode.vip');
      expect(source.baseUrl || '').not.toContain('proxy.ccode.vip');
      expect(source.url.startsWith('https://raw.githubusercontent.com/')).toBe(true);
    }
  });

  it('classifies categories accurately and avoids false ancient-costume matches on retro styles', () => {
    expect(inferCategory('韩系街拍风女装', '整体复古风格氛围，适合穿搭展示', ['穿搭'])).toBe('穿搭');
    expect(inferCategory('商品电商主图', '白底棚拍产品展示', ['电商'])).toBe('电商');
    expect(inferCategory('短发空气刘海发型', '日系造型', ['发型'])).toBe('发型');
    expect(inferCategory('新中式家居写真', '米色背景与温柔光线', ['女装'])).toBe('古装');
    expect(inferCategory('原创三视图角色卡', '纯白底正侧背', [])).toBe('角色卡');
    expect(inferCategory('电影宣传海报', '赛博城市夜景', [])).toBe('海报');
    expect(inferCategory('站姿人体参考', '全身素体白模', [])).toBe('姿势');
    expect(inferCategory('赛博人物立绘', '未来都市', [])).toBe('角色');
    expect(inferCategory('极简抽象几何', '蓝色渐变背景', [])).toBe('其他');
  });

  it('filters NSFW records and preserves original image urls', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/data/prompts.zh.json')) {
        return Response.json({
          prompts: [
            {
              id: 'nv-1',
              title: '复古咖啡馆穿搭大片',
              prompt: '现代复古风格女装穿搭展示',
              tags: ['女装', '穿搭'],
              media: [{ type: 'image', url: 'https://cdn.nano-banana-2-ai.com/a.png', thumbnail: 'https://cdn.nano-banana-2-ai.com/a-thumb.png' }],
            },
            {
              id: 'nv-2',
              title: '敏感词过滤测试',
              prompt: '展现青春性感魅力',
              tags: ['女装'],
              media: [{ type: 'image', url: 'https://cdn.nano-banana-2-ai.com/c.png' }],
            },
          ],
        });
      }
      if (url.endsWith('/data/costume-zh.json')) {
        return Response.json([
          { id: 'co1', 分类: '春季穿搭', 服装名称: '春季风衣', 关键词: 'spring coat', 缩略图: 't1.webp', 原图: 'o1.webp' },
          { id: 'co1b', 分类: '冬季穿搭', 服装名称: '象牙白丝绒大衣', 关键词: 'ivory velvet coat', 缩略图: 't1b.webp', 原图: 'o1b.webp' },
          { id: 'co2', 分类: '内衣・睡衣', 服装名称: '不应出现', 关键词: 'lingerie', 缩略图: 't2.webp', 原图: 'o2.webp' },
        ]);
      }
      if (url.endsWith('/data/pose-zh.json')) {
        return Response.json([
          { id: 'p1', 体系: '全身单人・标准系', 分类: '坐姿', 姿势名称: '后仰坐', 角度: '正面', 缩略图: 'thumbs/p1.jpg', 原图: 'img/p1.png' },
          { id: 'p2', 体系: '双人缠绵', 分类: '贴身', 姿势名称: '不应出现2', 角度: '正面', 缩略图: 'thumbs/p2.jpg', 原图: 'img/p2.png' },
          { id: 'p3', 体系: '上半身单人', 分类: '性感・大胆系', 姿势名称: '不应出现4', 角度: '正面', 缩略图: 'thumbs/p3.jpg', 原图: 'img/p3.png' },
        ]);
      }
      if (url.endsWith('/data/costume-anime-zh.json')) {
        return Response.json([
          { id: 'a1', 分类: '制服与校园风', 服装名称: '藏青水手服', 关键词: 'serafuku', 敏感: false, 缩略图: 'https://charadb-2fi.pages.dev/thumb/O001.webp', 原图: 'https://charadb-2fi.pages.dev/img/O001.jpg' },
          { id: 'a2', 分类: '泳装', 服装名称: '不应出现3', 关键词: 'bikini', 敏感: true, 缩略图: 'https://charadb-2fi.pages.dev/thumb/O201.webp', 原图: 'https://charadb-2fi.pages.dev/img/O201.jpg' },
        ]);
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { prompts, categories } = await fetchAllPromptSources();
    expect(categories).toEqual(DEFAULT_CATEGORIES);
    for (const blocked of ['不应出现', '不应出现2', '不应出现3', '不应出现4（正面）', '敏感词过滤测试']) {
      expect(prompts.map(p => p.title)).not.toContain(blocked);
    }

    const byTitle = new Map(prompts.map(p => [p.title, p]));
    expect(byTitle.get('春季风衣')?.category).toBe('穿搭');
    expect(byTitle.get('象牙白丝绒大衣')?.category).toBe('穿搭');
    expect(byTitle.get('后仰坐（正面）')?.category).toBe('姿势');
    expect(byTitle.get('藏青水手服')?.category).toBe('穿搭');
    expect(byTitle.get('复古咖啡馆穿搭大片')?.images[0]).toBe('https://cdn.nano-banana-2-ai.com/a.png');
    expect(byTitle.get('藏青水手服')?.images[0]).toBe('https://charadb-2fi.pages.dev/img/O001.jpg');
  });
});
