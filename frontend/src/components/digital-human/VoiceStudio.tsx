'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Download, FileAudio, Loader2, Mic, Pause, Play, Square, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { addImageAsset, getAssetBlob, touchAsset, type ImageAsset } from '@/lib/asset-store';
import { digitalHumanText, prepareSpeechClip, type SpeechClip } from '@/lib/digital-human-client';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import styles from './digital-human-workspace.module.css';

export function voiceTranscript(asset: ImageAsset): string {
  return asset.voiceTranscript ?? (asset.tags.some(tag => ['声音样本', 'Voice sample'].includes(tag)) ? asset.note || asset.prompt || '' : '');
}

export function ClipPlayer({ clip }: { clip: SpeechClip }) {
  const { locale } = useI18n();
  const audio = useRef<HTMLAudioElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  useEffect(() => {
    const player = audio.current;
    const link = download.current;
    if (!player || !link) return;
    const objectUrl = URL.createObjectURL(clip.file);
    player.src = objectUrl;
    link.href = objectUrl;
    return () => URL.revokeObjectURL(objectUrl);
  }, [clip]);

  return (
    <div className={styles.clipPlayer}>
      <audio ref={audio} onEmptied={() => { setPosition(0); setPlaying(false); }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)} onTimeUpdate={event => setPosition(event.currentTarget.currentTime)} />
      <Button type="button" size="icon-sm" className="rounded-full" aria-label={digitalHumanText(playing ? '暂停' : '播放录音', playing ? 'Pause' : 'Play audio', locale)}
        onClick={() => playing ? audio.current?.pause() : void audio.current?.play().catch(() => setPlaying(false))}>
        {playing ? <Pause /> : <Play />}
      </Button>
      <div className={styles.waveform}>
        {clip.peaks.map((height, index) => (
          <span key={index} style={{ height: `${Math.max(8, height * 100)}%` }}
            className={index / clip.peaks.length <= position / clip.duration ? 'bg-primary' : 'bg-primary/30'} />
        ))}
        <input type="range" aria-label={digitalHumanText('播放进度', 'Playback position', locale)} min={0} max={clip.duration}
          step={0.01} value={position} onChange={event => { if (audio.current) audio.current.currentTime = event.target.valueAsNumber; }} />
      </div>
      <span className="shrink-0 text-xs tabular-nums">{(playing ? position : clip.duration).toFixed(1)}s</span>
      <a ref={download} download={clip.file.name} aria-label={digitalHumanText('下载音频', 'Download audio', locale)}><Download className="size-4" /></a>
    </div>
  );
}

interface VoiceStudioProps {
  reference: boolean;
  assets: ImageAsset[];
  maxSeconds: number;
  minSeconds: number;
  onClose: () => void;
  onUse: (asset: ImageAsset, clip: SpeechClip) => void;
}

export function VoiceStudio({ reference, assets, maxSeconds, minSeconds, onClose, onUse }: VoiceStudioProps) {
  const { locale } = useI18n();
  const line = (zh: string, en: string) => digitalHumanText(zh, en, locale);
  const sample = line('你好，欢迎来到我的数字人演播室。今天我想用自己的声音，和你分享一个新的故事。', 'Hello, and welcome to my digital human studio. Today I would like to share a new story with you in my own voice.');
  const limit = reference ? 29 : Math.max(1, maxSeconds - 0.2);
  const [tab, setTab] = useState<'record' | 'upload' | 'assets'>(reference ? 'record' : 'assets');
  const [name, setName] = useState('');
  const [text, setText] = useState(reference ? sample : '');
  const [clip, setClip] = useState<SpeechClip>();
  const [selected, setSelected] = useState<ImageAsset>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const closed = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const onRecorded = useRef<(blob: Blob) => void>(() => undefined);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      const current = recorder.current;
      if (current?.state === 'recording') current.stop();
      current?.stream.getTracks().forEach(track => track.stop());
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      const seconds = (performance.now() - start) / 1000;
      setElapsed(seconds);
      if (seconds >= limit && recorder.current?.state === 'recording') recorder.current.stop();
    }, 100);
    return () => window.clearInterval(timer);
  }, [recording, limit]);

  async function load(source: Blob | ImageAsset, title: string, from: typeof tab) {
    setPending(true);
    setError('');
    setClip(undefined);
    try {
      const asset = source instanceof Blob ? undefined : source;
      const blob = source instanceof Blob ? source : await getAssetBlob(source.id);
      if (!blob) throw new Error(line('本机录音已丢失。', 'The local audio file is missing.'));
      const prepared = await prepareSpeechClip(blob, title, reference, maxSeconds);
      if (!reference && prepared.duration < minSeconds) throw new Error(line(`音频至少需要 ${minSeconds} 秒。`, `Audio must be at least ${minSeconds} seconds long.`));
      if (closed.current) return;
      setClip(prepared);
      setSelected(asset);
      setName(title.replace(/\.[^.]+$/, '').slice(0, 80));
      if (from !== 'record') setText(asset ? voiceTranscript(asset) || asset.prompt || '' : '');
    } catch (cause) {
      if (!closed.current) setError(cause instanceof Error ? cause.message : line('音频读取失败。', 'Could not read audio.'));
    } finally {
      if (!closed.current) setPending(false);
    }
  }

  async function record() {
    setPending(true);
    setError('');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false, noiseSuppression: false,
      } });
      if (closed.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'audioinput'));
      setDeviceId(stream.getAudioTracks()[0]?.getSettings().deviceId ?? '');
      const current = new MediaRecorder(stream);
      recorder.current = current;
      const chunks: Blob[] = [];
      current.ondataavailable = event => chunks.push(event.data);
      current.onstop = () => {
        current.stream.getTracks().forEach(track => track.stop());
        if (closed.current) return;
        setRecording(false);
        onRecorded.current(new Blob(chunks, { type: current.mimeType }));
      };
      onRecorded.current = blob => void load(blob, reference ? line('我的声音', 'My voice') : line('我的口播', 'My recording'), 'record');
      current.start();
      setClip(undefined);
      setSelected(undefined);
      setElapsed(0);
      setRecording(true);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (!closed.current) setError(line('无法打开麦克风，请检查浏览器权限，或上传音频。', 'Unable to access your microphone. Check browser permissions or upload audio.'));
    } finally {
      if (!closed.current) setPending(false);
    }
  }

  async function save() {
    if (!clip) return;
    if (selected && (!reference || voiceTranscript(selected) === text.trim())) {
      void touchAsset(selected.id);
      onUse(selected, clip);
      return;
    }
    setPending(true);
    try {
      const saved = await addImageAsset({
        blob: clip.file, name: name.trim(), sourceKind: 'upload',
        sourceLabel: reference ? line('声音样本', 'Voice sample') : line('口播录音', 'Speech recording'),
        tags: [reference ? '声音样本' : '口播'],
        prompt: !reference && text.trim() ? text.trim() : undefined,
        voiceTranscript: reference ? text.trim() : undefined,
      });
      if (!closed.current) onUse(saved, clip);
    } catch (cause) {
      if (!closed.current) setError(cause instanceof Error ? cause.message : line('素材保存失败。', 'Could not save audio.'));
    } finally {
      if (!closed.current) setPending(false);
    }
  }

  const tabs = [
    { id: 'record', label: line('录音', 'Record'), icon: Mic },
    { id: 'upload', label: line('上传音频', 'Upload'), icon: Upload },
    { id: 'assets', label: line('素材库', 'Library'), icon: FileAudio },
  ] as const;
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><AudioLines className="size-5 text-primary" />{reference ? line('创建声音样本', 'Create a voice sample') : line('口播音频', 'Speech audio')}</DialogTitle>
          <DialogDescription>{reference ? line('录制或上传 3–29 秒的清晰声音，以及对应原文。', 'Record or upload 3–29 seconds of clear speech with its exact transcript.') : minSeconds ? line(`录制或上传 ${minSeconds}–${maxSeconds} 秒的口播。`, `Record or upload speech between ${minSeconds} and ${maxSeconds} seconds long.`) : line(`录制或上传最长 ${maxSeconds} 秒的口播。`, `Record or upload speech up to ${maxSeconds} seconds long.`)}</DialogDescription>
        </DialogHeader>
        <div className={styles.segmented}>
          {tabs.map(item => <button type="button" key={item.id} disabled={pending || recording} aria-pressed={tab === item.id}
            data-selected={tab === item.id} onClick={() => {
              setTab(item.id); setClip(undefined); setSelected(undefined); setError(''); setText(item.id === 'record' && reference ? sample : '');
            }}><item.icon size={16} />{item.label}</button>)}
        </div>
        {reference && <label className={styles.fieldLabel}>{line('录音原文', 'Exact transcript')}
          <textarea className={styles.input} rows={3} maxLength={1000} value={text} disabled={recording || pending} onChange={event => setText(event.target.value)}
            placeholder={line('填写音频里实际说的话', 'Enter the words spoken in the recording')} /></label>}
        {tab === 'record' && <div className={styles.recordPanel}>
          {devices.length > 0 && <label className={styles.fieldLabel}>{line('录音设备', 'Microphone')}
            <Select value={deviceId} disabled={pending || recording} onValueChange={setDeviceId}
              options={[{ value: '', label: line('系统默认', 'System default') }, ...devices.map((device, index) => ({
                value: device.deviceId, label: device.label || `${line('麦克风', 'Microphone')} ${index + 1}`,
              }))]} />
          </label>}
          <button className={cn(styles.recordButton, recording && styles.recording)} type="button" disabled={pending}
            aria-label={recording ? line('停止录音', 'Stop recording') : line('开始录音', 'Start recording')}
            onClick={() => recording ? recorder.current?.stop() : void record()}>
            {recording ? <Square className="size-5 fill-current" /> : pending ? <Loader2 className="size-5 animate-spin" /> : <Mic className="size-6" />}
          </button>
          <span className="text-xs text-muted-foreground">{recording ? `${elapsed.toFixed(1)} / ${Math.floor(limit)}s` : clip ? line('点击重新录制', 'Record again') : line('点击开始录音', 'Click to record')}</span>
        </div>}
        {tab === 'upload' && <>
          <input ref={input} type="file" accept="audio/*" hidden onChange={event => {
            const file = event.target.files?.[0];
            if (file) void load(file, file.name, 'upload');
            event.target.value = '';
          }} />
          <button type="button" className={styles.uploadTile} disabled={pending} onClick={() => input.current?.click()}><Upload size={22} />{line('选择音频文件', 'Choose an audio file')}<small>MP3 / WAV / M4A · 15 MB</small></button>
        </>}
        {tab === 'assets' && <div className={styles.assetList}>
          {assets.length === 0 && <div className={styles.emptySmall}>{line('素材库还没有音频。', 'There is no audio in your library yet.')}</div>}
          {assets.map(asset => <button className={styles.assetRow} key={asset.id} type="button" disabled={pending} data-selected={selected?.id === asset.id} onClick={() => void load(asset, asset.name, 'assets')}>
            <AudioLines size={18} /><span>{asset.name}</span><small>{asset.sourceLabel}</small>
          </button>)}
        </div>}
        {clip && <>
          <ClipPlayer clip={clip} />
          <label className={styles.fieldLabel}>{line('音频名称', 'Audio name')}<input className={styles.input} value={name} onChange={event => setName(event.target.value)} maxLength={80} /></label>
        </>}
        {!reference && clip && !selected && <label className={styles.fieldLabel}>{line('口播原文（可选）', 'Transcript (optional)')}<textarea className={styles.input} value={text} rows={2} onChange={event => setText(event.target.value)} /></label>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{line('取消', 'Cancel')}</Button>
          <Button disabled={pending || recording || !clip || !name.trim() || (reference && !text.trim())} onClick={() => void save()}>{pending && <Loader2 className="animate-spin" />}{line('使用此音频', 'Use this audio')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
