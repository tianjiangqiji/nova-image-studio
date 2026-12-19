'use client';

import type { ReactNode } from 'react';
import {
  Bot, Film, FolderOpen, Frame, Grid2X2, Heart, ImageIcon, Images, LibraryBig,
  MessageSquarePlus, Package, Plus, ScanSearch, Scissors, Settings, Sparkles, UserRound,
} from 'lucide-react';
import { LanguageToggle } from '@/components/LanguageToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { NovaQueueStatus } from '@/lib/ccode-task-client';
import { useI18n } from '@/lib/i18n';

const modes = [
  { key: 'agent', label: 'tabs.agent', icon: Bot },
  { key: 'image-generation', label: 'space.image', icon: ImageIcon },
  { key: 'video-generation', label: 'space.video', icon: Film },
] as const;
const sections = [
  { key: 'canvas', label: 'space.canvas', icon: Frame },
  { key: 'digital-human', label: 'space.human', icon: UserRound },
  { key: 'assets', label: 'space.assets', icon: Images },
  { key: 'prompt-gallery', label: 'space.gallery', icon: LibraryBig },
] as const;
const tools = [
  { key: 'image-to-slice', label: 'tabs.slice', icon: Scissors },
  { key: 'reverse-prompt', label: 'tabs.reversePrompt', icon: ScanSearch },
  { key: 'gif', label: 'tabs.gif', icon: Film },
] as const;

type CreationMode = typeof modes[number]['key'];
export type WorkspaceTab = CreationMode | typeof sections[number]['key'] | typeof tools[number]['key'] | 'projects';

export function SpaceModeSwitch({ active, onChange }: { active: WorkspaceTab; onChange: (mode: CreationMode) => void }) {
  const { t } = useI18n();
  return (
    <div className="studio-mode-switch studio-mode-switch--lg" role="group" aria-label={t('space.mode')}>
      {modes.map(({ key, label, icon: Icon }) => (
        <button type="button" key={key} data-active={active === key} aria-pressed={active === key} onClick={() => onChange(key)}>
          <Icon size={14} /><span>{t(label)}</span>
        </button>
      ))}
    </div>
  );
}

type NavigationProps = {
  active: WorkspaceTab;
  queue: NovaQueueStatus | null;
  gallery: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onGallery: () => void;
  onNew: () => void;
  onSettings: (tab?: 'plugins' | 'about') => void;
  children: ReactNode;
};

export function SpaceNavigation({ active, queue, gallery, onNavigate, onGallery, onNew, onSettings, children }: NavigationProps) {
  const { t } = useI18n();
  const creating = modes.some(mode => mode.key === active);
  const inTools = tools.some(tool => tool.key === active);

  return (
    <>
      <aside className="space-aside nova-shell-sidebar">
        <button type="button" className="space-brand" onClick={onGallery} aria-label={t('header.logoAria')}>
          <img className="size-8 rounded-lg ring-1 ring-border/60" src="/favicon.png" alt="" />
          <span className="flex min-w-0 flex-col items-start">
            <span className="nova-brand">Nova Studio</span>
            <span className="mt-1 text-[11px] leading-snug text-muted-foreground">{t('space.subtitle')}</span>
          </span>
        </button>
        <nav className="space-nav" aria-label={t('space.navigation')}>
          <button type="button" className="nova-nav-item space-create" data-active={creating} aria-current={creating ? 'page' : undefined} onClick={creating ? onNew : () => onNavigate('agent')}>
            <span className="space-create-label"><Sparkles size={16} />{t('space.create')}</span>
            <span className="space-create-new"><Plus size={16} />{t('space.new')}</span>
          </button>
          {sections.map(({ key, label, icon: Icon }) => key === 'prompt-gallery' && !gallery ? null : (
            <button type="button" key={key} className="nova-nav-item" data-active={active === key} aria-current={active === key ? 'page' : undefined}
              onClick={() => onNavigate(key)}>
              <Icon size={16} />{t(label)}
            </button>
          ))}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className="nova-nav-item" data-active={inTools} aria-current={inTools ? 'page' : undefined}>
              <Grid2X2 size={16} />{t('space.tools')}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              {tools.map(({ key, label, icon: Icon }) => (
                <DropdownMenuItem key={key} onClick={() => onNavigate(key)}><Icon />{t(label)}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        {children}
      </aside>
      <header className="space-top nova-shell-header">
        <button type="button" aria-label={t('header.logoAria')} className="flex shrink-0 items-center gap-2 font-semibold lg:hidden" onClick={onGallery}>
          <img className="size-7 rounded-lg" src="/favicon.png" alt="" /><span className="space-brand-name">Nova Studio</span>
        </button>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-1.5">
          {queue ? (
            <div className="space-queue">
              <span>{t('header.concurrency', { count: queue.displayConcurrency })} / {queue.configuredConcurrency}</span>
              <span className={queue.remainingQueueSlots === 0 ? 'text-destructive' : undefined}>{t('header.queued', { count: queue.queuedCount })}{queue.maxQueueSize !== undefined && ` / ${queue.maxQueueSize}`}</span>
              <span className="hidden lg:inline">{t('header.queueStatus', { status: queue.acceptingNewTasks ? t('common.enabled') : t('common.disabled') })}</span>
              {queue.serverMessage && <span className="truncate text-destructive" title={queue.serverMessage}>{queue.serverMessage}</span>}
            </div>
          ) : <span className="hidden text-[11px] text-muted-foreground sm:inline">{t('header.queueUnknown')}</span>}
          <button type="button" aria-label={t('space.projects')} className="nova-icon-btn lg:!hidden" onClick={() => onNavigate('projects')}><FolderOpen size={16} /></button>
          <button type="button" aria-label={t('space.newChat')} className="nova-icon-btn lg:!hidden" onClick={onNew}><MessageSquarePlus size={16} /></button>
          <button type="button" className="nova-icon-btn" title={t('space.sponsors')} aria-label={t('space.sponsors')} onClick={() => onSettings('about')}><Heart size={16} /></button>
          <button type="button" className="nova-icon-btn" title={t('space.plugins')} aria-label={t('space.plugins')} onClick={() => onSettings('plugins')}><Package size={16} /></button>
          <LanguageToggle className="nova-icon-btn" />
          <ThemeToggle space />
          <button type="button" className="nova-icon-btn" title={t('header.settings')} aria-label={t('header.settings')} onClick={() => onSettings()}><Settings size={16} /></button>
        </div>
      </header>
    </>
  );
}
