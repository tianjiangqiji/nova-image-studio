'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  ImageIcon,
  Info,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Save,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PluginsSettings } from '@/components/settings/PluginsSettings';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { BackupProgress } from '@/components/BackupProgress';
import { ProviderSettingsPanel } from '@/components/ProviderSettingsPanel';
import {
  DEFAULT_DEFAULTS,
  deriveImageAndTextModels,
  isSliceCapableImageModel,
  loadRegistry,
  saveRegistry,
  type DefaultModels,
  type TextDefaultTask,
  type ImageModelConfig,
  type TextModelConfig,
} from '@/lib/nova-models';
import { EFFORT_KEYS, getAgentReasoningEfforts, resolveAgentReasoningEffort, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';
import { TASK_REASONING_FALLBACKS } from '@/lib/model-endpoints';
import {
  createProviderDraft,
  isCompleteProvider,
  normalizeProviderBaseUrl,
  type ProviderConfig,
} from '@/lib/provider-registry';

import { usePromptGalleryConfig } from '@/hooks/usePromptGalleryConfig';
import {
  getPluginRegistryServerSnapshot,
  getPluginRegistrySnapshot,
  loadPluginRegistry,
  subscribePluginRegistry,
} from '@/lib/plugin-registry-client';
import {
  findMatchingPluginForUrl,
  getModelProviderPlugins,
  isPluginBaseUrlEditable,
  localizePlugin,
} from '@/lib/plugin-schema';
import { syncDynamicModelExports } from '@/lib/gemini-config';
import { exportAllData, importAllData, downloadBlob, generateBackupFilename, type BackupProgress as BackupProgressType } from '@/lib/backup-utils';
import { checkModelsAvailability, type ModelStatus } from '@/lib/ccode-task-client';
import { hasAnyApiKey, type UiMode } from '@/lib/settings-storage';
import { PROMPT_SOURCE_CREDITS } from '@/lib/prompt-gallery-data';
import { useI18n } from '@/lib/i18n';

/** 设置弹层的页签。调用方可以指定打开时落在哪一页。 */
export type SettingsTab = 'models' | 'defaults' | 'plugins' | 'backup' | 'about';

/** 内置供应商展开状态的本地记忆键。 */
const BUILTIN_EXPANDED_KEY = 'nova.provider.builtinExpanded';
/** 页签统一样式：隐藏组件自带的溢出下划线，避免页签栏出现多余的滚动条。 */
const SETTINGS_TAB_CLASS = 'gap-2 rounded-none border-b-2 border-transparent px-2 sm:px-4 pt-2 pb-3 after:hidden data-active:border-primary dark:data-active:border-primary data-active:bg-transparent dark:data-active:bg-transparent data-active:shadow-none';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApiKeyChange?: (hasKey: boolean) => void;
  /** 打开时默认停在哪一页，缺省「模型配置」 */
  initialTab?: SettingsTab;
  uiMode?: UiMode;
  onUiModeChange?: (mode: UiMode) => void;
}

function isCompleteImageModel(model: ImageModelConfig): boolean {
  return Boolean(model.name.trim() && model.modelId.trim() && model.apiKey.trim() && model.baseUrl.trim());
}

function isCompleteTextModel(model: TextModelConfig): boolean {
  return Boolean(model.name.trim() && model.modelId.trim() && model.apiKey.trim() && model.baseUrl.trim());
}

function getImageModelLabel(models: ImageModelConfig[], id: string): string | undefined {
  return models.find((model) => model.id === id)?.name;
}

function getTextModelLabel(models: TextModelConfig[], id: string): string | undefined {
  return models.find((model) => model.id === id)?.name;
}

function modelPickerOptions(models: Array<{ id: string; name: string; modelId: string }>): { value: string; label: string }[] {
  return models.map((model) => ({
    value: model.id,
    label: model.name.trim() || model.modelId,
  }));
}

function normalizeDefaults(
  defaults: DefaultModels,
  imageModels: ImageModelConfig[],
  textModels: TextModelConfig[],
): DefaultModels {
  const completeImageModels = imageModels.filter(isCompleteImageModel);
  const completeTextModels = textModels.filter(isCompleteTextModel);
  const sliceCapableImageModels = completeImageModels.filter(isSliceCapableImageModel);
  const firstImageModelId = completeImageModels[0]?.id || '';
  const firstTextModelId = completeTextModels[0]?.id || '';

  return {
    textToImage: completeImageModels.some((model) => model.id === defaults.textToImage) ? defaults.textToImage : firstImageModelId,
    imageToImage: completeImageModels.some((model) => model.id === defaults.imageToImage) ? defaults.imageToImage : firstImageModelId,
    reversePrompt: completeTextModels.some((model) => model.id === defaults.reversePrompt) ? defaults.reversePrompt : firstTextModelId,
    agent: completeTextModels.some((model) => model.id === defaults.agent) ? defaults.agent : firstTextModelId,
    promptOptimize: completeTextModels.some((model) => model.id === defaults.promptOptimize) ? defaults.promptOptimize : firstTextModelId,
    layoutSpec: completeTextModels.some((model) => model.id === defaults.layoutSpec) ? defaults.layoutSpec : firstTextModelId,
    imageDescribe: completeTextModels.some((model) => model.id === defaults.imageDescribe) ? defaults.imageDescribe : firstTextModelId,
    sliceDecomposition: completeTextModels.some((model) => model.id === defaults.sliceDecomposition) ? defaults.sliceDecomposition : firstTextModelId,
    sliceReconstruct: completeTextModels.some((model) => model.id === defaults.sliceReconstruct) ? defaults.sliceReconstruct : firstTextModelId,
    // 切图的图片编辑只能落在 openai 协议模型上；没有这类模型时留空并在切图页提示
    sliceImageEdit: sliceCapableImageModels.some((model) => model.id === defaults.sliceImageEdit)
      ? defaults.sliceImageEdit
      : (sliceCapableImageModels[0]?.id || ''),
    reasoningEfforts: defaults.reasoningEfforts,
  };
}

export function SettingsModal({ isOpen, onClose, onApiKeyChange, initialTab = 'models', uiMode, onUiModeChange }: SettingsModalProps) {
  const { locale, t } = useI18n();
  const space = uiMode === 'space';
  const tabClass = space ? 'nova-nav-item' : SETTINGS_TAB_CLASS;
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  // 每次打开都回到调用方指定的那一页：从「插件凭据未配置」的提示条点进来要直达插件页。
  // 用「渲染期按 prop 变化调整 state」而不是 effect，避免先渲染出模型页再跳一帧。
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setTab(initialTab);
  }

  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [defaults, setDefaults] = useState<DefaultModels>(DEFAULT_DEFAULTS);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [checkingModels, setCheckingModels] = useState(false);
  const [modelStatuses, setModelStatuses] = useState<ModelStatus[] | null>(null);
  const [modelCheckError, setModelCheckError] = useState<string | null>(null);

  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [initialSavedSnapshot, setInitialSavedSnapshot] = useState<string>('');

  const [backupProgress, setBackupProgress] = useState<BackupProgressType>({ percent: 0, message: '' });
  const [isBackupActive, setIsBackupActive] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupSuccess, setBackupSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 内置供应商默认展开，收起状态记忆在本地
  const [builtinExpanded, setBuiltinExpanded] = useState(() =>
    typeof window === 'undefined' ? true : window.localStorage.getItem(BUILTIN_EXPANDED_KEY) !== '0',
  );

  const promptConfig = usePromptGalleryConfig();
  const pluginRegistry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  const providersLocked = Boolean(promptConfig.providersLocked || pluginRegistry.providersLocked);
  const modelProviderPlugins = useMemo(
    () => getModelProviderPlugins(pluginRegistry.plugins).map((p) => localizePlugin(p, locale)),
    [locale, pluginRegistry.plugins],
  );

  const { imageModels, textModels } = useMemo(
    () => deriveImageAndTextModels(providers),
    [providers],
  );

  const openingProviders = useRef(providers);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!isOpen) return;
    void loadPluginRegistry();
    const registry = loadRegistry();
    const nextProviders = registry.providers || [];
    openingProviders.current = providers;
    const nextDefaults = normalizeDefaults(registry.defaults, registry.imageModels, registry.textModels);
    setProviders(nextProviders);
    setSelectedProviderId(nextProviders[0]?.id || '');
    setDefaults(nextDefaults);
    setInitialSavedSnapshot(JSON.stringify({ providers: nextProviders, defaults: nextDefaults }));
    setError(null);
    setSuccess(null);
    setModelStatuses(null);
    setModelCheckError(null);
    setBackupError(null);
    setBackupSuccess(null);
    setShowUnsavedConfirm(false);
    // 只在弹窗打开时初始化草稿。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BUILTIN_EXPANDED_KEY, builtinExpanded ? '1' : '0');
    } catch {
      // 本地存储不可用时忽略
    }
  }, [builtinExpanded]);

  useEffect(() => {
    if (!isOpen || providers === openingProviders.current) return;
    setDefaults((prev) => {
      const next = normalizeDefaults(prev, imageModels, textModels);
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [imageModels, isOpen, textModels, providers]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const isDirty = useMemo(() => {
    if (!isOpen || !initialSavedSnapshot) return false;
    return JSON.stringify({ providers, defaults }) !== initialSavedSnapshot;
  }, [isOpen, initialSavedSnapshot, providers, defaults]);

  const handleAddProvider = () => {
    const draft = createProviderDraft();
    setProviders((prev) => [...prev, draft]);
    setSelectedProviderId(draft.id);
  };

  const persistRegistry = (): boolean => {
    if (providersLocked) {
      const blockedProvider = providers.find((provider) => {
        const hasContent = Boolean(provider.baseUrl.trim() || provider.apiKey.trim() || provider.models.length > 0);
        if (!hasContent) return false;
        return !findMatchingPluginForUrl(modelProviderPlugins, provider.baseUrl, ['text', 'image']);
      });
      if (blockedProvider) {
        setError(
          t('settings.errorProviderLocked', {
            name: blockedProvider.name || blockedProvider.baseUrl || t('provider.unnamedProvider'),
          }),
        );
        return false;
      }
    }

    const fixedUrlViolation = providers.find((provider) => {
      if (!provider.pluginId) return false;
      const linked = modelProviderPlugins.find((p) => p.id === provider.pluginId);
      if (!linked || isPluginBaseUrlEditable(linked) || !linked.credential.defaultBaseUrl.trim()) return false;
      return (
        normalizeProviderBaseUrl(provider.baseUrl) !==
        normalizeProviderBaseUrl(linked.credential.defaultBaseUrl)
      );
    });
    if (fixedUrlViolation) {
      const linked = modelProviderPlugins.find((p) => p.id === fixedUrlViolation.pluginId)!;
      setError(
        t('settings.errorFixedBaseUrl', {
          name: fixedUrlViolation.name || linked.name,
          url: linked.credential.defaultBaseUrl,
        }),
      );
      return false;
    }

    if (!providers.some(isCompleteProvider)) {
      setError(t('settings.errorIncompleteProvider'));
      return false;
    }
    if (!imageModels.some(isCompleteImageModel)) {
      setError(t('settings.errorNeedImageModel'));
      return false;
    }
    if (!textModels.some(isCompleteTextModel)) {
      setError(t('settings.errorNeedTextModel'));
      return false;
    }

    const nextDefaults = normalizeDefaults(defaults, imageModels, textModels);
    const registry = {
      providers,
      imageModels,
      textModels,
      defaults: nextDefaults,
    };

    saveRegistry(registry);
    syncDynamicModelExports();
    window.dispatchEvent(new Event('nova-model-registry-updated'));
    onApiKeyChange?.(hasAnyApiKey());
    setSuccess(t('settings.saved'));
    setError(null);
    setModelStatuses(null);
    setModelCheckError(null);
    setInitialSavedSnapshot(JSON.stringify({ providers, defaults: nextDefaults }));
    return true;
  };

  const handleCheckModels = async () => {
    const configuredModels = [
      ...imageModels.filter(isCompleteImageModel),
      ...textModels.filter(isCompleteTextModel),
    ];
    if (configuredModels.length === 0) {
      setModelCheckError(t('settings.errorCheckModelsEmpty'));
      return;
    }

    setCheckingModels(true);
    setModelCheckError(null);
    setModelStatuses(null);
    try {
      const statuses = await checkModelsAvailability(configuredModels.map((model) => model.id));
      setModelStatuses(statuses);
    } catch (err) {
      setModelCheckError(err instanceof Error ? err.message : t('settings.errorCheckModelsFailed'));
    } finally {
      setCheckingModels(false);
    }
  };

  const handleExport = async (configOnly = false) => {
    setIsBackupActive(true);
    setBackupError(null);
    setBackupSuccess(null);
    try {
      const blob = await exportAllData((progress) => setBackupProgress(progress), { includeImages: !configOnly });
      const filename = generateBackupFilename(configOnly);
      downloadBlob(blob, filename);
      setBackupSuccess(t('settings.exportSuccess', { filename }));
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : t('settings.exportFailed'));
    } finally {
      setIsBackupActive(false);
    }
  };

  const handleImport = async (file: File) => {
    if (!file.name.endsWith('.zip')) {
      setBackupError(t('settings.invalidBackupZip'));
      return;
    }

    setIsBackupActive(true);
    setBackupError(null);
    setBackupSuccess(null);
    try {
      const warnings = await importAllData(file, (progress) => setBackupProgress(progress));

      setBackupSuccess(warnings.length > 0
        ? t('settings.importSuccessWithWarnings', {
            count: warnings.length,
            warnings: warnings.join(locale === 'en' ? '; ' : '；'),
          })
        : t('settings.importSuccess'));
      // 立即复位处理中状态：BackupProgress 卸载时会移除 beforeunload 监听，
      // 否则 2 秒后的刷新（以及窗口关闭）会被拦截，页面卡死在 100%
      setIsBackupActive(false);

      setTimeout(() => window.location.reload(), 2000);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : t('settings.importFailed'));
      setIsBackupActive(false);
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) handleImport(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const textRoleRows: Array<{ task: TextDefaultTask; label: string }> = [
    { task: 'reversePrompt', label: t('settings.defaultReversePrompt') },
    { task: 'agent', label: t('settings.defaultAgent') },
    { task: 'promptOptimize', label: t('settings.defaultPromptOptimize') },
    { task: 'layoutSpec', label: t('settings.defaultLayoutSpec') },
    { task: 'imageDescribe', label: t('settings.defaultImageDescribe') },
    { task: 'sliceDecomposition', label: t('settings.defaultSliceDecomposition') },
    { task: 'sliceReconstruct', label: t('settings.defaultSliceReconstruct') },
  ];
  const getRoleEfforts = (model: TextModelConfig | undefined) =>
    model ? getAgentReasoningEfforts(model.protocol, model.modelId, model.reasoningEfforts) : [];
  // 每个文本任务一行：模型 + 该模型实际支持的思考程度；模型不支持时只有一个「默认」
  const renderTextRoleRow = (row: { task: TextDefaultTask; label: string }) => {
    const model = textModels.find((item) => item.id === defaults[row.task]);
    const efforts = getRoleEfforts(model);
    const effortOptions =
      efforts.length === 0
        ? [{ value: '', label: t('agent.effortDefault') }]
        : efforts.map((effort) => ({ value: effort, label: t(EFFORT_KEYS[effort]) }));
    const effortValue =
      !model || efforts.length === 0
        ? ''
        : (resolveAgentReasoningEffort(model.protocol, model.modelId, defaults.reasoningEfforts?.[row.task] ?? TASK_REASONING_FALLBACKS[row.task] ?? 'medium', model.reasoningEfforts) ?? '');
    const handleEffortChange = (value: string) => {
      if (!value) return;
      setDefaults((prev) => ({ ...prev, reasoningEfforts: { ...prev.reasoningEfforts, [row.task]: value as AgentReasoningEffort } }));
    };
    return (
      <div key={row.task} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_8.5rem]">
        <label className="col-span-2 truncate text-xs text-muted-foreground sm:col-span-1">{row.label}</label>
        <Select ariaLabel={row.label} value={defaults[row.task]} onValueChange={(value) => setDefaults(prev => {
          const nextModel = textModels.find(item => item.id === value);
          const effort = nextModel && resolveAgentReasoningEffort(nextModel.protocol, nextModel.modelId, prev.reasoningEfforts?.[row.task] ?? TASK_REASONING_FALLBACKS[row.task] ?? 'medium', nextModel.reasoningEfforts);
          return { ...prev, [row.task]: value, reasoningEfforts: { ...prev.reasoningEfforts, [row.task]: effort || undefined } };
        })} options={completeTextOptions} />
        <Select ariaLabel={`${row.label} · ${t('agent.reasoningEffortTitle')}`} value={effortValue} onValueChange={handleEffortChange} options={effortOptions} disabled={efforts.length === 0} />
      </div>
    );
  };
  const completeImageOptions = modelPickerOptions(imageModels.filter(isCompleteImageModel));
  const completeTextOptions = modelPickerOptions(textModels.filter(isCompleteTextModel));
  // 切图的图片编辑只能落在 openai 协议模型上（带 mask 的 /v1/images/edits）
  const sliceCapableImageOptions = modelPickerOptions(
    imageModels.filter((model) => isCompleteImageModel(model) && isSliceCapableImageModel(model)),
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open, eventDetails) => {
      if (!open) {
        if (isBackupActive) {
          eventDetails.cancel();
          return;
        }
        if (isDirty) {
          eventDetails.cancel();
          setShowUnsavedConfirm(true);
        } else {
          onClose();
        }
      }
    }}>
      <DialogContent
        className={space
          ? 'space-settings gap-0 overflow-hidden p-0 sm:h-[min(780px,90dvh)] sm:max-w-[min(80rem,calc(100vw-2rem))] sm:rounded-3xl'
          : 'flex max-h-[100dvh] flex-col overflow-hidden p-0 pt-0 gap-0 sm:max-h-[92vh] sm:max-w-[min(82rem,calc(100vw-2rem))]'}
        overlayClassName={space ? 'bg-black/40 backdrop-blur-sm' : undefined}
      >
        <DialogHeader className={space ? 'contents' : 'p-4 pb-3'}>
          <div className={space ? 'space-settings-title' : 'flex items-center gap-2'}>
            {!space && <Settings className="w-5 h-5 text-muted-foreground" />}
            <DialogTitle className={space ? 'text-lg font-semibold' : undefined}>{t('settings.title')}</DialogTitle>
          </div>
          {onUiModeChange && (
            <div className={space ? 'space-settings-mode' : 'mt-1 flex items-center justify-between'}>
              <span className="text-xs text-muted-foreground">{t('space.interface')}</span>
              <div className="flex rounded-xl bg-muted p-1" role="group" aria-label={t('space.interface')}>
                {(['space', 'classic'] as const).map(mode => (
                  <button key={mode} type="button" aria-pressed={mode === uiMode} disabled={isBackupActive}
                    onClick={() => onUiModeChange(mode)}
                    className="flex-auto rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
                    {t(mode === 'space' ? 'space.modern' : 'space.classic')}
                  </button>
                ))}
              </div>
            </div>
          )}
        </DialogHeader>

        <Tabs value={tab} onValueChange={value => setTab(value as SettingsTab)} className={space ? 'contents' : 'min-h-0 flex-1 gap-0'}>
          <TabsList className={space ? 'space-settings-nav' : 'w-full shrink-0 flex-wrap justify-start rounded-none border-b bg-transparent h-auto p-0'}>
            <TabsTrigger value="models" className={tabClass}>
              <ImageIcon className="w-4 h-4" />
              {t('settings.tabModels')}
            </TabsTrigger>
            <TabsTrigger value="defaults" className={tabClass}>
              <SlidersHorizontal className="w-4 h-4" />
              {t('settings.tabDefaults')}
            </TabsTrigger>
            <TabsTrigger value="plugins" className={tabClass}>
              <Package className="w-4 h-4" />
              {t('settings.tabPlugins')}
            </TabsTrigger>
            <TabsTrigger value="backup" className={tabClass}>
              <Database className="w-4 h-4" />
              {t('settings.tabBackup')}
            </TabsTrigger>
            <TabsTrigger value="about" className={tabClass}>
              <Info className="w-4 h-4" />
              {t('settings.tabAbout')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="models" className="min-h-0 overflow-y-auto p-4 sm:p-6 mt-0 space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <a
                href="https://mozhenzhen.com/go/nova-image-studio"
                target="_blank"
                rel="noopener noreferrer"
                className="mr-auto max-w-full text-left text-xs font-normal leading-snug text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
              >
                {t('provider.relayHint')}
              </a>
              {providersLocked ? (
                <span className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-300">
                  <Lock className="w-3.5 h-3.5" />
                  {t('provider.lockedBadge')}
                </span>
              ) : (
                <>
                  {!builtinExpanded && modelProviderPlugins.length > 0 && (
                    <Button variant="outline" onClick={() => setBuiltinExpanded(true)}>
                      <Sparkles className="w-4 h-4" />
                      {t('provider.addBuiltin')}
                    </Button>
                  )}
                  <Button variant="outline" onClick={handleAddProvider}>
                    <Plus className="w-4 h-4" />
                    {t('provider.addCustom')}
                  </Button>
                </>
              )}
              <Button onClick={persistRegistry} className="gap-2">
                <Save className="w-4 h-4" />
                {t('settings.saveSettings')}
              </Button>
            </div>

            {error && <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            {success && <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">{success}</div>}

            <ProviderSettingsPanel
              providers={providers}
              selectedProviderId={selectedProviderId}
              providersLocked={providersLocked}
              onChange={setProviders}
              onSelect={setSelectedProviderId}
              builtinExpanded={builtinExpanded}
              onCollapseBuiltin={() => setBuiltinExpanded(false)}
            />
          </TabsContent>

          <TabsContent value="defaults" className="min-h-0 overflow-y-auto p-4 sm:p-6 mt-0 space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" className="gap-2" onClick={handleCheckModels} disabled={checkingModels}>
                <RefreshCw className={`w-4 h-4 ${checkingModels ? 'animate-spin' : ''}`} />
                {checkingModels ? t('settings.checkingModels') : t('settings.checkModels')}
              </Button>
              <Button onClick={persistRegistry} className="gap-2">
                <Save className="w-4 h-4" />
                {t('settings.saveSettings')}
              </Button>
            </div>

            {error && <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            {success && <div role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">{success}</div>}
            <div className="space-y-4">
              <div className="space-y-5">
                <section className="rounded-xl border border-border bg-card/60 p-4">
                  <h4 className="mb-3 text-sm font-medium text-foreground">{t('settings.defaultImageSection')}</h4>
                  <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t('settings.defaultTextToImage')}</label>
                <Select value={defaults.textToImage} onValueChange={(value) => setDefaults((prev) => ({ ...prev, textToImage: value }))} options={completeImageOptions} />
                </div>
                <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t('settings.defaultImageToImage')}</label>
                <Select value={defaults.imageToImage} onValueChange={(value) => setDefaults((prev) => ({ ...prev, imageToImage: value }))} options={completeImageOptions} />
                </div>
                <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t('settings.defaultSliceImageEdit')}</label>
                <Select value={defaults.sliceImageEdit} onValueChange={(value) => setDefaults((prev) => ({ ...prev, sliceImageEdit: value }))} options={sliceCapableImageOptions} />
                </div>
                  </div>
                </section>

                <section className="rounded-xl border border-border bg-card/60 p-4">
                  <h4 className="mb-3 text-sm font-medium text-foreground">{t('settings.defaultTextSection')}</h4>
                  <div className="space-y-2.5">{textRoleRows.map(renderTextRoleRow)}</div>
                </section>
              </div>

              {modelCheckError && <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{modelCheckError}</div>}
              {modelStatuses && (
                <div className="grid gap-2 md:grid-cols-2">
                  {modelStatuses.map((status) => (
                    <div key={status.modelId} className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{getTextModelLabel(textModels, status.modelId) ?? getImageModelLabel(imageModels, status.modelId) ?? status.actualName ?? status.modelId}</div>
                        <div className="truncate text-xs text-muted-foreground">{status.message || status.actualName || status.modelId}</div>
                      </div>
                      {status.available ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-destructive" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="plugins" className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 mt-0">
            <PluginsSettings onSwitchToModelsTab={() => setTab('models')} />
          </TabsContent>

          <TabsContent value="backup" className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 mt-0">
            <div className="space-y-4">
              <h3 className="text-base font-medium">{t('settings.backupTitle')}</h3>

              <BackupProgress percent={backupProgress.percent} message={backupProgress.message} isActive={isBackupActive} />

              {backupSuccess && !isBackupActive && (
                <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
                  <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-600 dark:text-emerald-500 mt-0.5" />
                  <p className="text-sm text-emerald-900 dark:text-emerald-100">{backupSuccess}</p>
                </div>
              )}

              {backupError && !isBackupActive && (
                <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/10 p-4">
                  <XCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-destructive break-all">{backupError}</p>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col space-y-3 rounded-lg border p-4">
                  <div className="flex items-start gap-3">
                    <Download className="w-5 h-5 text-muted-foreground mt-0.5" />
                    <h4 className="font-medium">{t('settings.exportTitle')}</h4>
                  </div>
                  <div className="flex flex-1 flex-col justify-end">
                    <div className="grid grid-cols-2 gap-2">
                      <Button onClick={() => void handleExport(false)} disabled={isBackupActive} className="gap-2 justify-center px-2 whitespace-normal">
                        <Download className="w-4 h-4" />
                        {t('settings.exportFull')}
                      </Button>
                      <Button onClick={() => void handleExport(true)} disabled={isBackupActive} variant="outline" className="gap-2 justify-center px-2 whitespace-normal">
                        <Download className="w-4 h-4" />
                        {t('settings.exportConfigOnly')}
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col space-y-3 rounded-lg border p-4">
                  <div className="flex items-start gap-3">
                    <Upload className="w-5 h-5 text-muted-foreground mt-0.5" />
                    <h4 className="font-medium">{t('settings.importTitle')}</h4>
                  </div>
                  <div className="flex flex-1 flex-col justify-end space-y-2">
                    <p className="text-sm text-muted-foreground"><span className="font-medium text-destructive">{t('settings.importDescWarning')}</span></p>
                    <input ref={fileInputRef} type="file" accept=".zip" onChange={handleFileSelect} className="hidden" />
                    <Button onClick={() => fileInputRef.current?.click()} disabled={isBackupActive} variant="outline" className="gap-2 justify-start">
                      <Upload className="w-4 h-4" />
                      {t('settings.selectBackupFile')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="about" className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4 mt-0">
            <div className="space-y-4 text-sm">
              <h3 className="text-lg font-medium">Nova Studio <span className="text-xs text-muted-foreground font-normal">v{process.env.NEXT_PUBLIC_APP_VERSION}</span></h3>
              <p className="text-sm text-muted-foreground">
                {t('settings.aboutRepo')}
                {' '}
                <a
                  href="https://github.com/tianjiangqiji/nova-image-studio"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  tianjiangqiji/nova-image-studio <ExternalLink className="w-3 h-3" />
                </a>
              </p>

              <section className="space-y-3 rounded-2xl border p-4">
                <h4 className="font-semibold">{t('space.sponsors')}</h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ['88API', 'https://88api.net/register?aff=90gU'],
                    [locale === 'zh-CN' ? 'Infistar 无限星河AI' : 'Infistar', 'https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link'],
                    ['OrcaRouter', 'https://www.orcarouter.ai/ref/ref_e5d3f1237deee083dd71'],
                    [locale === 'zh-CN' ? '模真真 Mozhenzhen' : 'Mozhenzhen', 'https://mozhenzhen.com/go/nova-image-studio'],
                  ].map(([name, url]) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2.5 hover:bg-muted">
                      {name}<ExternalLink className="size-3.5 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              </section>

              <details className="group rounded-lg bg-muted/50 p-3">
                <summary className="flex cursor-pointer select-none items-center gap-2 font-medium">
                  <span className="text-[10px] opacity-60 transition-transform group-open:rotate-90">▶</span>
                  {t('settings.aboutHowToUse')}
                </summary>
                <ol className="mt-3 list-decimal list-inside space-y-2 text-muted-foreground">
                  <li>{t('settings.aboutStep1')}</li>
                  <li>{t('settings.aboutStep2')}</li>
                  <li>{t('settings.aboutStep3')}</li>
                </ol>
              </details>

              <details className="group rounded-lg bg-muted/50 p-3">
                <summary className="flex cursor-pointer select-none items-center gap-2 font-medium">
                  <span className="text-[10px] opacity-60 transition-transform group-open:rotate-90">▶</span>
                  {t('settings.aboutDataSources')}
                </summary>
                <ul className="mt-3 list-disc list-inside space-y-2 text-muted-foreground">
                  <li>
                    <span className="text-foreground">{t('tabs.promptGallery')}</span> - {t('settings.aboutPromptSources')}
                    <ul className="mt-1 ml-5 list-disc list-inside space-y-1">
                      {PROMPT_SOURCE_CREDITS.map((source) => (
                        <li key={source.id}>
                          <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                            {source.label} <ExternalLink className="w-3 h-3" />
                          </a>
                          {source.note && (
                            <span className="ml-1 text-xs text-muted-foreground">（{source.note}）</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 ml-5 text-xs text-muted-foreground">{t('promptGallery.sfwNotice')}</p>
                  </li>
                </ul>
              </details>

              <details className="group rounded-lg bg-muted/50 p-3">
                <summary className="flex cursor-pointer select-none items-center gap-2 font-medium">
                  <span className="text-[10px] opacity-60 transition-transform group-open:rotate-90">▶</span>
                  {t('settings.aboutPrivacy')}
                </summary>
                <ul className="mt-3 list-disc list-inside space-y-2 text-muted-foreground">
                  <li>{t('settings.aboutPrivacy1')}</li>
                  <li>{t('settings.aboutPrivacy2')}</li>
                  <li>{t('settings.aboutPrivacy3')}</li>
                  <li>{t('settings.aboutPrivacy4')}</li>
                  <li>{t('settings.aboutPrivacy5')}</li>
                </ul>
              </details>

              <details className="group rounded-lg bg-muted/50 p-3">
                <summary className="flex cursor-pointer select-none items-center gap-2 font-medium">
                  <span className="text-[10px] opacity-60 transition-transform group-open:rotate-90">▶</span>
                  {t('settings.aboutAcknowledgements')}
                </summary>
                <ul className="mt-3 list-disc list-inside space-y-2 text-muted-foreground">
                  <li>
                    {t('settings.aboutAckRepo')}
                    {' '}
                    <a href="https://github.com/tianjiangqiji/nova-image-studio" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      tianjiangqiji/nova-image-studio <ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                  <li>
                    {t('settings.aboutAckBasedOnPrefix')}
                    <a href="https://github.com/aaronkwhite/nanobanana-studio-web" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      aaronkwhite/nanobanana-studio-web <ExternalLink className="w-3 h-3" />
                    </a>
                    {t('settings.aboutAckBasedOnSuffix')}
                  </li>
                  <li>
                    {t('settings.aboutAckCanvas')}
                    <a href="https://github.com/basketikun/infinite-canvas" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      basketikun/infinite-canvas <ExternalLink className="w-3 h-3" />
                    </a>
                    {locale === 'en' ? '.' : '。'}
                  </li>
                  <li>
                    {t('settings.aboutAckSlicePrefix')}
                    <a href="https://github.com/50kg/image-to-slice" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      50kg/image-to-slice <ExternalLink className="w-3 h-3" />
                    </a>
                    {t('settings.aboutAckSliceSuffix')}
                  </li>
                  <li>
                    {t('settings.aboutAckVectorPrefix')}
                    <a href="https://github.com/jankovicsandras/imagetracerjs" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      jankovicsandras/imagetracerjs <ExternalLink className="w-3 h-3" />
                    </a>
                    {t('settings.aboutAckVectorSuffix')}
                  </li>
                </ul>
              </details>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>

      <Dialog open={showUnsavedConfirm} onOpenChange={(open) => {
        if (!open) setShowUnsavedConfirm(false);
      }}>
        <DialogContent className="sm:max-w-md z-[60]" overlayClassName="bg-black/30">
          <DialogHeader>
            <DialogTitle>{t('settings.unsavedTitle')}</DialogTitle>
            <DialogDescription>
              {t('settings.unsavedDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              variant="outline"
              size="default"
              onClick={() => setShowUnsavedConfirm(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="outline"
              size="default"
              className="text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => {
                setShowUnsavedConfirm(false);
                onClose();
              }}
            >
              {t('settings.discardAndClose')}
            </Button>
            <Button
              size="default"
              onClick={() => {
                const saved = persistRegistry();
                if (saved) {
                  setShowUnsavedConfirm(false);
                  onClose();
                } else {
                  setShowUnsavedConfirm(false);
                }
              }}
            >
              {t('settings.saveAndClose')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
