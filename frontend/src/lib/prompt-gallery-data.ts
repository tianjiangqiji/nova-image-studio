import type { PromptGalleryData, PromptGalleryItem, PromptGallerySection } from '@/lib/prompt-gallery-types';

export interface PromptDataSource {
  name: string;
  url: string;
  sourceUrl: string;
  type: string;
  baseUrl?: string;
  caseFiles?: string[];
  modelTag?: string;
}

export interface PromptSourceCredit {
  id: string;
  label: string;
  sourceUrl: string;
  note?: string;
}

export type PromptWithKey = PromptGalleryItem & { uniqueKey: string };

const AI_POSE_GALLERY_REPO = 'https://github.com/anhao/ai-pose-gallery-zh';
const AI_POSE_GALLERY_RAW_BASE = 'https://raw.githubusercontent.com/anhao/ai-pose-gallery-zh/main';
const NVZHUANG_REPO = 'https://github.com/gpt-img-2/ai-nvzhuang-prompt-cookbook';
const SHISEI_REPO = 'https://github.com/wquguru/shisei';
const CHARADB_REPO = 'https://github.com/taki-ttt/charadb';

// 严格对齐 ai-pose-gallery-zh 原项目的 SFW 过滤集合，并补充细分敏感分类与内置关键词兜底
const NSFW_POSE_SYSTEMS = new Set(['全身单人・性感系', '双人缠绵']);
const NSFW_POSE_CATEGORIES = new Set(['性感・大胆系', '挤胸・强调事业线系']);
const NSFW_COSTUME_CATEGORIES = new Set(['内衣・睡衣', '性感穿搭', '泳装・度假', '泳装', '居家与睡衣']);
const NSFW_CHARACTER_CATEGORIES = new Set(['纯欲辣妹', '泳装度假']);

// 内置敏感词兜底过滤（避免远端黑名单未同步或加载失败时漏出）
const NSFW_TEXT_RE =
  /性感|纯欲|诱惑|情趣|色诱|撩人|挑逗|擦边|大尺度|大胆系|事业线|挤胸|捧胸|托胸|乳沟|露沟|深v|低胸|走光|真空|巨乳|爆乳|丰乳|翘臀|比基尼|泳装|泳衣|死库水|丁字裤|内衣|内裤|胸罩|文胸|睡衣|睡裙|浴巾|湿身|黑丝袜|白丝袜|肉丝袜|丝袜|吊带袜|网袜|渔网袜|透视装|超短裙|热裤|兔女郎|缠绵|娇喘|艳照|色情|情色|淫秽|露点|裸体|裸露|工口|里番|r18|18\+|nsfw|sexy|seductive|sultry|lingerie|bikini|swimsuit|swimwear|nude|naked|nudity|topless|bottomless|erotic|hentai|ecchi|ahegao|bunny girl|underboob|sideboob|cleavage/i;

function isSensitivePromptText(text: string): boolean {
  return NSFW_TEXT_RE.test(text);
}

// 匹配古装/国风/历代服饰时，提前剔除“复古风/复古装”避免误命中现代复古穿搭
const ANCIENT_COSTUME_RE =
  /古装|古风|汉服|马面裙|旗袍|新中式|国风|国韵|唐装|宋制|明制|清代|魏晋|商代|曲裾|直裾|深衣|大袖衫|上衣下裳|仙侠|武侠|hanfu|qipao|cheongsam|traditional chinese|ancient chinese|shang-dynasty|han-dynasty|wei-jin|tang-dynasty|song-dynasty|ming-dynasty|qing-dynasty/i;

function isAncientCostumeText(text: string): boolean {
  const cleaned = text.replace(/复古[风装]/g, '');
  return ANCIENT_COSTUME_RE.test(cleaned);
}

// 开源版直接使用各仓库原始直连链接，不经过私有代理域名
export const PROMPT_DATA_SOURCES: PromptDataSource[] = [
  {
    name: 'nanobanana',
    url: 'https://raw.githubusercontent.com/unknowlei/nanobanana-website/refs/heads/main/public/data.json',
    sourceUrl: 'https://github.com/unknowlei/nanobanana-website',
    type: 'nanobanana',
  },
  {
    name: 'gpt-image-2-prompts',
    url: 'https://raw.githubusercontent.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/main/data/ingested_tweets.json',
    sourceUrl: 'https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts',
    baseUrl: 'https://raw.githubusercontent.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/main',
    type: 'gpt-image-2',
    caseFiles: ['README.md', 'cases/ad-creative.md', 'cases/character.md', 'cases/comparison.md', 'cases/ecommerce.md', 'cases/portrait.md', 'cases/poster.md', 'cases/ui.md'],
  },
  {
    name: 'awesome-gpt-image',
    url: 'https://raw.githubusercontent.com/ZeroLu/awesome-gpt-image/main/README.zh-CN.md',
    sourceUrl: 'https://github.com/ZeroLu/awesome-gpt-image',
    baseUrl: 'https://raw.githubusercontent.com/ZeroLu/awesome-gpt-image/main',
    type: 'markdown-awesome',
  },
  {
    name: 'awesome-gpt4o-image-prompts',
    url: 'https://raw.githubusercontent.com/ImgEdify/Awesome-GPT4o-Image-Prompts/main/README.zh-CN.md',
    sourceUrl: 'https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts',
    baseUrl: 'https://raw.githubusercontent.com/ImgEdify/Awesome-GPT4o-Image-Prompts/main',
    type: 'markdown-gpt4o',
  },
  {
    name: 'youmind-gpt-image-2',
    url: 'https://raw.githubusercontent.com/YouMind-OpenLab/awesome-gpt-image-2/main/README_zh.md',
    sourceUrl: 'https://github.com/YouMind-OpenLab/awesome-gpt-image-2',
    baseUrl: 'https://raw.githubusercontent.com/YouMind-OpenLab/awesome-gpt-image-2/main',
    type: 'markdown-youmind',
    modelTag: 'gpt-image-2',
  },
  {
    name: 'youmind-nano-banana-pro',
    url: 'https://raw.githubusercontent.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts/main/README_zh.md',
    sourceUrl: 'https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts',
    baseUrl: 'https://raw.githubusercontent.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts/main',
    type: 'markdown-youmind',
    modelTag: 'nano-banana-pro',
  },
  {
    name: 'davidwu-gpt-image2-prompts',
    url: 'https://raw.githubusercontent.com/davidwuw0811-boop/awesome-gpt-image2-prompts/main/prompts.json',
    sourceUrl: 'https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts',
    baseUrl: 'https://raw.githubusercontent.com/davidwuw0811-boop/awesome-gpt-image2-prompts/main',
    type: 'davidwu-json',
  },
  {
    name: 'ai-nvzhuang-prompt-cookbook',
    url: 'https://raw.githubusercontent.com/gpt-img-2/ai-nvzhuang-prompt-cookbook/main/data/prompts.zh.json',
    sourceUrl: NVZHUANG_REPO,
    type: 'nvzhuang-json',
  },
  {
    name: 'ai-pose-gallery-character',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/character-zh.json`,
    sourceUrl: AI_POSE_GALLERY_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-character',
  },
  {
    name: 'ai-pose-gallery-shisei',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/costume-shisei-zh.json`,
    sourceUrl: SHISEI_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-shisei',
  },
  {
    name: 'ai-pose-gallery-portrait',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/portrait-zh.json`,
    sourceUrl: AI_POSE_GALLERY_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-portrait',
  },
  {
    name: 'ai-pose-gallery-costume',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/costume-zh.json`,
    sourceUrl: AI_POSE_GALLERY_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-costume',
  },
  {
    name: 'ai-pose-gallery-pose',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/pose-zh.json`,
    sourceUrl: AI_POSE_GALLERY_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-pose',
  },
  {
    name: 'ai-pose-gallery-charadb',
    url: `${AI_POSE_GALLERY_RAW_BASE}/data/costume-anime-zh.json`,
    sourceUrl: CHARADB_REPO,
    baseUrl: AI_POSE_GALLERY_RAW_BASE,
    type: 'pose-gallery-charadb',
  },
];

/** 从 GitHub 来源链接推导展示名（owner/repo），用于来源列表展示 */
export function getPromptSourceLabel(sourceUrl: string): string {
  return sourceUrl.replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
}

/** 去重后的软件内来源声明列表（含第三方上游署名与许可信息） */
export const PROMPT_SOURCE_CREDITS: PromptSourceCredit[] = [
  { id: 'nanobanana', label: getPromptSourceLabel('https://github.com/unknowlei/nanobanana-website'), sourceUrl: 'https://github.com/unknowlei/nanobanana-website' },
  { id: 'gpt-image-2-prompts', label: getPromptSourceLabel('https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts'), sourceUrl: 'https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts' },
  { id: 'awesome-gpt-image', label: getPromptSourceLabel('https://github.com/ZeroLu/awesome-gpt-image'), sourceUrl: 'https://github.com/ZeroLu/awesome-gpt-image' },
  { id: 'awesome-gpt4o-image-prompts', label: getPromptSourceLabel('https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts'), sourceUrl: 'https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts' },
  { id: 'youmind-gpt-image-2', label: getPromptSourceLabel('https://github.com/YouMind-OpenLab/awesome-gpt-image-2'), sourceUrl: 'https://github.com/YouMind-OpenLab/awesome-gpt-image-2' },
  { id: 'youmind-nano-banana-pro', label: getPromptSourceLabel('https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts'), sourceUrl: 'https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts' },
  { id: 'davidwu-gpt-image2-prompts', label: getPromptSourceLabel('https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts'), sourceUrl: 'https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts' },
  { id: 'ai-nvzhuang-prompt-cookbook', label: getPromptSourceLabel(NVZHUANG_REPO), sourceUrl: NVZHUANG_REPO, note: 'AI 女装提示词库（含电商与新中式穿搭）' },
  { id: 'ai-pose-gallery-zh', label: getPromptSourceLabel(AI_POSE_GALLERY_REPO), sourceUrl: AI_POSE_GALLERY_REPO, note: '原创角色卡及中文整理；姿势/写实服装/人像原图版权归 ギア (@giaaibusi)' },
  { id: 'shisei', label: getPromptSourceLabel(SHISEI_REPO), sourceUrl: SHISEI_REPO, note: '中国历代服装参考（CC0-1.0）' },
  { id: 'charadb', label: getPromptSourceLabel(CHARADB_REPO), sourceUrl: CHARADB_REPO, note: '二次元服装参考 · たき AI (@taki_auto)' },
];

export const ALL_CATEGORY = '全部';
export const DEFAULT_CATEGORIES = ['全部', '电商', '角色', '海报', '角色卡', '古装', '穿搭', '发型', '姿势', '其他'];

// --- Parsing utilities ---

export function inferCategory(title: string, content: string, tags: string[]): string {
  const metaText = `${title} ${tags.join(' ')}`;
  const fullText = `${metaText} ${content}`.toLowerCase();

  if (isAncientCostumeText(metaText) || isAncientCostumeText(content)) return '古装';
  if (
    fullText.includes('角色卡') ||
    fullText.includes('三视图') ||
    fullText.includes('设定卡') ||
    fullText.includes('设定集') ||
    fullText.includes('设定表') ||
    fullText.includes('character sheet') ||
    fullText.includes('character card') ||
    fullText.includes('turnaround') ||
    fullText.includes('model sheet')
  ) {
    return '角色卡';
  }
  if (
    fullText.includes('电商') ||
    fullText.includes('商品') ||
    fullText.includes('product') ||
    fullText.includes('ecommerce') ||
    fullText.includes('e-commerce') ||
    fullText.includes('主图') ||
    fullText.includes('带货')
  ) {
    return '电商';
  }
  if (fullText.includes('海报') || fullText.includes('poster') || fullText.includes('封面') || fullText.includes('宣传图') || fullText.includes('flyer')) {
    return '海报';
  }
  if (
    fullText.includes('发型') ||
    fullText.includes('短发') ||
    fullText.includes('中发') ||
    fullText.includes('中长发') ||
    fullText.includes('长发') ||
    fullText.includes('刘海') ||
    fullText.includes('卷发') ||
    fullText.includes('编发') ||
    fullText.includes('马尾') ||
    fullText.includes('发髻') ||
    fullText.includes('丸子头') ||
    fullText.includes('波波头') ||
    fullText.includes('hairstyle') ||
    fullText.includes('haircut')
  ) {
    return '发型';
  }
  if (
    fullText.includes('穿搭') ||
    fullText.includes('女装') ||
    fullText.includes('服装') ||
    fullText.includes('服饰') ||
    fullText.includes('搭配') ||
    fullText.includes('外套') ||
    fullText.includes('连衣裙') ||
    fullText.includes('半身裙') ||
    fullText.includes('针织衫') ||
    fullText.includes('卫衣') ||
    fullText.includes('西装') ||
    fullText.includes('大衣') ||
    fullText.includes('风衣') ||
    fullText.includes('礼服') ||
    fullText.includes('制服') ||
    fullText.includes('洛丽塔') ||
    fullText.includes('outfit') ||
    fullText.includes('costume') ||
    fullText.includes('wardrobe') ||
    fullText.includes('lookbook') ||
    fullText.includes('fashion')
  ) {
    return '穿搭';
  }
  if (
    fullText.includes('姿势') ||
    fullText.includes('动作参考') ||
    fullText.includes('站姿') ||
    fullText.includes('坐姿') ||
    fullText.includes('跪姿') ||
    fullText.includes('蹲姿') ||
    fullText.includes('卧姿') ||
    fullText.includes('pose') ||
    fullText.includes('posture')
  ) {
    return '姿势';
  }
  if (
    fullText.includes('角色') ||
    fullText.includes('人物') ||
    fullText.includes('人像') ||
    fullText.includes('肖像') ||
    fullText.includes('模特') ||
    fullText.includes('立绘') ||
    fullText.includes('character') ||
    fullText.includes('portrait') ||
    /\boc\b/.test(fullText)
  ) {
    return '角色';
  }
  return '其他';
}

function splitBeforeHeading(markdown: string, prefix: string): string[] {
  const blocks: string[] = [];
  const lines = markdown.split('\n');
  let current: string[] = [];
  for (const line of lines) {
    if (line.startsWith(prefix) && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }
  return blocks;
}

function firstMatch(value: string, pattern: RegExp): string {
  const match = value.match(pattern);
  return match && match[1] ? match[1] : '';
}

function absoluteImage(baseURL: string, image: string): string {
  if (!image) return '';
  if (image.startsWith('http://') || image.startsWith('https://')) return image;
  return `${baseURL}/${image.replace(/^\./, '').replace(/^\//, '')}`;
}

function extractMarkdownImages(baseURL: string, block: string): string[] {
  const seen = new Set<string>();
  const images: string[] = [];
  const patterns = [/<img[^>]+src="([^"]+)"/g, /!\[[^\]]*\]\(([^)]+)\)/g];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(block)) !== null) {
      const image = absoluteImage(baseURL, match[1]);
      if (image && !seen.has(image)) {
        seen.add(image);
        images.push(image);
      }
    }
  }
  return images;
}

function tagsFromHeading(heading: string): string[] {
  if (!heading) return [];
  return heading.replace(/[^\p{L}\p{N}/&、与 ]/gu, '').split(/\s*(\/|&|、|与)\s*/).map(t => t.trim().toLowerCase()).filter(Boolean);
}

function tagsFromCategory(category?: string): string[] {
  if (!category) return [];
  return category.replace(/\s+Cases$/i, '').split(/\s*(&|and)\s*/).map(t => t.trim()).filter(Boolean);
}

function youMindTags(title: string, modelTag: string): string[] {
  const tags = [modelTag];
  const parts = title.split(' - ', 2);
  if (parts.length > 1) {
    tags.push(...tagsFromHeading(parts[0]));
  }
  return tags;
}

function collectGptImage2Cases(cases: Record<string, string>, markdown: string) {
  const re = /### Case \d+: \[[^\]]+\]\(([^)]+)\).*?\*\*Prompt:\*\*\s*\r?\n\s*```[\w-]*\r?\n([\s\S]*?)\r?\n```/g;
  let match;
  while ((match = re.exec(markdown)) !== null) {
    cases[match[1]] = match[2].trim();
  }
}

// --- Source-specific parsers ---

function parseNanobanana(json: unknown, source: PromptDataSource): PromptWithKey[] {
  const results: PromptWithKey[] = [];
  const data = json as PromptGalleryData;
  data.sections.forEach((section: PromptGallerySection, sectionIdx: number) => {
    section.prompts.forEach((prompt: PromptGalleryItem, promptIdx: number) => {
      const category = inferCategory(prompt.title, prompt.content, prompt.tags);
      results.push({
        ...prompt,
        source: source.name,
        sourceUrl: source.sourceUrl,
        category,
        uniqueKey: `${source.name}-${section.id}-${prompt.id}-${sectionIdx}-${promptIdx}`,
      });
    });
  });
  return results;
}

async function parseGptImage2(source: PromptDataSource): Promise<PromptWithKey[]> {
  const cases: Record<string, string> = {};
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();

  if (source.caseFiles) {
    const markdownResults = await Promise.allSettled(
      source.caseFiles.map(file => fetch(`${source.baseUrl}/${file}`).then(r => r.ok ? r.text() : ''))
    );
    for (const result of markdownResults) {
      if (result.status === 'fulfilled' && result.value) {
        collectGptImage2Cases(cases, result.value);
      }
    }
  }

  const results: PromptWithKey[] = [];
  if (Array.isArray(json.records)) {
    json.records.forEach((record: { title?: string; tweet_url?: string; image_dir?: string; category?: string }, idx: number) => {
      if (!record.title) return;
      const promptText = cases[record.tweet_url || ''];
      if (!promptText) return;
      const imageUrl = `${source.baseUrl}/${record.image_dir}/output.jpg`;
      const tags = tagsFromCategory(record.category);
      const category = inferCategory(record.title, promptText, tags);
      results.push({
        id: `gpt-image-2-${idx}`,
        title: record.title,
        content: promptText,
        images: [imageUrl],
        tags,
        contributor: '',
        notes: '',
        source: source.name,
        sourceUrl: source.sourceUrl,
        category,
        uniqueKey: `${source.name}-${idx}`,
      });
    });
  }
  return results;
}

async function parseMarkdownAwesome(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const markdown = await res.text();
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  const sections = splitBeforeHeading(markdown, '## ');
  for (const section of sections) {
    const sectionTags = tagsFromHeading(firstMatch(section, /^##\s+(.+)$/m));
    const blocks = splitBeforeHeading(section, '### ');
    for (const block of blocks) {
      let title = firstMatch(block, /^###\s+(.+)$/m);
      title = title.replace(/\[([^\]]+)]\([^)]+\)/g, '$1').trim();
      const prompt = firstMatch(block, /\*\*提示词:\*\*\s*\r?\n\s*```[\w-]*\r?\n([\s\S]*?)\r?\n```/);
      if (!title || !prompt) continue;
      const category = inferCategory(title, prompt, sectionTags);
      const idx = prompts.length;
      prompts.push({
        id: `${source.name}-${idx}`,
        title,
        content: prompt.trim(),
        images: extractMarkdownImages(baseURL, block),
        tags: sectionTags,
        contributor: '',
        notes: '',
        source: source.name,
        sourceUrl: source.sourceUrl,
        category,
        uniqueKey: `${source.name}-${idx}`,
      });
    }
  }
  return prompts;
}

async function parseMarkdownGpt4o(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const markdown = await res.text();
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  const blocks = splitBeforeHeading(markdown, '### ');
  for (const block of blocks) {
    const title = firstMatch(block, /^###\s+(.+)$/m).trim();
    const prompt = firstMatch(block, /- \*\*提示词文本：\*\*\s*`([\s\S]*?)`/);
    if (!title || !prompt) continue;
    const tags = ['gpt4o'];
    const category = inferCategory(title, prompt, tags);
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${idx}`,
      title,
      content: prompt.trim(),
      images: extractMarkdownImages(baseURL, block),
      tags,
      contributor: '',
      notes: '',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

async function parseMarkdownYouMind(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const markdown = await res.text();
  const baseURL = source.baseUrl || '';
  const modelTag = source.modelTag || '';
  const prompts: PromptWithKey[] = [];
  const blocks = splitBeforeHeading(markdown, '### ');
  for (const block of blocks) {
    const title = firstMatch(block, /^###\s+No\.\s*\d+:\s*(.+)$/m).trim();
    const prompt = firstMatch(block, /#### .*?提示词\s*\r?\n\s*```[\w-]*\r?\n([\s\S]*?)\r?\n```/);
    if (!title || !prompt) continue;
    const tags = youMindTags(title, modelTag);
    const category = inferCategory(title, prompt, tags);
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${idx}`,
      title,
      content: prompt.trim(),
      images: extractMarkdownImages(baseURL, block),
      tags,
      contributor: '',
      notes: '',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface DavidWuItem {
  id?: string;
  title_cn?: string;
  title_en?: string;
  prompt?: string;
  image?: string;
  category_cn?: string;
  category?: string;
  author?: string;
  source?: string;
  needs_ref?: boolean;
  note?: string;
}

async function parseDavidWuJson(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as DavidWuItem[]) {
    const title = item.title_cn?.trim() || item.title_en?.trim();
    if (!title) continue;
    const prompt = item.prompt?.trim();
    if (!prompt) continue;
    const image = absoluteImage(baseURL, item.image || '');
    const tags: string[] = [];
    if (item.category_cn) tags.push(item.category_cn);
    if (item.category) tags.push(item.category);
    if (item.author) tags.push(item.author);
    if (item.source) tags.push(item.source);
    if (item.needs_ref) tags.push('需要参考图');
    const category = inferCategory(title, prompt, tags);
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content: prompt,
      images: image ? [image] : [],
      tags: tags.filter(Boolean),
      contributor: item.author || '',
      notes: item.note || '',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface NvzhuangItem {
  id?: string;
  title?: string;
  description?: string;
  prompt?: string;
  tags?: string[];
  media?: Array<{ type?: string; url?: string; thumbnail?: string }>;
}

async function parseNvzhuangJson(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json() as { prompts?: NvzhuangItem[] };
  if (!Array.isArray(json.prompts)) return [];
  const prompts: PromptWithKey[] = [];
  for (const item of json.prompts) {
    const title = item.title?.trim();
    const content = item.prompt?.trim();
    if (!title || !content) continue;
    const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean) : [];
    const mediaImages = (item.media || [])
      .filter(m => m.type === 'image' && m.url)
      .map(m => m.url!);
    const thumbnail = item.media?.[0]?.thumbnail || undefined;
    // 仅基于标题和标签识别古装，避免正文描写“复古风格”误判现代女装
    const category = isAncientCostumeText(`${title} ${tags.join(' ')}`) ? '古装' : '电商';
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: mediaImages,
      thumbnail,
      tags,
      contributor: '',
      notes: item.description?.trim() || '',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface PoseGalleryCharacterItem {
  id?: string;
  姓名?: string;
  性别?: string;
  年龄?: string;
  身高?: string;
  画风?: string;
  分类?: string;
  发型?: string;
  标题?: string;
  标签?: string[];
  穿搭摘要?: string;
  色卡?: string[];
  缩略图?: string;
  原图?: string;
}

async function parsePoseGalleryCharacter(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryCharacterItem[]) {
    if (item.分类 && NSFW_CHARACTER_CATEGORIES.has(item.分类)) continue;
    const title = item.标题?.trim();
    if (!title) continue;
    const tags = [item.分类, item.画风, ...(Array.isArray(item.标签) ? item.标签 : [])].filter(Boolean) as string[];
    const palette = Array.isArray(item.色卡) && item.色卡.length ? `配色：${item.色卡.join('、')}。` : '';
    const content = [
      `角色设定卡（3:2 横版，左侧正/侧/背全身三视图 + 右侧服装拆解与 5 色色卡）`,
      item.画风 ? `${item.画风}画风` : '',
      item.性别 ? `${item.性别}性` : '',
      item.年龄 ? `${item.年龄}岁` : '',
      item.身高 ? `身高${item.身高}` : '',
      item.发型 ? `发型：${item.发型}` : '',
    ].filter(Boolean).join('，')
      + `。造型主题：${title}。`
      + (item.穿搭摘要 ? `穿搭：${item.穿搭摘要}。` : '')
      + palette;
    const orig = absoluteImage(baseURL, item.原图 || item.缩略图 || '');
    const thumb = item.缩略图 ? absoluteImage(baseURL, item.缩略图) : undefined;
    const category = item.分类 === '国风雅韵' || isAncientCostumeText(`${title} ${tags.join(' ')}`) ? '古装' : '角色卡';
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: orig ? [orig] : [],
      thumbnail: thumb,
      tags,
      contributor: 'Anhao (@anhao_ai)',
      notes: item.姓名 ? `角色名：${item.姓名}` : '',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface PoseGalleryShiseiItem {
  id?: string;
  分类?: string;
  服装名称?: string;
  标签?: string[];
  关键词?: string;
  缩略图?: string;
  原图?: string;
  views?: Array<{ 缩略图?: string; 原图?: string }>;
}

async function parsePoseGalleryShisei(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryShiseiItem[]) {
    const title = item.服装名称?.trim();
    if (!title) continue;
    const tags = [item.分类, ...(Array.isArray(item.标签) ? item.标签 : [])].filter(Boolean) as string[];
    const content = item.关键词?.trim()
      ? `${title}（中国历代服装参考）。\n${item.关键词.trim()}`
      : `${title}（中国历代服装参考）。`;
    const images: string[] = [];
    const seen = new Set<string>();
    if (Array.isArray(item.views) && item.views.length > 0) {
      for (const view of item.views) {
        const url = absoluteImage(baseURL, view.原图 || view.缩略图 || '');
        if (url && !seen.has(url)) {
          seen.add(url);
          images.push(url);
        }
      }
    }
    if (!images.length) {
      const orig = absoluteImage(baseURL, item.原图 || item.缩略图 || '');
      if (orig) images.push(orig);
    }
    const thumb = item.缩略图 ? absoluteImage(baseURL, item.缩略图) : undefined;
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images,
      thumbnail: thumb,
      tags,
      contributor: 'Shisei · wquguru (CC0-1.0)',
      notes: '多视角中国历代服装参考',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category: '古装',
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface PoseGalleryPortraitItem {
  id?: string;
  分区?: string;
  发长?: string;
  发型名称?: string;
  标题?: string;
  缩略图?: string;
  原图?: string;
}

async function parsePoseGalleryPortrait(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryPortraitItem[]) {
    const title = item.标题?.trim();
    if (!title) continue;
    const tags = [item.分区, item.发长, item.发型名称].filter(Boolean) as string[];
    const content = [
      '人像参考',
      item.分区 || '',
      item.发长 || '',
      item.发型名称 ? `发型：${item.发型名称}` : '',
    ].filter(Boolean).join('，') + '。';
    const orig = absoluteImage(baseURL, item.原图 || item.缩略图 || '');
    const thumb = item.缩略图 ? absoluteImage(baseURL, item.缩略图) : undefined;
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: orig ? [orig] : [],
      thumbnail: thumb,
      tags,
      contributor: 'ギア (@giaaibusi)',
      notes: '经 ai-pose-gallery-zh 中文整理',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category: '发型',
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface PoseGalleryCostumeItem {
  id?: string;
  分类?: string;
  服装名称?: string;
  标签?: string[];
  关键词?: string;
  缩略图?: string;
  原图?: string;
  敏感?: boolean;
}

async function parsePoseGalleryCostume(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryCostumeItem[]) {
    if (item.敏感 || (item.分类 && NSFW_COSTUME_CATEGORIES.has(item.分类))) continue;
    const title = item.服装名称?.trim();
    if (!title) continue;
    const tags = [item.分类, ...(Array.isArray(item.标签) ? item.标签 : [])].filter(Boolean) as string[];
    const content = item.关键词?.trim()
      ? `${item.分类 || '服装'}穿搭参考：${title}。\n关键词：${item.关键词.trim()}`
      : `${item.分类 || '服装'}穿搭参考：${title}。`;
    const orig = absoluteImage(baseURL, item.原图 || item.缩略图 || '');
    const thumb = item.缩略图 ? absoluteImage(baseURL, item.缩略图) : undefined;
    const category = isAncientCostumeText(`${title} ${tags.join(' ')}`) ? '古装' : '穿搭';
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: orig ? [orig] : [],
      thumbnail: thumb,
      tags,
      contributor: 'ギア (@giaaibusi)',
      notes: '经 ai-pose-gallery-zh 中文整理',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

interface PoseGalleryPoseItem {
  id?: string;
  体系?: string;
  分类?: string;
  姿势名称?: string;
  角度?: string;
  缩略图?: string;
  原图?: string;
}

async function parsePoseGalleryPose(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const baseURL = source.baseUrl || '';
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryPoseItem[]) {
    if ((item.体系 && NSFW_POSE_SYSTEMS.has(item.体系)) || (item.分类 && NSFW_POSE_CATEGORIES.has(item.分类))) continue;
    const name = item.姿势名称?.trim();
    if (!name) continue;
    const title = item.角度 ? `${name}（${item.角度}）` : name;
    const tags = [item.体系, item.分类, item.角度].filter(Boolean) as string[];
    const content = [
      '人体姿势参考（素体白模）',
      item.体系 || '',
      item.分类 ? `分类：${item.分类}` : '',
      `动作：${name}`,
      item.角度 ? `视角：${item.角度}` : '',
    ].filter(Boolean).join('，') + '。';
    const orig = absoluteImage(baseURL, item.原图 || item.缩略图 || '');
    const thumb = item.缩略图 ? absoluteImage(baseURL, item.缩略图) : undefined;
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: orig ? [orig] : [],
      thumbnail: thumb,
      tags,
      contributor: 'ギア (@giaaibusi)',
      notes: '经 ai-pose-gallery-zh 中文整理',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category: '姿势',
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

async function parsePoseGalleryCharadb(source: PromptDataSource): Promise<PromptWithKey[]> {
  const res = await fetch(source.url);
  if (!res.ok) return [];
  const json = await res.json();
  if (!Array.isArray(json)) return [];
  const prompts: PromptWithKey[] = [];
  for (const item of json as PoseGalleryCostumeItem[]) {
    if (item.敏感 || (item.分类 && NSFW_COSTUME_CATEGORIES.has(item.分类))) continue;
    const title = item.服装名称?.trim();
    if (!title) continue;
    const tags = [item.分类, ...(Array.isArray(item.标签) ? item.标签 : [])].filter(Boolean) as string[];
    const content = item.关键词?.trim()
      ? `二次元服装参考（${item.分类 || '穿搭'}）：${title}。\n关键词：${item.关键词.trim()}`
      : `二次元服装参考（${item.分类 || '穿搭'}）：${title}。`;
    const orig = item.原图 || item.缩略图 || '';
    const thumb = item.缩略图 || undefined;
    const category = isAncientCostumeText(`${title} ${tags.join(' ')}`) ? '古装' : '穿搭';
    const idx = prompts.length;
    prompts.push({
      id: `${source.name}-${item.id || idx}`,
      title,
      content,
      images: orig ? [orig] : [],
      thumbnail: thumb,
      tags,
      contributor: 'たき AI (@taki_auto) · CharaDB',
      notes: '经 ai-pose-gallery-zh 中文整理',
      source: source.name,
      sourceUrl: source.sourceUrl,
      category,
      uniqueKey: `${source.name}-${idx}`,
    });
  }
  return prompts;
}

// --- Fetch all sources in parallel ---

function fetchSource(source: PromptDataSource): Promise<PromptWithKey[]> {
  switch (source.type) {
    case 'nanobanana':
      return fetch(source.url)
        .then(res => res.ok ? res.json() : Promise.reject())
        .then(json => parseNanobanana(json, source));
    case 'gpt-image-2':
      return parseGptImage2(source);
    case 'markdown-awesome':
      return parseMarkdownAwesome(source);
    case 'markdown-gpt4o':
      return parseMarkdownGpt4o(source);
    case 'markdown-youmind':
      return parseMarkdownYouMind(source);
    case 'davidwu-json':
      return parseDavidWuJson(source);
    case 'nvzhuang-json':
      return parseNvzhuangJson(source);
    case 'pose-gallery-character':
      return parsePoseGalleryCharacter(source);
    case 'pose-gallery-shisei':
      return parsePoseGalleryShisei(source);
    case 'pose-gallery-portrait':
      return parsePoseGalleryPortrait(source);
    case 'pose-gallery-costume':
      return parsePoseGalleryCostume(source);
    case 'pose-gallery-pose':
      return parsePoseGalleryPose(source);
    case 'pose-gallery-charadb':
      return parsePoseGalleryCharadb(source);
    default:
      return Promise.resolve([]);
  }
}

export interface FetchResult {
  prompts: PromptWithKey[];
  categories: string[];
}

export async function fetchAllPromptSources(): Promise<FetchResult> {
  const settled = await Promise.allSettled(
    PROMPT_DATA_SOURCES.map(source => fetchSource(source))
  );

  const categorySet = new Set<string>(DEFAULT_CATEGORIES.filter(c => c !== ALL_CATEGORY));
  const prompts: PromptWithKey[] = [];

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      for (const p of result.value) {
        if (isSensitivePromptText([p.title, p.content, p.notes || '', ...p.tags].join(' '))) continue;
        if (p.category) categorySet.add(p.category);
        prompts.push(p);
      }
    }
  }

  return {
    prompts,
    categories: [ALL_CATEGORY, ...Array.from(categorySet)],
  };
}
