import type { DrawCanvasSpec, DrawMode, DrawMotion } from '@/lib/draw-agent/types';
import type { AgentIntent, AgentIntentContext, AgentIntentResult } from './types';

const PIXEL_ART = /像素(?:画|风格|艺术|图标|小人|角色|小[^，。\s]+)|(?:画|绘制|制作)(?:一|个|只|张|幅|位|些|款|\s)*像素|pixel\s*(?:art|sprite|icon|animation)|\bsprite\b|精灵图|8[\s-]?bit/i;
const SVG_ART = /\bsvg\b|矢量图|矢量绘|可缩放矢量|smil|代码动画|(?:画|绘制|设计|做).{0,8}(?:图标|icon|logo|标志|示意图|流程图|齿轮)/i;
const ANIMATION = /动图|动画|animated|animation|\bgif\b|循环|逐帧|旋转|闪烁|跳动/i;
const QUESTION = /^(?:请问|想问|我想了解|如何|怎样|怎么|什么是|能否解释|what\b|which\b|why\b|how\b|explain\b)/i;
const CONTINUATION = /^(?:继续|接着|下一步|再来|好的|可以|确定|继续吧|continue|go ahead|next|yes)[!！。.,，\s]*$/i;
const REFINEMENT = /^(?:把它|让它|再|重新|改成|换成|变成|给它|加上|去掉|删掉|放大|缩小|make it|change|add|remove)/i;

const RULES: { intent: AgentIntent; pattern: RegExp }[] = [
  { intent: 'reverse-prompt', pattern: /反推.{0,10}提示词|反推(?:prompt)|提示词反推|reverse[\s-]?prompt|图(?:片)?(?:转|生成|写)(?:成)?提示词|看图写(?:提示词|prompt)|describe (?:this|the) image/i },
  { intent: 'prompt-gallery', pattern: /提示词广场|prompt gallery|(?:找|寻找|搜索|搜|查找|查|浏览).{0,30}提示词|(?:search|find|browse).{0,30}\bprompts?\b/i },
  { intent: 'slice', pattern: /切图|九宫格|拆图|图片切片|切成.{0,4}(?:块|张)|\bslice\b|grid split/i },
  { intent: 'video', pattern: /(?:生成|制作|做|创作|输出).{0,30}视频|文生视频|图生视频|视频生成|(?:generate|create|make).{0,30}\bvideo\b/i },
  { intent: 'draw', pattern: PIXEL_ART },
  { intent: 'draw', pattern: SVG_ART },
  { intent: 'gif', pattern: ANIMATION },
  { intent: 'assets', pattern: /素材库|资产库|我的素材|asset library|(?:保存|存入|添加到).{0,10}素材/i },
  { intent: 'canvas', pattern: /画布|\bcanvas\b/i },
  { intent: 'image', pattern: /生图|出图|生成(?:一张|一幅|图片|图像|照片)|画(?:一张|一幅|一个|一只|个|只)|海报|插画|头像|封面|产品图|摄影|(?:generate|create|make).{0,30}(?:image|photo|poster|illustration)/i },
];

function positiveClauses(text: string): string {
  return text.split(/[，,。；;\n]|但是|只要|而是/).filter(clause => !/(?:不要|不用|不需要|无需|别做|别生成|do not|don't|no need|without)\s*/i.test(clause)).join(' ');
}

export function detectDrawMode(text: string): DrawMode {
  return PIXEL_ART.test(text) || /\bpixel\b|像素画/i.test(text) && !/\d+\s*(?:像素|px|pixels?)/i.test(text) ? 'pixel' : 'svg';
}

export function detectDrawMotion(text: string): DrawMotion {
  return /静态|\bstatic\b|不(?:要|需)动画/i.test(text) ? 'static' : ANIMATION.test(text) ? 'animated' : 'static';
}

export function extractDrawCanvas(text: string): DrawCanvasSpec | undefined {
  const dimensions = /(?:^|[^\d])([1-9]\d{0,3})\s*[xX×*＊]\s*([1-9]\d{0,3})(?!\d)/.exec(text);
  if (dimensions) return { width: Number(dimensions[1]), height: Number(dimensions[2]) };
  const square = /(?:尺寸|边长|size)\s*[:：为]?\s*([1-9]\d{0,3})(?!\d)/i.exec(text);
  return square ? { width: Number(square[1]), height: Number(square[1]) } : undefined;
}

export function extractGalleryQuery(text: string): string {
  return text
    .replace(/^(?:请|帮我|帮忙|麻烦)?\s*(?:去|打开|进入)?\s*(?:提示词广场|prompt gallery)[，,：:\s]*/i, '')
    .replace(/^(?:请|帮我|帮忙|麻烦)?\s*(?:搜索|查找|寻找|找|搜|查|浏览|search(?:\s+for)?|find|browse)(?:一下|一|几)?(?:个|些|条)?(?:好用的?)?\s*(?:提示词|prompts?)?[，,：:\s]*/i, '')
    .replace(/(?:的?提示词|\s+prompts?)[，,。.!！?？\s]*$/i, '')
    .replace(/[，,。.!！?？\s]+$/, '')
    .trim();
}

export function classifyIntentHeuristic(text: string, context: AgentIntentContext = {}): AgentIntentResult {
  const prompt = text.trim();
  const task = context.currentTask;
  const artifact = context.drawArtifact;
  const positive = positiveClauses(prompt);
  const chat: AgentIntentResult = { intent: 'chat', confidence: 0.35, source: 'heuristic', prompt };
  if (QUESTION.test(prompt) || !positive) return chat;
  if (task && CONTINUATION.test(prompt) && task.status !== 'cancelled' && task.status !== 'failed') {
    return { ...chat, intent: task.intent, confidence: 0.9, prompt: task.prompt, resumeTaskId: task.id };
  }
  const intent = RULES.find(rule => rule.pattern.test(positive))?.intent;
  if (artifact && (CONTINUATION.test(prompt) || (REFINEMENT.test(prompt) && (!intent || intent === 'gif' || intent === 'draw')))) {
    return {
      ...chat,
      intent: 'draw',
      confidence: 0.85,
      drawMode: PIXEL_ART.test(positive) ? 'pixel' : SVG_ART.test(positive) ? 'svg' : artifact.mode,
      drawMotion: /静态|static/i.test(positive) ? 'static' : ANIMATION.test(positive) ? 'animated' : artifact.motion,
      canvas: extractDrawCanvas(positive),
    };
  }
  if (!intent) return chat;
  const result: AgentIntentResult = { intent, source: 'heuristic', prompt, confidence: 0.8 };
  if (intent === 'draw') {
    result.drawMode = detectDrawMode(positive);
    result.drawMotion = detectDrawMotion(positive);
    result.canvas = extractDrawCanvas(positive);
    result.newCanvas = /新建|重新画|另画|new (?:canvas|drawing)/i.test(positive) || undefined;
  }
  if (intent === 'prompt-gallery') {
    result.query = extractGalleryQuery(positive);
    result.action = 'search';
  } else if (intent === 'assets') {
    result.action = /保存|存入|添加到|\bsave\b/i.test(positive) ? 'save' : 'search';
    if (result.action === 'search') result.query = positive.replace(/^(?:帮我|请)?\s*(?:打开|查看|进入|搜索|查找|找|浏览)?\s*(?:一下)?\s*(?:素材库|资产库|我的素材|asset library)(?:里|中的|中|的)?\s*/i, '').trim();
  } else if (intent === 'canvas') {
    result.action = /新建|创建|create|new/i.test(positive) ? 'create' : /导入|加入|添加|import|add/i.test(positive) ? 'import' : 'open';
  } else if (intent === 'slice') {
    result.action = /复刻|reconstruct/i.test(positive) ? 'reconstruct' : 'split';
  }
  return result;
}
