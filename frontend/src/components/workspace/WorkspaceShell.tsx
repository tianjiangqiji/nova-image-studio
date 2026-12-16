'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { ImageGenerationWorkbench } from '@/components/ImageGenerationWorkbench';
import { PluginWorkbench } from '@/components/plugin/PluginWorkbench';
import { VideoStudioStage } from '@/components/plugin/VideoStudioStage';
import { DigitalHumanWorkspace } from '@/components/digital-human/DigitalHumanWorkspace';
import { ReversePromptForm } from '@/components/ReversePromptForm';
import { GifGenerationWorkspace } from '@/components/GifGenerationWorkspace';
import { AgentChatWorkspace } from '@/components/agent/AgentChatWorkspace';
import { AgentSkillHub } from '@/components/agent/AgentSkillHub';
import { SidebarProjectsPanel, type ProjectCategory } from '@/components/workspace/SidebarProjectsPanel';
import { AllProjectsWorkspace } from '@/components/workspace/AllProjectsWorkspace';
import { ImageStudioStage, type StageReferenceOption } from '@/components/workspace/ImageStudioStage';
import { useCanvasStore } from '@/components/canvas/stores/use-canvas-store';
import { HitokotoLine } from '@/components/HitokotoLine';
import { AssetsWorkspace } from '@/components/assets/AssetsWorkspace';
import { CanvasWorkspace } from '@/components/canvas/CanvasWorkspace';
import { CanvasProjectHeaderBar } from '@/components/canvas/CanvasProjectHeaderBar';
import { SliceWorkspace } from '@/components/slice/SliceWorkspace';
import { PromptGallery } from '@/components/PromptGallery';
import { SettingsModal, type SettingsTab } from '@/components/SettingsModal';
import { MissingApiKeyDialog } from '@/components/MissingApiKeyDialog';
import { useQueueStatus } from '@/hooks/useQueueStatus';
import { useServerTaskPolling } from '@/hooks/useServerTaskPolling';
import { useWorkspaceJobs } from '@/hooks/useWorkspaceJobs';
import { WorkspaceHeader } from '@/components/workspace/WorkspaceHeader';
import { StudioModeSwitch, type StudioMode } from '@/components/workspace/StudioModeSwitch';
import { MoreToolsPanel, type ToolTabValue } from '@/components/workspace/MoreToolsPanel';
import { PromptGalleryAccessDialog, usePromptGalleryAccess } from '@/components/workspace/PromptGalleryAccess';
import { usePromptGalleryConfig } from '@/hooks/usePromptGalleryConfig';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { Toast, type ToastData } from '@/components/workspace/Toast';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Frame, Grid2X2, Images, LibraryBig, Sparkles, UserRound } from 'lucide-react';
import { syncLocaleFromBrowser, useI18n } from '@/lib/i18n';
import { getNovaTask } from '@/lib/ccode-task-client';
import { finalizeCompletedServerTask } from '@/lib/workspace-task-service';
import { classifyTaskFailure } from '@/lib/task-failure';
import type { RefImageData, StoredJob } from '@/lib/job-store';
import {
  getPluginJobsServerSnapshot,
  getPluginJobsSnapshot,
  isActivePluginJob,
  removePluginJob,
  subscribePluginJobs,
} from '@/lib/plugin-job-store';
import { imagePayloadToRefData, subscribeImageActionToasts, subscribeLayoutSpecEdit, subscribeUseAsImageReference } from '@/lib/image-actions';
import {
  submitImageToImage,
  submitTextToImage,
  type SubmitActions,
} from '@/lib/workspace-task-service';
import { cn } from '@/lib/utils';
import { getActiveAgentSessionId, isAgentSessionStored, setActiveAgentSessionId } from '@/lib/agent-sessions';
import { setAgentSession } from '@/lib/agent-context-store';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

type WorkspaceTab = 'image-generation' | 'video-generation' | 'digital-human' | 'agent' | 'canvas' | 'projects' | 'image-to-slice' | 'assets' | 'reverse-prompt' | 'gif' | 'prompt-gallery' | 'tools';
const TOOL_TABS: readonly ToolTabValue[] = ['image-to-slice', 'reverse-prompt', 'gif'];

export function WorkspaceShell() {
  const { t } = useI18n();
  useEffect(() => {
    syncLocaleFromBrowser();
  }, []);
  // 首屏挂载完成后再让启动层淡出：启动动画不再按固定时长结束，避免 chunk 未到时黑屏。
  useEffect(() => {
    const loader = document.getElementById('app-boot-loader');
    if (!loader) return;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => loader.classList.add('is-leaving'));
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, []);
  const queueStatus = useQueueStatus();
  const wideMode = true;
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** 设置弹层打开时停在哪一页。插件凭据的提示条要直达插件页，其余入口都回到模型配置。 */
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('models');
  const openSettings = useCallback((tab: SettingsTab = 'models') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  const [missingApiKeyDialogOpen, setMissingApiKeyDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('agent');
  // Agent 使用「占满高度、内部滚动」的对话布局
  const isChatTab = activeTab === 'agent';
  const [selectedImageJobId, setSelectedImageJobId] = useState<string | null>(null);
  const [selectedVideoJobId, setSelectedVideoJobId] = useState<string | null>(null);
  const [imageStageState, setImageStageState] = useState<{
    jobId: string;
    activeIndex: number;
    selectedIndices: number[];
    customMultiSelect: boolean;
  }>({ jobId: '', activeIndex: 0, selectedIndices: [0], customMultiSelect: false });
  const [stageResolvedMap, setStageResolvedMap] = useState<Record<string, string[]>>({});
  const [imageSkillDraft, setImageSkillDraft] = useState<{ id: number; prompt: string } | null>(null);
  const [videoSkillDraft, setVideoSkillDraft] = useState<{ id: number; prompt: string } | null>(null);
  const [selectedImageSkillId, setSelectedImageSkillId] = useState<string | undefined>();
  const [selectedVideoSkillId, setSelectedVideoSkillId] = useState<string | undefined>();
  const pluginJobs = useSyncExternalStore(
    subscribePluginJobs,
    getPluginJobsSnapshot,
    getPluginJobsServerSnapshot,
  );
  const [selectedCanvasProjectId, setSelectedCanvasProjectId] = useState<string | null>(null);
  const [projectsCategory, setProjectsCategory] = useState<ProjectCategory>('all');
  const createCanvasProject = useCanvasStore(state => state.createProject);
  const [agentEditorTask, setAgentEditorTask] = useState<AgentWorkbenchBinding | null>(null);
  /** 所有主导航/Tab 切换都走这里，保持原来“切换 Tab 时清空 Agent 编辑器任务”的行为。 */
  const navigateTab = useCallback((value: WorkspaceTab) => {
    if (value !== activeTab) setAgentEditorTask(null);
    setActiveTab(value);
  }, [activeTab]);
  const handleStudioPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--light-x', `${event.clientX - rect.left}px`);
    el.style.setProperty('--light-y', `${event.clientY - rect.top}px`);
  }, []);
  const [referenceDraft, setReferenceDraft] = useState<{ id: number; refImages: RefImageData[]; prompt?: string } | null>(null);
  // 素材库「编辑构图」跳转：带着构图 JSON 打开生图工作台的构图编辑器
  const [layoutDraft, setLayoutDraft] = useState<{ id: number; content: string; assetId?: string } | null>(null);
  const workspace = useWorkspaceJobs();
  const galleryConfig = usePromptGalleryConfig();
  const promptGallery = usePromptGalleryAccess(galleryConfig.mode, galleryConfig.passwordEnabled, setError, () => setActiveTab('prompt-gallery'));
  const handleOpenAgentEditor = useCallback((binding: AgentWorkbenchBinding) => {
    setAgentEditorTask({ ...binding, onUpdate: patch => {
      binding.onUpdate(patch);
      setAgentEditorTask(current => current?.task.id === binding.task.id ? { ...current, task: { ...current.task, ...patch } } : current);
    } });
    setActiveTab(binding.task.intent === 'canvas' ? 'canvas' : 'image-to-slice');
  }, []);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [agentSidebarOpen, setAgentSidebarOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const sessionId = getActiveAgentSessionId();

    void Promise.resolve(setAgentSession(sessionId)).then(() => {
      if (!cancelled) setActiveSessionId(sessionId);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleAgentSessionChange = useCallback(async (sessionId: string) => {
    if (!sessionId || sessionId === activeSessionId) return;
    await setAgentSession(sessionId);
    // 挂起会话（未发送消息）不写入 active 记录，刷新后仍回到上一个已保存会话
    if (isAgentSessionStored(sessionId)) setActiveAgentSessionId(sessionId);
    setActiveSessionId(sessionId);
  }, [activeSessionId]);
  const returnToAgent = useCallback(async () => {
    if (!agentEditorTask) return;
    await handleAgentSessionChange(agentEditorTask.sessionId);
    setActiveTab('agent');
    setAgentEditorTask(null);
  }, [agentEditorTask, handleAgentSessionChange]);

  // Toast state
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const toastIdRef = useRef(0);
  const referenceDraftIdRef = useRef(0);
  const layoutDraftIdRef = useRef(0);

  const showToast = useCallback((message: string, type: ToastData['type']) => {
    const id = `toast-${++toastIdRef.current}`;
    setToasts(prev => [...prev, { id, message, type }]);
  }, []);
  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  useEffect(() => subscribeImageActionToasts(detail => showToast(detail.message, detail.type)), [showToast]);

  useEffect(() => subscribeUseAsImageReference(detail => {
    workspace.setRetryData(null);
    setSelectedImageJobId(null);
    setReferenceDraft({ id: ++referenceDraftIdRef.current, refImages: detail.refImages, prompt: detail.prompt });
    setActiveTab('image-generation');
  }), [workspace]);

  useEffect(() => subscribeLayoutSpecEdit(detail => {
    setLayoutDraft({ id: ++layoutDraftIdRef.current, content: detail.content, assetId: detail.assetId });
    setActiveTab('image-generation');
  }), []);

  const handleLayoutDraftConsumed = useCallback(() => {
    setLayoutDraft(null);
  }, []);

  const handleImageDraftConsumed = useCallback(() => {
    workspace.setRetryData(null);
    setReferenceDraft(null);
  }, [workspace]);

  // Checking debounce state
  const [checkingJobIds, setCheckingJobIds] = useState<Set<string>>(new Set());
  // Cooldown state: jobId -> cooldown end timestamp
  const [cooldowns, setCooldowns] = useState<Map<string, number>>(new Map());

  const submitActions = useMemo<SubmitActions>(() => ({
    addJob: workspace.addJob,
    replaceJob: workspace.replaceJob,
    completeJob: workspace.completeJob,
    failJob: workspace.failJob,
    getJob: workspace.getJob,
  }), [workspace.addJob, workspace.completeJob, workspace.failJob, workspace.replaceJob, workspace.getJob]);

  useServerTaskPolling(workspace.jobs, submitActions, workspace.hasJob);

  const handleSubmitError = useCallback((message: string) => {
    if (message === '请先配置 API 密钥' || message === t('missingApiKey.title')) {
      setError(null);
      setMissingApiKeyDialogOpen(true);
      return;
    }
    showToast(message, 'error');
  }, [showToast, t]);

  const handleCheckStatus = useCallback(async (job: StoredJob) => {
    if (!job.serverTaskId || checkingJobIds.has(job.id) || cooldowns.has(job.id)) return;
    setCheckingJobIds(prev => new Set(prev).add(job.id));
    // Set 5s cooldown
    setCooldowns(prev => new Map(prev).set(job.id, Date.now() + 5000));
    try {
      const task = await getNovaTask(job.serverTaskId);
      if (task.status === 'completed') {
        showToast(t('workspace.taskCompletedDownloading'), 'success');
        await finalizeCompletedServerTask(job, task, submitActions);
      } else if (task.status === 'failed' || task.status === 'expired') {
        const { terminal } = classifyTaskFailure(task);
        const message = task.error || task.warning
          || (task.status === 'expired' ? t('workspace.taskExpired') : t('workspace.taskFailed'));
        void submitActions.failJob(job.id, message, { terminal });
        showToast(t('workspace.taskFailedWithMessage', { message }), 'error');
      } else if (task.status === 'processing') {
        submitActions.replaceJob(job.id, cur => ({ ...cur, status: 'processing' }));
        showToast(t('workspace.taskProcessing'), 'info');
      } else if (task.status === 'queued' || task.status === '排队中') {
        submitActions.replaceJob(job.id, cur => ({ ...cur, status: '排队中' }));
        showToast(t('workspace.taskQueued'), 'info');
      }
    } catch {
      showToast(t('workspace.taskCheckFailed'), 'error');
    } finally {
      setCheckingJobIds(prev => { const next = new Set(prev); next.delete(job.id); return next; });
      // Cleanup cooldown after 5s
      setTimeout(() => {
        setCooldowns(prev => {
          const next = new Map(prev);
          next.delete(job.id);
          return next;
        });
      }, 5000);
    }
  }, [checkingJobIds, cooldowns, submitActions, showToast, t]);

  const generationInitialData = useMemo(() => (
    workspace.retryData
      ? {
        prompt: workspace.retryData.prompt,
        outputSize: workspace.retryData.outputSize,
        customSize: workspace.retryData.customSize,
        aspectRatio: workspace.retryData.aspectRatio,
        temperature: workspace.retryData.temperature,
        model: workspace.retryData.model,
        gptImageQuality: workspace.retryData.gptImageQuality,
        gptImageStyle: workspace.retryData.gptImageStyle,
        gptImageBackground: workspace.retryData.gptImageBackground,
        parallelCount: workspace.retryData.parallelCount,
        refImages: workspace.retryData.refImages,
        gptImageMarkup: workspace.retryData.gptImageMarkup,
        gptImageOutputFormat: workspace.retryData.gptImageOutputFormat,
        layoutSpec: workspace.retryData.layoutSpec,
      }
      : undefined
  ), [workspace.retryData]);

  const generationJobs = useMemo(
    () => [...workspace.textJobs, ...workspace.imageJobs].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)),
    [workspace.imageJobs, workspace.textJobs]
  );

  const stageSubmitActions = useMemo<SubmitActions>(() => ({
    ...submitActions,
    addJob: (job) => {
      submitActions.addJob(job);
      setSelectedImageJobId(job.id);
      setImageStageState({ jobId: job.id, activeIndex: 0, selectedIndices: [0], customMultiSelect: false });
    },
  }), [submitActions]);

  const activeImageJob = useMemo(
    () => (selectedImageJobId ? generationJobs.find(job => job.id === selectedImageJobId) ?? null : null),
    [generationJobs, selectedImageJobId]
  );

  const videoPluginJobs = useMemo(
    () => pluginJobs.filter(job => !job.modelLabel?.startsWith('数字人 ·')),
    [pluginJobs]
  );

  const activeVideoJob = useMemo(
    () => (selectedVideoJobId ? videoPluginJobs.find(job => job.id === selectedVideoJobId) ?? null : null),
    [selectedVideoJobId, videoPluginJobs]
  );

  const activeImageRawRefs = useMemo(() => {
    if (!activeImageJob) return [];
    if (activeImageJob.images && activeImageJob.images.length > 0) return activeImageJob.images;
    return activeImageJob.imageData ? [activeImageJob.imageData] : [];
  }, [activeImageJob]);

  const isSameStageJob = Boolean(activeImageJob && imageStageState.jobId === activeImageJob.id);
  const currentActiveImageIndex = isSameStageJob
    ? Math.min(Math.max(imageStageState.activeIndex, 0), Math.max(0, activeImageRawRefs.length - 1))
    : 0;
  const currentSelectedImageIndices = useMemo(() => {
    if (!activeImageJob || activeImageJob.status !== 'completed' || activeImageRawRefs.length === 0) return [];
    if (!isSameStageJob) return [0];
    return imageStageState.selectedIndices.filter(index => index >= 0 && index < activeImageRawRefs.length);
  }, [activeImageJob, activeImageRawRefs.length, imageStageState.selectedIndices, isSameStageJob]);
  const selectedRefIndexSet = useMemo(() => new Set(currentSelectedImageIndices), [currentSelectedImageIndices]);

  const activeStageRefs = useMemo<StageReferenceOption[]>(() => {
    if (!activeImageJob || activeImageJob.status !== 'completed') return [];
    const resolved = stageResolvedMap[activeImageJob.id] || [];
    return activeImageRawRefs.map((ref, idx) => ({
      key: `${activeImageJob.id}:${idx}`,
      index: idx,
      label: activeImageRawRefs.length > 1 ? `生成图 ${idx + 1}` : '当前生成图',
      jobId: activeImageJob.id,
      imageRef: ref,
      previewSrc: resolved[idx],
      selected: selectedRefIndexSet.has(idx),
    }));
  }, [activeImageJob, activeImageRawRefs, selectedRefIndexSet, stageResolvedMap]);

  const handleStageResolvedImagesChange = useCallback((jobId: string, resolved: string[]) => {
    setStageResolvedMap(prev => {
      const existing = prev[jobId];
      if (existing && existing.length === resolved.length && existing.every((src, idx) => src === resolved[idx])) {
        return prev;
      }
      return { ...prev, [jobId]: resolved };
    });
  }, []);

  const handleStageActiveIndexChange = useCallback((nextIndex: number) => {
    if (!activeImageJob) return;
    setImageStageState(prev => {
      const sameJob = prev.jobId === activeImageJob.id;
      const customMulti = sameJob ? prev.customMultiSelect : false;
      const prevSelected = sameJob ? prev.selectedIndices : [0];
      return {
        jobId: activeImageJob.id,
        activeIndex: nextIndex,
        // 未手工多选前，默认随着左右切图同步更新下方预选参考图
        selectedIndices: customMulti ? prevSelected : [nextIndex],
        customMultiSelect: customMulti,
      };
    });
  }, [activeImageJob]);

  const handleToggleStageRefIndex = useCallback((index: number) => {
    if (!activeImageJob) return;
    setImageStageState(prev => {
      const sameJob = prev.jobId === activeImageJob.id;
      const baseIndices = sameJob ? prev.selectedIndices : [0];
      const baseSet = new Set(baseIndices);
      if (baseSet.has(index)) baseSet.delete(index);
      else baseSet.add(index);
      return {
        jobId: activeImageJob.id,
        activeIndex: sameJob ? prev.activeIndex : 0,
        selectedIndices: Array.from(baseSet).sort((a, b) => a - b),
        customMultiSelect: true,
      };
    });
  }, [activeImageJob]);

  const handleApplyStageAnnotation = useCallback(async (annotatedDataUrl: string, annotationPrompt: string) => {
    if (!activeImageJob) return;
    const refImage = await imagePayloadToRefData(
      {
        src: annotatedDataUrl,
        name: t('errors.annotatedImageFilename'),
        mimeType: 'image/png',
        sourceKind: activeImageJob.mode === 'image-to-image' ? 'image-to-image' : 'text-to-image',
        sourceRef: activeImageJob.id,
      },
      { badge: t('errors.annotatedBadge') },
    );
    setImageStageState(prev => ({
      jobId: activeImageJob.id,
      activeIndex: prev.jobId === activeImageJob.id ? prev.activeIndex : 0,
      selectedIndices: [],
      customMultiSelect: true,
    }));
    setReferenceDraft({ id: ++referenceDraftIdRef.current, refImages: [refImage], prompt: annotationPrompt });
  }, [activeImageJob, t]);

  const handleOpenImageJob = useCallback((jobId: string) => {
    setSelectedImageJobId(jobId);
    setImageStageState({ jobId, activeIndex: 0, selectedIndices: [0], customMultiSelect: false });
    navigateTab('image-generation');
  }, [navigateTab]);

  const handleOpenVideoJob = useCallback((jobId: string) => {
    setSelectedVideoJobId(jobId);
    navigateTab('video-generation');
  }, [navigateTab]);

  const isCreateView = activeTab === 'agent' || activeTab === 'image-generation' || activeTab === 'video-generation';
  const studioMode: StudioMode = activeTab === 'image-generation' ? 'image' : activeTab === 'video-generation' ? 'video' : 'agent';
  const switchStudioMode = useCallback((mode: StudioMode) => {
    navigateTab(mode === 'image' ? 'image-generation' : mode === 'video' ? 'video-generation' : 'agent');
  }, [navigateTab]);
  const navItems = [
    {
      key: 'studio',
      icon: Sparkles,
      label: t('novaNav.studio'),
      active: isCreateView,
      onClick: () => {
        if (activeTab !== 'agent') navigateTab('agent');
      },
    },
    {
      key: 'canvas',
      icon: Frame,
      label: t('novaNav.canvasMode'),
      active: activeTab === 'canvas',
      onClick: () => navigateTab('canvas'),
    },
    {
      key: 'digital-human',
      icon: UserRound,
      label: t('novaNav.digitalHuman'),
      active: activeTab === 'digital-human',
      onClick: () => navigateTab('digital-human'),
    },
    {
      key: 'assets',
      icon: Images,
      label: t('novaNav.assets'),
      active: activeTab === 'assets',
      onClick: () => navigateTab('assets'),
    },
    {
      key: 'gallery',
      icon: LibraryBig,
      label: t('novaNav.gallery'),
      active: activeTab === 'prompt-gallery',
      onClick: () => {
        if (promptGallery.showPromptGallery) navigateTab('prompt-gallery');
        else promptGallery.handlePromptGalleryEntry();
      },
    },
    {
      key: 'tools',
      icon: Grid2X2,
      label: t('novaNav.tools'),
      active: activeTab === 'tools' || TOOL_TABS.includes(activeTab as ToolTabValue),
      onClick: () => navigateTab('tools'),
    },
  ];

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden lg:pl-[224px]">
      {/* 左侧栏（桌面端）：创作台 / 画布 / 数字人 / 素材 / 画廊 / 更多工具 */}
      <aside className="nova-shell-sidebar fixed inset-y-0 left-0 z-40 hidden w-[224px] flex-col bg-[var(--nova-chrome)] lg:flex">
        <div className="flex h-[68px] shrink-0 items-center px-4">
          <button
            type="button"
            onClick={promptGallery.handlePromptGalleryEntry}
            className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('header.logoAria')}
          >
            <img src="/favicon.png" alt={t('common.appName')} className="size-8 shrink-0 rounded-lg object-cover ring-1 ring-border/60" />
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="nova-brand truncate text-[15px] font-extrabold">{t('common.appName')}</span>
              <span className="mt-1 truncate text-[11px] leading-snug text-muted-foreground">{t('common.appSubtitle')}</span>
            </span>
          </button>
        </div>
        <nav className="flex shrink-0 flex-col gap-1 px-3 pt-3" aria-label={t('novaNav.menu')}>
          {navItems.map(item => (
            <button
              key={item.key}
              type="button"
              className="nova-nav-item"
              data-active={item.active}
              aria-current={item.active ? 'page' : undefined}
              onClick={item.onClick}
            >
              <item.icon className="size-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden">
          <SidebarProjectsPanel
            activeTab={activeTab}
            activeSessionId={activeSessionId ?? ''}
            activeCanvasProjectId={selectedCanvasProjectId}
            activeImageJobId={selectedImageJobId}
            activeVideoJobId={selectedVideoJobId}
            generationJobs={generationJobs}
            pluginJobs={pluginJobs}
            onSelectAgentSession={(sessionId) => {
              if (activeTab !== 'agent') navigateTab('agent');
              return handleAgentSessionChange(sessionId);
            }}
            onSelectImageTab={() => {
              setSelectedImageJobId(null);
              navigateTab('image-generation');
            }}
            onSelectImageJob={handleOpenImageJob}
            onDeleteImageJob={async (jobId) => {
              await workspace.removeJob(jobId);
              if (selectedImageJobId === jobId) setSelectedImageJobId(null);
            }}
            onSelectVideoTab={() => {
              setSelectedVideoJobId(null);
              navigateTab('video-generation');
            }}
            onSelectVideoJob={handleOpenVideoJob}
            onDeletePluginJob={(jobId) => {
              removePluginJob(jobId);
              if (selectedVideoJobId === jobId) setSelectedVideoJobId(null);
            }}
            onSelectDigitalHumanTab={() => navigateTab('digital-human')}
            onSelectCanvasProject={(projectId) => {
              setSelectedCanvasProjectId(projectId);
              navigateTab('canvas');
            }}
            onOpenAllProjects={(cat = 'all') => {
              setProjectsCategory(cat);
              navigateTab('projects');
            }}
            mobileOpen={agentSidebarOpen}
            onMobileOpenChange={setAgentSidebarOpen}
          />
        </div>
      </aside>

      {/* 主区域 */}
      <div
        className="studio-body studio-interactive flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"
        onPointerMove={handleStudioPointerMove}
      >
        <WorkspaceHeader
          queueStatus={queueStatus}
          onOpenSettings={() => openSettings()}
          onLogoClick={promptGallery.handlePromptGalleryEntry}
          modeSegment={
            activeTab === 'canvas' && selectedCanvasProjectId ? (
              <CanvasProjectHeaderBar
                projectId={selectedCanvasProjectId}
                onBack={() => setSelectedCanvasProjectId(null)}
              />
            ) : undefined
          }
        />

        <div
          className={cn(
            'mx-auto flex min-h-0 w-full min-w-0 flex-1 flex-col px-[21px] pt-2 pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-6',
            isChatTab || activeTab === 'canvas' || activeTab === 'image-generation' || activeTab === 'video-generation' || activeTab === 'digital-human'
              ? 'overflow-hidden'
              : 'overflow-y-auto'
          )}
        >
          <Tabs
            value={activeTab}
            onValueChange={value => navigateTab(value as WorkspaceTab)}
            orientation="horizontal"
            className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3"
          >
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <TabsContent value="image-generation" keepMounted className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {!activeImageJob ? (
                  <div className="agent-nova-home min-h-0 flex-1 overflow-y-auto p-0">
                    <section className="nova-hero nova-page-enter">
                      <div className="nova-creation-guide">
                        <h1 className="studio-greeting">今天想要创作什么画面？</h1>
                        <p className="max-w-xl text-center text-sm text-muted-foreground">
                          输入画面描述或添加参考图，支持实时构图与高精出图。
                        </p>
                      </div>
                      <StudioModeSwitch mode={studioMode} onChange={switchStudioMode} className="studio-mode-switch--lg" />
                      <div className="w-[min(960px,100%)]">
                        <ImageGenerationWorkbench
                          wideMode={false}
                          studioMode={studioMode}
                          onSwitchStudioMode={switchStudioMode}
                          onSubmitText={data => void submitTextToImage(data, stageSubmitActions, handleSubmitError)}
                          onSubmitImage={data => void submitImageToImage(data, stageSubmitActions, handleSubmitError)}
                          disabled={!workspace.hasApiKey}
                          onConfigureApiKey={() => openSettings()}
                          onDraftConsumed={handleImageDraftConsumed}
                          initialData={generationInitialData}
                          referenceDraft={referenceDraft}
                          layoutDraft={layoutDraft}
                          onLayoutDraftConsumed={handleLayoutDraftConsumed}
                          skillPromptDraft={imageSkillDraft}
                        />
                      </div>
                      <HitokotoLine />
                    </section>
                    <AgentSkillHub
                      mediaFilter="image"
                      selectedSkillId={selectedImageSkillId}
                      onUseSkill={skill => {
                        setSelectedImageSkillId(skill.id);
                        setImageSkillDraft({ id: Date.now(), prompt: skill.promptTemplate });
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="flex shrink-0 justify-center border-b border-border/50 py-1.5">
                      <StudioModeSwitch mode={studioMode} onChange={switchStudioMode} />
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pt-2 sm:px-4">
                      <ImageStudioStage
                        job={activeImageJob}
                        loadedImages={workspace.loadedImages}
                        activeIndex={currentActiveImageIndex}
                        selectedRefIndices={selectedRefIndexSet}
                        checkingServer={checkingJobIds.has(activeImageJob.id)}
                        onActiveIndexChange={handleStageActiveIndexChange}
                        onToggleRefIndex={handleToggleStageRefIndex}
                        onRetryDownload={workspace.retryDownload}
                        onCheckServerStatus={handleCheckStatus}
                        onRetryJob={job => workspace.retryJob(job)}
                        onDeleteJob={jobId => {
                          const target = generationJobs.find(j => j.id === jobId);
                          if (target && (target.status === 'queued' || target.status === '排队中' || target.status === 'processing')) {
                            workspace.setCancelJobId(jobId);
                          } else {
                            void workspace.removeJob(jobId);
                            if (selectedImageJobId === jobId) setSelectedImageJobId(null);
                          }
                        }}
                        onNewImage={() => setSelectedImageJobId(null)}
                        onApplyAnnotation={handleApplyStageAnnotation}
                        onResolvedImagesChange={handleStageResolvedImagesChange}
                      />
                    </div>
                    <div className="agent-nova-dock shrink-0">
                      <ImageGenerationWorkbench
                        wideMode={false}
                        studioMode={studioMode}
                        onSwitchStudioMode={switchStudioMode}
                        onSubmitText={data => void submitTextToImage(data, stageSubmitActions, handleSubmitError)}
                        onSubmitImage={data => void submitImageToImage(data, stageSubmitActions, handleSubmitError)}
                        disabled={!workspace.hasApiKey}
                        onConfigureApiKey={() => openSettings()}
                        onDraftConsumed={handleImageDraftConsumed}
                        initialData={generationInitialData}
                        referenceDraft={referenceDraft}
                        layoutDraft={layoutDraft}
                        onLayoutDraftConsumed={handleLayoutDraftConsumed}
                        skillPromptDraft={imageSkillDraft}
                        stageRefs={activeStageRefs}
                        onToggleStageRef={handleToggleStageRefIndex}
                        activeStageIndex={currentActiveImageIndex}
                      />
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent
                value="agent"
                keepMounted
                className="flex min-h-0 min-w-0 flex-1 flex-col"
              >
                {activeSessionId && (
                  <div className="flex min-h-0 min-w-0 flex-1">
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                      <AgentChatWorkspace
                        key={activeSessionId}
                        activeSessionId={activeSessionId}
                        sessionSwitcher={null}
                        wideMode={wideMode}
                        studioMode={studioMode}
                        onSwitchStudioMode={switchStudioMode}
                        onConfigureApiKey={() => openSettings()}
                        onToggleSidebar={() => setAgentSidebarOpen(prev => !prev)}
                        onConfigurePlugin={() => openSettings('plugins')}
                        galleryAccess={!galleryConfig.ready ? 'loading' : galleryConfig.mode === '3' ? 'disabled' : promptGallery.showPromptGallery ? 'allowed' : 'locked'}
                        onUnlockGallery={promptGallery.requestPromptGalleryAccess}
                        onOpenEditor={handleOpenAgentEditor}
                      />
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="video-generation" keepMounted className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {!activeVideoJob ? (
                  <div className="agent-nova-home min-h-0 flex-1 overflow-y-auto p-0">
                    <section className="nova-hero nova-page-enter">
                      <div className="nova-creation-guide">
                        <h1 className="studio-greeting">今天想要创作什么视频？</h1>
                        <p className="max-w-xl text-center text-sm text-muted-foreground">
                          全能参考 · 支持纯文本或结合图片、视频、音频生成。
                        </p>
                      </div>
                      <StudioModeSwitch mode={studioMode} onChange={switchStudioMode} className="studio-mode-switch--lg" />
                      <div className="w-[min(960px,100%)]">
                        <PluginWorkbench
                          wideMode={false}
                          studioMode={studioMode}
                          onSwitchStudioMode={switchStudioMode}
                          onConfigureCredential={() => openSettings('plugins')}
                          showToast={showToast}
                          skillPromptDraft={videoSkillDraft}
                          onJobStarted={jobId => setSelectedVideoJobId(jobId)}
                        />
                      </div>
                      <HitokotoLine />
                    </section>
                    <AgentSkillHub
                      mediaFilter="video"
                      selectedSkillId={selectedVideoSkillId}
                      onUseSkill={skill => {
                        setSelectedVideoSkillId(skill.id);
                        setVideoSkillDraft({ id: Date.now(), prompt: skill.promptTemplate });
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="flex shrink-0 justify-center border-b border-border/50 py-1.5">
                      <StudioModeSwitch mode={studioMode} onChange={switchStudioMode} />
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 py-2 sm:px-4">
                      <VideoStudioStage
                        job={activeVideoJob}
                        active={activeTab === 'video-generation' || isActivePluginJob(activeVideoJob)}
                        showToast={showToast}
                        onNewVideo={() => setSelectedVideoJobId(null)}
                        onDeleteJob={(jobId) => {
                          removePluginJob(jobId);
                          if (selectedVideoJobId === jobId) setSelectedVideoJobId(null);
                        }}
                      />
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="digital-human" keepMounted className="min-h-0 overflow-hidden">
                <DigitalHumanWorkspace
                  onConfigureCredential={() => openSettings('plugins')}
                  showToast={showToast}
                />
              </TabsContent>

              <TabsContent value="canvas" keepMounted className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                {activeTab === 'canvas' && agentEditorTask?.task.intent === 'canvas' && <Button variant="ghost" className="w-fit shrink-0 gap-2" onClick={() => void returnToAgent()}><ArrowLeft className="size-4" />{t('agent.workbench.returnToChat')}</Button>}
                <CanvasWorkspace
                  wideMode={wideMode}
                  onConfigureApiKey={() => openSettings()}
                  onEnableWideMode={() => {}}
                  showToast={showToast}
                  showPromptGallery={promptGallery.showPromptGallery}
                  agentTask={agentEditorTask?.task.intent === 'canvas' ? agentEditorTask : undefined}
                  onOpenEditor={handleOpenAgentEditor}
                  selectedProjectId={selectedCanvasProjectId}
                  onSelectProjectId={setSelectedCanvasProjectId}
                  onOpenAllProjects={() => {
                    setProjectsCategory('canvas');
                    navigateTab('projects');
                  }}
                />
              </TabsContent>

              <TabsContent value="projects" keepMounted className="min-h-0 flex-1 overflow-y-auto">
                <AllProjectsWorkspace
                  initialCategory={projectsCategory}
                  activeSessionId={activeSessionId ?? ''}
                  generationJobs={generationJobs}
                  pluginJobs={pluginJobs}
                  onSelectAgentSession={(sessionId) => {
                    navigateTab('agent');
                    return handleAgentSessionChange(sessionId);
                  }}
                  onSelectImageTab={() => {
                    setSelectedImageJobId(null);
                    navigateTab('image-generation');
                  }}
                  onSelectImageJob={handleOpenImageJob}
                  onDeleteImageJob={async (jobId) => {
                    await workspace.removeJob(jobId);
                    if (selectedImageJobId === jobId) setSelectedImageJobId(null);
                  }}
                  onSelectVideoTab={() => {
                    setSelectedVideoJobId(null);
                    navigateTab('video-generation');
                  }}
                  onSelectVideoJob={handleOpenVideoJob}
                  onDeletePluginJob={(jobId) => {
                    removePluginJob(jobId);
                    if (selectedVideoJobId === jobId) setSelectedVideoJobId(null);
                  }}
                  onSelectDigitalHumanTab={() => navigateTab('digital-human')}
                  onSelectCanvasProject={(projectId) => {
                    setSelectedCanvasProjectId(projectId);
                    navigateTab('canvas');
                  }}
                  onCreateCanvasProject={() => {
                    const id = createCanvasProject();
                    setSelectedCanvasProjectId(id);
                    navigateTab('canvas');
                  }}
                />
              </TabsContent>

              <TabsContent value="image-to-slice" keepMounted className="min-h-0 space-y-6 xl:flex xl:min-h-0 xl:flex-col">
                {activeTab === 'image-to-slice' && (agentEditorTask?.task.intent === 'slice'
                  ? <Button variant="ghost" className="w-fit shrink-0 gap-2" onClick={() => void returnToAgent()}><ArrowLeft className="size-4" />{t('agent.workbench.returnToChat')}</Button>
                  : <Button variant="ghost" size="sm" className="w-fit shrink-0 gap-2" onClick={() => navigateTab('tools')}><ArrowLeft className="size-4" />{t('novaNav.backToTools')}</Button>)}
                <SliceWorkspace
                  wideMode={wideMode}
                  onConfigureApiKey={() => openSettings()}
                  onEnableWideMode={() => {}}
                  showToast={showToast}
                  agentTask={agentEditorTask?.task.intent === 'slice' ? agentEditorTask : undefined}
                />
              </TabsContent>

              <TabsContent value="assets" keepMounted className={cn(wideMode ? 'space-y-6 xl:min-h-0 xl:min-w-0 xl:flex xl:flex-col' : 'space-y-6')}>
                <AssetsWorkspace wideMode={wideMode} active={activeTab === 'assets'} />
              </TabsContent>

              <TabsContent value="reverse-prompt" keepMounted className={cn(wideMode ? 'space-y-6 xl:min-h-0 xl:flex xl:flex-col' : 'space-y-6')}>
                {activeTab === 'reverse-prompt' && <Button variant="ghost" size="sm" className="w-fit shrink-0 gap-2" onClick={() => navigateTab('tools')}><ArrowLeft className="size-4" />{t('novaNav.backToTools')}</Button>}
                <ReversePromptForm
                  wideMode={wideMode}
                  disabled={!workspace.hasApiKey}
                  onConfigureApiKey={() => openSettings()}
                />
              </TabsContent>

              <TabsContent value="gif" keepMounted className={cn(wideMode ? 'space-y-6 xl:min-h-0 xl:flex xl:flex-col' : 'space-y-6')}>
                {activeTab === 'gif' && <Button variant="ghost" size="sm" className="w-fit shrink-0 gap-2" onClick={() => navigateTab('tools')}><ArrowLeft className="size-4" />{t('novaNav.backToTools')}</Button>}
                <GifGenerationWorkspace
                  wideMode={wideMode}
                  hasApiKey={workspace.hasApiKey}
                  onConfigureApiKey={() => openSettings()}
                  onError={message => showToast(message, 'error')}
                  showToast={showToast}
                />
              </TabsContent>

              {promptGallery.showPromptGallery && (
                <TabsContent value="prompt-gallery" keepMounted>
                  <div className={cn('bg-transparent p-0 shadow-none sm:rounded-2xl sm:bg-card sm:p-4 sm:shadow-sm sm:border sm:border-border', wideMode && 'sm:p-5')}>
                    <PromptGallery wideMode={wideMode} />
                  </div>
                </TabsContent>
              )}

              <TabsContent value="tools" keepMounted className="flex min-h-0 flex-1 flex-col">
                <MoreToolsPanel onOpenTool={tab => navigateTab(tab)} />
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </div>

      {/* 底部导航（窄屏） */}
      <nav className="studio-mobile-nav" aria-label={t('novaNav.menu')}>
        {navItems.map(item => (
          <button
            key={item.key}
            type="button"
            className="border-0 bg-transparent px-1 py-0"
            aria-current={item.active ? 'page' : undefined}
            onClick={item.onClick}
          >
            <item.icon className="size-[19px]" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onApiKeyChange={workspace.setHasApiKey}
        initialTab={settingsTab}
      />

      <MissingApiKeyDialog
        open={missingApiKeyDialogOpen}
        onOpenChange={setMissingApiKeyDialogOpen}
        onConfigure={() => openSettings()}
      />

      <PromptGalleryAccessDialog
        open={promptGallery.passwordDialogOpen}
        passwordInput={promptGallery.passwordInput}
        onPasswordChange={promptGallery.setPasswordInput}
        onClose={() => promptGallery.setPasswordDialogOpen(false)}
        onSubmit={() => void promptGallery.handlePasswordSubmit()}
      />

      {workspace.cancelJobId && createPortal(
        <ConfirmDialog
          title={t('workspace.cancelTaskTitle')}
          message={
            <>
              {t('workspace.cancelTaskMessage')}
              <span className="mt-1 block text-warning">{t('workspace.cancelTaskWarning')}</span>
            </>
          }
          confirmText={t('workspace.cancelTaskConfirm')}
          onConfirm={() => {
            const jobId = workspace.cancelJobId;
            workspace.setCancelJobId(null);
            if (jobId) {
              void workspace.removeJob(jobId);
            }
          }}
          onCancel={() => workspace.setCancelJobId(null)}
        />,
        document.body
      )}

      {error && createPortal(
        <div className="fixed bottom-4 right-4 z-[10000] max-w-sm rounded-xl border border-destructive/20 bg-card px-4 py-3 text-sm text-destructive shadow-lg">
          {error}
        </div>,
        document.body
      )}

      {toasts.map(toast => (
        <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </div>
  );
}
