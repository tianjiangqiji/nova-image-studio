'use client';

import { useState } from 'react';
import { Link2, Unlink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  SLICE_RADIUS_CORNERS,
  getSliceFieldMax,
  getSliceRadii,
  type SliceRadiusCorner,
} from '@/lib/slice-geometry';
import type { SliceAsset, SliceScreen } from '@/lib/slice-types';

const SLICE_KIND_KEYS = [
  'manual_slice',
  'illustration',
  'icon',
  'complex-decoration',
  'product',
  'background',
  'text',
  'button',
  'card',
  'navigation',
  'other',
] as const;

/** 多选时若各项取值不同，输入框显示空占位（源项目行为）。 */
const MIXED = '';

interface SlicePropertyPanelProps {
  /** 当前选中的切图（可多选） */
  selected: SliceAsset[];
  screen: SliceScreen;
  /** 局部更新：作用于全部选中项 */
  onUpdate: (ids: string[], patch: Partial<SliceAsset>) => void;
  onOpenInpaint: (id: string) => void;
  onRecrop: (ids: string[]) => void;
  /** 本地透明化（不消耗 AI 额度） */
  onTransparent: (ids: string[]) => void;
  onRestoreTransparency: (ids: string[]) => void;
  transparencyBusy?: boolean;
}

/**
 * 常驻切图属性面板（取代原先的 SliceSettingsDrawer 弹窗）。
 *
 * 相比弹窗的三点改进：
 * 1. 不遮挡画布 —— 改坐标时能同时看到框在动；
 * 2. 数字输入失焦/回车才提交，配合 store 的 mergeCommit 把连续输入合并成一条历史；
 * 3. 支持多选批量编辑，值不一致时显示空占位。
 */
export function SlicePropertyPanel({
  selected,
  screen,
  onUpdate,
  onOpenInpaint,
  onRecrop,
  onTransparent,
  onRestoreTransparency,
  transparencyBusy,
}: SlicePropertyPanelProps) {
  const { t } = useI18n();
  const ids = selected.map((a) => a.id);
  const single = selected.length === 1 ? selected[0] : null;
  const multi = selected.length > 1;

  /** 取所有选中项的共同值，不一致返回 null。 */
  function shared<T>(pick: (a: SliceAsset) => T): T | null {
    if (selected.length === 0) return null;
    const first = pick(selected[0]);
    return selected.every((a) => pick(a) === first) ? first : null;
  }

  const sharedName = shared((a) => a.name);
  const sharedType = shared((a) => a.type);
  const sharedX = shared((a) => Math.round(a.placement.x));
  const sharedY = shared((a) => Math.round(a.placement.y));
  const sharedW = shared((a) => Math.round(a.placement.width));
  const sharedH = shared((a) => Math.round(a.placement.height));

  // 四角圆角的共同值
  const radiiOf = (a: SliceAsset) => getSliceRadii(a, screen);
  const sharedRadii = SLICE_RADIUS_CORNERS.reduce<Record<SliceRadiusCorner, number | null>>(
    (acc, corner) => {
      acc[corner] = shared((a) => radiiOf(a)[corner]);
      return acc;
    },
    { topLeft: null, topRight: null, bottomRight: null, bottomLeft: null },
  );

  const [linkRadius, setLinkRadius] = useState(true);
  const allTransparent = selected.length > 0 && selected.every((a) => a.transparent);

  if (selected.length === 0) {
    return (
      <div className="border-t border-border px-3 py-4 text-center text-xs text-muted-foreground">
        {t('slice.props.selectOneHint')}
      </div>
    );
  }

  const typeOptions = SLICE_KIND_KEYS.map((value) => ({
    value,
    label: t(`slice.kinds.${value}`),
  }));
  const cornerLabels: Record<SliceRadiusCorner, string> = {
    topLeft: t('slice.props.topLeft'),
    topRight: t('slice.props.topRight'),
    bottomRight: t('slice.props.bottomRight'),
    bottomLeft: t('slice.props.bottomLeft'),
  };

  const radiusMax = single
    ? getSliceFieldMax(single.placement, 'radius', screen)
    : Math.min(...selected.map((a) => getSliceFieldMax(a.placement, 'radius', screen)));

  const commitPlacement = (field: 'x' | 'y' | 'width' | 'height', raw: string) => {
    if (raw.trim() === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    // 逐个应用：每个切图的合法上限取决于它自己的尺寸
    for (const asset of selected) {
      const max = getSliceFieldMax(asset.placement, field, screen);
      const min = field === 'width' || field === 'height' ? 1 : 0;
      const clamped = Math.round(Math.max(min, Math.min(value, max)));
      onUpdate([asset.id], { placement: { ...asset.placement, [field]: clamped } });
    }
  };

  const commitRadius = (corner: SliceRadiusCorner, raw: string) => {
    if (raw.trim() === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    for (const asset of selected) {
      const max = getSliceFieldMax(asset.placement, 'radius', screen);
      const clamped = Math.round(Math.max(0, Math.min(value, max)));
      const current = getSliceRadii(asset, screen);
      const nextRadii = linkRadius
        ? { topLeft: clamped, topRight: clamped, bottomRight: clamped, bottomLeft: clamped }
        : { ...current, [corner]: clamped };
      onUpdate([asset.id], {
        radii: nextRadii,
        radius: Math.max(...SLICE_RADIUS_CORNERS.map((c) => nextRadii[c])),
      });
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border px-3 py-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t('slice.props.title')}</h3>
        {multi && <span className="text-[10px] text-muted-foreground">{t('slice.props.batchEditing', { count: selected.length })}</span>}
      </div>

      <Field label={t('slice.props.nameLabel')}>
        <CommitInput
          value={sharedName ?? MIXED}
          placeholder={multi && sharedName === null ? t('slice.props.multipleValues') : t('slice.unnamed')}
          onCommit={(next) => {
            if (next.trim() === '') return;
            onUpdate(ids, { name: next });
          }}
        />
      </Field>

      <Field label={t('slice.props.typeLabel')}>
        <Select
          value={sharedType ?? ''}
          onValueChange={(v) => onUpdate(ids, { type: v })}
          options={
            sharedType === null ? [{ value: '', label: t('slice.props.multipleValues') }, ...typeOptions] : typeOptions
          }
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="X">
          <CommitInput
            type="number"
            value={sharedX === null ? MIXED : String(sharedX)}
            placeholder={sharedX === null ? t('slice.props.multipleValues') : undefined}
            onCommit={(next) => commitPlacement('x', next)}
          />
        </Field>
        <Field label="Y">
          <CommitInput
            type="number"
            value={sharedY === null ? MIXED : String(sharedY)}
            placeholder={sharedY === null ? t('slice.props.multipleValues') : undefined}
            onCommit={(next) => commitPlacement('y', next)}
          />
        </Field>
        <Field label={t('slice.props.widthLabel')}>
          <CommitInput
            type="number"
            value={sharedW === null ? MIXED : String(sharedW)}
            placeholder={sharedW === null ? t('slice.props.multipleValues') : undefined}
            onCommit={(next) => commitPlacement('width', next)}
          />
        </Field>
        <Field label={t('slice.props.heightLabel')}>
          <CommitInput
            type="number"
            value={sharedH === null ? MIXED : String(sharedH)}
            placeholder={sharedH === null ? t('slice.props.multipleValues') : undefined}
            onCommit={(next) => commitPlacement('height', next)}
          />
        </Field>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{t('slice.props.radiusLabel', { max: radiusMax })}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setLinkRadius((v) => !v)}
            title={linkRadius ? t('slice.props.radiusLinkedTitle') : t('slice.props.radiusUnlinkedTitle')}
            aria-label={t('slice.props.toggleLinkRadiusAria')}
          >
            {linkRadius ? (
              <Link2 className="size-3.5 text-primary" />
            ) : (
              <Unlink className="size-3.5" />
            )}
          </Button>
        </div>
        <div className={cn('grid gap-2', linkRadius ? 'grid-cols-1' : 'grid-cols-2')}>
          {linkRadius ? (
            <CommitInput
              type="number"
              value={
                sharedRadii.topLeft !== null &&
                SLICE_RADIUS_CORNERS.every((c) => sharedRadii[c] === sharedRadii.topLeft)
                  ? String(sharedRadii.topLeft)
                  : MIXED
              }
              placeholder={t('slice.props.uniformCorners')}
              onCommit={(next) => commitRadius('topLeft', next)}
            />
          ) : (
            SLICE_RADIUS_CORNERS.map((corner) => (
              <Field key={corner} label={cornerLabels[corner]}>
                <CommitInput
                  type="number"
                  value={sharedRadii[corner] === null ? MIXED : String(sharedRadii[corner])}
                  placeholder={sharedRadii[corner] === null ? t('slice.props.multipleValues') : undefined}
                  onCommit={(next) => commitRadius(corner, next)}
                />
              </Field>
            ))
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => onRecrop(ids)}>
          {t('slice.props.recropBtn')}
        </Button>
        {single && (
          <Button variant="outline" size="sm" className="flex-1" onClick={() => onOpenInpaint(single.id)}>
            {t('slice.aiInpaintSpace')}
          </Button>
        )}
        {allTransparent ? (
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => onRestoreTransparency(ids)}
          >
            {t('slice.restoreOp', { op: t('slice.processOps.transparent') })}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            disabled={transparencyBusy}
            onClick={() => onTransparent(ids)}
            title={t('slice.editor.transAllTitle')}
          >
            {transparencyBusy ? t('slice.editor.transparentizing') : t('slice.ctxLocalTransparent', { suffix: '' })}
          </Button>
        )}
      </div>

      {single?.reason && (
        <p className="rounded-md bg-muted/50 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
          {t('slice.props.aiReason', { reason: single.reason })}
          {typeof single.confidence === 'number' && t('slice.props.confidence', { percent: Math.round(single.confidence * 100) })}
        </p>
      )}
    </div>
  );
}

/**
 * 受控输入：编辑期间只改本地 state，失焦或回车才提交。
 *
 * 这样做的原因：原实现每个 onChange 都写 store，既产生大量中间历史，
 * 也会在输入 "10" 的过程中先用 "1" 触发一次重裁剪。
 */
function CommitInput({
  value,
  onCommit,
  type = 'text',
  placeholder,
}: {
  value: string;
  onCommit: (next: string) => void;
  type?: 'text' | 'number';
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  // 外部值变化（选中项切换、撤销、画布拖拽）时同步回输入框。
  // 这里用 React 官方的"渲染期根据 prop 变化调整 state"写法，而不是 useEffect + setState：
  // 后者会多一轮渲染，且触发 react-hooks/set-state-in-effect。
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(value);
  }

  return (
    <Input
      type={type}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (draft !== value) onCommit(draft);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
