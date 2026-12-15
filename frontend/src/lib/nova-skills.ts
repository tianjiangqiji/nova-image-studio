// Built-in prompt skills ported from nova-space (UI only; prompts fill the Agent editor).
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

export const NOVA_SKILL_CATEGORIES = [
  '全部',
  '电商',
  '专业影视',
  '商业广告',
  '短剧漫剧',
  '动漫游戏',
  '音乐MV',
  '自媒体创作',
  '通用技能',
];

export const NOVA_BUILTIN_SKILLS: NovaSkill[] = [
  {
    id: 'builtin-product-hero',
    slug: 'product-hero',
    category: '电商',
    mediaType: 'image',
    title: '产品主视觉',
    description: '高质感商品主图，适合详情页和广告素材。',
    promptTemplate: '以{{product}}为主体，简洁无缝背景，柔和侧光突出材质与轮廓，真实商品比例，保留品牌标识，构图留出文案空间。',
    coverUrl: '/skill-covers/product-hero.jpg',
    builtin: true,
  },
  {
    id: 'builtin-product-demo',
    slug: 'product-demo',
    category: '电商',
    mediaType: 'video',
    title: '商品使用演示',
    description: '用短视频展示产品的真实使用体验。',
    promptTemplate: '围绕{{product}}设计三个镜头：外观特写、手部使用、效果展示。自然光，稳定运镜，动作连续，避免改变产品结构。',
    coverUrl: '/skill-covers/product-demo.jpg',
    builtin: true,
  },
  {
    id: 'builtin-cinematic-still',
    slug: 'cinematic-still',
    category: '专业影视',
    mediaType: 'image',
    title: '电影概念剧照',
    description: '为前期美术和摄影提供电影感参考。',
    promptTemplate: '场景{{scene}}，明确时代与天气，电影宽幅构图，主光与轮廓光分离，克制调色，真实布景与材质。',
    coverUrl: '/skill-covers/cinematic-still.jpg',
    builtin: true,
  },
  {
    id: 'builtin-cinematic-shot',
    slug: 'cinematic-shot',
    category: '专业影视',
    mediaType: 'video',
    title: '叙事电影镜头',
    description: '设计有情绪变化的单镜头。',
    promptTemplate: '拍摄{{scene}}，交代角色位置与运动方向，缓慢推镜，焦点从环境过渡至人物，保持光线和空间连续。',
    coverUrl: '/skill-covers/cinematic-shot.jpg',
    builtin: true,
  },
  {
    id: 'builtin-campaign-poster',
    slug: 'campaign-poster',
    category: '商业广告',
    mediaType: 'image',
    title: '品牌创意海报',
    description: '生成具有明确视觉焦点的品牌广告。',
    promptTemplate: '围绕{{brand}}与{{concept}}构建视觉隐喻，统一品牌色，主体与背景对比鲜明，留出标题及行动文案区域。',
    coverUrl: '/skill-covers/campaign-poster.jpg',
    builtin: true,
  },
  {
    id: 'builtin-commercial-spot',
    slug: 'commercial-spot',
    category: '商业广告',
    mediaType: 'video',
    title: '品牌广告短片',
    description: '制作具有开场吸引力的广告分镜。',
    promptTemplate: '以{{product}}为核心，前三秒呈现核心卖点，随后展示使用场景与情绪价值，结尾定格产品，节奏利落。',
    coverUrl: '/skill-covers/commercial-spot.jpg',
    builtin: true,
  },
  {
    id: 'builtin-comic-board',
    slug: 'comic-board',
    category: '短剧漫剧',
    mediaType: 'image',
    title: '漫剧分镜',
    description: '建立角色统一的叙事画面。',
    promptTemplate: '根据{{script}}绘制关键分镜，明确人物表情、视线、景别及空间关系，角色服装与配色保持统一。',
    coverUrl: '/skill-covers/comic-board.jpg',
    builtin: true,
  },
  {
    id: 'builtin-drama-scene',
    slug: 'drama-scene',
    category: '短剧漫剧',
    mediaType: 'video',
    title: '短剧情绪片段',
    description: '强调对白节奏和情绪转折。',
    promptTemplate: '将{{script}}转化为连续场景，先建立环境，再通过近景表现人物反应，动作衔接自然，保持人物身份一致。',
    coverUrl: '/skill-covers/drama-scene.jpg',
    builtin: true,
  },
  {
    id: 'builtin-character-sheet',
    slug: 'character-sheet',
    category: '动漫游戏',
    mediaType: 'image',
    title: '角色设定图',
    description: '提供一致的角色造型与服装参考。',
    promptTemplate: '设计{{character}}的正面、侧面与背面设定，统一身体比例、服饰细节、材质与色板，中性背景，清晰轮廓。',
    coverUrl: '/skill-covers/character-sheet.jpg',
    builtin: true,
  },
  {
    id: 'builtin-game-environment',
    slug: 'game-environment',
    category: '动漫游戏',
    mediaType: 'image',
    title: '游戏场景概念',
    description: '探索具有可读空间结构的世界观。',
    promptTemplate: '设计{{world}}场景，体现前中后景层次、可通行路径和标志性建筑，统一材质语言与光照方向。',
    coverUrl: '/skill-covers/game-environment.jpg',
    builtin: true,
  },
  {
    id: 'builtin-album-art',
    slug: 'album-art',
    category: '音乐MV',
    mediaType: 'image',
    title: '音乐封面',
    description: '将音乐情绪转化为封面视觉。',
    promptTemplate: '根据{{music}}的风格与情绪设计方形封面，使用统一色调和象征性元素，主体清晰，预留艺名位置。',
    coverUrl: '/skill-covers/album-art.jpg',
    builtin: true,
  },
  {
    id: 'builtin-mv-sequence',
    slug: 'mv-sequence',
    category: '音乐MV',
    mediaType: 'video',
    title: '音乐视觉片段',
    description: '设计与音乐节奏匹配的动态画面。',
    promptTemplate: '结合{{music}}节拍设计画面，主歌使用缓慢运动，副歌增加色彩和镜头变化，保留连贯视觉主题。',
    coverUrl: '/skill-covers/mv-sequence.jpg',
    builtin: true,
  },
  {
    id: 'builtin-social-thumbnail',
    slug: 'social-thumbnail',
    category: '自媒体创作',
    mediaType: 'image',
    title: '内容封面',
    description: '为社交媒体设计易识别的封面。',
    promptTemplate: '主题{{topic}}，高辨识度主体，大面积简洁背景，明确阅读顺序，保留短标题安全区域，适配移动端。',
    coverUrl: '/skill-covers/social-thumbnail.jpg',
    builtin: true,
  },
  {
    id: 'builtin-social-reel',
    slug: 'social-reel',
    category: '自媒体创作',
    mediaType: 'video',
    title: '竖屏内容短片',
    description: '制作适合移动端观看的短视频。',
    promptTemplate: '围绕{{topic}}设计9:16画面，开头快速建立主题，主体始终处于安全区，使用自然转场和清晰动作。',
    coverUrl: '/skill-covers/social-reel.jpg',
    builtin: true,
  },
  {
    id: 'builtin-visual-restyle',
    slug: 'visual-restyle',
    category: '通用技能',
    mediaType: 'image',
    title: '视觉风格探索',
    description: '探索同一主体的不同艺术表达。',
    promptTemplate: '保留{{subject}}的核心形状与构图，转换为{{style}}风格，统一光照、色彩和纹理，强调细节与整体一致性。',
    coverUrl: '/skill-covers/visual-restyle.jpg',
    builtin: true,
  },
  {
    id: 'builtin-image-motion',
    slug: 'image-motion',
    category: '通用技能',
    mediaType: 'video',
    title: '静帧动态化',
    description: '将参考图转化为自然运动镜头。',
    promptTemplate: '依据{{reference}}保持主体外观与构图，添加轻微环境运动和缓慢镜头移动，保持物体比例与时序一致。',
    coverUrl: '/skill-covers/image-motion.jpg',
    builtin: true,
  },
];

export const NOVA_CUSTOM_SKILLS_KEY = 'nova.skills.custom.v1';
export const NOVA_FAVORITE_SKILLS_KEY = 'nova.skills.favorites.v1';

export function loadCustomSkills(): NovaSkill[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(NOVA_CUSTOM_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is NovaSkill =>
        !!s &&
        typeof s === 'object' &&
        typeof s.id === 'string' &&
        typeof s.slug === 'string' &&
        typeof s.title === 'string' &&
        typeof s.promptTemplate === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomSkills(skills: NovaSkill[]) {
  try {
    window.localStorage.setItem(NOVA_CUSTOM_SKILLS_KEY, JSON.stringify(skills));
  } catch {
    // ignore storage errors
  }
}

export function loadFavoriteSkillIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(NOVA_FAVORITE_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteSkillIds(ids: string[]) {
  try {
    window.localStorage.setItem(NOVA_FAVORITE_SKILLS_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}
