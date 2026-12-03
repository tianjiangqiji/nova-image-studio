'use strict';

/**
 * 插件注册表：发现、校验、加载 `backend/plugins/<id>/`。
 *
 * 安装方式就是「管理员把插件目录放进 plugins/」——没有安装器，也没有联网下载。
 * 加载在进程启动时做一次，结果缓存在内存；`reload()` 供开发时手动刷新。
 *
 * 加载失败的插件不会让服务器起不来：它会以 { ok: false, error } 的形式留在列表里，
 * 设置页能直接显示是哪个文件的哪个字段写错了。
 */

const fs = require('fs');
const path = require('path');

const { validatePluginPackage, resolveManifestCapabilities } = require('./validate');

const DEFAULT_PLUGINS_DIR = path.join(__dirname, '..', 'plugins');

/**
 * 插件目录。惰性读取 env 而不是模块加载时固化：server.js 的 loadEnvFile() 在
 * require 之后才跑，固化会让 .env 里的 NOVA_PLUGINS_DIR 失效。
 */
function getPluginsDir() {
  return process.env.NOVA_PLUGINS_DIR || DEFAULT_PLUGINS_DIR;
}

/** @type {{ loadedAt: number, plugins: Map<string, object>, failures: Array<object> } | null} */
let cache = null;

function readJsonFile(filePath, displayName = path.basename(filePath)) {
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${displayName} 不是合法的 JSON：${error.message}`, { cause: error });
  }
}

function loadPluginLocales(dir) {
  const localesDir = path.join(dir, 'locales');
  if (!fs.existsSync(localesDir)) return {};
  const stat = fs.statSync(localesDir);
  if (!stat.isDirectory()) {
    throw new Error('locales 必须是目录');
  }
  const locales = {};
  const files = fs.readdirSync(localesDir)
    .filter(name => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b));
  for (const file of files) {
    const localeKey = path.basename(file, '.json');
    locales[localeKey] = readJsonFile(path.join(localesDir, file), `locales/${file}`);
  }
  return locales;
}

function loadOnePlugin(dirName) {
  const dir = path.join(getPluginsDir(), dirName);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('缺少必需文件 manifest.json');
  }

  const manifest = readJsonFile(manifestPath);

  const scriptPath = path.join(dir, 'index.js');
  const hasScriptDriver = fs.existsSync(scriptPath);
  let driver = null;
  if (hasScriptDriver) {
    try {
      const resolved = require.resolve(scriptPath);
      delete require.cache[resolved];
      driver = require(scriptPath);
    } catch (e) {
      throw new Error(`加载 index.js 失败: ${e.message}`, { cause: e });
    }
  }

  const capabilities = resolveManifestCapabilities(manifest);
  const hasVideo = capabilities.includes('video');

  const providerPath = path.join(dir, 'provider.json');
  const hasProvider = fs.existsSync(providerPath);
  let provider = null;
  if (hasProvider) {
    provider = readJsonFile(providerPath);
  } else if (hasVideo && !hasScriptDriver && manifest.mode !== 'script') {
    throw new Error('缺少必需文件 provider.json 或 index.js');
  }

  const uiSchemaPath = path.join(dir, 'ui.schema.json');
  let uiSchema = null;
  if (fs.existsSync(uiSchemaPath)) {
    uiSchema = readJsonFile(uiSchemaPath);
  }

  const locales = loadPluginLocales(dir);

  const result = validatePluginPackage({
    manifest,
    uiSchema,
    provider,
    dirName,
    driver,
    hasScriptDriver,
    locales,
  });
  if (!result.ok) throw new Error(result.message);

  return {
    id: manifest.id,
    dir,
    manifest,
    capabilities,
    capabilitySet: new Set(capabilities),
    uiSchema: result.uiSchema || uiSchema || null,
    provider,
    driver,
    locales,
    // 主机白名单预先小写化，请求前逐个比对
    allowedHosts: new Set(manifest.permissions.hosts.map(host => String(host).toLowerCase())),
  };
}

function scan() {
  const plugins = new Map();
  const failures = [];

  const pluginsDir = getPluginsDir();
  let entries;
  try {
    entries = fs.existsSync(pluginsDir)
      ? fs.readdirSync(pluginsDir, { withFileTypes: true })
      : [];
  } catch (error) {
    console.warn('[plugin-registry] 读取插件目录失败', error && error.message);
    return { loadedAt: Date.now(), plugins, failures };
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // 以点或下划线开头的目录当作禁用/模板，跳过且不报错
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    try {
      const plugin = loadOnePlugin(entry.name);
      if (plugins.has(plugin.id)) {
        failures.push({ id: entry.name, error: `插件 ID 重复: ${plugin.id}` });
        continue;
      }
      plugins.set(plugin.id, plugin);
      const modelCount = Array.isArray(plugin.manifest.models) ? plugin.manifest.models.length : 0;
      console.log(`[plugin-registry] 已加载插件 ${plugin.id}@${plugin.manifest.version}（能力 ${plugin.capabilities.join('/')}，视频模型 ${modelCount} 个）`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push({ id: entry.name, error: message });
      console.warn(`[plugin-registry] 插件 ${entry.name} 加载失败：${message}`);
    }
  }

  return { loadedAt: Date.now(), plugins, failures };
}

function ensureLoaded() {
  if (!cache) cache = scan();
  return cache;
}

function reload() {
  cache = scan();
  return cache;
}

/** 返回可用插件（已通过校验）。 */
/**
 * 插件展示顺序：sponsor.priority 数字小者在前（未设置视为排在最后），
 * 同优先级按插件 id 字典序。
 *
 * 必须显式排序：scan() 的顺序就是 fs.readdirSync 的顺序，Linux ext4 是哈希序、
 * macOS APFS 近似字典序，同一份插件装在两个平台（或容器重建后）卡片顺序会漂移，
 * 视频工作台的默认插件（plugins[0]）也跟着变。
 */
function pluginOrderPriority(plugin) {
  const value = plugin && plugin.manifest ? plugin.manifest.sponsor && plugin.manifest.sponsor.priority : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function comparePluginOrder(a, b) {
  const pa = pluginOrderPriority(a);
  const pb = pluginOrderPriority(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return String(a.id).localeCompare(String(b.id));
}

/** 返回可用插件（已通过校验，按展示顺序排列）。 */
function listPlugins() {
  return Array.from(ensureLoaded().plugins.values()).sort(comparePluginOrder);
}

/** 加载失败的插件目录及原因，供设置页展示。 */
function listFailures() {
  return ensureLoaded().failures.slice();
}

function getPlugin(pluginId) {
  return ensureLoaded().plugins.get(String(pluginId || '')) || null;
}

function resolveCredentialBaseUrlEditable(manifest) {
  const defaultBaseUrl = manifest?.credential?.defaultBaseUrl;
  const hasDefaultBaseUrl = typeof defaultBaseUrl === 'string' && defaultBaseUrl.trim() !== '';
  if (manifest?.credential?.baseUrlEditable !== undefined) {
    return Boolean(manifest.credential.baseUrlEditable);
  }
  return !hasDefaultBaseUrl;
}

/**
 * 前端需要的插件描述。刻意不下发 provider.json——请求模板对界面没有用处，
 * 少一份下发就少一处泄漏上游细节的地方。
 */
function describeForClient(plugin) {
  const { manifest, uiSchema, capabilities } = plugin;
  const fallbackKind = capabilities.includes('video')
    ? 'video'
    : (capabilities.length === 1 ? capabilities[0] : 'provider');
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    kind: manifest.kind || fallbackKind,
    capabilities,
    description: manifest.description || '',
    author: manifest.author || '',
    homepage: manifest.homepage || '',
    outputs: Array.isArray(manifest.outputs) ? manifest.outputs : capabilities,
    credential: {
      source: manifest.credential.source,
      label: manifest.credential.label,
      defaultBaseUrl: manifest.credential.defaultBaseUrl || '',
      baseUrlEditable: resolveCredentialBaseUrlEditable(manifest),
      helpUrl: manifest.credential.helpUrl || '',
    },
    permissions: {
      hosts: manifest.permissions.hosts.map(host => String(host).toLowerCase()),
    },
    ...(manifest.sponsor ? { sponsor: manifest.sponsor } : {}),
    ...(manifest.provider ? { provider: manifest.provider } : {}),
    media: manifest.media || {},
    models: (Array.isArray(manifest.models) ? manifest.models : []).map(model => ({
      id: model.id,
      name: model.name,
      shortName: model.shortName || model.name,
      description: model.description || '',
      price: model.price || null,
    })),
    uiSchema: uiSchema || null,
    ...(plugin.locales && Object.keys(plugin.locales).length > 0 ? { locales: plugin.locales } : {}),
  };
}

/** 汇总给 /api/nova/plugins 用的完整载荷。 */
function describeRegistryForClient() {
  const state = ensureLoaded();
  return {
    plugins: Array.from(state.plugins.values()).map(describeForClient),
    failures: state.failures.slice(),
    loadedAt: new Date(state.loadedAt).toISOString(),
    pluginsDir: getPluginsDir(),
  };
}

/** 请求前的主机白名单检查。插件只能访问 manifest 里申报过的主机。 */
function isHostAllowed(plugin, url) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return plugin.allowedHosts.has(hostname);
  } catch {
    return false;
  }
}

/** 检查指定 URL 是否属于某个支持对应能力的已加载插件允许的主机。 */
function isHostAllowedForCapability(url, capabilityOrList) {
  let hostname;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  const required = Array.isArray(capabilityOrList) ? capabilityOrList : [capabilityOrList];
  const state = ensureLoaded();
  for (const plugin of state.plugins.values()) {
    if (!required.some(cap => plugin.capabilitySet.has(cap))) continue;
    if (plugin.allowedHosts.has(hostname)) return true;
  }
  return false;
}

module.exports = {
  getPluginsDir,
  listPlugins,
  listFailures,
  getPlugin,
  reload,
  comparePluginOrder,
  resolveCredentialBaseUrlEditable,
  describeForClient,
  describeRegistryForClient,
  isHostAllowed,
  isHostAllowedForCapability,
};
