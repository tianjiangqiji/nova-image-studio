'use client';

import { useState } from 'react';
import { ArrowLeft, Check, CloudAlert, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { flushPendingCanvasSave, useCanvasStore } from './stores/use-canvas-store';
import { useI18n } from '@/lib/i18n';

interface CanvasProjectHeaderBarProps {
  projectId: string;
  onBack: () => void;
}

export function CanvasProjectHeaderBar({ projectId, onBack }: CanvasProjectHeaderBarProps) {
  const { t } = useI18n();
  const projectTitle = useCanvasStore(
    state => state.projects.find(project => project.id === projectId)?.title || t('canvas.untitled'),
  );
  const renameProject = useCanvasStore(state => state.renameProject);
  const saveStatus = useCanvasStore(state => state.saveStatus);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 shrink-0 rounded-full px-3 text-xs"
        onClick={() => {
          void flushPendingCanvasSave().then(onBack);
        }}
      >
        <ArrowLeft className="mr-1 size-3.5" />
        {t('canvas.canvasList')}
      </Button>

      {titleDraft !== null ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            renameProject(projectId, titleDraft);
            setTitleDraft(null);
          }}
        >
          <Input
            autoFocus
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={() => {
              renameProject(projectId, titleDraft);
              setTitleDraft(null);
            }}
            className="h-8 w-44 rounded-full px-3 text-xs"
          />
        </form>
      ) : (
        <button
          type="button"
          title={t('canvas.clickToRename')}
          onClick={() => setTitleDraft(projectTitle)}
          className="max-w-48 truncate rounded-full border border-border/70 bg-card/70 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground"
        >
          {projectTitle}
        </button>
      )}

      <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex" aria-live="polite">
        {saveStatus === 'saving' ? (
          <LoaderCircle className="size-3 animate-spin" />
        ) : saveStatus === 'error' ? (
          <CloudAlert className="size-3 text-destructive" />
        ) : (
          <Check className="size-3" />
        )}
        {saveStatus === 'saving'
          ? t('canvas.saveStatusSaving')
          : saveStatus === 'error'
            ? t('canvas.saveStatusError')
            : t('canvas.saveStatusSaved')}
      </span>
    </div>
  );
}
