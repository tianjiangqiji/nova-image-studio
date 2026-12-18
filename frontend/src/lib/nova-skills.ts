import type { Locale } from '@/lib/i18n';

export type NovaSkillMediaType = 'image' | 'video';

export interface NovaSkill {
  id: string;
  slug: string;
  category: string;
  mediaType: NovaSkillMediaType;
  title: string;
  description: string;
  promptTemplate: string;
  coverUrl: string;
  builtin?: boolean;
}

const CATEGORY_LABELS = {
  全部: 'All',
  电商: 'E-commerce',
  专业影视: 'Film',
  商业广告: 'Advertising',
  短剧漫剧: 'Drama & comics',
  动漫游戏: 'Animation & games',
  音乐MV: 'Music videos',
  自媒体创作: 'Social content',
  通用技能: 'General',
} as const;

type Category = keyof typeof CATEGORY_LABELS;
export const NOVA_SKILL_CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];

export function getSkillCategoryLabel(category: string, locale: Locale): string {
  return locale === 'en' ? CATEGORY_LABELS[category as Category] ?? category : category;
}

type SkillCopy = readonly [title: string, description: string, prompt: string];
type BuiltinSkill = readonly [slug: string, category: Category, media: NovaSkillMediaType, zh: SkillCopy, en: SkillCopy];

const BUILTIN_SKILLS: BuiltinSkill[] = [
  ['product-hero', '电商', 'image',
    ['产品主视觉', '高质感商品主图，适合详情页和广告素材。', '以{{product}}为主体，简洁无缝背景，柔和侧光突出材质与轮廓，真实商品比例，保留品牌标识，构图留出文案空间。'],
    ['Product hero', 'Polished product imagery for listings and campaigns.', 'Feature {{product}} on a seamless background. Use soft side lighting to highlight texture and silhouette, preserve proportions and branding, and leave room for copy.']],
  ['product-demo', '电商', 'video',
    ['商品使用演示', '用短视频展示产品的真实使用体验。', '围绕{{product}}设计三个镜头：外观特写、手部使用、效果展示。自然光，稳定运镜，动作连续，避免改变产品结构。'],
    ['Product demo', 'Demonstrate a product in a realistic short video.', 'Design three shots of {{product}}: a close-up, hands using it, and the result. Use natural light, steady camera movement, and continuous action. Preserve product structure.']],
  ['cinematic-still', '专业影视', 'image',
    ['电影概念剧照', '为前期美术和摄影提供电影感参考。', '场景{{scene}}，明确时代与天气，电影宽幅构图，主光与轮廓光分离，克制调色，真实布景与材质。'],
    ['Cinematic still', 'A cinematic reference for production design and lighting.', 'Depict {{scene}} with a clear era and weather, a widescreen composition, separate key and rim lighting, restrained grading, and realistic sets and materials.']],
  ['cinematic-shot', '专业影视', 'video',
    ['叙事电影镜头', '设计有情绪变化的单镜头。', '拍摄{{scene}}，交代角色位置与运动方向，缓慢推镜，焦点从环境过渡至人物，保持光线和空间连续。'],
    ['Cinematic shot', 'A single shot with an evolving emotional focus.', 'Film {{scene}}, establishing character positions and direction of motion. Slowly push in, shift focus from the environment to the character, and maintain light and spatial continuity.']],
  ['campaign-poster', '商业广告', 'image',
    ['品牌创意海报', '生成具有明确视觉焦点的品牌广告。', '围绕{{brand}}与{{concept}}构建视觉隐喻，统一品牌色，主体与背景对比鲜明，留出标题及行动文案区域。'],
    ['Campaign poster', 'Brand advertising with a clear visual focus.', 'Build a visual metaphor around {{brand}} and {{concept}}. Unify the brand palette, contrast the subject with the background, and reserve space for headline and call to action.']],
  ['commercial-spot', '商业广告', 'video',
    ['品牌广告短片', '制作具有开场吸引力的广告分镜。', '以{{product}}为核心，前三秒呈现核心卖点，随后展示使用场景与情绪价值，结尾定格产品，节奏利落。'],
    ['Commercial spot', 'An advertising sequence with a strong opening.', 'Center the video on {{product}}. Show its key benefit within three seconds, demonstrate use and emotional value, and finish on a product hero shot with a crisp pace.']],
  ['comic-board', '短剧漫剧', 'image',
    ['漫剧分镜', '建立角色统一的叙事画面。', '根据{{script}}绘制关键分镜，明确人物表情、视线、景别及空间关系，角色服装与配色保持统一。'],
    ['Comic storyboard', 'Narrative panels with consistent characters.', 'Create key storyboard panels from {{script}}. Define expressions, eyelines, shot sizes and spatial relationships while preserving costume and color continuity.']],
  ['drama-scene', '短剧漫剧', 'video',
    ['短剧情绪片段', '强调对白节奏和情绪转折。', '将{{script}}转化为连续场景，先建立环境，再通过近景表现人物反应，动作衔接自然，保持人物身份一致。'],
    ['Drama scene', 'A short scene focused on reactions and emotional turns.', 'Turn {{script}} into a continuous scene. Establish the setting, then use close shots for reactions and natural action continuity, preserving each character’s identity.']],
  ['character-sheet', '动漫游戏', 'image',
    ['角色设定图', '提供一致的角色造型与服装参考。', '设计{{character}}的正面、侧面与背面设定，统一身体比例、服饰细节、材质与色板，中性背景，清晰轮廓。'],
    ['Character sheet', 'Consistent character design and costume references.', 'Design front, side and back views of {{character}}. Maintain body proportions, garment details, materials and palette, with a neutral background and readable silhouettes.']],
  ['game-environment', '动漫游戏', 'image',
    ['游戏场景概念', '探索具有可读空间结构的世界观。', '设计{{world}}场景，体现前中后景层次、可通行路径和标志性建筑，统一材质语言与光照方向。'],
    ['Game environment', 'Worldbuilding with readable spatial structure.', 'Design {{world}} with distinct foreground, middle ground and background, traversable paths and memorable landmarks. Unify material language and lighting direction.']],
  ['album-art', '音乐MV', 'image',
    ['音乐封面', '将音乐情绪转化为封面视觉。', '根据{{music}}的风格与情绪设计方形封面，使用统一色调和象征性元素，主体清晰，预留艺名位置。'],
    ['Album artwork', 'Express musical mood through cover art.', 'Design a square cover based on the style and mood of {{music}}. Use a cohesive palette, evocative symbols and a clear subject, leaving room for the artist name.']],
  ['mv-sequence', '音乐MV', 'video',
    ['音乐视觉片段', '设计与音乐节奏匹配的动态画面。', '结合{{music}}节拍设计画面，主歌使用缓慢运动，副歌增加色彩和镜头变化，保留连贯视觉主题。'],
    ['Music video sequence', 'Motion imagery designed around a musical rhythm.', 'Design visuals to the rhythm of {{music}}. Use slower movement in verses, increase color and camera variation in choruses, and sustain a coherent visual theme.']],
  ['social-thumbnail', '自媒体创作', 'image',
    ['内容封面', '为社交媒体设计易识别的封面。', '主题{{topic}}，高辨识度主体，大面积简洁背景，明确阅读顺序，保留短标题安全区域，适配移动端。'],
    ['Social thumbnail', 'A readable cover for social media.', 'Compose {{topic}} for mobile viewing with a recognizable subject, clean background, clear visual hierarchy and a safe area for a short title.']],
  ['social-reel', '自媒体创作', 'video',
    ['竖屏内容短片', '制作适合移动端观看的短视频。', '围绕{{topic}}设计9:16画面，开头快速建立主题，主体始终处于安全区，使用自然转场和清晰动作。'],
    ['Vertical reel', 'A mobile-first short video.', 'Compose {{topic}} in 9:16. Establish the theme quickly, keep the subject in the safe area, and use clear actions and natural transitions.']],
  ['visual-restyle', '通用技能', 'image',
    ['视觉风格探索', '探索同一主体的不同艺术表达。', '保留{{subject}}的核心形状与构图，转换为{{style}}风格，统一光照、色彩和纹理，强调细节与整体一致性。'],
    ['Visual restyling', 'Explore a different artistic expression of a subject.', 'Preserve the core shape and composition of {{subject}} while translating it into {{style}}. Unify lighting, color and texture with coherent details.']],
  ['image-motion', '通用技能', 'video',
    ['静帧动态化', '将参考图转化为自然运动镜头。', '依据{{reference}}保持主体外观与构图，添加轻微环境运动和缓慢镜头移动，保持物体比例与时序一致。'],
    ['Image to motion', 'Turn a reference still into a natural moving shot.', 'Use {{reference}} to preserve subject appearance and composition. Add subtle environmental movement and slow camera motion while maintaining proportions and temporal consistency.']],
];

export function getBuiltinSkills(locale: Locale): NovaSkill[] {
  return BUILTIN_SKILLS.map(([slug, category, mediaType, zh, en]) => {
    const [title, description, promptTemplate] = locale === 'en' ? en : zh;
    return { id: `builtin-${slug}`, slug, category, mediaType, title, description, promptTemplate, coverUrl: `/skill-covers/${slug}.jpg`, builtin: true };
  });
}

export const NOVA_BUILTIN_SKILLS = getBuiltinSkills('zh-CN');
export const NOVA_CUSTOM_SKILLS_KEY = 'nova-custom-skills';
export const NOVA_FAVORITE_SKILLS_KEY = 'nova-favorite-skills';

export function loadCustomSkills(): NovaSkill[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(NOVA_CUSTOM_SKILLS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((skill): skill is NovaSkill => !!skill && typeof skill === 'object'
      && typeof skill.id === 'string' && typeof skill.slug === 'string'
      && typeof skill.category === 'string' && (skill.mediaType === 'image' || skill.mediaType === 'video')
      && typeof skill.title === 'string' && typeof skill.description === 'string'
      && typeof skill.promptTemplate === 'string' && typeof skill.coverUrl === 'string');
  } catch {
    return [];
  }
}

export function loadFavoriteSkillIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(NOVA_FAVORITE_SKILLS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

export function saveCustomSkills(skills: NovaSkill[]): boolean {
  try {
    window.localStorage.setItem(NOVA_CUSTOM_SKILLS_KEY, JSON.stringify(skills));
    window.dispatchEvent(new StorageEvent('storage', { key: NOVA_CUSTOM_SKILLS_KEY }));
    return true;
  } catch {
    return false;
  }
}

export function saveFavoriteSkillIds(ids: string[]): boolean {
  try {
    window.localStorage.setItem(NOVA_FAVORITE_SKILLS_KEY, JSON.stringify(ids));
    window.dispatchEvent(new StorageEvent('storage', { key: NOVA_FAVORITE_SKILLS_KEY }));
    return true;
  } catch {
    return false;
  }
}
