'use strict';

/**
 * 插件产物的本机存储。
 *
 * 为什么落盘：上游返回的产物地址需要 Authorization 头才能取，而浏览器的 <video>/<img>
 * 带不了自定义头；站点又不预置任何 API Key（由用户在设置里自行填写）。
 * 因此任务完成时用用户自己的 key 把成品拉回本地，前端统一用同源地址播放。
 */

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const DATA_DIR = process.env.NOVA_DATA_DIR || '/opt/yaoxing-nova/data';
const OUTPUT_DIR = process.env.NOVA_PLUGIN_OUTPUT_DIR || path.join(DATA_DIR, 'plugin-outputs');
const OUTPUT_URL_PREFIX = '/api/nova/plugin-outputs/';

const CONTENT_TYPE_BY_EXT = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};

const EXT_BY_CONTENT_TYPE = Object.entries(CONTENT_TYPE_BY_EXT).reduce((acc, [ext, mime]) => {
  if (!acc[mime]) acc[mime] = ext;
  return acc;
}, {});

function ensureDir() {
  try {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  } catch (error) {
    console.warn('[plugin-output] 创建目录失败:', error.message);
  }
}

const DEFAULT_OUTPUT_TTL_MS = 12 * 60 * 60 * 1000;

function getOutputTtlMs() {
  const hours = Number(process.env.NOVA_PLUGIN_OUTPUT_TTL_HOURS);
  if (Number.isFinite(hours) && hours > 0) return Math.round(hours * 60 * 60 * 1000);
  const ms = Number(process.env.NOVA_PLUGIN_OUTPUT_TTL_MS);
  if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
  return DEFAULT_OUTPUT_TTL_MS;
}

ensureDir();

function extFromUrl(url) {
  const clean = String(url || '').split('?')[0].split('#')[0];
  const match = /\.([A-Za-z0-9]{2,5})$/.exec(clean);
  return match ? match[1].toLowerCase() : '';
}

function toAbsoluteUrl(rawUrl, baseUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/') && baseUrl) return String(baseUrl).replace(/\/+$/, '') + raw;
  return '';
}

async function fetchBinary(url, apiKey) {
  const headers = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const response = await fetch(url, { headers, redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return { buffer, contentType: String(response.headers.get('content-type') || '') };
}

/**
 * 把上游产物拉回本地，返回改写后的 assets 列表（url 换成同源地址）。
 * 单个产物失败时保留原地址，不阻断整条任务。
 */
async function localizeAssets(assets, { baseUrl, apiKey, taskId } = {}) {
  const list = Array.isArray(assets) ? assets : [];
  const result = [];
  for (let index = 0; index < list.length; index += 1) {
    const asset = list[index];
    if (!asset || typeof asset !== 'object' || !asset.url) {
      result.push(asset);
      continue;
    }
    const absolute = toAbsoluteUrl(asset.url, baseUrl);
    if (!absolute || absolute.includes(OUTPUT_URL_PREFIX)) {
      result.push(asset);
      continue;
    }
    try {
      const { buffer, contentType } = await fetchBinary(absolute, apiKey);
      const ext = extFromUrl(absolute) || EXT_BY_CONTENT_TYPE[contentType.split(';')[0].trim()] || 'bin';
      const fileName = `${String(taskId || randomUUID()).slice(0, 12)}-${index}-${randomUUID().slice(0, 8)}.${ext}`;
      fs.writeFileSync(path.join(OUTPUT_DIR, fileName), buffer);
      const expiresAt = new Date(Date.now() + getOutputTtlMs()).toISOString();
      result.push({ ...asset, url: `${OUTPUT_URL_PREFIX}${fileName}`, bytes: buffer.length, upstreamUrl: absolute, expiresAt });
    } catch (error) {
      console.warn(`[plugin-output] 拉取产物失败 ${absolute}: ${error.message}`);
      result.push(asset);
    }
  }
  return result;
}

function safeName(raw) {
  const name = String(raw || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) return '';
  return name;
}

/** 同源回读，支持 Range 以便 <video> 拖动进度。 */
function serveFile(req, res, rawName) {
  const name = safeName(rawName);
  if (!name) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Invalid file name' }));
    return;
  }
  const filePath = path.join(OUTPUT_DIR, name);
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not Found' }));
    return;
  }
  if (Date.now() - stat.mtimeMs >= getOutputTtlMs()) {
    try { fs.unlinkSync(filePath); } catch { /* ignore */ }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Output expired' }));
    return;
  }
  const ext = path.extname(name).slice(1).toLowerCase();
  const contentType = CONTENT_TYPE_BY_EXT[ext] || 'application/octet-stream';
  const range = String(req.headers?.range || '');
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);

  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : stat.size - 1;
    if (!match[1] && match[2]) {
      start = Math.max(0, stat.size - Number(match[2]));
      end = stat.size - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=43200',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=43200',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function cleanupExpired() {
  try {
    if (!fs.existsSync(OUTPUT_DIR)) return;
    const ttlMs = getOutputTtlMs();
    const now = Date.now();
    for (const name of fs.readdirSync(OUTPUT_DIR)) {
      const filePath = path.join(OUTPUT_DIR, name);
      try {
        const stat = fs.statSync(filePath);
        if (stat.isFile() && now - stat.mtimeMs >= ttlMs) {
          fs.unlinkSync(filePath);
        }
      } catch { /* ignore individual unlink failures */ }
    }
  } catch (error) {
    console.warn('[plugin-output] 清理过期产物失败:', error && error.message);
  }
}

module.exports = {
  OUTPUT_DIR,
  OUTPUT_URL_PREFIX,
  DEFAULT_OUTPUT_TTL_MS,
  getOutputTtlMs,
  localizeAssets,
  serveFile,
  cleanupExpired,
};
