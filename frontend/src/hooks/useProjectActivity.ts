import { useEffect, useMemo, useState } from 'react';
import type { StoredJob } from '@/lib/job-store';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import type { PluginJob } from '@/lib/plugin-job-store';

const storageKey = 'nova-projects-unread';
export type AgentActivity = { id: string; status: 'processing' | 'completed' | 'failed' };

export function useProjectActivity(images: StoredJob[], videos: PluginJob[], agent: AgentActivity | undefined, selected: string) {
  const [unread, setUnread] = useState(() => new Set(loadJsonFromStorage<{ keys: string[] }>(storageKey).keys));
  const { pending, completed } = useMemo(() => {
    const pending = new Set<string>();
    const completed = new Set<string>();
    function track(key: string, status: PluginJob['status']) {
      if (status === 'failed') return;
      (status === 'completed' ? completed : pending).add(key);
    }
    for (const job of images) track(`image:${job.id}`, job.status);
    for (const job of videos) track(`${job.digitalHuman ? 'digital-human' : 'video'}:${job.id}`, job.status);
    if (agent) track(`agent:${agent.id}`, agent.status);
    return { pending, completed };
  }, [images, videos, agent]);

  const [previous, setPrevious] = useState(pending);
  const finished = [...previous].filter(key => !pending.has(key));
  if (finished.length || previous.size !== pending.size) setPrevious(pending);

  const added = finished.filter(key => completed.has(key) && (document.hidden || key !== selected));
  const retained = [...unread].filter(key => key.startsWith('agent:') ? !pending.has(key) : completed.has(key));
  if (added.length || retained.length !== unread.size) setUnread(new Set([...retained, ...added]));

  useEffect(() => {
    saveJsonToStorage(storageKey, { keys: [...unread] });
  }, [unread]);

  function markRead(key: string) {
    if (!unread.has(key)) return;
    const next = new Set(unread);
    next.delete(key);
    setUnread(next);
  }

  return { pending, unread, markRead };
}
