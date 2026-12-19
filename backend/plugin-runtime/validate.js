'use strict';

/**
 * 插件包的结构校验。
 *
 * 校验失败不会让服务器起不来——插件只是被标成「加载失败」并把原因透给设置页，
 * 管理员在界面上就能看到是哪一个文件的哪个字段写错了。
 */

const PLUGIN_API_VERSION = 1;
const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const LOCALE_TAG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

const PLUGIN_CAPABILITIES = ['text', 'image', 'video'];
const PLUGIN_KINDS = ['video', 'text', 'image', 'provider'];
const PROVIDER_KINDS = ['openai-compatible', 'google', 'anthropic-messages', 'grok', 'doubao', 'alibaba-dashscope'];
const LIST_PROTOCOLS = ['openai', 'google', 'anthropic-messages'];
const TEXT_PROTOCOLS = ['openai-responses', 'openai-chat-completions', 'anthropic-messages', 'google-gemini'];
const IMAGE_PROTOCOLS = ['google', 'openai', 'grok', 'doubao', 'alibaba-dashscope'];
const MODEL_USES = ['text', 'image', 'video', 'audio'];
const IMAGE_OUTPUT_SIZES = ['512', '1K', '2K', '4K', '8K'];
const MEDIA_KINDS = ['images', 'videos', 'audios'];
const FIELD_TYPES = ['textarea', 'text', 'select', 'select-grid', 'media', 'switch', 'integer', 'scenes', 'keyframes', 'task-id'];
const PRICE_UNITS = ['per-second', 'per-call'];

class ValidationErrors {
  constructor() { this.messages = []; }
  add(message) { this.messages.push(message); return this; }
  get ok() { return this.messages.length === 0; }
  get message() { return this.messages.join('；'); }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isValidHttpUrl(value) {
  if (!isNonEmptyString(value)) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 解析插件声明的能力集合（text / image / video）。
 * 兼容旧版只写 kind: "video" 而未写 capabilities 的插件包。
 */
function resolveManifestCapabilities(manifest) {
  if (Array.isArray(manifest?.capabilities) && manifest.capabilities.length > 0) {
    return Array.from(new Set(manifest.capabilities.filter(cap => PLUGIN_CAPABILITIES.includes(cap))));
  }
  const kind = manifest?.kind;
  if (kind === 'text') return ['text'];
  if (kind === 'image') return ['image'];
  if (kind === 'provider') return ['text', 'image'];
  return ['video'];
}

function validateModelRuleItem(entry, at, errors, { requireUses }) {
  if (entry.uses !== undefined) {
    if (!Array.isArray(entry.uses) || entry.uses.length === 0) {
      errors.add(`${at}.uses 必须是非空数组`);
    } else {
      for (const use of entry.uses) {
        if (!MODEL_USES.includes(use)) {
          errors.add(`${at}.uses 含未知类型: ${use}（可选 ${MODEL_USES.join(' / ')}）`);
        }
      }
    }
  } else if (requireUses) {
    errors.add(`${at}.uses 不能为空`);
  }

  if (entry.textProtocol !== undefined && !TEXT_PROTOCOLS.includes(entry.textProtocol)) {
    errors.add(`${at}.textProtocol 必须是 ${TEXT_PROTOCOLS.join(' / ')}`);
  }
  if (entry.imageProtocol !== undefined && !IMAGE_PROTOCOLS.includes(entry.imageProtocol)) {
    errors.add(`${at}.imageProtocol 必须是 ${IMAGE_PROTOCOLS.join(' / ')}`);
  }
  if (entry.maxRefImages !== undefined && (!Number.isInteger(entry.maxRefImages) || entry.maxRefImages < 0)) {
    errors.add(`${at}.maxRefImages 必须是非负整数`);
  }
  if (entry.maxOutputSize !== undefined && !IMAGE_OUTPUT_SIZES.includes(entry.maxOutputSize)) {
    errors.add(`${at}.maxOutputSize 必须是 ${IMAGE_OUTPUT_SIZES.join(' / ')}`);
  }
  if (entry.supportsAdvancedParams !== undefined && typeof entry.supportsAdvancedParams !== 'boolean') {
    errors.add(`${at}.supportsAdvancedParams 必须是布尔值`);
  }
}

function validateSponsor(sponsor, errors) {
  if (!isPlainObject(sponsor)) {
    return void errors.add('manifest.sponsor 必须是对象');
  }
  if (sponsor.priority !== undefined
    && (typeof sponsor.priority !== 'number' || !Number.isFinite(sponsor.priority))) {
    errors.add('manifest.sponsor.priority 必须是数字');
  }
  if (sponsor.badge !== undefined && !isNonEmptyString(sponsor.badge)) {
    errors.add('manifest.sponsor.badge 必须是非空字符串');
  }
  if (sponsor.summary !== undefined && typeof sponsor.summary !== 'string') {
    errors.add('manifest.sponsor.summary 必须是字符串');
  }
  if (sponsor.highlights !== undefined) {
    if (!Array.isArray(sponsor.highlights)) {
      errors.add('manifest.sponsor.highlights 必须是字符串数组');
    } else {
      sponsor.highlights.forEach((item, index) => {
        if (!isNonEmptyString(item)) errors.add(`manifest.sponsor.highlights[${index}] 必须是非空字符串`);
      });
    }
  }
  if (sponsor.perks !== undefined) {
    if (typeof sponsor.perks === 'string') {
      if (!isNonEmptyString(sponsor.perks)) errors.add('manifest.sponsor.perks 不能为空字符串');
    } else if (isPlainObject(sponsor.perks)) {
      if (sponsor.perks.url !== undefined && !isValidHttpUrl(sponsor.perks.url)) {
        errors.add('manifest.sponsor.perks.url 必须是合法的 http/https 地址');
      }
    } else {
      errors.add('manifest.sponsor.perks 必须是字符串或对象');
    }
  }
  if (sponsor.links !== undefined) {
    if (!Array.isArray(sponsor.links)) {
      errors.add('manifest.sponsor.links 必须是数组');
    } else {
      sponsor.links.forEach((link, index) => {
        const at = `manifest.sponsor.links[${index}]`;
        if (!isPlainObject(link)) return void errors.add(`${at} 必须是对象`);
        if (!isNonEmptyString(link.label)) errors.add(`${at}.label 不能为空`);
        if (!isValidHttpUrl(link.url)) errors.add(`${at}.url 必须是合法的 http/https 地址`);
      });
    }
  }
}

function validateProviderProfile(profile, errors) {
  if (!isPlainObject(profile)) {
    return void errors.add('manifest.provider 必须是对象');
  }
  if (profile.defaultKind !== undefined && !PROVIDER_KINDS.includes(profile.defaultKind)) {
    errors.add(`manifest.provider.defaultKind 必须是 ${PROVIDER_KINDS.join(' / ')}`);
  }
  if (profile.listProtocol !== undefined && !LIST_PROTOCOLS.includes(profile.listProtocol)) {
    errors.add(`manifest.provider.listProtocol 必须是 ${LIST_PROTOCOLS.join(' / ')}`);
  }
  if (profile.presetModels !== undefined) {
    if (!Array.isArray(profile.presetModels)) {
      errors.add('manifest.provider.presetModels 必须是数组');
    } else {
      profile.presetModels.forEach((entry, index) => {
        const at = `manifest.provider.presetModels[${index}]`;
        if (!isPlainObject(entry)) return void errors.add(`${at} 必须是对象`);
        if (!isNonEmptyString(entry.modelId)) errors.add(`${at}.modelId 不能为空`);
        if (entry.name !== undefined && !isNonEmptyString(entry.name)) errors.add(`${at}.name 必须是非空字符串`);
        validateModelRuleItem(entry, at, errors, { requireUses: false });
      });
    }
  }
  if (profile.modelRules !== undefined) {
    if (!Array.isArray(profile.modelRules)) {
      errors.add('manifest.provider.modelRules 必须是数组');
    } else {
      profile.modelRules.forEach((rule, index) => {
        const at = `manifest.provider.modelRules[${index}]`;
        if (!isPlainObject(rule)) return void errors.add(`${at} 必须是对象`);
        if (!isNonEmptyString(rule.match)) {
          errors.add(`${at}.match 不能为空`);
        } else {
          try {
            new RegExp(rule.match, 'i');
          } catch (err) {
            errors.add(`${at}.match 不是合法的正则表达式: ${err.message}`);
          }
        }
        if (rule.ignore !== undefined && typeof rule.ignore !== 'boolean') {
          errors.add(`${at}.ignore 必须是布尔值`);
        }
        validateModelRuleItem(rule, at, errors, { requireUses: rule.ignore !== true });
      });
    }
  }
}

/** manifest.json */
function validateManifest(manifest, dirName, errors) {
  if (!isPlainObject(manifest)) return errors.add('manifest.json 必须是一个 JSON 对象');

  if (manifest.apiVersion !== PLUGIN_API_VERSION) {
    errors.add(`manifest.apiVersion 必须为 ${PLUGIN_API_VERSION}（当前 ${JSON.stringify(manifest.apiVersion)}）`);
  }
  if (!PLUGIN_ID_PATTERN.test(String(manifest.id || ''))) {
    errors.add('manifest.id 只能包含小写字母、数字与短横线，长度 2-64');
  } else if (dirName && manifest.id !== dirName) {
    errors.add(`manifest.id (${manifest.id}) 必须与插件目录名 (${dirName}) 一致`);
  }
  if (!isNonEmptyString(manifest.name)) errors.add('manifest.name 不能为空');
  if (!SEMVER_PATTERN.test(String(manifest.version || ''))) {
    errors.add('manifest.version 必须是语义化版本，如 1.0.0');
  }

  if (manifest.capabilities !== undefined) {
    if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) {
      errors.add(`manifest.capabilities 必须是非空数组（可选 ${PLUGIN_CAPABILITIES.join(' / ')}）`);
    } else {
      for (const cap of manifest.capabilities) {
        if (!PLUGIN_CAPABILITIES.includes(cap)) {
          errors.add(`manifest.capabilities 含未知能力: ${cap}（可选 ${PLUGIN_CAPABILITIES.join(' / ')}）`);
        }
      }
    }
  }

  if (manifest.kind !== undefined && !PLUGIN_KINDS.includes(manifest.kind)) {
    errors.add(`manifest.kind 只支持 ${PLUGIN_KINDS.join(' / ')}`);
  } else if (manifest.kind === undefined && manifest.capabilities === undefined) {
    errors.add(`manifest.kind 缺失（可选 ${PLUGIN_KINDS.join(' / ')}）`);
  }

  const capabilities = resolveManifestCapabilities(manifest);
  const hasVideo = capabilities.includes('video');
  const hasModelProviderCap = capabilities.includes('text') || capabilities.includes('image');

  if (manifest.mode !== undefined && manifest.mode !== 'declarative' && manifest.mode !== 'script') {
    errors.add('manifest.mode 目前只支持 "declarative" 或 "script"');
  }

  const credential = manifest.credential;
  let parsedDefaultUrl = null;
  if (!isPlainObject(credential)) {
    errors.add('manifest.credential 缺失');
  } else {
    if (credential.source !== 'client') errors.add('manifest.credential.source 目前只支持 "client"');
    if (!isNonEmptyString(credential.label)) errors.add('manifest.credential.label 不能为空');
    if (credential.baseUrlEditable !== undefined && typeof credential.baseUrlEditable !== 'boolean') {
      errors.add('manifest.credential.baseUrlEditable 必须是布尔值');
    }
    if (credential.defaultBaseUrl !== undefined) {
      if (!isNonEmptyString(credential.defaultBaseUrl)) {
        errors.add('manifest.credential.defaultBaseUrl 必须是字符串');
      } else {
        parsedDefaultUrl = isValidHttpUrl(credential.defaultBaseUrl);
        if (!parsedDefaultUrl) errors.add('manifest.credential.defaultBaseUrl 必须是合法的 http/https 地址');
      }
    } else if (hasModelProviderCap) {
      errors.add('支持文本或图像能力的插件必须声明 manifest.credential.defaultBaseUrl');
    }
  }

  const hosts = manifest.permissions && manifest.permissions.hosts;
  if (!Array.isArray(hosts) || hosts.length === 0) {
    errors.add('manifest.permissions.hosts 至少要申报一个允许访问的主机名');
  } else {
    for (const host of hosts) {
      if (!isNonEmptyString(host) || !HOSTNAME_PATTERN.test(host)) {
        errors.add(`manifest.permissions.hosts 含非法主机名: ${JSON.stringify(host)}`);
      }
    }
    if (parsedDefaultUrl) {
      const normalizedHosts = new Set(hosts.map(host => String(host).toLowerCase()));
      if (!normalizedHosts.has(parsedDefaultUrl.hostname.toLowerCase())) {
        errors.add(`manifest.credential.defaultBaseUrl 的主机名 (${parsedDefaultUrl.hostname}) 必须在 manifest.permissions.hosts 中申报`);
      }
    }
  }

  if (manifest.media !== undefined) {
    if (!isPlainObject(manifest.media)) {
      errors.add('manifest.media 必须是对象');
    } else {
      for (const [kind, rule] of Object.entries(manifest.media)) {
        if (!MEDIA_KINDS.includes(kind)) {
          errors.add(`manifest.media 含未知素材类型: ${kind}（可选 ${MEDIA_KINDS.join(' / ')}）`);
        } else if (!isPlainObject(rule) || !Number.isInteger(rule.maxCount) || rule.maxCount < 0) {
          errors.add(`manifest.media.${kind}.maxCount 必须是非负整数`);
        }
      }
    }
  }

  if (manifest.sponsor !== undefined) validateSponsor(manifest.sponsor, errors);
  if (manifest.provider !== undefined) validateProviderProfile(manifest.provider, errors);

  if (hasVideo && (!Array.isArray(manifest.models) || manifest.models.length === 0)) {
    errors.add('manifest.models 至少要有一个视频模型');
  } else if (manifest.models !== undefined && !Array.isArray(manifest.models)) {
    errors.add('manifest.models 必须是数组');
  } else if (Array.isArray(manifest.models)) {
    const seen = new Set();
    manifest.models.forEach((model, index) => {
      const at = `manifest.models[${index}]`;
      if (!isPlainObject(model)) return void errors.add(`${at} 必须是对象`);
      if (!isNonEmptyString(model.id)) errors.add(`${at}.id 不能为空`);
      else if (seen.has(model.id)) errors.add(`${at}.id 重复: ${model.id}`);
      else seen.add(model.id);
      if (!isNonEmptyString(model.name)) errors.add(`${at}.name 不能为空`);
      if (model.price !== undefined) {
        if (!isPlainObject(model.price)) {
          errors.add(`${at}.price 必须是对象`);
        } else {
          if (!PRICE_UNITS.includes(model.price.unit)) {
            errors.add(`${at}.price.unit 必须是 ${PRICE_UNITS.join(' 或 ')}`);
          }
          if (typeof model.price.amount !== 'number' || !(model.price.amount >= 0)) {
            errors.add(`${at}.price.amount 必须是非负数字`);
          }
        }
      }
    });
  }

  return errors;
}

/** 校验 showIf / availableWhen / requiredIf 这类 facet 条件对象 */
function validateCondition(condition, at, errors) {
  if (!isPlainObject(condition)) return void errors.add(`${at} 必须是对象，形如 { "tier": ["standard"] }`);
  for (const [key, values] of Object.entries(condition)) {
    if (!isNonEmptyString(key)) errors.add(`${at} 的键不能为空`);
    if (!Array.isArray(values) || values.length === 0) {
      errors.add(`${at}.${key} 必须是非空数组`);
    }
  }
}

/** ui.schema.json */
function validateUiSchema(schema, manifest, errors) {
  if (!isPlainObject(schema)) return errors.add('ui.schema.json 必须是一个 JSON 对象');
  if (schema.apiVersion !== PLUGIN_API_VERSION) {
    errors.add(`ui.schema.apiVersion 必须为 ${PLUGIN_API_VERSION}`);
  }

  const modelIds = new Set(
    (Array.isArray(manifest && manifest.models) ? manifest.models : [])
      .map(model => model && model.id)
      .filter(Boolean),
  );

  const selector = schema.modelSelector;
  const facetKeys = new Set();
  if (!isPlainObject(selector)) {
    errors.add('ui.schema.modelSelector 缺失');
  } else {
    if (!Array.isArray(selector.facets) || selector.facets.length === 0) {
      errors.add('ui.schema.modelSelector.facets 至少要有一个 facet');
    } else {
      selector.facets.forEach((facet, index) => {
        const at = `ui.schema.modelSelector.facets[${index}]`;
        if (!isPlainObject(facet)) return void errors.add(`${at} 必须是对象`);
        if (!isNonEmptyString(facet.key)) errors.add(`${at}.key 不能为空`);
        else if (facetKeys.has(facet.key)) errors.add(`${at}.key 重复: ${facet.key}`);
        else facetKeys.add(facet.key);
        if (!isNonEmptyString(facet.label)) errors.add(`${at}.label 不能为空`);
        const options = selector.facetOptions && selector.facetOptions[facet.key];
        if (!Array.isArray(options) || options.length === 0) {
          errors.add(`ui.schema.modelSelector.facetOptions.${facet.key} 至少要有一个选项`);
        } else {
          options.forEach((option, optionIndex) => {
            const optionAt = `ui.schema.modelSelector.facetOptions.${facet.key}[${optionIndex}]`;
            if (!isPlainObject(option)) return void errors.add(`${optionAt} 必须是对象`);
            if (option.value === undefined || option.value === null || option.value === '') {
              errors.add(`${optionAt}.value 不能为空`);
            }
            if (!isNonEmptyString(option.label)) errors.add(`${optionAt}.label 不能为空`);
          });
        }
      });
    }

    if (!Array.isArray(selector.variants) || selector.variants.length === 0) {
      errors.add('ui.schema.modelSelector.variants 至少要有一个变体');
    } else {
      selector.variants.forEach((variant, index) => {
        const at = `ui.schema.modelSelector.variants[${index}]`;
        if (!isPlainObject(variant)) return void errors.add(`${at} 必须是对象`);
        if (!isNonEmptyString(variant.model)) {
          errors.add(`${at}.model 不能为空`);
        } else if (modelIds.size > 0 && !modelIds.has(variant.model)) {
          errors.add(`${at}.model (${variant.model}) 未在 manifest.models 中申报`);
        }
        for (const key of facetKeys) {
          if (variant[key] === undefined) errors.add(`${at} 缺少 facet「${key}」的取值`);
        }
      });
    }
  }

  const fieldKeys = new Set();
  const fields = Array.isArray(schema.fields) ? schema.fields : [];
  if (fields.length === 0) errors.add('ui.schema.fields 至少要有一个字段');
  fields.forEach((field, index) => {
    const at = `ui.schema.fields[${index}]`;
    if (!isPlainObject(field)) return void errors.add(`${at} 必须是对象`);
    if (!isNonEmptyString(field.key)) errors.add(`${at}.key 不能为空`);
    else if (fieldKeys.has(field.key)) errors.add(`${at}.key 重复: ${field.key}`);
    else if (facetKeys.has(field.key)) errors.add(`${at}.key (${field.key}) 与 facet 同名`);
    else fieldKeys.add(field.key);

    if (!FIELD_TYPES.includes(field.type)) {
      errors.add(`${at}.type 必须是 ${FIELD_TYPES.join(' / ')} 之一`);
    }
    if (field.showIf !== undefined) validateCondition(field.showIf, `${at}.showIf`, errors);
    if (field.hideIf !== undefined) validateCondition(field.hideIf, `${at}.hideIf`, errors);
    if (field.requiredIf !== undefined) validateCondition(field.requiredIf, `${at}.requiredIf`, errors);
    if (field.advanced !== undefined && typeof field.advanced !== 'boolean') errors.add(`${at}.advanced 必须是布尔值`);
    if (field.advanced && field.type === 'media') errors.add(`${at} 素材槽必须放在正文区`);
    if (field.type === 'integer' || field.type === 'scenes') {
      if (!Number.isSafeInteger(field.min) || !Number.isSafeInteger(field.max) || field.min > field.max
        || (field.type === 'scenes' && field.min < 1)) errors.add(`${at} 需要有效的整数范围 min / max`);
    }
    if (field.type === 'keyframes' && !fields.some(item => item?.key === field.durationField && ['integer', 'select', 'select-grid'].includes(item.type))) {
      errors.add(`${at}.durationField 必须指向时长字段`);
    }
    if (field.type === 'scenes' || field.type === 'keyframes') {
      if (field.maxCount !== undefined && (!Number.isInteger(field.maxCount) || field.maxCount < 1)) errors.add(`${at}.maxCount 必须是正整数`);
    }
    if (field.rules !== undefined && !Array.isArray(field.rules)) errors.add(`${at}.rules 必须是数组`);
    const rules = Array.isArray(field.rules) ? field.rules : [];
    rules.forEach((rule, position) => {
      const path = `${at}.rules[${position}]`;
      if (!isPlainObject(rule)) return void errors.add(`${path} 必须是对象`);
      validateCondition(rule.when, `${path}.when`, errors);
      for (const key of Object.keys(rule)) {
        if (!['when', 'maxCount', 'required', 'maxLength', 'durationLimit', 'maxBytes', 'extensions'].includes(key)) errors.add(`${path}.${key} 不支持覆盖`);
      }
      if (rule.maxCount !== undefined && (field.type !== 'media' || !Number.isInteger(rule.maxCount) || rule.maxCount < 0)) errors.add(`${path}.maxCount 需要非负素材数`);
      if (rule.required !== undefined && typeof rule.required !== 'boolean') errors.add(`${path}.required 必须是布尔值`);
      if (rule.maxLength !== undefined && (!Number.isInteger(rule.maxLength) || rule.maxLength <= 0)) errors.add(`${path}.maxLength 必须是正整数`);
    });

    if (field.type === 'select' || field.type === 'select-grid') {
      if (!Array.isArray(field.options) || field.options.length === 0) {
        errors.add(`${at}.options 至少要有一个选项`);
      } else {
        field.options.forEach((option, optionIndex) => {
          const optionAt = `${at}.options[${optionIndex}]`;
          if (!isPlainObject(option)) return void errors.add(`${optionAt} 必须是对象`);
          if (option.value === undefined || option.value === null || option.value === '') {
            errors.add(`${optionAt}.value 不能为空`);
          }
          if (option.availableWhen !== undefined) {
            validateCondition(option.availableWhen, `${optionAt}.availableWhen`, errors);
          }
        });
      }
    }

    if (field.type === 'media') {
      for (const limits of [field, ...rules.filter(isPlainObject)]) {
        if (limits.maxBytes !== undefined && (!Number.isSafeInteger(limits.maxBytes) || limits.maxBytes <= 0)) errors.add(`${at}.maxBytes 必须是正整数`);
        if (limits.extensions !== undefined && (!Array.isArray(limits.extensions) || !limits.extensions.length || !limits.extensions.every(isNonEmptyString))) errors.add(`${at}.extensions 必须是非空扩展名数组`);
      }
      if (!MEDIA_KINDS.includes(field.kind)) {
        errors.add(`${at}.kind 必须是 ${MEDIA_KINDS.join(' / ')} 之一`);
      }
      for (const limit of [field.durationLimit, ...rules.map(rule => rule?.durationLimit)]) {
        if (limit === undefined) continue;
        if (!isPlainObject(limit) || !['videos', 'audios'].includes(field.kind)
          || !Number.isFinite(limit.minSeconds) || limit.minSeconds <= 0
          || !Number.isFinite(limit.maxSeconds) || limit.maxSeconds < limit.minSeconds
          || (limit.maxTotalSeconds !== undefined && (!Number.isFinite(limit.maxTotalSeconds) || limit.maxTotalSeconds < limit.maxSeconds))) {
          errors.add(`${at}.durationLimit 必须为视频或音频指定有效的单段和总时长`);
        } else if (limit.when !== undefined) {
          validateCondition(limit.when, `${at}.durationLimit.when`, errors);
        }
      }
      const max = field.maxCount;
      if (Number.isInteger(max)) {
        if (max < 0) errors.add(`${at}.maxCount 不能为负`);
      } else if (isPlainObject(max)) {
        if (!isNonEmptyString(max.byFacet)) {
          errors.add(`${at}.maxCount.byFacet 不能为空`);
        } else if (facetKeys.size > 0 && !facetKeys.has(max.byFacet)) {
          errors.add(`${at}.maxCount.byFacet (${max.byFacet}) 不是已申报的 facet`);
        }
        if (!isPlainObject(max.values)) errors.add(`${at}.maxCount.values 必须是对象`);
      } else {
        errors.add(`${at}.maxCount 必须是整数或 { byFacet, values, default }`);
      }
    }
  });

  const upgrade = schema.upgrade;
  if (upgrade !== undefined) {
    validateCondition(upgrade?.when, 'ui.schema.upgrade.when', errors);
    if (upgrade?.carryFields !== undefined && (!Array.isArray(upgrade.carryFields) || !upgrade.carryFields.every(key => fieldKeys.has(key)))) {
      errors.add('ui.schema.upgrade.carryFields 必须引用已声明的字段');
    }
    if (!isPlainObject(upgrade?.target) || !Object.keys(upgrade.target).length
      || !Object.entries(upgrade.target).every(([key, value]) => facetKeys.has(key) && Array.isArray(selector.facetOptions?.[key]) && selector.facetOptions[key].some(option => option?.value === value))
      || !fields.some(field => field?.key === upgrade.idField && field.type === 'text')
      || !Number.isFinite(upgrade.validHours) || upgrade.validHours <= 0) errors.add('ui.schema.upgrade 需要有效的 target、idField 和 validHours');
  }
  return errors;
}

/** provider.json */
function validateProvider(provider, manifest, errors) {
  if (!isPlainObject(provider)) return errors.add('provider.json 必须是一个 JSON 对象');
  if (provider.apiVersion !== PLUGIN_API_VERSION) {
    errors.add(`provider.apiVersion 必须为 ${PLUGIN_API_VERSION}`);
  }

  const submit = provider.submit;
  if (!isPlainObject(submit)) {
    errors.add('provider.submit 缺失');
  } else {
    if (!isNonEmptyString(submit.url)) errors.add('provider.submit.url 不能为空');
    if (submit.method !== undefined && !isNonEmptyString(submit.method)) {
      errors.add('provider.submit.method 必须是字符串');
    }
    const taskId = submit.extract && submit.extract.taskId;
    const hasTaskId = isNonEmptyString(taskId) || (Array.isArray(taskId) && taskId.length > 0);
    if (!hasTaskId) {
      errors.add('provider.submit.extract.taskId 必须给出上游任务 ID 的候选路径');
    }
  }

  const poll = provider.poll;
  if (!isPlainObject(poll)) {
    errors.add('provider.poll 缺失');
  } else {
    if (!isNonEmptyString(poll.url)) errors.add('provider.poll.url 不能为空');
    const status = poll.status;
    if (!isPlainObject(status)) {
      errors.add('provider.poll.status 缺失');
    } else {
      for (const key of ['completed', 'failed']) {
        if (!Array.isArray(status[key]) || status[key].length === 0) {
          errors.add(`provider.poll.status.${key} 至少要列出一个上游状态词`);
        }
      }
      for (const key of ['queued', 'processing']) {
        if (status[key] !== undefined && !Array.isArray(status[key])) {
          errors.add(`provider.poll.status.${key} 必须是数组`);
        }
      }
    }
    if (poll.progress !== undefined) {
      if (!isPlainObject(poll.progress)) {
        errors.add('provider.poll.progress 必须是对象');
      } else if (poll.progress.scale !== undefined && !['0-1', '0-100'].includes(poll.progress.scale)) {
        errors.add('provider.poll.progress.scale 必须是 "0-1" 或 "0-100"');
      }
    }

    const result = poll.result;
    if (!isPlainObject(result) || !Array.isArray(result.assets) || result.assets.length === 0) {
      errors.add('provider.poll.result.assets 至少要描述一个产物');
    } else {
      result.assets.forEach((asset, index) => {
        const at = `provider.poll.result.assets[${index}]`;
        if (!isPlainObject(asset)) return void errors.add(`${at} 必须是对象`);
        const hasUrl = isNonEmptyString(asset.url) || (Array.isArray(asset.url) && asset.url.length > 0);
        if (!hasUrl && !isNonEmptyString(asset.fallbackUrl)) {
          errors.add(`${at} 必须给出 url 候选路径或 fallbackUrl`);
        }
      });
      if (result.rewriteHosts !== undefined && !isPlainObject(result.rewriteHosts)) {
        errors.add('provider.poll.result.rewriteHosts 必须是对象');
      }
    }
    if (poll.fatalHttpStatus !== undefined && !Array.isArray(poll.fatalHttpStatus)) {
      errors.add('provider.poll.fatalHttpStatus 必须是数组');
    }
  }

  // 模板里出现的模型必须来自 manifest：拼错模型名的报错比上游返回 400 好懂得多
  if (manifest && Array.isArray(manifest.models)) {
    const declared = new Set(manifest.models.map(model => model && model.id).filter(Boolean));
    const literalModel = submit && submit.body && submit.body.model;
    if (isNonEmptyString(literalModel) && !literalModel.includes('{{') && !declared.has(literalModel)) {
      errors.add(`provider.submit.body.model (${literalModel}) 未在 manifest.models 中申报`);
    }
  }

  return errors;
}

/** 脚本驱动 (index.js) 接口校验 */
function validateScriptDriver(driver, errors) {
  if (!driver || typeof driver !== 'object') {
    return errors.add('脚本驱动 (index.js) 必须导出一个对象');
  }
  if (typeof driver.buildSubmit !== 'function') {
    errors.add('脚本驱动 (index.js) 必须导出 buildSubmit(ctx) 函数');
  }
  if (driver.parseSubmitResponse !== undefined && typeof driver.parseSubmitResponse !== 'function') {
    errors.add('脚本驱动的 parseSubmitResponse 必须是一个函数');
  }
  if (driver.buildQuery !== undefined && typeof driver.buildQuery !== 'function') {
    errors.add('脚本驱动的 buildQuery 必须是一个函数');
  }
  if (driver.parseTaskResult !== undefined && typeof driver.parseTaskResult !== 'function') {
    errors.add('脚本驱动的 parseTaskResult 必须是一个函数');
  }
}

/** 校验插件目录下 locales/<locale>.json 语言包 */
function validateLocales(locales, errors) {
  if (locales === undefined || locales === null) return;
  if (!isPlainObject(locales)) {
    return void errors.add('locales 必须是按语言代码索引的对象');
  }
  for (const [locale, bundle] of Object.entries(locales)) {
    const at = `locales/${locale}.json`;
    if (!LOCALE_TAG_PATTERN.test(locale)) {
      errors.add(`${at} 文件名不是合法的语言标签（如 en.json、zh-CN.json）`);
      continue;
    }
    if (!isPlainObject(bundle)) {
      errors.add(`${at} 必须是一个 JSON 对象`);
      continue;
    }
    if (bundle.name !== undefined && !isNonEmptyString(bundle.name)) {
      errors.add(`${at}.name 必须是非空字符串`);
    }
    if (bundle.description !== undefined && typeof bundle.description !== 'string') {
      errors.add(`${at}.description 必须是字符串`);
    }
    if (bundle.credential !== undefined) {
      if (!isPlainObject(bundle.credential)) errors.add(`${at}.credential 必须是对象`);
      else if (bundle.credential.label !== undefined && !isNonEmptyString(bundle.credential.label)) {
        errors.add(`${at}.credential.label 必须是非空字符串`);
      }
    }
    if (bundle.sponsor !== undefined) {
      if (!isPlainObject(bundle.sponsor)) {
        errors.add(`${at}.sponsor 必须是对象`);
      } else if (bundle.sponsor.highlights !== undefined && !Array.isArray(bundle.sponsor.highlights)) {
        errors.add(`${at}.sponsor.highlights 必须是字符串数组`);
      }
    }
    if (bundle.provider !== undefined) {
      if (!isPlainObject(bundle.provider)) {
        errors.add(`${at}.provider 必须是对象`);
      } else if (bundle.provider.presetModels !== undefined && !isPlainObject(bundle.provider.presetModels)) {
        errors.add(`${at}.provider.presetModels 必须是按模型 ID 索引的对象`);
      }
    }
    if (bundle.models !== undefined && !isPlainObject(bundle.models)) {
      errors.add(`${at}.models 必须是按模型 ID 索引的对象`);
    }
    if (bundle.uiSchema !== undefined && !isPlainObject(bundle.uiSchema)) {
      errors.add(`${at}.uiSchema 必须是对象`);
    }
  }
}

/**
 * 整包校验。
 * @returns {{ ok: boolean, message: string, messages: string[], uiSchema?: object | null, capabilities: string[] }}
 */
function validatePluginPackage({ manifest, uiSchema, provider, dirName, driver, hasScriptDriver, locales }) {
  const errors = new ValidationErrors();
  validateManifest(manifest, dirName, errors);
  validateLocales(locales, errors);

  const capabilities = resolveManifestCapabilities(manifest);
  const hasVideo = capabilities.includes('video');

  let effectiveUiSchema = uiSchema || null;
  if (hasVideo) {
    if (!effectiveUiSchema && manifest) {
      try {
        const { synthesizeUiSchema } = require('./schema-synthesizer');
        effectiveUiSchema = synthesizeUiSchema(manifest);
      } catch (err) {
        errors.add(`自动合成 ui.schema 失败: ${err.message}`);
      }
    }

    if (effectiveUiSchema) {
      validateUiSchema(effectiveUiSchema, manifest, errors);
    } else if (!uiSchema) {
      errors.add('缺少 ui.schema.json 且无法自动合成');
    }

    const isScript = Boolean((manifest && manifest.mode === 'script') || hasScriptDriver || driver);
    if (isScript) {
      validateScriptDriver(driver, errors);
    } else {
      validateProvider(provider, manifest, errors);
    }
  } else {
    if (effectiveUiSchema) validateUiSchema(effectiveUiSchema, manifest, errors);
    if (driver) validateScriptDriver(driver, errors);
    if (provider) validateProvider(provider, manifest, errors);
  }

  return {
    ok: errors.ok,
    message: errors.message,
    messages: errors.messages,
    uiSchema: effectiveUiSchema,
    capabilities,
  };
}

module.exports = {
  PLUGIN_API_VERSION,
  PLUGIN_CAPABILITIES,
  MEDIA_KINDS,
  FIELD_TYPES,
  resolveManifestCapabilities,
  validatePluginPackage,
  validateManifest,
  validateUiSchema,
  validateProvider,
  validateScriptDriver,
  validateLocales,
};
