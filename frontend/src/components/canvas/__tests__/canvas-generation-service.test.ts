import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getNovaTaskMock = vi.hoisted(() => vi.fn());
const ackNovaTaskMock = vi.hoisted(() => vi.fn());
const uploadImageMock = vi.hoisted(() => vi.fn());
const fetchImageAsBlobMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/ccode-task-client", () => ({
  getNovaTask: getNovaTaskMock,
  ackNovaTask: ackNovaTaskMock,
}));

vi.mock("../lib/image-storage", () => ({
  uploadImage: uploadImageMock,
}));

vi.mock("@/lib/image-downloader", () => ({
  fetchImageAsBlob: fetchImageAsBlobMock,
}));

import { checkExistingTask, pollNodeTask } from "../canvas-generation-service";

const completedTask = {
  id: "task-1",
  status: "completed",
  result: { images: ["URL:/api/nova/images/task-1/0"] },
};

const storedImage = {
  storageKey: "image:1",
  url: "blob:image-1",
  width: 1024,
  height: 1024,
  mimeType: "image/png",
  bytes: 128,
};

describe("canvas generation result caching", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getNovaTaskMock.mockReset().mockResolvedValue(completedTask);
    ackNovaTaskMock.mockReset().mockResolvedValue(undefined);
    uploadImageMock.mockReset().mockResolvedValue(storedImage);
    fetchImageAsBlobMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("emits retrieving instead of completed while caching and acknowledges after success", async () => {
    const statuses: string[] = [];
    const blob = new Blob(["image"], { type: "image/png" });
    let resolveBlob!: (value: Blob) => void;
    fetchImageAsBlobMock.mockReturnValue(new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    }));

    const pollPromise = pollNodeTask("task-1", (status) => {
      statuses.push(status);
    });

    await vi.waitFor(() => {
      expect(statuses).toEqual(["retrieving"]);
    });
    expect(ackNovaTaskMock).not.toHaveBeenCalled();

    resolveBlob(blob);
    const result = await pollPromise;

    expect(result).toEqual([
      expect.objectContaining({
        cacheStatus: "cached",
        storageKey: "image:1",
        url: "blob:image-1",
        sourceUrl: "/api/nova/images/task-1/0",
      }),
    ]);
    expect(fetchImageAsBlobMock).toHaveBeenCalledWith("/api/nova/images/task-1/0", 3);
    expect(uploadImageMock).toHaveBeenCalledWith(blob);
    expect(ackNovaTaskMock).toHaveBeenCalledTimes(1);
  });

  it("normalizes legacy Chinese queued status to queued before completing", async () => {
    const statuses: string[] = [];
    getNovaTaskMock
      .mockResolvedValueOnce({ id: "task-1", status: "排队中" })
      .mockResolvedValueOnce(completedTask);
    fetchImageAsBlobMock.mockResolvedValue(new Blob(["image"], { type: "image/png" }));

    const pollPromise = pollNodeTask("task-1", (status) => {
      statuses.push(status);
    });

    await vi.advanceTimersByTimeAsync(2500);
    const result = await pollPromise;

    expect(statuses).toEqual(["queued", "retrieving"]);
    expect(result[0]?.cacheStatus).toBe("cached");
  });

  it("keeps the remote image available and does not acknowledge when local caching exhausts its retries", async () => {
    fetchImageAsBlobMock.mockRejectedValue(new Error("HTTP 503"));

    const result = await pollNodeTask("task-1", vi.fn());

    expect(result).toEqual([
      expect.objectContaining({
        cacheStatus: "pending",
        sourceUrl: "/api/nova/images/task-1/0",
        remoteUrl: "/api/nova/images/task-1/0",
        url: "/api/nova/images/task-1/0",
      }),
    ]);
    expect(fetchImageAsBlobMock).toHaveBeenCalledWith("/api/nova/images/task-1/0", 3);
    expect(ackNovaTaskMock).not.toHaveBeenCalled();
  });

  it("does not acknowledge when aborted during result download", async () => {
    const controller = new AbortController();
    let resolveBlob!: (value: Blob) => void;
    fetchImageAsBlobMock.mockReturnValue(new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    }));

    const pollPromise = pollNodeTask("task-1", vi.fn(), controller.signal);
    await vi.waitFor(() => {
      expect(fetchImageAsBlobMock).toHaveBeenCalledTimes(1);
    });

    controller.abort();
    resolveBlob(new Blob(["image"], { type: "image/png" }));

    await expect(pollPromise).rejects.toThrow();
    expect(ackNovaTaskMock).not.toHaveBeenCalled();
  });

  it("normalizes queued status and notifies retrieving in checkExistingTask", async () => {
    getNovaTaskMock.mockResolvedValueOnce({ id: "task-2", status: "排队中" });
    await expect(checkExistingTask("task-2")).resolves.toEqual({ status: "queued" });

    const statuses: string[] = [];
    getNovaTaskMock.mockResolvedValueOnce(completedTask);
    fetchImageAsBlobMock.mockResolvedValue(new Blob(["image"], { type: "image/png" }));

    const checked = await checkExistingTask("task-1", 2, {
      onStatus: (status) => statuses.push(status),
    });

    expect(statuses).toEqual(["retrieving"]);
    expect(checked.status).toBe("completed");
    expect(checked.images?.[0]?.cacheStatus).toBe("cached");
    expect(fetchImageAsBlobMock).toHaveBeenCalledWith("/api/nova/images/task-1/0", 2);
  });
});
