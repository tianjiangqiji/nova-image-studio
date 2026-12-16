'use client';

import { useCallback, useMemo, useRef } from 'react';
import { AgentChatWorkspace } from '@/components/agent/AgentChatWorkspace';
import type { AgentChatExtension } from '@/hooks/useAgentChat';
import { useCanvasStore, type CanvasProject } from './stores/use-canvas-store';
import { buildCanvasAgentPrompt, CANVAS_AGENT_TOOLS, createCanvasToolExecutor } from './canvas-agent-tools';

interface CanvasProjectAgentProps {
  project: CanvasProject;
  sessionId: string;
  onClose: () => void;
}

export function CanvasProjectAgent({ project, sessionId, onClose }: CanvasProjectAgentProps) {
  const projectRef = useRef(project);
  projectRef.current = project;
  const getProject = useCallback(() => (
    useCanvasStore.getState().projects.find(item => item.id === projectRef.current.id) || projectRef.current
  ), []);
  const executeTool = useMemo(() => createCanvasToolExecutor(getProject), [getProject]);
  const extension = useMemo<AgentChatExtension>(() => ({
    extraTools: CANVAS_AGENT_TOOLS,
    executeTool,
    instructionsAppend: buildCanvasAgentPrompt(project),
    disableProposalTool: true,
    disableIntentRouting: true,
  }), [executeTool, project]);

  return (
    <AgentChatWorkspace
      activeSessionId={sessionId}
      title="画布 Agent"
      variant="panel"
      extension={extension}
      onClosePanel={onClose}
    />
  );
}
