import { Blob as NodeBlob } from 'node:buffer';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGifWorkflow, type SubmitInput } from '@/hooks/useGifWorkflow';
import { createNovaTask, getNovaTask, type NovaTaskResponse } from '@/lib/ccode-task-client';
import { novaTaskSocket } from '@/lib/ccode-task-socket';
import { loadGifTemplate, saveActiveGifJob } from '@/lib/gif-job-store';
import { resolveImagePayloadToBlob } from '@/lib/image-actions';
import { encodeGifFromGrid } from '@/lib/gif-encoder';
import { inspectNativeGif } from '@/lib/native-gif';
import { deleteStoredBlobs, downloadAndStoreImages, getStoredBlob, storeImageBlob } from '@/lib/image-downloader';
import { discardAgentWorkbenchTask } from '@/lib/agent-workbench';

vi.mock('@/lib/ccode-task-client', () => ({ createNovaTask: vi.fn().mockResolvedValue('server-1'), ackNovaTask: vi.fn(), getNovaTask: vi.fn(), resolveImageTaskProvider: vi.fn((modelId: string) => ({ apiKey: 'test-key', baseUrl: 'https://custom.example.test', protocol: 'openai', modelId })) }));
vi.mock('@/lib/ccode-task-socket', () => ({ novaTaskSocket: { subscribeTask: vi.fn(() => vi.fn()) } }));
vi.mock('@/lib/settings-storage', () => ({ getApiKeyFromStorage: () => 'test-key' }));
vi.mock('@/lib/image-actions', () => ({ resolveImagePayloadToBlob: vi.fn() }));
vi.mock('@/lib/image-downloader', () => ({
  downloadAndStoreImages: vi.fn().mockResolvedValue({ successCount: 1, blobUrls: ['blob:result'] }),
  resolveStoredImageRef: vi.fn().mockResolvedValue({ image: 'blob:restored', blobUrl: 'blob:restored' }),
  makeStoredBlobRef: (id: string) => `IDB:${id}-0`, revokeBlobUrls: vi.fn(), deleteStoredBlobs: vi.fn(),
  storeImageBlob: vi.fn().mockResolvedValue(undefined), getStoredBlob: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/gif-job-store', async original => ({
  ...await original<typeof import('@/lib/gif-job-store')>(),
  loadGifTemplate: vi.fn().mockResolvedValue({ data: 'template', mimeType: 'image/png' }),
}));
vi.mock('@/lib/gif-encoder', () => ({ encodeGifFromGrid: vi.fn(), encodeFramesToGif: vi.fn(), triggerGifDownload: vi.fn() }));

const GIF = 'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBCgABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7';
const gifBlob = new NodeBlob([Buffer.from(GIF, 'base64')], { type: 'image/gif' }) as unknown as Blob;
const input: SubmitInput = {
  prompt: '红球跳动', loop: true, closedLoop: true, model: 'gpt-image-2.6-flare',
  gptImageQuality: 'auto', gptImageStyle: 'auto', gptImageBackground: 'auto',
  refImages: [], frameDelayMs: 120, loopCount: 0, framePadding: 1.5,
};
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); vi.mocked(resolveImagePayloadToBlob).mockResolvedValue(gifBlob); });
afterEach(cleanup);

async function complete() {
  const callback = vi.mocked(novaTaskSocket.subscribeTask).mock.calls.at(-1)![1];
  await act(async () => callback({ id: 'server-1', status: 'completed', result: { images: ['URL:/api/result'] } } as NovaTaskResponse));
}

describe('native GIF workflow', () => {
  it('waits for a late download and removes its bytes when discarding', async () => {
    let finish!: (result: Awaited<ReturnType<typeof downloadAndStoreImages>>) => void;
    vi.mocked(downloadAndStoreImages).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const scope = JSON.stringify(['session', 'discard-download']);
    const first = renderHook(() => useGifWorkflow(scope));
    await act(async () => first.result.current.submitGrid({ ...input, nativeGif: false }));
    const jobId = first.result.current.job!.id;
    await complete();
    first.unmount();
    let discarded!: Promise<void>;
    await act(async () => { discarded = discardAgentWorkbenchTask({ id: 'discard-download', intent: 'gif', prompt: '', imageIds: [], status: 'running' }, 'session').catch(() => {}); });
    await act(async () => { finish({ successCount: 1, failCount: 0, items: [], blobUrls: ['blob:late'] }); await discarded; });
    expect(deleteStoredBlobs).toHaveBeenCalledWith(jobId, 2);
    const restored = renderHook(() => useGifWorkflow(scope));
    await act(async () => {});
    expect(restored.result.current.job).toBeNull();
  });
  it('stops the background subscription and ignores updates after task deletion', async () => {
    const scope = JSON.stringify(['session', 'discard-subscription']);
    const unsubscribe = vi.fn();
    vi.mocked(novaTaskSocket.subscribeTask).mockReturnValueOnce(unsubscribe);
    const first = renderHook(() => useGifWorkflow(scope));
    await act(async () => first.result.current.submitGrid(input));
    const callback = vi.mocked(novaTaskSocket.subscribeTask).mock.calls.at(-1)![1];
    first.unmount();
    await act(async () => { await discardAgentWorkbenchTask({ id: 'discard-subscription', intent: 'gif', prompt: '', imageIds: [], status: 'running' }, 'session').catch(() => {}); });
    expect(unsubscribe).toHaveBeenCalled();
    await act(async () => callback({ id: 'server-1', status: 'processing' } as NovaTaskResponse));
    const restored = renderHook(() => useGifWorkflow(scope));
    await act(async () => {});
    expect(restored.result.current.job).toBeNull();
  });

  it('does not recreate a deleted scope when its submission returns', async () => {
    let finish!: (id: string) => void;
    vi.mocked(createNovaTask).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const scope = JSON.stringify(['session', 'discard-submit']);
    const first = renderHook(() => useGifWorkflow(scope));
    let submission!: Promise<void>;
    await act(async () => { submission = first.result.current.submitGrid(input); });
    first.unmount();
    await act(async () => { await discardAgentWorkbenchTask({ id: 'discard-submit', intent: 'gif', prompt: '', imageIds: [], status: 'running' }, 'session').catch(() => {}); });
    await act(async () => { finish('late'); await submission; });
    const restored = renderHook(() => useGifWorkflow(scope));
    await act(async () => {});
    expect(restored.result.current.job).toBeNull();
    expect(novaTaskSocket.subscribeTask).not.toHaveBeenCalled();
  });
  it('keeps a scoped subscription after unmount and restores the background result', async () => {
    const unsubscribe = vi.fn();
    vi.mocked(novaTaskSocket.subscribeTask).mockReturnValueOnce(unsubscribe);
    const first = renderHook(() => useGifWorkflow('background'));
    await act(async () => first.result.current.submitGrid({ ...input, nativeGif: false }));
    const callback = vi.mocked(novaTaskSocket.subscribeTask).mock.calls.at(-1)![1];
    first.unmount();
    expect(unsubscribe).not.toHaveBeenCalled();
    await act(async () => callback({ id: 'server-1', status: 'completed', result: { images: ['URL:/api/result'] } } as NovaTaskResponse));
    expect(unsubscribe).toHaveBeenCalled();
    const restored = renderHook(() => useGifWorkflow('background'));
    await waitFor(() => expect(restored.result.current.job?.status).toBe('review_grid'));
  });

  it('replaces the background subscription when the scoped workspace remounts', async () => {
    const unsubscribe = vi.fn();
    vi.mocked(novaTaskSocket.subscribeTask).mockReturnValueOnce(unsubscribe);
    vi.mocked(getNovaTask).mockResolvedValueOnce({ id: 'server-1', status: 'processing' } as NovaTaskResponse);
    const first = renderHook(() => useGifWorkflow('handoff'));
    await act(async () => first.result.current.submitGrid(input));
    first.unmount();
    renderHook(() => useGifWorkflow('handoff'));
    await waitFor(() => expect(unsubscribe).toHaveBeenCalled());
    await waitFor(() => expect(novaTaskSocket.subscribeTask).toHaveBeenCalledTimes(2));
  });
  it('does not restore a reset job when a manual sync returns late', async () => {
    let finish!: (task: NovaTaskResponse) => void;
    vi.mocked(getNovaTask).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result } = renderHook(() => useGifWorkflow('late-sync'));
    await act(async () => result.current.submitGrid(input));
    let sync!: Promise<void>;
    await act(async () => { sync = result.current.refreshFromServer(); });
    await act(async () => result.current.resetJob());
    await act(async () => { finish({ id: 'server-1', status: 'processing' } as NovaTaskResponse); await sync; });
    expect(result.current.job).toBeNull();
    const restored = renderHook(() => useGifWorkflow('late-sync'));
    await act(async () => {});
    expect(restored.result.current.job).toBeNull();
  });

  it('ignores a submission response after reset and a replacement submission', async () => {
    let finish!: (id: string) => void;
    vi.mocked(createNovaTask).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result } = renderHook(() => useGifWorkflow('late-submit'));
    let submission!: Promise<void>;
    await act(async () => { submission = result.current.submitGrid(input); });
    await act(async () => result.current.resetJob());
    await act(async () => result.current.submitGrid({ ...input, prompt: 'replacement' }));
    await act(async () => { finish('late'); await submission; });
    expect(result.current.job).toMatchObject({ prompt: 'replacement', serverTaskId: 'server-1' });
  });
  it('recovers a submission whose task ID arrives after the workspace closes', async () => {
    let finish!: (id: string) => void;
    vi.mocked(createNovaTask).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    vi.mocked(getNovaTask).mockResolvedValue({ id: 'later', status: 'processing' } as NovaTaskResponse);
    const first = renderHook(() => useGifWorkflow('pending'));
    let submission!: Promise<void>;
    await act(async () => { submission = first.result.current.submitGrid(input); });
    first.unmount();
    const reopened = renderHook(() => useGifWorkflow('pending'));
    await waitFor(() => expect(reopened.result.current.job?.status).toBe('generating_grid'));
    await act(async () => { finish('later'); await submission; });
    await waitFor(() => expect(reopened.result.current.job?.serverTaskId).toBe('later'));
    expect(createNovaTask).toHaveBeenCalledOnce();
    expect(getNovaTask).toHaveBeenCalledWith('later');
  });

  it('stores the encoded GIF and restores its bytes after reopening', async () => {
    vi.mocked(encodeGifFromGrid).mockResolvedValue(gifBlob);
    vi.mocked(storeImageBlob).mockResolvedValue(undefined);
    vi.mocked(getStoredBlob).mockResolvedValue(gifBlob);
    const first = renderHook(() => useGifWorkflow('encoded'));
    await act(async () => first.result.current.submitGrid({ ...input, nativeGif: false }));
    await complete();
    await waitFor(() => expect(first.result.current.job?.status).toBe('review_grid'));
    await act(async () => first.result.current.encodeGif(input));
    expect(storeImageBlob).toHaveBeenCalledWith(first.result.current.job?.id, 1, gifBlob);
    first.unmount();
    const restored = renderHook(() => useGifWorkflow('encoded'));
    await waitFor(() => expect(restored.result.current.gifBlob).toBe(gifBlob));
    expect(restored.result.current.job?.status).toBe('done');
  });

  it('keeps an in-progress encode attached to its task across close and reopen', async () => {
    let finish!: (blob: Blob) => void;
    vi.mocked(encodeGifFromGrid).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    vi.mocked(getStoredBlob).mockResolvedValue(gifBlob);
    const first = renderHook(() => useGifWorkflow('encoding'));
    await act(async () => first.result.current.submitGrid({ ...input, nativeGif: false }));
    await complete();
    await waitFor(() => expect(first.result.current.job?.status).toBe('review_grid'));
    let encoding!: Promise<void>;
    await act(async () => { encoding = first.result.current.encodeGif(input); });
    first.unmount();
    const restored = renderHook(() => useGifWorkflow('encoding'));
    await waitFor(() => expect(restored.result.current.job?.status).toBe('generating_gif'));
    await act(async () => { finish(gifBlob); await encoding; });
    await waitFor(() => expect(restored.result.current.job?.status).toBe('done'));
    await waitFor(() => expect(restored.result.current.gifBlob).toBe(gifBlob));
  });
  it('keeps agent jobs separate from each other and the ordinary workspace', async () => {
    const first = renderHook(() => useGifWorkflow('session:first'));
    const second = renderHook(() => useGifWorkflow('session:second'));
    const ordinary = renderHook(() => useGifWorkflow());
    await act(async () => first.result.current.submitGrid(input));
    await act(async () => second.result.current.submitGrid({ ...input, prompt: 'second' }));
    expect(first.result.current.job?.prompt).toBe(input.prompt);
    expect(second.result.current.job?.prompt).toBe('second');
    expect(ordinary.result.current.job).toBeNull();
    act(() => first.result.current.updateJobStatus('review_grid'));
    first.unmount();
    const restored = renderHook(() => useGifWorkflow('session:first'));
    await waitFor(() => expect(restored.result.current.job?.prompt).toBe(input.prompt));
  });
  it('defaults 2.6 to native mode, skips the template and directly preserves animated GIF bytes', async () => {
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid(input));
    expect(loadGifTemplate).not.toHaveBeenCalled();
    expect(createNovaTask).toHaveBeenCalledWith(expect.objectContaining({ mode: 'text-to-image', gptImageOutputFormat: 'gif', gifFrameCount: 9, gifFrameDurationMs: 200, outputSize: 'auto', images: [], baseUrl: 'https://custom.example.test', protocol: 'openai', model: input.model }));
    await complete();
    await waitFor(() => expect(result.current.job?.resultFrameCount).toBe(2));
    expect(result.current.job?.status).toBe('done');
    expect(result.current.gifBlob).toBe(gifBlob);
    expect(result.current.job?.warning).toBeUndefined();
    await act(async () => result.current.encodeGif(input));
    expect(encodeGifFromGrid).not.toHaveBeenCalled();
  });

  it('preserves custom timing in requests, persisted jobs and retry inputs', async () => {
    const custom = { ...input, gifFrameCount: 12, gifFrameDurationMs: 80 };
    const first = renderHook(useGifWorkflow);
    await act(async () => first.result.current.submitGrid(custom));
    await complete();
    first.unmount();
    const restored = renderHook(useGifWorkflow);
    await waitFor(() => expect(restored.result.current.job).toMatchObject({ gifFrameCount: 12, gifFrameDurationMs: 80 }));
    await act(async () => restored.result.current.submitGrid({ ...input, ...restored.result.current.job! }));
    expect(createNovaTask).toHaveBeenLastCalledWith(expect.objectContaining({ gifFrameCount: 12, gifFrameDurationMs: 80, gptImageOutputFormat: 'gif' }));
  });


  it('rounds frame timing to GIF precision in requests and stored tasks', async () => {
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid({ ...input, gifFrameCount: 16, gifFrameDurationMs: 25 }));
    expect(createNovaTask).toHaveBeenLastCalledWith(expect.objectContaining({ gifFrameCount: 16, gifFrameDurationMs: 30 }));
    expect(result.current.job).toMatchObject({ gifFrameCount: 16, gifFrameDurationMs: 30 });
  });

  it.each([
    { gifFrameCount: 1 }, { gifFrameCount: 17 }, { gifFrameCount: 2.5 },
    { gifFrameCount: Number.NaN }, { gifFrameDurationMs: 19 },
    { gifFrameDurationMs: 2001 }, { gifFrameDurationMs: 20.5 },
  ])('rejects invalid new native parameters before replacing an existing result: %j', async overrides => {
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid(input));
    await complete();
    await waitFor(() => expect(result.current.gifBlob).toBe(gifBlob));
    const previousJob = result.current.job;
    vi.mocked(deleteStoredBlobs).mockClear();
    await act(async () => {
      await expect(result.current.submitGrid({ ...input, ...overrides })).rejects.toThrow(/GIF/);
    });
    expect(createNovaTask).toHaveBeenCalledOnce();
    expect(deleteStoredBlobs).not.toHaveBeenCalled();
    expect(result.current.job).toBe(previousJob);
    expect(result.current.gifBlob).toBe(gifBlob);
  });

  it('ignores retained grid references and only sends text in native mode', async () => {
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid({ ...input, refImages: [{ id: 'r1', name: 'ref.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,abc' }] }));
    expect(createNovaTask).toHaveBeenCalledWith(expect.objectContaining({ mode: 'text-to-image', images: [] }));
    expect(result.current.job?.refImages).toEqual([]);
    expect(loadGifTemplate).not.toHaveBeenCalled();
  });

  it.each([{ model: 'gpt-image-2.6-flare', nativeGif: false }, { model: 'gpt-image-2-pro', nativeGif: true }])('keeps manual grid generation for %j', async overrides => {
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid({ ...input, gifFrameCount: 12, gifFrameDurationMs: 80, ...overrides }));
    expect(loadGifTemplate).toHaveBeenCalledOnce();
    expect(vi.mocked(createNovaTask).mock.calls.at(-1)![0]).not.toHaveProperty('gifFrameCount');
    expect(vi.mocked(createNovaTask).mock.calls.at(-1)![0]).not.toHaveProperty('gifFrameDurationMs');
    expect(createNovaTask).toHaveBeenCalledWith(expect.objectContaining({ gptImageOutputFormat: 'png', customSize: '3264x2448', images: [{ data: 'template', mimeType: 'image/png' }] }));
    await complete();
    await waitFor(() => expect(result.current.job?.status).toBe('review_grid'));
  });

  it('shows a PNG result honestly and never slices it in native mode', async () => {
    vi.mocked(resolveImagePayloadToBlob).mockResolvedValue(new NodeBlob(['static'], { type: 'image/png' }) as unknown as Blob);
    const { result } = renderHook(useGifWorkflow);
    await act(async () => result.current.submitGrid(input));
    await complete();
    await waitFor(() => expect(result.current.job?.warning).toContain('PNG'));
    expect(result.current.gifBlob).toBeNull();
    expect(result.current.gridImageUrl).toBe('blob:result');
    expect(encodeGifFromGrid).not.toHaveBeenCalled();
  });

  it('restores the original native GIF after reload without re-encoding', async () => {
    saveActiveGifJob({ ...input, id: 'saved', nativeGif: true, status: 'done', gridImageRef: 'IDB:saved-0', createdAt: '', updatedAt: '' });
    const { result } = renderHook(useGifWorkflow);
    await waitFor(() => expect(result.current.gifBlob).toBe(gifBlob));
    expect(result.current.job?.resultFrameCount).toBe(2);
    expect(createNovaTask).not.toHaveBeenCalled();
  });

  it('rejects truncated GIF data instead of treating its header as an animation', async () => {
    const result = await inspectNativeGif(new NodeBlob(['GIF89a'], { type: 'image/gif' }) as unknown as Blob);
    expect(result.warning).toContain('不是有效的多帧 GIF');
    expect(result.frameCount).toBeUndefined();
  });
});
