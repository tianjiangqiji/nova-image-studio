"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { ArrowUp, Bot, LoaderCircle, MessageSquareText, PanelsTopLeft, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { getDefaultConfiguredTextModel } from "@/lib/model-endpoints";
import { loadAgentSession, putMessage } from "@/lib/agent-context-store";
import type { AgentMessage } from "@/lib/agent-chat-config";
import { streamAgentChat, type StreamAgentHandle } from "@/lib/agent-chat-client";
import { generateUUID } from "@/lib/uuid";
import type { CanvasProject } from "./stores/use-canvas-store";
import type { CanvasNodeData } from "./types";
import { getNodeSpec } from "./constants";
import { buildCanvasAgentPrompt, CANVAS_AGENT_TOOLS, createCanvasToolExecutor, type CanvasAgentEditorHandle } from "./canvas-agent-tools";

type CanvasProjectAgentProps = {
  project: CanvasProject;
  editorRef: RefObject<CanvasAgentEditorHandle | null>;
  onConfigureApiKey: () => void;
  onClose: () => void;
};

type DeleteRequest = {
  nodes: CanvasNodeData[];
  resolve: (confirmed: boolean) => void;
};

export function CanvasProjectAgent({ project, editorRef, onConfigureApiKey, onClose }: CanvasProjectAgentProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const line = (zh: string, english: string) => en ? english : zh;
  const sessionId = `canvas:${project.id}`;
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"canvas" | "history">("history");
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<StreamAgentHandle | null>(null);
  const pendingDelete = useRef<DeleteRequest | null>(null);
  const alive = useRef(false);
  const runId = useRef(0);

  const abortRun = useCallback(() => {
    runId.current++;
    streamRef.current?.abort();
    streamRef.current = null;
    pendingDelete.current?.resolve(false);
    pendingDelete.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    alive.current = true;
    void loadAgentSession(sessionId).then(snapshot => {
      if (cancelled) return;
      setMessages(snapshot.messages);
      setLoaded(true);
    }).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      cancelled = true;
      alive.current = false;
      abortRun();
    };
  }, [abortRun, sessionId]);

  useEffect(() => {
    if (activeTab === "history" && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [activeTab, messages, streamingText, error]);

  const resolveDelete = (confirmed: boolean) => {
    pendingDelete.current?.resolve(confirmed);
    pendingDelete.current = null;
    setDeleteRequest(null);
  };

  const stop = () => {
    abortRun();
    setDeleteRequest(null);
    setStreamingText("");
    setBusy(false);
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || !loaded) return;
    const configured = getDefaultConfiguredTextModel("agent");
    if (!configured?.apiKey || !configured.modelId || !configured.baseUrl) {
      onConfigureApiKey();
      return;
    }
    const current = editorRef.current?.read();
    if (!current) {
      setError(line("无法读取当前画布，请重新打开项目。", "Unable to read the canvas. Reopen the project and retry."));
      return;
    }
    const run = ++runId.current;
    const isActive = () => alive.current && runId.current === run;
    const executeTool = createCanvasToolExecutor(
      () => editorRef.current,
      nodes => new Promise<boolean>(resolve => {
        if (!isActive()) {
          resolve(false);
          return;
        }
        const request = { nodes, resolve };
        pendingDelete.current = request;
        setDeleteRequest(request);
      }),
      en,
      isActive,
    );
    const userMessage: AgentMessage = { id: generateUUID(), role: "user", text, createdAt: Date.now() };
    const history = [...messages, userMessage];
    setMessages(history);
    setDraft("");
    setBusy(true);
    setError("");
    setStreamingText("");
    void putMessage(userMessage, sessionId);

    streamRef.current = streamAgentChat({
      apiKey: configured.apiKey,
      model: configured.modelId,
      protocol: configured.protocol,
      history,
      catalog: [],
      modelCatalog: [],
      extraTools: CANVAS_AGENT_TOOLS,
      executeTool,
      instructionsAppend: buildCanvasAgentPrompt(current, en),
      disableProposalTool: true,
      maxToolRounds: 32,
    }, {
      onDelta: token => { if (isActive()) setStreamingText(previous => previous + token); },
      onReasoning: () => {},
      onResetAttempt: () => { if (isActive()) setStreamingText(""); },
      onDone: fullText => {
        if (!isActive()) return;
        const assistantMessage: AgentMessage = { id: generateUUID(), role: "assistant", text: fullText, createdAt: Date.now() };
        setMessages(previous => [...previous, assistantMessage]);
        setStreamingText("");
        setBusy(false);
        streamRef.current = null;
        void putMessage(assistantMessage, sessionId);
      },
      onError: cause => {
        if (!isActive()) return;
        setError(cause.message);
        setStreamingText("");
        setBusy(false);
        streamRef.current = null;
      },
    }, configured.baseUrl);
  };

  return (
    <div data-canvas-agent className="flex min-h-0 flex-1 flex-col" data-project-id={project.id}>
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><Bot className="size-4" />{line("画布 Agent", "Canvas Agent")}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={line("关闭画布 Agent", "Close Canvas Agent")} onClick={() => { stop(); onClose(); }}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-border p-2" role="tablist" aria-label={line("画布侧栏", "Canvas sidebar")}>
        <button type="button" role="tab" id="canvas-agent-canvas-tab" aria-selected={activeTab === "canvas"} aria-controls="canvas-agent-canvas-panel" className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs text-muted-foreground aria-selected:bg-muted aria-selected:text-foreground" onClick={() => setActiveTab("canvas")}>
          <PanelsTopLeft className="size-3.5" />{line("画布", "Canvas")} <span>{project.nodes.length}</span>
        </button>
        <button type="button" role="tab" id="canvas-agent-history-tab" aria-selected={activeTab === "history"} aria-controls="canvas-agent-history-panel" className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs text-muted-foreground aria-selected:bg-muted aria-selected:text-foreground" onClick={() => setActiveTab("history")}>
          <MessageSquareText className="size-3.5" />{line("聊天历史", "Chat history")} <span>{messages.length}</span>
        </button>
      </div>
      {activeTab === "canvas" ? (
        <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3" role="tabpanel" id="canvas-agent-canvas-panel" aria-labelledby="canvas-agent-canvas-tab">
          <div className="grid gap-1 border-b border-border px-0.5 pb-3">
            <strong className="truncate text-sm">{project.title}</strong>
            <span className="text-xs text-muted-foreground">{en ? `${project.nodes.length} nodes · ${project.connections.length} connections` : `${project.nodes.length} 个节点 · ${project.connections.length} 条连接`}</span>
          </div>
          {project.nodes.length ? project.nodes.map(node => (
            <article key={node.id} className="grid gap-1 rounded-xl border border-border p-2.5">
              <span className="text-[11px] text-muted-foreground">{getNodeSpec(node.type).title}</span>
              <strong className="break-words text-xs font-semibold">{node.title}</strong>
              {(node.metadata?.composerContent || node.metadata?.prompt || (node.type === "text" || node.type === "textAnnotation" ? node.metadata?.content : "")) && (
                <p className="line-clamp-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{node.metadata?.composerContent || node.metadata?.prompt || node.metadata?.content}</p>
              )}
            </article>
          )) : <p className="m-auto text-center text-sm text-muted-foreground">{line("画布还没有节点", "This canvas has no nodes yet.")}</p>}
        </section>
      ) : (
        <section className="flex min-h-0 flex-1 flex-col" role="tabpanel" id="canvas-agent-history-panel" aria-labelledby="canvas-agent-history-tab">
          <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4" aria-live="polite">
            {messages.map(message => (
              <article key={message.id} className={`max-w-[92%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-relaxed ${message.role === "user" ? "self-end bg-primary text-primary-foreground" : "self-start bg-muted text-foreground"}`}>
                {message.text}
              </article>
            ))}
            {streamingText && <article className="max-w-[92%] self-start whitespace-pre-wrap break-words rounded-xl bg-muted px-3 py-2 text-sm leading-relaxed">{streamingText}</article>}
            {messages.length === 0 && !streamingText && !error && (
              <p className="m-auto max-w-[270px] text-center text-sm leading-relaxed text-muted-foreground">
                {loaded ? line(`告诉我想怎样编排「${project.title}」，我可以直接创建和修改画布节点。`, `Tell me how you want to arrange "${project.title}". I can work directly with the canvas nodes.`) : line("正在加载项目聊天历史…", "Loading project chat history…")}
              </p>
            )}
            {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
          </div>
          <form className="m-2.5 flex shrink-0 items-end gap-2 rounded-xl border border-border p-2" onSubmit={send}>
            <textarea
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              placeholder={line("描述要创建或修改的画布内容", "Describe what to create or modify")}
              aria-label={line("画布 Agent 消息", "Canvas Agent message")}
              className="min-w-0 flex-1 resize-y bg-transparent text-sm outline-none"
              rows={3}
              disabled={busy}
            />
            {busy ? (
              <Button type="button" variant="outline" size="icon" aria-label={line("停止生成", "Stop generating")} onClick={stop}><Square className="size-4" /></Button>
            ) : (
              <Button type="submit" size="icon" aria-label={line("发送", "Send")} disabled={!loaded || !draft.trim()}><ArrowUp className="size-4" /></Button>
            )}
          </form>
          {busy && <span className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5 text-xs text-muted-foreground"><LoaderCircle className="size-3 animate-spin" />{line("正在处理画布操作", "Working on the canvas")}</span>}
        </section>
      )}
      <Dialog open={Boolean(deleteRequest)} onOpenChange={open => { if (!open) resolveDelete(false); }}>
        <DialogContent data-canvas-agent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{line("确认删除画布节点", "Confirm node deletion")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{line("Agent 请求删除以下节点及其相关连接。", "The Agent requests deletion of these nodes and their connections.")}</p>
          <ul className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-border p-3 text-sm">
            {deleteRequest?.nodes.map(node => <li key={node.id} className="break-words">{node.title}</li>)}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => resolveDelete(false)}>{t("common.cancel")}</Button>
            <Button type="button" variant="destructive" onClick={() => resolveDelete(true)}>{t("common.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
