import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pollNodeTaskMock = vi.hoisted(() => vi.fn());
const checkExistingTaskMock = vi.hoisted(() => vi.fn());
const resolveImageUrlMock = vi.hoisted(() => vi.fn());

vi.mock("../canvas-generation-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../canvas-generation-service")>();
  return {
    ...actual,
    pollNodeTask: pollNodeTaskMock,
    checkExistingTask: checkExistingTaskMock,
  };
});

vi.mock("../lib/image-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/image-storage")>();
  return {
    ...actual,
    resolveImageUrl: resolveImageUrlMock,
  };
});

vi.mock("../lib/canvas-storage-gc", () => ({
  cleanupUnusedCanvasStorage: vi.fn().mockResolvedValue(undefined),
}));

import { CanvasEditor } from "../CanvasEditor";
import { useCanvasStore, type CanvasProject } from "../stores/use-canvas-store";
import { CanvasNodeType, type CanvasNodeData } from "../types";

class ResizeObserverStub {
  observe() {}
  disconnect() {}
  unobserve() {}
}

function makeProject(nodes: CanvasNodeData[]): CanvasProject {
  return {
    id: "recovery-project",
    title: "Recovery test",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    nodes,
    connections: [],
    backgroundMode: "lines",
    showImageInfo: false,
    viewport: { x: 0, y: 0, k: 1 },
  };
}

describe("CanvasEditor result retrieval and recovery", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    pollNodeTaskMock.mockReset();
    checkExistingTaskMock.mockReset();
    resolveImageUrlMock.mockReset().mockResolvedValue("");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function renderEditor(project: CanvasProject) {
    useCanvasStore.setState({ hydrated: true, projects: [project] });
    return render(
      <CanvasEditor
        projectId={project.id}
        onBack={() => undefined}
        onRequireApiKey={() => undefined}
        showToast={() => undefined}
      />,
    );
  }

  it("shows retrieving state instead of empty node while downloading completed result", () => {
    checkExistingTaskMock.mockReturnValue(new Promise(() => {}));
    const project = makeProject([
      {
        id: "img-1",
        type: CanvasNodeType.Image,
        title: "Result",
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: { status: "retrieving", generationTaskId: "task-retrieving" },
      },
    ]);

    renderEditor(project);

    expect(screen.getByText(/正在取回图片|Retrieving image/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /重新取回|Retrieve again/ })).toBeInTheDocument();
    expect(screen.queryByText(/该节点可作为参考图或目标图节点|Use as a reference image/)).not.toBeInTheDocument();
  });

  it("recovers legacy completed image node without image and reuses pollNodeTask result", async () => {
    const cachedImage = {
      storageKey: "image:cached-1",
      url: "blob:cached-1",
      width: 512,
      height: 512,
      mimeType: "image/png",
      bytes: 256,
      cacheStatus: "cached" as const,
      sourceUrl: "/api/nova/images/task-legacy/0",
    };
    checkExistingTaskMock.mockResolvedValue({ status: "processing" });
    pollNodeTaskMock.mockResolvedValue([cachedImage]);

    const project = makeProject([
      {
        id: "img-legacy",
        type: CanvasNodeType.Image,
        title: "Legacy",
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: { status: "completed" as CanvasNodeData["metadata"] extends { status?: infer S } ? S : never, generationTaskId: "task-legacy" },
      },
    ]);

    renderEditor(project);

    await waitFor(() => {
      expect(pollNodeTaskMock).toHaveBeenCalledTimes(1);
    });
    expect(checkExistingTaskMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Legacy" })).toHaveAttribute("src", "blob:cached-1");
    });
  });

  it("keeps recovery UI visible instead of empty state when pending remote image fails to load", () => {
    const project = makeProject([
      {
        id: "img-pending",
        type: CanvasNodeType.Image,
        title: "Pending",
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: {
          status: "success",
          content: "/api/nova/images/task-pending/0",
          generationTaskId: "task-pending",
          resultCacheStatus: "pending",
          resultRemoteUrl: "/api/nova/images/task-pending/0",
          resultCacheError: "HTTP 503",
        },
      },
    ]);

    renderEditor(project);

    fireEvent.error(screen.getByRole("img", { name: "Pending" }));

    expect(screen.getByText("HTTP 503")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /重新取回|Retrieve again/ })).toBeInTheDocument();
    expect(screen.queryByText(/该节点可作为参考图或目标图节点|Use as a reference image/)).not.toBeInTheDocument();
  });

  it("does not drop resolved imageUrls when nodes update while storage resolution is in flight", async () => {
    let finishResolve!: (url: string) => void;
    resolveImageUrlMock.mockReturnValue(new Promise<string>((resolve) => {
      finishResolve = resolve;
    }));

    const project = makeProject([
      {
        id: "img-race",
        type: CanvasNodeType.Image,
        title: "Race",
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: { status: "success", content: "blob:expired-url", storageKey: "image:race" },
      },
      {
        id: "text-1",
        type: CanvasNodeType.Text,
        title: "Prompt",
        position: { x: 400, y: 0 },
        width: 240,
        height: 160,
        metadata: { content: "initial" },
      },
    ]);

    renderEditor(project);

    await waitFor(() => {
      expect(resolveImageUrlMock).toHaveBeenCalledWith("image:race", "");
    });

    fireEvent.change(screen.getByPlaceholderText(/输入文本|Enter text/), { target: { value: "updated" } });

    finishResolve("blob:fresh-url");

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Race" })).toHaveAttribute("src", "blob:fresh-url");
    });
  });
});
