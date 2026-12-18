/**
 * 项目级共享常量
 * 统一管理魔术数字、外部链接等，避免在多文件中重复定义
 */

// ===== 文件大小限制 =====

/** 上传文件最大字节数（10MB） */
export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;

// ===== 时间间隔（毫秒） =====

/** 冷却/防抖间隔 */
export const COOLDOWN_MS = 5000;

/** Agent 轮询间隔 */
export const AGENT_POLL_INTERVAL_MS = 4000;

// ===== 图像处理 =====

/** 预览图最大边长 */
export const PREVIEW_MAX_SIDE = 512;
