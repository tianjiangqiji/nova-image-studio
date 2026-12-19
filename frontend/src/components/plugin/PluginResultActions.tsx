'use client';

import { useState, useSyncExternalStore } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { nanoid } from 'nanoid';
import { Button, buttonVariants } from '@/components/ui/button';
import { GenerationConfirmDialog } from '@/components/workspace/dialogs/GenerationConfirmDialog';
import { useI18n } from '@/lib/i18n';
import { getPluginJobsServerSnapshot, getPluginJobsSnapshot, loadPluginJobs, subscribePluginJobs, type PluginJob } from '@/lib/plugin-job-store';
import { getPluginCredential, getPluginRegistryServerSnapshot, getPluginRegistrySnapshot, subscribePluginRegistry } from '@/lib/plugin-registry-client';
import {
  buildScope, coerceFieldValues, defaultFieldValues, estimateCost, findModel, getVideoPlugins, isFieldVisible,
  localizePlugin, matchCondition, resolveModel, summarizeSchemaParams,
} from '@/lib/plugin-schema';
import type { PluginAsset } from '@/lib/plugin-task-client';
import { startPluginJob } from '@/lib/plugin-upload-runner';

interface ResultProps {
  job: PluginJob;
  asset: PluginAsset;
  index?: number;
  onCreated?: (id: string) => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export function PluginResultActions(props: ResultProps) {
  const { locale } = useI18n();
  const { asset, index } = props;
  const frame = asset.lastFrameUrl;
  const showFrame = frame && /^https?:\/\//i.test(frame);
  if (!showFrame && !asset.draftTaskId) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {index !== undefined && <span>{locale === 'en' ? 'Output' : '成片'} {index + 1}</span>}
      {showFrame && <a href={frame} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
        {locale === 'en' ? 'Last frame' : '查看尾帧'}<ArrowUpRight />
      </a>}
      {asset.draftTaskId && <UpgradeAction {...props} draftId={asset.draftTaskId} />}
    </div>
  );
}

function UpgradeAction({ job, asset, draftId, onCreated, showToast }: ResultProps & { draftId: string }) {
  const { locale } = useI18n();
  const english = locale === 'en';
  const [confirm, setConfirm] = useState(false);
  const [now] = useState(Date.now);
  const registry = useSyncExternalStore(subscribePluginRegistry, getPluginRegistrySnapshot, getPluginRegistryServerSnapshot);
  const jobs = useSyncExternalStore(subscribePluginJobs, getPluginJobsSnapshot, getPluginJobsServerSnapshot);
  const installed = getVideoPlugins(registry.plugins).find(item => item.id === job.pluginId);
  const upgrade = installed?.uiSchema.upgrade;
  if (!installed || !upgrade || !matchCondition(upgrade.when, buildScope(job.facets, job.fields))) return null;
  const plugin = localizePlugin(installed, locale);
  const schema = plugin.uiSchema;
  const facets = { ...job.facets, ...upgrade.target };
  const model = resolveModel(schema, facets);
  if (!model) return null;
  const target = Object.values(upgrade.target).join(' · ');
  const expires = asset.upgradeExpiresAt;
  const completedAt = job.subTasks?.find(task => task.assets?.some(item => item.draftTaskId === draftId))?.completedAt;
  const deadline = typeof expires === 'number' ? expires * (expires < 1e12 ? 1000 : 1)
    : expires ? Date.parse(expires) : Date.parse(completedAt ?? job.completedAt ?? job.createdAt) + upgrade.validHours * 3600000;
  const matches = (item: PluginJob) => item.pluginId === job.pluginId && item.upgradedFrom === draftId && item.status !== 'failed';
  const existing = jobs.find(matches);
  const expired = english ? 'Draft expired' : '样片已过期';
  const label = existing ? existing.status === 'completed' ? (english ? 'Upgraded' : '已转正') : (english ? 'Upgrading' : '转正中')
    : !(now < deadline) ? expired : english ? `Upgrade to ${target}` : `转为 ${target} 正片`;
  const carried = Object.fromEntries(Object.entries(job.fields).filter(([key]) => !upgrade.carryFields || upgrade.carryFields.includes(key)));
  const fields = coerceFieldValues(schema, facets, { ...defaultFieldValues(schema, facets), ...carried });
  const idField = schema.fields.find(field => field.key === upgrade.idField);
  if (!idField || !isFieldVisible(idField, buildScope(facets, fields))) return null;
  const modelInfo = findModel(plugin, model);
  const cost = estimateCost(plugin, model, fields, facets);
  const currency = modelInfo?.price?.currency || job.currency;
  const parameters = summarizeSchemaParams(plugin, facets, fields);
  const submit = () => {
    setConfirm(false);
    if (loadPluginJobs().some(matches)) return;
    const started = new Date();
    if (!(started.getTime() < deadline)) return showToast?.(expired, 'error');
    const credential = getPluginCredential(plugin);
    if (!credential.apiKey) return showToast?.(english ? 'Configure the plugin API key first.' : '请先配置插件 API 密钥', 'error');
    const id = `plugin_${nanoid()}`;
    startPluginJob({
      items: [],
      job: {
        id, status: 'uploading', pluginId: plugin.id, pluginName: plugin.name, pluginVersion: plugin.version,
        model, modelLabel: modelInfo?.shortName || modelInfo?.name || model, prompt: job.prompt,
        facets, fields, paramSummary: parameters, estimatedCost: cost, currency,
        createdAt: started.toISOString(), upgradedFrom: draftId,
      },
      buildPayload: () => ({ ...credential, pluginId: plugin.id, model, facets, fields: { ...fields, [upgrade.idField]: draftId } }),
    });
    onCreated?.(id);
    showToast?.(english ? 'Upgrade submitted' : '已提交转正任务', 'success');
  };
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={!!existing || !(now < deadline)} onClick={() => setConfirm(true)}>{label}</Button>
      {confirm && <GenerationConfirmDialog onCancel={() => setConfirm(false)} onConfirm={submit} summary={{
        title: label, provider: plugin.name, model, count: 1, parameters,
        estimatedCost: cost === null ? null : `${currency} ${cost.toFixed(2)}`,
        warning: english ? 'The original draft is reused. This one-time upgrade is billed separately.' : '沿用原样片的素材和声音，每条样片仅可转正一次，单独计费。',
      }} />}
    </>
  );
}
