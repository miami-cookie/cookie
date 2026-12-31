import type { VoiceClipEvent } from '@shared/types';
import { soundEngine } from './sound';

export const MAX_VOICE_SECONDS = 8;
const MIN_VOICE_MS = 450;

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('音频编码失败'));
    };
    reader.onerror = () => reject(new Error('音频读取失败'));
    reader.readAsDataURL(blob);
  });
}

export interface RecordedVoiceResult {
  ok: boolean;
  audioDataUrl?: string;
  durationSec?: number;
  error?: string;
}

export class PushToTalkRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private active = false;
  private stopPromiseResolver: ((res: RecordedVoiceResult) => void) | null = null;

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  public get isRecording(): boolean {
    return this.active;
  }

  public async start(): Promise<{ ok: boolean; error?: string }> {
    if (!this.isSupported()) {
      return {
        ok: false,
        error: '当前浏览器不支持录音，建议使用 Safari 或 Chrome 打开',
      };
    }
    if (this.active) return { ok: true };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const mimeType = pickSupportedMimeType();
      const options: MediaRecorderOptions = { audioBitsPerSecond: 16000 };
      if (mimeType) options.mimeType = mimeType;

      const recorder = new MediaRecorder(stream, options);
      this.stream = stream;
      this.recorder = recorder;
      this.chunks = [];
      this.startedAt = Date.now();
      this.active = true;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const elapsedMs = Date.now() - this.startedAt;
        const mime = recorder.mimeType || mimeType || 'audio/webm';
        const rawChunks = this.chunks;
        this.cleanupStream();

        const resolver = this.stopPromiseResolver;
        this.stopPromiseResolver = null;
        if (!resolver) return;

        if (elapsedMs < MIN_VOICE_MS) {
          resolver({ ok: false, error: '按住说话时间太短啦（至少 0.5 秒）' });
          return;
        }
        if (rawChunks.length === 0) {
          resolver({ ok: false, error: '未录到声音，请重试' });
          return;
        }

        try {
          const blob = new Blob(rawChunks, { type: mime });
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl.length > 175_000) {
            resolver({ ok: false, error: '语音文件偏大，请缩短录音时长' });
            return;
          }
          const durationSec = Math.min(
            MAX_VOICE_SECONDS,
            Math.max(1, Math.round(elapsedMs / 1000))
          );
          resolver({ ok: true, audioDataUrl: dataUrl, durationSec });
        } catch {
          resolver({ ok: false, error: '语音处理失败，请重试' });
        }
      };

      recorder.start();
      return { ok: true };
    } catch (err) {
      this.cleanupStream();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return { ok: false, error: '未获取麦克风权限，请在浏览器设置中允许麦克风' };
      }
      if (name === 'NotFoundError') {
        return { ok: false, error: '未检测到可用麦克风设备' };
      }
      return { ok: false, error: '无法开启麦克风，请检查浏览器权限' };
    }
  }

  public stopAndGetClip(): Promise<RecordedVoiceResult> {
    if (!this.active || !this.recorder) {
      return Promise.resolve({ ok: false });
    }
    this.active = false;
    return new Promise<RecordedVoiceResult>((resolve) => {
      this.stopPromiseResolver = resolve;
      try {
        if (this.recorder && this.recorder.state !== 'inactive') {
          this.recorder.stop();
        } else {
          this.cleanupStream();
          resolve({ ok: false });
        }
      } catch {
        this.cleanupStream();
        resolve({ ok: false, error: '停止录音失败' });
      }
    });
  }

  public cancel(): void {
    this.active = false;
    this.stopPromiseResolver = null;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop();
      }
    } catch {
      // ignore
    }
    this.cleanupStream();
  }

  private cleanupStream(): void {
    this.active = false;
    this.chunks = [];
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }
    this.recorder = null;
  }
}

export interface PlayingVoiceInfo {
  messageId: string;
  senderId: string;
}

class VoicePlaybackManager {
  private cache = new Map<string, VoiceClipEvent>();
  private queue: VoiceClipEvent[] = [];
  private currentAudio: HTMLAudioElement | null = null;
  private currentInfo: PlayingVoiceInfo | null = null;
  private listeners = new Set<(info: PlayingVoiceInfo | null) => void>();

  public onPlayingChange(listener: (info: PlayingVoiceInfo | null) => void): () => void {
    this.listeners.add(listener);
    listener(this.currentInfo);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn(this.currentInfo);
    }
  }

  public hasClip(messageId: string): boolean {
    return this.cache.has(messageId);
  }

  public handleIncomingClip(clip: VoiceClipEvent, selfId: string): void {
    this.cache.set(clip.messageId, clip);
    if (this.cache.size > 40) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }

    // Auto-play incoming clips from other players when not muted
    if (clip.senderId !== selfId && !soundEngine.isMuted()) {
      this.queue.push(clip);
      if (!this.currentAudio) {
        this.playNext();
      }
    }
  }

  public replayClip(messageId: string): boolean {
    const clip = this.cache.get(messageId);
    if (!clip) return false;
    this.stopCurrent();
    this.queue = [clip];
    this.playNext();
    return true;
  }

  private stopCurrent(): void {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    this.currentInfo = null;
    this.notify();
  }

  private playNext(): void {
    if (this.queue.length === 0) {
      this.currentAudio = null;
      this.currentInfo = null;
      this.notify();
      return;
    }

    const next = this.queue.shift()!;
    const audio = new Audio(next.audioDataUrl);
    this.currentAudio = audio;
    this.currentInfo = { messageId: next.messageId, senderId: next.senderId };
    this.notify();

    const finish = () => {
      if (this.currentAudio === audio) {
        this.currentAudio = null;
        this.currentInfo = null;
        this.notify();
        this.playNext();
      }
    };

    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(() => {
      // Autoplay blocked by browser before user gesture -> clear cleanly without crashing
      finish();
    });
  }
}

export const voiceRecorder = new PushToTalkRecorder();
export const voicePlayer = new VoicePlaybackManager();
