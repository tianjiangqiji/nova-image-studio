'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AudioLines, Check, ChevronDown, Download, Film, FolderOpen, ImagePlus, Images, Loader2, Mic, Plus, RotateCcw, Save, Settings2, Sparkles, UserRound, Video, Wand2, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import { AgentAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { PluginJobProgressPanel } from '@/components/plugin/PluginJobProgressPanel';
import { PluginPicker } from '@/components/plugin/PluginPicker';
import { SchemaToolbar } from '@/components/plugin/SchemaToolbar';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { addImageAsset, deleteAsset, getAssetBlob, getAssetFileExtension, getAssetThumbnailBlob, listAssets, touchAsset, updateImageAsset, type DigitalHumanProfile, type ImageAsset } from '@/lib/asset-store';
import { compressImageToWebp } from '@/lib/image-compress';
import { useI18n } from '@/lib/i18n';
import {
  DEFAULT_SPEECH_SETTINGS, MAX_SPEECH_SECONDS, SPEECH_SETTINGS_KEY, buildDigitalHumanPrompt,
  configuredDigitalHumanTextModel, digitalHumanDurationError, digitalHumanDurationOptions, digitalHumanMediaDurationLimit, digitalHumanSlots,
  digitalHumanTemplates, digitalHumanText, digitalHumanVariants, fitDigitalHumanDuration,
  generateDigitalHumanScript, loadSpeechSettings, prepareSpeechClip, synthesizeDigitalHumanSpeech,
  type DigitalHumanMode, type DigitalHumanStyle, type DigitalHumanVariant, type SpeechClip, type SpeechSettings,
} from '@/lib/digital-human-client';
import { getPluginCredential, getCredentialVersion, getPluginRegistrySnapshot, getPluginRegistryServerSnapshot, loadPluginRegistry, subscribePluginCredentials, subscribePluginRegistry } from '@/lib/plugin-registry-client';
import {
  buildScope, checkSubmittable, coerceFacets, coerceFieldValues, estimateCost, findModel, getVideoPlugins, isAdvancedField, isFieldVisible, localizePlugin,
  summarizeSchemaParams, type FieldValues, type MediaKind, type VideoInstalledPlugin,
} from '@/lib/plugin-schema';
import { describeRejections, getAcceptAttribute, getMediaConfig, selectFiles } from '@/lib/plugin-media-config';
import { getPluginJobsServerSnapshot, getPluginJobsSnapshot, isActivePluginJob, primaryAsset, subscribePluginJobs, updatePluginJob, type DigitalHumanDraft, type PluginJob } from '@/lib/plugin-job-store';
import { startPluginJob, type PendingMedia } from '@/lib/plugin-upload-runner';
import { readMediaDuration } from '@/components/canvas/lib/media-storage';
import { ClipPlayer, VoiceStudio, voiceTranscript } from './VoiceStudio';
import styles from './digital-human-workspace.module.css';

export interface DigitalHumanWorkspaceProps {
  active: boolean;
  initialJob?: PluginJob | null;
  onJobChange?: (id: string | undefined) => void;
  initialProfile?: ImageAsset | null;
  onConfigureCredential: () => void;
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

interface SelectedMedia {
  id: string;
  file: File;
  url: string;
  kind: 'images' | 'videos';
  duration?: number;
}

type DialogName = 'profiles' | 'saveProfile' | 'voice' | 'audio' | 'speechSettings' | 'tone' | 'brief';
type Selection = { pluginId: string; variantKey: string; fields: FieldValues };

function profileMetadata(asset: ImageAsset): DigitalHumanProfile | undefined {
  if (asset.digitalHuman) return asset.digitalHuman;
  if (!asset.tags.some(tag => ['数字人形象', '数字人', 'Digital human profile'].includes(tag))) return;
  try {
    const value = JSON.parse(asset.note) as Partial<DigitalHumanProfile>;
    if (value.style && ['brand', 'sales', 'knowledge'].includes(value.style) && Array.isArray(value.extraPortraits)) {
      return { style: value.style, extraPortraits: value.extraPortraits.filter(item => typeof item === 'string'), voice: typeof value.voice === 'string' ? value.voice : '' };
    }
  } catch {
    return;
  }
}

function ProfileCover({ asset }: { asset: ImageAsset }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let disposed = false;
    let objectUrl = '';
    void getAssetThumbnailBlob(asset).then(blob => {
      if (!blob || disposed) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset]);
  return url ? <img src={url} alt="" className={styles.profileCover} /> : <UserRound className={styles.profileCover} />;
}

function preferredVariant(plugin: VideoInstalledPlugin, variants: DigitalHumanVariant[]) {
  const compatibleAudio = variants.filter(variant => digitalHumanSlots(plugin, variant.facets, variant.fields).audios);
  const choices = compatibleAudio.length ? compatibleAudio : variants;
  return choices.find(variant => variant.facets.resolution === '720P') ?? choices[0];
}

export function DigitalHumanWorkspace({ active, initialJob = null, initialProfile = null, onJobChange, onConfigureCredential, showToast }: DigitalHumanWorkspaceProps) {
  const { locale } = useI18n();
  const line = (zh: string, en: string) => digitalHumanText(zh, en, locale);
  const registry = useSyncExternalStore(subscribePluginRegistry, getPluginRegistrySnapshot, getPluginRegistryServerSnapshot);
  useSyncExternalStore(subscribePluginCredentials, getCredentialVersion, () => 0);
  const jobs = useSyncExternalStore(subscribePluginJobs, getPluginJobsSnapshot, getPluginJobsServerSnapshot);
  const [registryLoaded, setRegistryLoaded] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [files, setFiles] = useState<SelectedMedia[]>([]);
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [profile, setProfile] = useState('');
  const [voice, setVoice] = useState('');
  const [style, setStyle] = useState<DigitalHumanStyle>('brand');
  const [mode, setMode] = useState<DigitalHumanMode>('video');
  const [script, setScript] = useState(() => line('大家好，我是你的数字分身。让我们用一张照片、一段声音，把每一个好点子变成精彩视频。', 'Hello, I am your digital presenter. Let us turn every great idea into an engaging video with a photo and a voice.'));
  const [brief, setBrief] = useState('');
  const [duration, setDuration] = useState(15);
  const [speechSettings, setSpeechSettings] = useState<SpeechSettings>(loadSpeechSettings);
  const [speechDraft, setSpeechDraft] = useState<SpeechSettings>(DEFAULT_SPEECH_SETTINGS);
  const [speech, setSpeech] = useState<{ voice: string; script: string; tone: string; clip: SpeechClip; restored?: boolean }>();
  const [recording, setRecording] = useState<{ assetId: string; name: string; text: string; clip: SpeechClip }>();
  const [tone, setTone] = useState('');
  const [dialog, setDialog] = useState<DialogName>();
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [busy, setBusy] = useState<'media' | 'script' | 'profile' | 'speech' | 'restore' | 'generate' | 'save' | undefined>();
  const [error, setError] = useState('');
  const [jobId, setJobId] = useState<string>();
  const [localPreview, setLocalPreview] = useState<{ assetId: string; url: string }>();
  const [failedVideoUrl, setFailedVideoUrl] = useState('');
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const mediaUrls = useRef(new Set<string>());
  const request = useRef<AbortController | null>(null);
  const restoredInitial = useRef<PluginJob | null>(null);
  const appliedProfile = useRef<ImageAsset | null>(null);

  const groups = useMemo(() => !active ? [] : getVideoPlugins(registry.plugins).map(plugin => {
    const localized = localizePlugin(plugin, locale);
    const variants = digitalHumanVariants(localized);
    const modelSelector = {
      ...localized.uiSchema.modelSelector,
      variants: variants.map(item => ({ ...item.facets, model: item.model })),
    };
    return { plugin: { ...localized, uiSchema: { ...localized.uiSchema, modelSelector } }, variants };
  }).filter(group => group.variants.length), [active, registry.plugins, locale]);
  const group = groups.find(item => item.plugin.id === selection?.pluginId)
    ?? groups.find(item => getPluginCredential(item.plugin).apiKey) ?? groups[0];
  const plugin = group?.plugin;
  const variant = group && (group.variants.find(item => item.key === selection?.variantKey) ?? preferredVariant(group.plugin, group.variants));
  const overrides = selection?.variantKey === variant?.key ? selection?.fields : undefined;
  const rawFields = plugin && variant ? coerceFieldValues(plugin.uiSchema, variant.facets, { ...variant.fields, ...overrides }) : {};
  const durationOptions = plugin && variant ? digitalHumanDurationOptions(plugin, variant, rawFields) : [];
  const targetDuration = durationOptions.length && !durationOptions.includes(duration)
    ? durationOptions.find(value => value >= duration) ?? durationOptions[durationOptions.length - 1] : duration;
  const maxDuration = durationOptions[durationOptions.length - 1] ?? MAX_SPEECH_SECONDS;
  const credential = plugin ? getPluginCredential(plugin) : { apiKey: '', baseUrl: '' };
  const portraits = files.filter(item => item.kind === 'images');
  const videos = files.filter(item => item.kind === 'videos');
  const recordings = assets.filter(asset => asset.kind === 'audio' || asset.mimeType.startsWith('audio/'));
  const voices = recordings.filter(asset => voiceTranscript(asset));
  const profiles = assets.filter(asset => profileMetadata(asset));
  const sample = voices.find(asset => asset.id === voice);
  const voiceKey = speechSettings.protocol === 'preset' ? `preset:${speechSettings.model}:${speechSettings.voice}` : voice;
  const currentSpeech = speech && (speech.restored || speech.voice === voiceKey) && speech.script === script.trim() ? speech : undefined;
  const clip = mode === 'voice' ? currentSpeech?.clip : mode === 'audio' ? recording?.clip : undefined;
  const seconds = clip && durationOptions.length ? fitDigitalHumanDuration(clip.duration, durationOptions) : targetDuration;
  const prompt = buildDigitalHumanPrompt(style, script.trim(), mode, videos.length > 0, locale);
  const durationField = plugin?.uiSchema.fields.find(field => field.key === variant?.durationKey);
  const secondsValue = durationField?.options?.find(option => Number(option.value) === seconds)?.value ?? seconds;
  const fields = variant ? { ...rawFields, [variant.promptKey]: prompt, ...(variant.durationKey ? { [variant.durationKey]: secondsValue } : {}) } : {};
  const slots = plugin && variant ? digitalHumanSlots(plugin, variant.facets, fields) : {};
  const scope = buildScope(variant?.facets ?? {}, fields);
  const audioLimits = slots.audios && digitalHumanMediaDurationLimit(slots.audios.field, scope);
  const maxAudioDuration = Math.min(MAX_SPEECH_SECONDS, maxDuration, audioLimits?.maxSeconds ?? Infinity, audioLimits?.maxTotalSeconds ?? Infinity);
  const cost = plugin && variant ? estimateCost(plugin, variant.model, fields, variant.facets) : null;
  const currency = plugin && variant ? findModel(plugin, variant.model)?.price?.currency ?? 'CNY' : 'CNY';
  const histories = jobs.filter(job => job.digitalHuman || job.modelLabel?.startsWith('数字人 ·'));
  const currentJob = histories.find(job => job.id === jobId) ?? histories[0];
  useEffect(() => { onJobChange?.(currentJob?.id); }, [currentJob?.id, onJobChange]);
  const output = currentJob && primaryAsset(currentJob);
  const localAssetId = currentJob?.digitalHuman?.localAssetId;
  const localVideo = localPreview?.assetId === localAssetId ? localPreview?.url ?? '' : '';
  const videoError = Boolean(failedVideoUrl && failedVideoUrl === (localVideo || output?.url));
  const templates = digitalHumanTemplates(locale);
  const modes = [
    { value: 'video' as const, label: line('视频直出', 'Direct video'), description: line('由视频模型生成口播', 'Video model voices the script'), icon: Video },
    { value: 'voice' as const, label: line('AI 配音', 'AI voiceover'), description: line('克隆声音或预设音色', 'Clone a voice or use a preset'), icon: AudioLines },
    { value: 'audio' as const, label: line('录音口播', 'Recorded speech'), description: line('录制或上传原声', 'Record or upload your voice'), icon: Mic },
  ];
  const modeLabel = modes.find(item => item.value === mode)?.label ?? mode;
  const trackName = mode === 'audio' ? recording?.name : speechSettings.protocol === 'preset' ? speechSettings.voice : sample?.name;

  const reloadAssets = useCallback(async () => {
    const items = await listAssets();
    setAssets(items.filter((asset): asset is ImageAsset => asset.kind !== 'text'));
  }, []);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    void loadPluginRegistry().then(() => { if (!disposed) setRegistryLoaded(true); });
    void listAssets().then(items => {
      if (!disposed) setAssets(items.filter((asset): asset is ImageAsset => asset.kind !== 'text'));
    });
    return () => { disposed = true; };
  }, [active]);
  useEffect(() => {
    const urls = mediaUrls.current;
    return () => {
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let url = '';
    if (localAssetId) void getAssetBlob(localAssetId).then(blob => {
      if (!blob || disposed) return;
      url = URL.createObjectURL(blob);
      setLocalPreview({ assetId: localAssetId, url });
    });
    return () => {
      disposed = true;
      if (url) {
        URL.revokeObjectURL(url);
        setLocalPreview(undefined);
      }
    };
  }, [active, localAssetId]);

  function report(cause: unknown, fallback: string) {
    const message = cause instanceof Error ? cause.message : fallback;
    setError(message);
    showToast(message, 'error');
  }

  async function prepareMedia(file: File, kind: SelectedMedia['kind']): Promise<SelectedMedia> {
    const url = URL.createObjectURL(file);
    mediaUrls.current.add(url);
    return { id: nanoid(), file, url, kind, duration: kind === 'videos' ? await readMediaDuration(url, 'videos') : undefined };
  }

  function replaceFiles(next: SelectedMedia[]) {
    setFiles(previous => {
      for (const item of previous) {
        if (next.includes(item)) continue;
        URL.revokeObjectURL(item.url);
        mediaUrls.current.delete(item.url);
      }
      return next;
    });
  }

  async function addFiles(incoming: File[], kind: SelectedMedia['kind']) {
    if (!incoming.length) return;
    setError('');
    setBusy('media');
    try {
      const limit = kind === 'images' ? slots.images?.maxCount ?? (plugin ? 0 : 4) : slots.videos?.maxCount ?? 0;
      const count = files.filter(item => item.kind === kind).length;
      const result = selectFiles(kind, incoming, limit - count);
      const rejection = describeRejections(kind, result);
      if (rejection) showToast(rejection, 'info');
      const accepted = await Promise.all(result.accepted.map(file => prepareMedia(file, kind)));
      if (accepted.length) {
        setFiles(previous => [...previous, ...accepted]);
        if (kind === 'images') setProfile('');
      }
    } catch (cause) {
      report(cause, line('读取素材失败。', 'Could not read media.'));
    } finally {
      setBusy(undefined);
    }
  }

  async function importImages(items: ImageAsset[]) {
    const incoming: File[] = [];
    try {
      for (const asset of items) {
        const blob = await getAssetBlob(asset.id);
        if (!blob) throw new Error(line(`素材「${asset.name}」已丢失。`, `The asset "${asset.name}" is missing.`));
        incoming.push(new File([blob], asset.name.includes('.') ? asset.name : `${asset.name}.${getAssetFileExtension(asset.mimeType)}`, { type: asset.mimeType }));
        void touchAsset(asset.id);
      }
      await addFiles(incoming, 'images');
    } catch (cause) {
      report(cause, line('读取素材失败。', 'Could not read media.'));
    }
  }

  function removeFile(item: SelectedMedia) {
    URL.revokeObjectURL(item.url);
    mediaUrls.current.delete(item.url);
    setFiles(previous => previous.filter(file => file.id !== item.id));
    if (item.kind === 'images') setProfile('');
    setError('');
  }

  function selectPlugin(pluginId: string) {
    const nextGroup = groups.find(item => item.plugin.id === pluginId);
    if (!nextGroup) return;
    const next = preferredVariant(nextGroup.plugin, nextGroup.variants);
    setSelection({ pluginId, variantKey: next.key, fields: {} });
    setError('');
  }

  function changeFacet(key: string, value: string | number) {
    if (!group || !variant) return;
    const schema = group.plugin.uiSchema;
    const facets = coerceFacets(schema, { ...variant.facets, [key]: value });
    const next = group.variants.find(item => schema.modelSelector.facets.every(facet => item.facets[facet.key] === facets[facet.key]));
    if (!next || next.key === variant.key) return;
    setSelection({ pluginId: group.plugin.id, variantKey: next.key, fields: overrides ?? {} });
    setError('');
  }

  function changeField(key: string, value: FieldValues[string]) {
    if (!plugin || !variant) return;
    if (key === variant.durationKey) setDuration(Number(value));
    else setSelection({ pluginId: plugin.id, variantKey: variant.key, fields: { ...overrides, [key]: value } });
    setError('');
  }

  async function selectProfile(asset: ImageAsset) {
    const metadata = profileMetadata(asset);
    if (!metadata) return;
    setBusy('profile');
    setError('');
    try {
      const restored = await Promise.all([asset.id, ...metadata.extraPortraits].map(async id => {
        const blob = await getAssetBlob(id);
        if (!blob) throw new Error(line('形象照片已丢失，请重新选择。', 'A portrait is missing. Please choose another profile.'));
        return new File([blob], `portrait.${getAssetFileExtension(blob.type)}`, { type: blob.type });
      }));
      const next = await Promise.all(restored.map(file => prepareMedia(file, 'images')));
      replaceFiles([...next, ...videos]);
      setProfile(asset.id);
      setStyle(metadata.style);
      setVoice(metadata.voice);
      if (metadata.voice) setMode('voice');
      setSpeech(undefined);
      setRecording(undefined);
      setDialog(undefined);
      void touchAsset(asset.id);
      if (metadata.voice && !(await getAssetBlob(metadata.voice))) {
        showToast(line('原绑定声音不可用，请重新选择声音样本。', 'The linked voice is unavailable. Choose another sample.'), 'info');
      }
    } catch (cause) {
      report(cause, line('形象读取失败。', 'Could not load the profile.'));
    } finally {
      setBusy(undefined);
    }
  }

  async function saveProfile() {
    if (!portraits.length || !profileName.trim()) return;
    setBusy('profile');
    const created: string[] = [];
    try {
      const existing = profiles.find(asset => asset.id === profile);
      if (existing) {
        await updateImageAsset(existing.id, {
          name: profileName, digitalHuman: { ...profileMetadata(existing)!, style, voice },
        });
      } else {
        for (const portrait of portraits.slice(1)) {
          const asset = await addImageAsset({
            blob: portrait.file, name: portrait.file.name, sourceKind: 'upload',
            sourceLabel: line('数字人形象', 'Digital human profile'), tags: ['角色'],
          });
          created.push(asset.id);
        }
        const saved = await addImageAsset({
          blob: portraits[0].file, name: profileName, sourceKind: 'upload',
          sourceLabel: line('数字人形象', 'Digital human profile'), tags: ['数字人'],
          digitalHuman: { style, extraPortraits: [...created], voice },
        });
        setProfile(saved.id);
      }
      await reloadAssets();
      setDialog(undefined);
      showToast(line('形象已保存到本机素材库。', 'Profile saved to your local library.'), 'success');
    } catch (cause) {
      await Promise.allSettled(created.map(id => deleteAsset(id)));
      report(cause, line('形象保存失败。', 'Could not save the profile.'));
    } finally {
      setBusy(undefined);
    }
  }

  async function writeScript() {
    if (!configuredDigitalHumanTextModel()) {
      setDialog(undefined);
      onConfigureCredential();
      showToast(line('请先在设置中配置文本模型。', 'Configure a text model in settings first.'), 'info');
      return;
    }
    if (!brief.trim()) {
      setDialog('brief');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setDialog(undefined);
    setBusy('script');
    setError('');
    try {
      const result = await generateDigitalHumanScript({ style, brief: brief.trim(), script, duration: targetDuration, locale, signal: controller.signal });
      setScript(result);
      setSpeech(undefined);
      showToast(line('AI 口播文案已生成。', 'AI script generated.'), 'success');
    } catch (cause) {
      if (!controller.signal.aborted) report(cause, line('口播生成失败。', 'Could not generate the script.'));
    } finally {
      if (request.current === controller) request.current = null;
      setBusy(undefined);
    }
  }

  function openSpeechSettings() {
    setSpeechDraft(speechSettings);
    setDialog('speechSettings');
  }

  function saveSpeechSettings() {
    const next = { ...speechDraft, model: speechDraft.model.trim(), voice: speechDraft.voice.trim(), apiKey: speechDraft.apiKey.trim(), baseUrl: speechDraft.baseUrl.trim().replace(/\/+$/, '') };
    try {
      localStorage.setItem(SPEECH_SETTINGS_KEY, JSON.stringify(next));
      setSpeechSettings(next);
      setSpeech(undefined);
      setDialog(undefined);
      showToast(line('语音设置已保存。', 'Speech settings saved.'), 'success');
    } catch (cause) {
      report(cause, line('保存语音设置失败。', 'Could not save speech settings.'));
    }
  }

  function startVoiceover() {
    if (!script.trim()) {
      setError(line('请先填写口播文案。', 'Write a script first.'));
      return;
    }
    const access = speechSettings.usePluginCredential ? credential : speechSettings;
    if (!speechSettings.model || !access.apiKey || !access.baseUrl || (speechSettings.protocol === 'preset' && !speechSettings.voice)) {
      openSpeechSettings();
      return;
    }
    if (speechSettings.protocol === 'reference' && !sample) {
      setDialog('voice');
      return;
    }
    setDialog('tone');
  }

  async function generateSpeech() {
    setDialog(undefined);
    setBusy('speech');
    setError('');
    const controller = new AbortController();
    request.current = controller;
    try {
      const audio = speechSettings.protocol === 'reference' && sample ? await getAssetBlob(sample.id) : undefined;
      if (speechSettings.protocol === 'reference' && (!audio || !sample)) throw new Error(line('本机声音样本已丢失。', 'Your local voice sample is missing.'));
      const synthesized = await synthesizeDigitalHumanSpeech(script.trim(), speechSettings, credential, tone.trim(),
        audio && sample ? { audio, text: voiceTranscript(sample) } : undefined, controller.signal);
      const name = trackName || line('数字人配音', 'Digital human voiceover');
      const prepared = await prepareSpeechClip(synthesized, name, false);
      setSpeech({ voice: voiceKey, script: script.trim(), tone: tone.trim(), clip: prepared });
      await addImageAsset({
        blob: prepared.file, name: `${name} · ${script.trim().slice(0, 24)}`, prompt: script.trim(),
        sourceKind: 'manual', sourceLabel: line('数字人配音', 'Digital human voiceover'), tags: ['配音'],
      });
      await reloadAssets();
      showToast(line('配音已生成，可以试听。', 'Voiceover generated. Listen to the preview.'), 'success');
    } catch (cause) {
      if (!controller.signal.aborted) report(cause, line('配音生成失败。', 'Voice synthesis failed.'));
    } finally {
      if (request.current === controller) request.current = null;
      setBusy(undefined);
    }
  }

  const restoreJob = async (job: PluginJob) => {
    setJobId(job.id);
    const draft = job.digitalHuman?.draft;
    if (!draft) {
      showToast(line('该历史记录没有保存输入素材。', 'This history entry has no saved input media.'), 'info');
      return;
    }
    setBusy('restore');
    setError('');
    try {
      const restored = await Promise.all(draft.inputs.map(async item => {
        const blob = await getAssetBlob(item.id);
        if (!blob) throw new Error(line(`缺失历史素材「${item.name}」。`, `The historical asset "${item.name}" is missing.`));
        const kind: MediaKind = item.kind ?? (blob.type.startsWith('audio/') ? 'audios' : blob.type.startsWith('video/') ? 'videos' : 'images');
        return { kind, file: new File([blob], item.name, { type: blob.type }) };
      }));
      const restoredAudio = restored.find(item => item.kind === 'audios');
      const restoredClip = restoredAudio ? draft.audio
        ? { ...draft.audio, file: restoredAudio.file }
        : await prepareSpeechClip(restoredAudio.file, restoredAudio.file.name, false) : undefined;
      const nextFiles = await Promise.all(restored.flatMap(item => item.kind === 'audios' ? [] : [prepareMedia(item.file, item.kind)]));
      const restoredGroup = groups.find(item => item.plugin.id === job.pluginId);
      const restoredVariant = restoredGroup?.variants.find(item => item.model === job.model &&
        Object.entries(item.facets).every(([key, value]) => String(job.facets[key]) === String(value)))
        ?? restoredGroup?.variants.find(item => item.model === job.model);
      if (restoredGroup && restoredVariant) {
        setSelection({
          pluginId: restoredGroup.plugin.id, variantKey: restoredVariant.key,
          fields: Object.fromEntries(Object.entries(job.fields).filter(([key]) => key !== restoredVariant.promptKey && key !== restoredVariant.modeKey)),
        });
      }
      replaceFiles(nextFiles);
      setProfile(draft.profile);
      setVoice(draft.voice.startsWith('preset:') ? '' : draft.voice);
      setStyle(draft.style);
      setMode(draft.mode);
      setScript(draft.script);
      setBrief(draft.brief);
      setDuration(draft.duration);
      setTone(draft.tone ?? '');
      setSpeech(draft.mode === 'voice' && restoredClip ? { voice: draft.voice, script: draft.script.trim(), tone: draft.tone ?? '', clip: restoredClip, restored: true } : undefined);
      setRecording(draft.mode === 'audio' && restoredClip ? {
        assetId: draft.recordingId ?? '', name: draft.trackName ?? restoredClip.file.name,
        text: job.digitalHuman?.script ?? '', clip: restoredClip,
      } : undefined);
      showToast(restoredVariant
        ? line('历史文案和输入素材已恢复。', 'The script and input media have been restored.')
        : line('历史素材已恢复，请重新选择可用模型。', 'Historical media restored. Choose an available model.'), 'success');
    } catch (cause) {
      report(cause, line('恢复历史素材失败。', 'Could not restore the historical inputs.'));
    } finally {
      setBusy(undefined);
    }
  };

  useEffect(() => {
    if (!initialJob) {
      restoredInitial.current = null;
      return;
    }
    if (!active || !registryLoaded || restoredInitial.current === initialJob) return;
    restoredInitial.current = initialJob;
    void restoreJob(initialJob);
    // The external job is restored once; editor updates must not reapply it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, initialJob, registryLoaded]);

  useEffect(() => {
    if (!initialProfile) {
      appliedProfile.current = null;
      return;
    }
    if (!active || appliedProfile.current === initialProfile) return;
    appliedProfile.current = initialProfile;
    void selectProfile(initialProfile);
    // The profile object denotes an external selection, independent of editor state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, initialProfile]);

  const mediaCounts = {
    ...(slots.images ? { [slots.images.field.key]: portraits.length } : {}),
    ...(slots.videos ? { [slots.videos.field.key]: videos.length } : {}),
    ...(slots.audios ? { [slots.audios.field.key]: clip ? 1 : 0 } : {}),
  };
  const validation = plugin && variant ? checkSubmittable(plugin.uiSchema, variant.facets, fields, mediaCounts, locale) : null;
  const audioDurationError = clip && slots.audios ? digitalHumanDurationError(slots.audios.field, scope, [clip.duration]) : null;
  const videoDurationError = slots.videos ? digitalHumanDurationError(slots.videos.field, scope, videos.map(item => item.duration)) : null;
  const modelError = plugin && variant
    ? portraits.length > (slots.images?.maxCount ?? 0) ? line(`当前模型最多支持 ${slots.images?.maxCount ?? 0} 张人物照片。`, `This model supports up to ${slots.images?.maxCount ?? 0} portraits.`)
    : videos.length > (slots.videos?.maxCount ?? 0) ? line('参考视频超出当前模型的能力，请移除多余素材。', 'Reference videos exceed this model’s capacity. Remove the extra files.')
    : mode !== 'video' && !slots.audios ? line('当前模型不支持参考音频，请切换模式或选择其他模型。', 'This model does not support reference audio. Switch mode or choose another model.')
    : clip && durationOptions.length && clip.duration > maxDuration ? line(`音频超过模型最长 ${maxDuration} 秒。`, `Audio exceeds the model’s ${maxDuration}-second limit.`)
    : audioDurationError || videoDurationError || validation?.reason || '' : '';

  async function generate() {
    setError('');
    if (!plugin || !variant || !credential.apiKey || !credential.baseUrl) {
      onConfigureCredential();
      return;
    }
    const missing = !portraits.length ? line('请上传至少一张人物照片。', 'Upload at least one portrait.')
      : mode === 'video' && !script.trim() ? line('请填写口播文案。', 'Write a script.')
      : mode !== 'video' && !clip ? line('请先准备并试听口播音频。', 'Prepare and preview the speech audio first.')
      : modelError;
    if (missing) {
      setError(missing);
      return;
    }
    setBusy('generate');
    const inputs: DigitalHumanDraft['inputs'] = [];
    try {
      const jobKey = nanoid();
      const pending: PendingMedia[] = [
        ...portraits.map(item => ({ id: item.id, file: item.file, slot: slots.images!.field.key, kind: 'images' as const, previewUrl: item.url })),
        ...videos.map(item => ({ id: item.id, file: item.file, slot: slots.videos!.field.key, kind: 'videos' as const, previewUrl: item.url })),
        ...(clip && slots.audios ? [{ id: `audio-${jobKey}`, file: clip.file, slot: slots.audios.field.key, kind: 'audios' as const, previewUrl: '' }] : []),
      ];
      for (const item of pending) {
        const original = item.file;
        const config = getMediaConfig(item.kind);
        if (item.kind === 'images' && config.compress) item.file = (await compressImageToWebp(item.file, { maxBytes: config.maxBytes })).file;
        if (!selectFiles(item.kind, [item.file], 1).accepted.length || item.file.size > config.maxBytes) {
          throw new Error(line(`素材「${item.file.name}」不符合上传要求。`, `The asset "${item.file.name}" does not meet upload requirements.`));
        }
        const saved = await addImageAsset({
          blob: original, name: original.name, sourceKind: 'manual', sourceRef: `digital-human:${jobKey}:${item.id}`, cache: 'input',
        });
        inputs.push({ id: saved.id, name: original.name, slot: item.slot, kind: item.kind });
      }
      const text = mode === 'audio' ? recording?.text || '' : script.trim();
      const name = profiles.find(asset => asset.id === profile)?.name || line('数字人', 'Digital human');
      const job: PluginJob = {
        id: `plugin_${jobKey}`, status: 'uploading', pluginId: plugin.id, pluginName: plugin.name, pluginVersion: plugin.version,
        model: variant.model, modelLabel: `${line('数字人', 'Digital human')} · ${variant.label}`, prompt,
        facets: variant.facets, fields,
        digitalHuman: {
          title: `${name} · ${text.slice(0, 28) || trackName || modeLabel}`, script: text,
          draft: {
            mode, style, script, brief, duration: targetDuration, profile, voice: mode === 'voice' ? currentSpeech?.voice ?? voiceKey : voice,
            tone: speech?.tone, recordingId: recording?.assetId, trackName,
            audio: clip ? { duration: clip.duration, peaks: clip.peaks } : undefined, inputs,
          },
        },
        paramSummary: [{ label: line('模式', 'Mode'), value: modeLabel }, ...summarizeSchemaParams(plugin, variant.facets, fields)],
        estimatedCost: cost, currency, createdAt: new Date().toISOString(),
      };
      startPluginJob({ job, items: pending, buildPayload: () => ({
        pluginId: plugin.id, model: variant.model, apiKey: credential.apiKey, baseUrl: credential.baseUrl,
        facets: variant.facets, fields,
      }) });
      setJobId(job.id);
      showToast(line('数字人任务已提交。', 'Digital human task submitted.'), 'success');
    } catch (cause) {
      await Promise.allSettled(inputs.map(item => deleteAsset(item.id)));
      report(cause, line('任务提交失败。', 'Could not submit the task.'));
    } finally {
      setBusy(undefined);
    }
  }

  async function saveOutput() {
    if (!currentJob?.digitalHuman || !output?.url) return;
    setBusy('save');
    try {
      const response = await fetch(output.url);
      if (!response.ok) throw new Error(line('成片链接暂时不可用。', 'The generated video is currently unavailable.'));
      const blob = await response.blob();
      if (!blob.size || (blob.type && !blob.type.startsWith('video/') && blob.type !== 'application/octet-stream')) {
        throw new Error(line('链接未返回有效视频。', 'The URL did not return a video.'));
      }
      const stored = await addImageAsset({
        blob: blob.type.startsWith('video/') ? blob : blob.slice(0, blob.size, output.mime || 'video/mp4'),
        name: currentJob.digitalHuman.title, prompt: currentJob.digitalHuman.script,
        sourceKind: 'manual', sourceLabel: line('数字人成片', 'Digital human video'), sourceRef: currentJob.id, tags: ['数字人视频'],
      });
      updatePluginJob(currentJob.id, { digitalHuman: { ...currentJob.digitalHuman, localAssetId: stored.id } });
      await reloadAssets();
      showToast(line('视频已保存到素材库。', 'Video saved to your library.'), 'success');
    } catch (cause) {
      report(cause, line('无法保存视频，请尝试下载。', 'Could not save the video. Try downloading it.'));
    } finally {
      setBusy(undefined);
    }
  }

  if (!active) return null;

  const blocked = Boolean(busy);
  const hasVideo = Boolean(localVideo || output?.url);
  const audioSupported = !plugin || Boolean(slots.audios);
  const imageLimit = slots.images?.maxCount ?? (plugin ? 0 : 4);
  const parameters = plugin && variant ? plugin.uiSchema.fields.filter(field =>
    field.type !== 'media' && !isAdvancedField(field) && field.key !== plugin.uiSchema.upgrade?.idField &&
    field.key !== variant.promptKey && field.key !== variant.modeKey && isFieldVisible(field, scope)) : [];
  const choices = parameters.filter(field => field.type === 'select' || field.type === 'select-grid');
  const extraFields = parameters.filter(field => field.type !== 'select' && field.type !== 'select-grid');
  const aspect = choices.find(field => /^(aspectRatio|aspect_ratio|ratio)$/i.test(field.key));
  const ratio = aspect && String(fields[aspect.key]).match(/^(\d+):(\d+)$/);
  const previewRatio = ratio ? Number(ratio[1]) / Number(ratio[2]) : 9 / 16;
  const statusName = (job: PluginJob) => job.status === 'completed' ? line('已完成', 'Completed') : job.status === 'failed' ? line('失败', 'Failed') : line('进行中', 'In progress');
  return (
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <div className={styles.headingActions}>
          <h1>{line('数字人工作台', 'Digital Human Studio')}</h1>
          <Button size="sm" variant="outline" disabled={blocked || !portraits.length} onClick={() => {
            setProfileName(profiles.find(asset => asset.id === profile)?.name ?? ''); setDialog('saveProfile');
          }}><Save />{line('保存形象', 'Save profile')}</Button>
          <Button size="sm" variant="outline" onClick={() => { setDialog('profiles'); void reloadAssets(); }}><FolderOpen />{line('我的形象', 'My profiles')}</Button>
        </div>
        {plugin && variant && (
          <fieldset className={`${styles.headingModels} studio-pill-controls`} disabled={blocked} aria-label={line('生成设置', 'Generation settings')}>
            <PluginPicker compact plugins={groups.map(item => item.plugin)} activeId={plugin.id} onSelect={selectPlugin} />
            <SchemaToolbar
              compact
              className="contents"
              plugin={plugin}
              facets={variant.facets}
              fields={fields}
              model={variant.model}
              entries={[
                ...plugin.uiSchema.modelSelector.facets.map((facet, index) => index === 0 ? '$model' : `$${facet.key}`),
                ...choices.map(field => field.key),
              ]}
              lockedField={clip ? variant.durationKey : undefined}
              onFacetChange={changeFacet}
              onFieldChange={changeField}
            />
          </fieldset>
        )}
      </header>
      <div className={styles.workspaceGrid}>
        <section className={styles.editor}>
          <div className={styles.editorBody}>
            <div className={styles.modeGrid}>{modes.map(item => <button key={item.value} type="button" data-selected={mode === item.value} aria-pressed={mode === item.value} title={item.description} disabled={blocked || (item.value !== 'video' && !audioSupported)}
              onClick={() => { setMode(item.value); setError(''); }}><item.icon size={16} /><strong>{item.label}</strong></button>)}</div>
            <div className={styles.sectionHeading}>
              <h2><Images size={17} />{line('人物形象', 'Presenter')} <small>{portraits.length}/{imageLimit}</small></h2>
              <Button variant="outline" size="xs" disabled={blocked || portraits.length >= imageLimit} onClick={() => setAssetPickerOpen(true)}><FolderOpen />{line('从素材库选择', 'Choose from library')}</Button>
            </div>
            <input type="file" ref={imageInput} accept={getAcceptAttribute('images')} multiple hidden onChange={event => {
              void addFiles(Array.from(event.target.files ?? []), 'images'); event.target.value = '';
            }} />
            <div className={styles.portraitGrid} onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault(); if (!blocked) void addFiles(Array.from(event.dataTransfer.files), 'images');
            }}>
              {portraits.map((item, index) => <div className={styles.portrait} key={item.id}>
                <img src={item.url} alt={`${line('参考照片', 'Reference portrait')} ${index + 1}`} />
                {index === 0 && <span>{line('主形象', 'Primary')}</span>}
                <button type="button" aria-label={line('移除照片', 'Remove photo')} onClick={() => removeFile(item)} disabled={blocked}><X size={14} /></button>
              </div>)}
              {portraits.length < imageLimit && <button type="button" className={styles.portraitAdd} disabled={blocked} onClick={() => imageInput.current?.click()}>
                <ImagePlus size={18} /><span>{line('上传照片', 'Upload portrait')}</span>
              </button>}
            </div>
            {profile && <span className={styles.ready}><Check size={14} />{profiles.find(item => item.id === profile)?.name ?? line('已关联形象', 'Profile linked')}</span>}
            {(slots.videos || videos.length > 0) && <div className={styles.referenceVideos}>
              <div className={styles.sectionHeading}><h3><Film size={15} />{line('参考动作视频', 'Motion reference')}</h3>
                <Button size="xs" variant="outline" disabled={blocked || videos.length >= (slots.videos?.maxCount ?? 0)} onClick={() => videoInput.current?.click()}><Plus />{line('添加视频', 'Add video')}</Button></div>
              <input type="file" ref={videoInput} accept={getAcceptAttribute('videos')} multiple hidden onChange={event => { void addFiles(Array.from(event.target.files ?? []), 'videos'); event.target.value = ''; }} />
              {videos.map(item => <div className={styles.mediaChip} key={item.id}><Film size={15} /><span>{item.file.name}</span><small>{item.duration?.toFixed(1)}s</small><button type="button" aria-label={line('移除视频', 'Remove video')} disabled={blocked} onClick={() => removeFile(item)}><X size={15} /></button></div>)}
            </div>}

            <div className={styles.divider} />
            <div className={styles.sectionHeading}><h2><Wand2 size={17} />{line('口播文案', 'Spoken script')}</h2>
              <Button variant="outline" size="sm" disabled={blocked} onClick={() => setDialog('brief')}>{busy === 'script' ? <Loader2 className="animate-spin" /> : <Sparkles />}{line('AI 写文案', 'Write with AI')}</Button></div>
            <div className={styles.templateRow}>{templates.map(template => <button key={template.id} type="button" data-selected={style === template.id} disabled={blocked} onClick={() => setStyle(template.id)}>{template.label}</button>)}
              <button type="button" className={styles.templateApply} disabled={blocked} onClick={() => setScript(templates.find(item => item.id === style)?.text ?? '')}>{line('使用模板', 'Use template')}</button></div>
            <textarea className={`${styles.input} ${styles.script}`} aria-label={line('口播文案', 'Spoken script')} rows={3} value={script} onChange={event => setScript(event.target.value)} disabled={blocked}
              maxLength={4000} placeholder={line('在这里填写你希望人物说出的内容…', 'Enter the words you want your presenter to speak…')} />
            <div className={styles.scriptMeta}><span>{script.trim().length} {line('字 / 字符', 'characters')}</span><span>{line('目标时长', 'Target length')} {seconds}s</span></div>
            {mode !== 'video' && <>
              <div className={styles.divider} />
              <div className={styles.sectionHeading}>
                <h2><AudioLines size={18} />{line('声音与口播方式', 'Voice and delivery')}</h2>
                {mode === 'voice' && <Button size="sm" variant="ghost" onClick={openSpeechSettings} disabled={blocked}><Settings2 />{line('语音设置', 'Voice settings')}</Button>}
              </div>
            </>}
            {mode === 'voice' && <div className={styles.voicePanel}>
              {speechSettings.protocol === 'reference' ? <div className={styles.voiceSelect}>
                <label className={styles.fieldLabel}>{line('声音样本', 'Voice sample')}
                  <Select disabled={blocked} value={voice} onValueChange={value => { setVoice(value); setSpeech(undefined); }}
                    options={[{ value: '', label: line('选择已保存声音', 'Choose a saved voice') }, ...voices.map(asset => ({ value: asset.id, label: asset.name }))]} />
                </label><Button variant="outline" onClick={() => setDialog('voice')} disabled={blocked}><Mic />{line('录制 / 上传', 'Record / upload')}</Button>
              </div> : <div className={styles.inlineActions}><AudioLines size={18} /><span>{speechSettings.voice || line('未配置预设音色', 'Preset voice not configured')}</span><Button size="sm" variant="ghost" disabled={blocked} onClick={openSpeechSettings}>{line('配置', 'Configure')}</Button></div>}
              {currentSpeech && <ClipPlayer clip={currentSpeech.clip} />}
              <Button variant="outline" disabled={blocked || !script.trim()} onClick={startVoiceover}>{busy === 'speech' ? <Loader2 className="animate-spin" /> : <Sparkles />}{currentSpeech ? line('重新生成配音', 'Regenerate voiceover') : line('生成并试听配音', 'Generate voiceover')}</Button>
            </div>}
            {mode === 'audio' && <div className={styles.voicePanel}>
              {recording ? <><div className={styles.inlineActions}><AudioLines size={17} /><span>{recording.name}</span><Button size="icon-xs" variant="ghost" aria-label={line('清除录音', 'Clear recording')} onClick={() => setRecording(undefined)} disabled={blocked}><X /></Button></div><ClipPlayer clip={recording.clip} /></> : null}
              <Button variant="outline" disabled={blocked} onClick={() => setDialog('audio')}><Mic />{recording ? line('更换录音', 'Replace audio') : line('录制 / 上传 / 素材库', 'Record / upload / library')}</Button>
            </div>}
            {extraFields.length > 0 && <>
                <div className={styles.divider} />
                <div className={styles.sectionHeading}><h2><Settings2 size={17} />{line('生成设置', 'Generation settings')}</h2></div>
                <div className={styles.settingsGrid}>
                  {extraFields.map(field => {
                    if (field.type === 'switch') return <label key={field.key} className={styles.switchLabel}><input type="checkbox" checked={Boolean(fields[field.key])} disabled={blocked} onChange={event => changeField(field.key, event.target.checked)} />{field.label || field.key}</label>;
                    if (field.type === 'text' || field.type === 'textarea') return <label key={field.key} className={styles.fieldLabel}>{field.label || field.key}<input className={styles.input} maxLength={field.maxLength} value={String(fields[field.key] ?? '')} onChange={event => changeField(field.key, event.target.value)} disabled={blocked} /></label>;
                    return null;
                  })}
                </div>
              </>}
          </div>
          <footer className={styles.generation}>
            {!plugin ? <div className={styles.notice}>{!registryLoaded ? <Loader2 className="size-4 animate-spin" /> : <Settings2 size={17} />}<span>{registryLoaded ? line('暂无支持参考图片的已安装视频插件。', 'No installed video plugin supports reference images.') : line('正在加载插件…', 'Loading plugins…')}</span><Button size="sm" variant="outline" disabled={blocked} onClick={onConfigureCredential}>{line('打开设置', 'Open settings')}</Button><Button size="icon-sm" variant="ghost" aria-label={line('刷新插件列表', 'Refresh plugins')} onClick={() => void loadPluginRegistry(true)}><RotateCcw /></Button></div>
              : !credential.apiKey && <div className={styles.notice}><Settings2 size={16} /><span>{line('视频插件需要 API 凭据。', 'An API credential is required for this video plugin.')}</span><Button size="sm" variant="outline" onClick={onConfigureCredential}>{line('配置凭据', 'Configure')}</Button></div>}
            {(error || modelError) && <p role="alert" className={styles.error}>{error || modelError}</p>}
            <div className={styles.generationActions}>
              <Button className={styles.generateButton} disabled={blocked} onClick={() => void generate()}>{busy === 'generate' ? <Loader2 className="animate-spin" /> : <Sparkles size={19} />}{line('生成数字人视频', 'Generate digital human video')}</Button>
              {cost !== null && <span className={styles.cost}>{currency} {cost.toFixed(2)}</span>}
            </div>
          </footer>
        </section>
          <section className={styles.previewCard}>
            <div className={styles.sectionHeading}><h2><Video size={18} />{line('视频预览', 'Video preview')}</h2>{currentJob && <span className={styles.status} data-status={currentJob.status}>{statusName(currentJob)}</span>}</div>
            <div className={styles.preview}>
              <div className={styles.previewFrame} style={{ aspectRatio: previewRatio, width: `min(100%, ${previewRatio * 100}cqh)` }}>
              {hasVideo && !videoError ? <video key={localVideo || output?.url} src={localVideo || output?.url} poster={localVideo ? undefined : output?.posterUrl} controls playsInline onError={() => setFailedVideoUrl(localVideo || output?.url || '')} />
                : portraits[0] ? <><img src={portraits[0].url} alt={line('主形象预览', 'Primary portrait preview')} /><span className={styles.previewCaption}>{videoError ? line('成片链接暂不可用', 'Video unavailable') : line('形象预览', 'Portrait preview')}</span></>
                : <div className={styles.previewEmpty}><div><UserRound size={24} strokeWidth={1.5} /></div><strong>{line('等待人物登场', 'Your stage awaits')}</strong><span>{line('添加形象并开启创作', 'Add a portrait and start creating')}</span></div>}
              </div>
            </div>
            {currentJob && isActivePluginJob(currentJob) && <PluginJobProgressPanel job={currentJob} />}
            {currentJob?.error && <p className={styles.error}>{currentJob.error}</p>}
            {hasVideo && <div className={styles.previewActions}>
              <a href={localVideo || output?.url} target="_blank" rel="noreferrer" download={`${currentJob?.digitalHuman?.title || 'digital-human'}.mp4`}><Download size={16} />{line('下载视频', 'Download')}</a>
              <Button variant="outline" disabled={blocked || Boolean(localVideo)} onClick={() => void saveOutput()}><Save />{localVideo ? line('已保存', 'Saved') : line('保存素材', 'Save asset')}</Button>
            </div>}
          </section>
          <section className={styles.historyCard}>
            <div className={styles.sectionHeading}><h2><RotateCcw size={17} />{line('生成历史', 'Generation history')}</h2><span className="text-xs text-muted-foreground">{histories.length}</span></div>
            <div className={styles.historyList}>{histories.length ? histories.map(job => <div key={job.id} className={styles.historyRow} data-selected={currentJob?.id === job.id}>
              <button type="button" onClick={() => setJobId(job.id)} className={styles.historySelect}>
                <span className={styles.historyIcon}>{isActivePluginJob(job) ? <Loader2 size={18} className="animate-spin" /> : <Film size={18} />}</span>
                <span className={styles.historyText}><strong>{job.digitalHuman?.title ?? job.modelLabel}</strong><small>{statusName(job)} · {new Date(job.createdAt).toLocaleString(locale)}</small></span>
                <ChevronDown size={14} />
              </button>
              <Button size="xs" variant="ghost" disabled={blocked} onClick={() => void restoreJob(job)}>{line('回到编辑', 'Restore draft')}</Button>
            </div>) : <div className={styles.emptySmall}>{line('生成的视频将保存在此处。', 'Your generated videos will appear here.')}</div>}</div>
          </section>
      </div>
      {assetPickerOpen && <AgentAssetPickerDialog open={assetPickerOpen} maxSelected={Math.max(1, imageLimit - portraits.length)} onOpenChange={setAssetPickerOpen} onConfirm={items => void importImages(items)} />}
      {(dialog === 'voice' || dialog === 'audio') && <VoiceStudio key={dialog} reference={dialog === 'voice'} assets={recordings} maxSeconds={maxAudioDuration} minSeconds={audioLimits?.minSeconds ?? 0} onClose={() => setDialog(undefined)} onUse={(asset, prepared) => {
        if (dialog === 'voice') { setVoice(asset.id); setSpeech(undefined); setMode('voice'); }
        else { setRecording({ assetId: asset.id, name: asset.name, text: asset.prompt || voiceTranscript(asset), clip: prepared }); setMode('audio'); }
        setDialog(undefined); void reloadAssets(); setError('');
      }} />}
      {dialog && dialog !== 'voice' && dialog !== 'audio' && <Dialog open onOpenChange={open => { if (!open && !blocked) setDialog(undefined); }}>
        <DialogContent className="sm:max-w-lg">
          {dialog === 'profiles' && <>
            <DialogHeader><DialogTitle>{line('我的数字人形象', 'My digital human profiles')}</DialogTitle><DialogDescription>{line('使用已保存的照片和绑定声音继续创作。', 'Resume creating with saved portraits and their linked voices.')}</DialogDescription></DialogHeader>
            <div className={styles.assetList}>{profiles.length ? profiles.map(asset => <button key={asset.id} type="button" className={styles.assetRow} disabled={blocked} onClick={() => void selectProfile(asset)}>
              <ProfileCover asset={asset} /><span>{asset.name}</span><small>{(profileMetadata(asset)?.extraPortraits.length ?? 0) + 1} {line('张照片', 'photos')}</small>
            </button>) : <div className={styles.emptySmall}>{line('还没有保存的形象，上传照片后可保存。', 'No saved profiles. Upload portraits to create one.')}</div>}</div>
          </>}
          {dialog === 'saveProfile' && <>
            <DialogHeader><DialogTitle>{line('保存人物形象', 'Save presenter profile')}</DialogTitle><DialogDescription>{line('照片、创作风格及已选择的声音样本会一起保存。', 'The portraits, style and selected voice sample will be saved together.')}</DialogDescription></DialogHeader>
            <label className={styles.fieldLabel}>{line('形象名称', 'Profile name')}<input className={styles.input} autoFocus value={profileName} maxLength={80} onChange={event => setProfileName(event.target.value)} /></label>
            <DialogFooter><Button disabled={blocked || !profileName.trim()} onClick={() => void saveProfile()}>{blocked && <Loader2 className="animate-spin" />}{line('保存形象', 'Save profile')}</Button></DialogFooter>
          </>}
          {dialog === 'brief' && <>
            <DialogHeader><DialogTitle>{line('AI 口播文案', 'AI script writer')}</DialogTitle><DialogDescription>{line(`根据你的主题生成约 ${targetDuration} 秒的口播。`, `Generate a ${targetDuration}-second script based on your topic.`)}</DialogDescription></DialogHeader>
            <label className={styles.fieldLabel}>{line('产品 / 内容主题', 'Product or topic')}<textarea className={styles.input} autoFocus value={brief} rows={4} maxLength={2000} placeholder={line('描述产品卖点、品牌或者想分享的知识…', 'Describe the product, brand or idea you want to share…')} onChange={event => setBrief(event.target.value)} /></label>
            <DialogFooter><Button disabled={blocked || !brief.trim()} onClick={() => void writeScript()}><Sparkles />{line('生成口播文案', 'Generate script')}</Button></DialogFooter>
          </>}
          {dialog === 'speechSettings' && <>
            <DialogHeader><DialogTitle>{line('语音服务设置', 'Speech service settings')}</DialogTitle><DialogDescription>{line('使用兼容 /v1/audio/speech 的服务，自定义模型及音色。', 'Choose any compatible /v1/audio/speech service, model and voice.')}</DialogDescription></DialogHeader>
            <label className={styles.switchLabel}><input type="checkbox" checked={speechDraft.usePluginCredential} onChange={event => setSpeechDraft(previous => ({ ...previous, usePluginCredential: event.target.checked }))} />{line('复用当前视频插件凭据', 'Reuse selected video plugin credentials')}</label>
            {speechDraft.usePluginCredential ? <div className={styles.notice}><span>{plugin?.name ?? line('尚未选择视频插件', 'No video plugin selected')}</span><Button size="sm" variant="outline" onClick={() => { setDialog(undefined); onConfigureCredential(); }}>{line('配置插件凭据', 'Configure plugin')}</Button></div> : <>
              <label className={styles.fieldLabel}>Base URL<input type="url" className={styles.input} placeholder="https://…" value={speechDraft.baseUrl} onChange={event => setSpeechDraft(previous => ({ ...previous, baseUrl: event.target.value }))} /></label>
              <label className={styles.fieldLabel}>API Key<input type="password" autoComplete="off" className={styles.input} value={speechDraft.apiKey} onChange={event => setSpeechDraft(previous => ({ ...previous, apiKey: event.target.value }))} /></label>
            </>}
            <label className={styles.fieldLabel}>{line('语音模型 ID', 'Speech model ID')}<input className={styles.input} value={speechDraft.model} onChange={event => setSpeechDraft(previous => ({ ...previous, model: event.target.value }))} placeholder={line('填写服务支持的模型 ID', 'Enter a supported speech model ID')} /></label>
            <label className={styles.fieldLabel}>{line('音色协议', 'Voice protocol')}
              <Select value={speechDraft.protocol} onValueChange={protocol => setSpeechDraft(previous => ({ ...previous, protocol }))}
                options={[{ value: 'reference', label: line('参考音频克隆（references 扩展）', 'Voice cloning (references extension)') }, { value: 'preset', label: line('预设音色（voice）', 'Preset voice (voice)') }]} />
            </label>
            {speechDraft.protocol === 'preset' && <label className={styles.fieldLabel}>{line('预设音色 ID', 'Preset voice ID')}<input className={styles.input} value={speechDraft.voice} onChange={event => setSpeechDraft(previous => ({ ...previous, voice: event.target.value }))} /></label>}
            <label className={styles.fieldLabel}>{line('语气指令格式', 'Tone instruction format')}
              <Select value={speechDraft.toneFormat} onValueChange={toneFormat => setSpeechDraft(previous => ({ ...previous, toneFormat }))}
                options={[{ value: 'instructions', label: 'instructions' }, { value: 'inline', label: line('内嵌提示词（<|endofprompt|>）', 'Inline instructions (<|endofprompt|>)') }]} />
            </label>
            <DialogFooter><Button onClick={saveSpeechSettings}>{line('保存设置', 'Save settings')}</Button></DialogFooter>
          </>}
          {dialog === 'tone' && <>
            <DialogHeader><DialogTitle>{line('选择口播语气', 'Choose the delivery tone')}</DialogTitle><DialogDescription>{line('根据语音服务支持的指令格式控制配音方式。', 'Guide the delivery using the speech service’s supported instruction format.')}</DialogDescription></DialogHeader>
            <div className={styles.templateRow}>{[
              [line('跟随原声', 'Natural'), ''], [line('轻松聊天', 'Casual'), line('语气轻松，像朋友聊天。', 'Speak casually, as if talking to a friend.')],
              [line('热情带货', 'Energetic'), line('热情、自信、节奏明快。', 'Be enthusiastic, confident and upbeat.')],
              [line('专业讲解', 'Professional'), line('沉稳、清楚，重点词稍作停顿。', 'Speak steadily and clearly; pause before key points.')],
              [line('温柔治愈', 'Gentle'), line('温柔、舒缓，句尾自然放轻。', 'Use a gentle and soothing delivery.')],
              [line('故事旁白', 'Narration'), line('像讲故事一样，自然表达情绪。', 'Tell a story with expressive, natural emotion.')],
            ].map(([label, value]) => <button key={label} type="button" data-selected={tone === value} onClick={() => setTone(value)}>{label}</button>)}</div>
            <textarea className={styles.input} rows={3} value={tone} onChange={event => setTone(event.target.value)} placeholder={line('自定义语气描述（可选）', 'Custom delivery instructions (optional)')} />
            <DialogFooter><Button onClick={() => void generateSpeech()}><Sparkles />{line('生成配音', 'Generate voiceover')}</Button></DialogFooter>
          </>}
        </DialogContent>
      </Dialog>}
    </div>
  );
}
