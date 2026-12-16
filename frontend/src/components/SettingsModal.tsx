'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  SlidersHorizontal,
  Upload,
  XCircle,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { BackupProgress } from '@/components/BackupProgress';
import {
  DEFAULT_DEFAULTS,
  deriveImageAndTextModels,
  isSliceCapableImageModel,
  loadRegistry,
  saveRegistry,
  type DefaultModels,
  type ImageModelConfig,
  type TextDefaultTask,
  type TextModelConfig,
} from '@/lib/nova-models';
import { EFFORT_KEYS, getAgentReasoningEfforts, resolveAgentReasoningEffort, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';
import { TASK_REASONING_FALLBACKS } from '@/lib/model-endpoints';
import { syncDynamicModelExports } from '@/lib/gemini-config';
import {
  exportAllData,
  importAllData,
  downloadBlob,
  generateBackupFilename,
  type BackupProgress as BackupProgressType,
} from '@/lib/backup-utils';
import { hasAnyApiKey } from '@/lib/settings-storage';
import { useI18n } from '@/lib/i18n';
import type { ProviderConfig } from '@/lib/provider-registry';

/** 设置弹层的页签。保留旧值以兼容调用方，界面只展示 API 密钥 / 默认模型 / 备份与还原。 */
export type SettingsTab = 'models' | 'defaults' | 'plugins' | 'backup' | 'about' | 'api';
type SettingsPane = 'api' | 'defaults' | 'backup';

const SETTINGS_TAB_CLASS = 'relative h-auto flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-3 sm:px-4 pt-2 pb-3 text-muted-foreground hover:text-foreground focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-0 data-active:border-primary data-active:bg-transparent data-active:text-foreground data-active:shadow-none dark:border-transparent dark:text-muted-foreground dark:data-active:border-primary dark:data-active:bg-transparent dark:data-active:text-foreground dark:data-active:shadow-none after:hidden';

function toPane(tab: SettingsTab): SettingsPane {
  if (tab === 'defaults') return 'defaults';
  if (tab === 'backup') return 'backup';
  return 'api';
}

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApiKeyChange?: (hasKey: boolean) => void;
  initialTab?: SettingsTab;
}

function isCompleteImageModel(model: ImageModelConfig): boolean {
  return Boolean(model.name.trim() && model.modelId.trim() && model.apiKey.trim() && model.baseUrl.trim());
}

function isCompleteTextModel(model: TextModelConfig): boolean {
  return Boolean(model.name.trim() && model.modelId.trim() && model.apiKey.trim() && model.baseUrl.trim());
}

function modelPickerOptions(models: Array<{ id: string; name: string; modelId: string }>): { value: string; label: string }[] {
  return models.map((model) => ({ value: model.id, label: model.name.trim() || model.modelId }));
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
  const defaultImageModelId =
    completeImageModels.find((model) => model.modelId === 'gpt-image-2.6-sunburst')?.id || firstImageModelId;
  const defaultTextModelId =
    completeTextModels.find((model) => model.modelId === 'deepseek-v4.1-flash')?.id || firstTextModelId;
  const defaultSliceImageModelId =
    sliceCapableImageModels.find((model) => model.modelId === 'gpt-image-2.6-sunburst')?.id ||
    sliceCapableImageModels[0]?.id ||
    '';

  return {
    textToImage: completeImageModels.some((model) => model.id === defaults.textToImage) ? defaults.textToImage : defaultImageModelId,
    imageToImage: completeImageModels.some((model) => model.id === defaults.imageToImage) ? defaults.imageToImage : defaultImageModelId,
    reversePrompt: completeTextModels.some((model) => model.id === defaults.reversePrompt) ? defaults.reversePrompt : defaultTextModelId,
    agent: completeTextModels.some((model) => model.id === defaults.agent) ? defaults.agent : defaultTextModelId,
    promptOptimize: completeTextModels.some((model) => model.id === defaults.promptOptimize) ? defaults.promptOptimize : defaultTextModelId,
    layoutSpec: completeTextModels.some((model) => model.id === defaults.layoutSpec) ? defaults.layoutSpec : defaultTextModelId,
    imageDescribe: completeTextModels.some((model) => model.id === defaults.imageDescribe) ? defaults.imageDescribe : defaultTextModelId,
    sliceDecomposition: completeTextModels.some((model) => model.id === defaults.sliceDecomposition) ? defaults.sliceDecomposition : defaultTextModelId,
    sliceReconstruct: completeTextModels.some((model) => model.id === defaults.sliceReconstruct) ? defaults.sliceReconstruct : defaultTextModelId,
    videoUnderstanding: completeTextModels.some((model) => model.id === defaults.videoUnderstanding)
      ? defaults.videoUnderstanding
      : defaultTextModelId,
    sliceImageEdit: sliceCapableImageModels.some((model) => model.id === defaults.sliceImageEdit)
      ? defaults.sliceImageEdit
      : defaultSliceImageModelId,
    reasoningEfforts: defaults.reasoningEfforts,
  };
}

function pickPrimaryProvider(providers: ProviderConfig[]): ProviderConfig | undefined {
  return providers.find((provider) => provider.id === 'prov_yaoxing' && provider.apiKey.trim())
    || providers.find((provider) => provider.apiKey.trim())
    || providers.find((provider) => provider.id === 'prov_yaoxing')
    || providers[0];
}

export function SettingsModal({ isOpen, onClose, onApiKeyChange, initialTab = 'models' }: SettingsModalProps) {
  const { locale, t } = useI18n();
  const [tab, setTab] = useState<SettingsPane>(toPane(initialTab));
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setTab(toPane(initialTab));
  }

  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [defaults, setDefaults] = useState<DefaultModels>(DEFAULT_DEFAULTS);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [backupProgress, setBackupProgress] = useState<BackupProgressType>({ percent: 0, message: '' });
  const [isBackupActive, setIsBackupActive] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupSuccess, setBackupSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!isOpen) return;
    const registry = loadRegistry();
    setProviders(registry.providers || []);
    const primary = pickPrimaryProvider(registry.providers || []);
    setApiKey(primary?.apiKey || '');
    setShowKey(false);
    setDefaults(normalizeDefaults(registry.defaults, registry.imageModels, registry.textModels));
    setError(null);
    setSuccess(null);
    setBackupError(null);
    setBackupSuccess(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const { imageModels, textModels } = useMemo(() => deriveImageAndTextModels(providers), [providers]);
  const primaryProvider = useMemo(() => pickPrimaryProvider(providers), [providers]);
  const hasKey = Boolean(primaryProvider?.apiKey.trim());

  const saveRegistryState = (nextProviders: ProviderConfig[], nextDefaults: DefaultModels): DefaultModels => {
    const derived = deriveImageAndTextModels(nextProviders);
    const normalized = normalizeDefaults(nextDefaults, derived.imageModels, derived.textModels);
    saveRegistry({
      providers: nextProviders,
      imageModels: derived.imageModels,
      textModels: derived.textModels,
      defaults: normalized,
    });
    syncDynamicModelExports();
    window.dispatchEvent(new Event('nova-model-registry-updated'));
    onApiKeyChange?.(hasAnyApiKey());
    setProviders(nextProviders);
    setDefaults(normalized);
    setError(null);
    setSuccess(t('settings.saved'));
    return normalized;
  };

  const handleSaveApiKey = () => {
    const baseProviders = providers.length > 0 ? providers : (loadRegistry().providers || []);
    const primary = pickPrimaryProvider(baseProviders);
    const trimmed = apiKey.trim();
    if (!primary) return;
    const nextProviders = baseProviders.map((provider) => (
      provider.id === primary.id ? { ...provider, apiKey: trimmed } : provider
    ));
    saveRegistryState(nextProviders, defaults);
    setApiKey(trimmed);
  };

  const handleSaveDefaults = () => {
    saveRegistryState(providers, defaults);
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
      setIsBackupActive(false);
      setTimeout(() => window.location.reload(), 2000);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : t('settings.importFailed'));
      setIsBackupActive(false);
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleImport(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const textRoleRows: Array<{ task: TextDefaultTask; label: string }> = [
    { task: 'reversePrompt', label: t('settings.defaultReversePrompt') },
    { task: 'agent', label: t('settings.defaultAgent') },
    { task: 'videoUnderstanding', label: t('settings.defaultVideoUnderstanding') },
    { task: 'promptOptimize', label: t('settings.defaultPromptOptimize') },
    { task: 'layoutSpec', label: t('settings.defaultLayoutSpec') },
    { task: 'imageDescribe', label: t('settings.defaultImageDescribe') },
    { task: 'sliceDecomposition', label: t('settings.defaultSliceDecomposition') },
    { task: 'sliceReconstruct', label: t('settings.defaultSliceReconstruct') },
  ];
  const completeImageOptions = modelPickerOptions(imageModels.filter(isCompleteImageModel));
  const completeTextOptions = modelPickerOptions(textModels.filter(isCompleteTextModel));
  const sliceCapableImageOptions = modelPickerOptions(
    imageModels.filter((model) => isCompleteImageModel(model) && isSliceCapableImageModel(model)),
  );
  const imageModelPlaceholder = completeImageOptions.length > 0 ? undefined : t('settings.defaultsNeedKey');
  const textModelPlaceholder = completeTextOptions.length > 0 ? undefined : t('settings.defaultsNeedKey');
  const sliceModelPlaceholder = sliceCapableImageOptions.length > 0 ? undefined : t('settings.defaultsNeedKey');

  const getRoleEfforts = (model: TextModelConfig | undefined) =>
    model ? getAgentReasoningEfforts(model.protocol, model.modelId, model.reasoningEfforts) : [];

  const renderTextRoleRow = (row: { task: TextDefaultTask; label: string }) => {
    const model = textModels.find((item) => item.id === defaults[row.task]);
    const efforts = getRoleEfforts(model);
    const effortOptions = efforts.length === 0
      ? [{ value: '', label: t('agent.effortDefault') }]
      : efforts.map((effort) => ({ value: effort, label: t(EFFORT_KEYS[effort]) }));
    const effortValue = !model || efforts.length === 0
      ? ''
      : (resolveAgentReasoningEffort(
          model.protocol,
          model.modelId,
          defaults.reasoningEfforts?.[row.task] ?? TASK_REASONING_FALLBACKS[row.task] ?? 'medium',
          model.reasoningEfforts,
        ) ?? '');
    const handleEffortChange = (value: string) => {
      if (!value) return;
      setDefaults((prev) => ({ ...prev, reasoningEfforts: { ...prev.reasoningEfforts, [row.task]: value as AgentReasoningEffort } }));
    };
    return (
      <div key={row.task} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[9.5rem_minmax(0,1fr)_7.5rem]">
        <label className="col-span-2 truncate text-xs text-muted-foreground sm:col-span-1">{row.label}</label>
        <Select ariaLabel={row.label} value={defaults[row.task]} placeholder={textModelPlaceholder} onValueChange={(value) => setDefaults(prev => {
          const nextModel = textModels.find(item => item.id === value);
          const effort = nextModel && resolveAgentReasoningEffort(
            nextModel.protocol,
            nextModel.modelId,
            prev.reasoningEfforts?.[row.task] ?? TASK_REASONING_FALLBACKS[row.task] ?? 'medium',
            nextModel.reasoningEfforts,
          );
          return { ...prev, [row.task]: value, reasoningEfforts: { ...prev.reasoningEfforts, [row.task]: effort || undefined } };
        })} options={completeTextOptions} />
        <Select ariaLabel={`${row.label} · ${t('agent.reasoningEffortTitle')}`} value={effortValue} onValueChange={handleEffortChange} options={effortOptions} disabled={efforts.length === 0} />
      </div>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open, eventDetails) => {
      if (!open) {
        if (isBackupActive) {
          eventDetails.cancel();
          return;
        }
        onClose();
      }
    }}>
      <DialogContent className="nova-settings-dialog flex max-h-[100dvh] flex-col overflow-hidden p-0 pt-0 gap-0 sm:max-h-[88vh] sm:max-w-[640px]">
        <DialogHeader className="px-5 pt-5 pb-2 sm:px-6">
          <DialogTitle className="text-lg font-semibold">{t('settings.title')}</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={value => setTab(value as SettingsPane)} className="min-h-0 flex-1 gap-0">
          <TabsList className="w-full shrink-0 justify-start gap-1 rounded-none border-b border-border bg-transparent h-auto px-3 sm:px-5 pt-1">
            <TabsTrigger value="api" className={SETTINGS_TAB_CLASS}>
              <KeyRound className="w-4 h-4" />
              {t('settings.tabApi')}
            </TabsTrigger>
            <TabsTrigger value="defaults" className={SETTINGS_TAB_CLASS}>
              <SlidersHorizontal className="w-4 h-4" />
              {t('settings.tabDefaults')}
            </TabsTrigger>
            <TabsTrigger value="backup" className={SETTINGS_TAB_CLASS}>
              <Database className="w-4 h-4" />
              {t('settings.tabBackup')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="api" className="mt-0 min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
            {error && <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            {success && <div role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">{success}</div>}

            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="mb-1 flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <KeyRound className="size-4 text-primary" />
                  {t('provider.apiKey')}
                </h3>
                <span className={hasKey
                  ? 'rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-500'
                  : 'rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground'}>
                  {hasKey ? t('settings.apiConfigured') : t('settings.apiNotConfigured')}
                </span>
              </div>
              <p className="mb-4 text-xs leading-relaxed text-muted-foreground">{t('settings.apiDesc')}</p>
              <label htmlFor="settings-api-key" className="mb-1.5 block text-xs text-muted-foreground">{t('provider.apiKey')}</label>
              <div className="relative">
                <input
                  id="settings-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={event => { setApiKey(event.target.value); setSuccess(null); }}
                  placeholder={t('settings.apiKeyPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  className="nova-field h-10 w-full px-3 pr-10 text-sm"
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  onClick={() => setShowKey(prev => !prev)}
                  aria-label={showKey ? t('settings.hideApiKey') : t('settings.showApiKey')}
                  title={showKey ? t('settings.hideApiKey') : t('settings.showApiKey')}
                >
                  {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </section>

            <div className="flex justify-end">
              <Button onClick={handleSaveApiKey} className="gap-2">
                <Save className="w-4 h-4" />
                {t('settings.saveSettings')}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="defaults" className="mt-0 min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
            <p className="text-xs leading-relaxed text-muted-foreground">{t('settings.defaultsDesc')}</p>
            {error && <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            {success && <div role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">{success}</div>}

            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h4 className="mb-3 text-sm font-semibold text-foreground">{t('settings.defaultImageSection')}</h4>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">{t('settings.defaultTextToImage')}</label>
                  <Select value={defaults.textToImage} placeholder={imageModelPlaceholder} onValueChange={(value) => setDefaults((prev) => ({ ...prev, textToImage: value }))} options={completeImageOptions} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">{t('settings.defaultImageToImage')}</label>
                  <Select value={defaults.imageToImage} placeholder={imageModelPlaceholder} onValueChange={(value) => setDefaults((prev) => ({ ...prev, imageToImage: value }))} options={completeImageOptions} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">{t('settings.defaultSliceImageEdit')}</label>
                  <Select value={defaults.sliceImageEdit} placeholder={sliceModelPlaceholder} onValueChange={(value) => setDefaults((prev) => ({ ...prev, sliceImageEdit: value }))} options={sliceCapableImageOptions} />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h4 className="mb-3 text-sm font-semibold text-foreground">{t('settings.defaultTextSection')}</h4>
              <div className="space-y-3">{textRoleRows.map(renderTextRoleRow)}</div>
            </section>

            <div className="flex justify-end">
              <Button onClick={handleSaveDefaults} className="gap-2">
                <Save className="w-4 h-4" />
                {t('settings.saveSettings')}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="backup" className="mt-0 min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
            <p className="text-xs leading-relaxed text-muted-foreground">{t('settings.backupDesc')}</p>
            <BackupProgress percent={backupProgress.percent} message={backupProgress.message} isActive={isBackupActive} />

            {backupSuccess && !isBackupActive && (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4">
                <CheckCircle2 className="mt-0.5 w-5 h-5 flex-shrink-0 text-emerald-500" />
                <p className="text-sm text-emerald-700 dark:text-emerald-300">{backupSuccess}</p>
              </div>
            )}
            {backupError && !isBackupActive && (
              <div className="flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/10 p-4">
                <XCircle className="mt-0.5 w-5 h-5 flex-shrink-0 text-destructive" />
                <p className="break-all text-sm text-destructive">{backupError}</p>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
                <div className="flex items-start gap-3">
                  <Download className="mt-0.5 w-5 h-5 text-primary" />
                  <h4 className="font-medium">{t('settings.exportTitle')}</h4>
                </div>
                <div className="mt-auto grid gap-2">
                  <Button onClick={() => void handleExport(false)} disabled={isBackupActive} className="gap-2 justify-center">
                    <Download className="w-4 h-4" />
                    {t('settings.exportFull')}
                  </Button>
                  <Button onClick={() => void handleExport(true)} disabled={isBackupActive} variant="outline" className="gap-2 justify-center whitespace-normal">
                    <Download className="w-4 h-4" />
                    {t('settings.exportConfigOnly')}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
                <div className="flex items-start gap-3">
                  <Upload className="mt-0.5 w-5 h-5 text-primary" />
                  <h4 className="font-medium">{t('settings.importTitle')}</h4>
                </div>
                <p className="text-xs text-muted-foreground"><span className="font-medium text-destructive">{t('settings.importDescWarning')}</span></p>
                <input ref={fileInputRef} type="file" accept=".zip" onChange={handleFileSelect} className="hidden" />
                <Button onClick={() => fileInputRef.current?.click()} disabled={isBackupActive} variant="outline" className="mt-auto gap-2 justify-center">
                  <Upload className="w-4 h-4" />
                  {t('settings.selectBackupFile')}
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
