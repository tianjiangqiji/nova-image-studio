import { t } from '@/lib/i18n';
import {
  isActivePluginJob,
  loadPluginJobs,
  updatePluginJob,
  updatePluginSubTask,
  type PluginJob,
} from '@/lib/plugin-job-store';
import { ackPluginTask, getPluginTask, probeMediaUrl, type PluginAsset } from '@/lib/plugin-task-client';

type ToastHandler = (message: string, type: 'success' | 'error' | 'info') => void;

/** 轮询单个仍在运行中的插件任务（兼容并发 subTasks 与单 serverTaskId） */
export async function pollSinglePluginJob(
  job: PluginJob,
  showToast?: ToastHandler,
): Promise<void> {
  if (!isActivePluginJob(job)) return;

  if (job.subTasks && job.subTasks.length > 0) {
    for (const sub of job.subTasks) {
      if (!sub.serverTaskId || sub.serverTaskId.startsWith('failed_')) continue;
      if (sub.status === 'completed' || sub.status === 'failed') continue;
      try {
        const res = await getPluginTask(sub.serverTaskId);
        if (res.status === 'completed') {
          updatePluginSubTask(job.id, sub.serverTaskId, {
            status: 'completed',
            assets: res.result?.assets?.length ? res.result.assets : sub.assets,
            completedAt: new Date().toISOString(),
            progress: 100,
            upstreamStatus: 'completed',
          });
          void ackPluginTask(sub.serverTaskId);
        } else if (res.status === 'failed' || res.status === 'expired') {
          updatePluginSubTask(job.id, sub.serverTaskId, {
            status: 'failed',
            error: res.error || t('plugins.history.generateFailedFallback'),
            completedAt: new Date().toISOString(),
          });
        } else {
          const nextStatus = res.status === 'queued' || res.status === '排队中' ? 'queued' : 'processing';
          const nextProgress = typeof res.progress === 'number' ? res.progress : undefined;
          updatePluginSubTask(job.id, sub.serverTaskId, {
            status: nextStatus,
            progress: nextProgress,
            upstreamStatus: res.upstreamStatus,
          });
        }
      } catch (err) {
        console.warn(`[plugin-job-poller] 轮询子任务 ${sub.serverTaskId} 错误:`, err);
      }
    }

    const updatedJob = loadPluginJobs().find((j) => j.id === job.id);
    if (updatedJob?.status === 'completed' && updatedJob.subTasks) {
      const successCount = updatedJob.subTasks.filter((st) => st.status === 'completed').length;
      showToast?.(
        t('plugins.history.subtaskAllCompleted', { success: successCount, total: updatedJob.subTasks.length }),
        'success',
      );
    }
    return;
  }

  if (!job.serverTaskId) return;
  try {
    const res = await getPluginTask(job.serverTaskId);
    if (res.status === 'completed') {
      updatePluginJob(job.id, {
        status: 'completed',
        assets: res.result?.assets?.length ? res.result.assets : job.assets,
        completedAt: new Date().toISOString(),
        progress: 100,
        upstreamStatus: 'completed',
      });
      void ackPluginTask(job.serverTaskId);
      showToast?.(t('plugins.history.generateSuccessToast'), 'success');
    } else if (res.status === 'failed' || res.status === 'expired') {
      updatePluginJob(job.id, {
        status: 'failed',
        error: res.error || t('plugins.history.generateFailedFallback'),
        completedAt: new Date().toISOString(),
      });
      showToast?.(res.error || t('plugins.history.generateFailedFallback'), 'error');
    } else {
      const nextStatus = res.status === 'queued' || res.status === '排队中' ? 'queued' : 'processing';
      const nextProgress = typeof res.progress === 'number' ? res.progress : undefined;
      if (
        job.status !== nextStatus
        || job.progress !== nextProgress
        || job.upstreamStatus !== res.upstreamStatus
      ) {
        updatePluginJob(job.id, {
          status: nextStatus,
          progress: nextProgress,
          upstreamStatus: res.upstreamStatus,
        });
      }
    }
  } catch (error) {
    console.warn(`[plugin-job-poller] 轮询任务 ${job.id} 错误:`, error);
  }
}

/** 轮询全部活跃中的服务端插件任务 */
export async function pollAllActivePluginJobs(showToast?: ToastHandler): Promise<void> {
  const activeJobs = loadPluginJobs().filter(
    (job) => isActivePluginJob(job) && (job.serverTaskId || job.subTasks?.some((st) => st.serverTaskId)),
  );
  for (const job of activeJobs) {
    await pollSinglePluginJob(job, showToast);
  }
}

/** 下载插件生成媒体（优先 CORS Blob 本地保存，失败回退直接打开） */
export async function downloadPluginAsset(
  asset: PluginAsset,
  filenamePrefix: string,
): Promise<{ alive: boolean; downloaded: boolean }> {
  if (!asset.url) return { alive: false, downloaded: false };
  const alive = await probeMediaUrl(asset.url);
  if (!alive) return { alive: false, downloaded: false };

  const filename = `${filenamePrefix}_${Date.now()}.mp4`;
  const response = await fetch(asset.url, { mode: 'cors' }).catch(() => null);
  if (response && response.ok) {
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(blobUrl);
    return { alive: true, downloaded: true };
  }

  const anchor = document.createElement('a');
  anchor.href = asset.url;
  anchor.download = filename;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return { alive: true, downloaded: true };
}
