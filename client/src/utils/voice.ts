import type { VoiceClipEvent } from '@shared/types';
import { soundEngine } from './sound';

export const MAX_VOICE_SECONDS = 8;
const MIN_VOICE_MS = 400;
const WAV_TARGET_SAMPLE_RATE = 8000;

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
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // ignore Huawei/legacy WebView exceptions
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

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Encodes Float32 PCM chunks downsampled to 8 kHz mono 8-bit unsigned PCM WAV.
 * ~8 KB/sec, universally playable in Huawei Browser, HarmonyOS, iOS Safari, Chrome, and WeChat.
 */
function encodePcmToWavDataUrl(chunks: Float32Array[], inputSampleRate: number): string {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const ratio = Math.max(1, inputSampleRate / WAV_TARGET_SAMPLE_RATE);
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const pcm8 = new Uint8Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
      count++;
    }
    const sample = count > 0 ? sum / count : merged[start] ?? 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm8[i] = Math.round((clamped + 1) * 127.5);
  }

  const wavBytes = new Uint8Array(44 + pcm8.length);
  const view = new DataView(wavBytes.buffer);
  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) wavBytes[pos + i] = s.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm8.length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, WAV_TARGET_SAMPLE_RATE, true);
  view.setUint32(28, WAV_TARGET_SAMPLE_RATE, true); // byte rate = sampleRate * 1 * 1
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // 8 bits per sample
  writeStr(36, 'data');
  view.setUint32(40, pcm8.length, true);
  wavBytes.set(pcm8, 44);

  return `data:audio/wav;base64,${uint8ToBase64(wavBytes)}`;
}

async function requestMicStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('NO_MEDIA_DEVICES');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    // Some Huawei / mobile browsers reject advanced audio constraint objects -> retry plain { audio: true }
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'NotFoundError') {
      throw err;
    }
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export interface RecordedVoiceResult {
  ok: boolean;
  audioDataUrl?: string;
  durationSec?: number;
  error?: string;
}

export class PushToTalkRecorder {
  private mode: 'none' | 'mediarecorder' | 'webaudio' = 'none';
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];

  // WebAudio WAV fallback state (for Huawei Browser / HarmonyOS / WebViews where MediaRecorder fails)
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private pcmChunks: Float32Array[] = [];
  private sampleRate = 44100;

  private startedAt = 0;
  private active = false;
  private stopPromiseResolver: ((res: RecordedVoiceResult) => void) | null = null;

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    );
  }

  public get isRecording(): boolean {
    return this.active;
  }

  private tryCreateMediaRecorder(stream: MediaStream): MediaRecorder | null {
    if (typeof MediaRecorder === 'undefined') return null;
    const mimeType = pickSupportedMimeType();

    const attempts: Array<MediaRecorderOptions | undefined> = [];
    if (mimeType) {
      attempts.push({ mimeType, audioBitsPerSecond: 16000 });
      attempts.push({ mimeType });
    }
    attempts.push({ audioBitsPerSecond: 16000 });
    attempts.push(undefined);

    for (const opts of attempts) {
      try {
        const rec = opts ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
        rec.start(200);
        return rec;
      } catch {
        // try next fallback option
      }
    }
    return null;
  }

  private startWebAudioFallback(stream: MediaStream): boolean {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const gain = ctx.createGain();
      gain.gain.value = 0; // silent monitor so there is zero feedback/echo

      this.pcmChunks = [];
      this.sampleRate = ctx.sampleRate || 44100;

      processor.onaudioprocess = (ev) => {
        if (!this.active) return;
        const input = ev.inputBuffer.getChannelData(0);
        this.pcmChunks.push(new Float32Array(input));
      };

      source.connect(processor);
      processor.connect(gain);
      gain.connect(ctx.destination);

      this.audioCtx = ctx;
      this.sourceNode = source;
      this.processorNode = processor;
      this.silentGain = gain;
      return true;
    } catch {
      return false;
    }
  }

  public async start(): Promise<{ ok: boolean; error?: string }> {
    if (!this.isSupported()) {
      return {
        ok: false,
        error: '当前浏览器不支持麦克风接口，请确认使用 HTTPS 链接或换用系统浏览器',
      };
    }
    if (this.active) return { ok: true };

    try {
      const stream = await requestMicStream();
      this.stream = stream;
      this.startedAt = Date.now();
      this.active = true;

      // Prefer WebAudio WAV on Huawei Browser because Huawei's MediaRecorder/WebM playback is often broken
      const ua = navigator.userAgent || '';
      const preferWav = /HuaweiBrowser|HBPC|HarmonyOS|HMSCore/i.test(ua);

      if (preferWav && this.startWebAudioFallback(stream)) {
        this.mode = 'webaudio';
        return { ok: true };
      }

      const rec = this.tryCreateMediaRecorder(stream);
      if (rec) {
        this.mode = 'mediarecorder';
        this.recorder = rec;
        this.chunks = [];

        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.chunks.push(ev.data);
          }
        };

        rec.onstop = async () => {
          const elapsedMs = Date.now() - this.startedAt;
          const mime = rec.mimeType || 'audio/webm';
          const rawChunks = this.chunks;
          this.cleanupResources();

          const resolver = this.stopPromiseResolver;
          this.stopPromiseResolver = null;
          if (!resolver) return;

          if (elapsedMs < MIN_VOICE_MS) {
            resolver({ ok: false, error: '录音时间太短啦（至少 0.5 秒）' });
            return;
          }
          if (rawChunks.length === 0) {
            resolver({ ok: false, error: '未录到声音，请检查麦克风权限后重试' });
            return;
          }

          try {
            const blob = new Blob(rawChunks, { type: mime });
            if (blob.size < 100) {
              resolver({ ok: false, error: '未录到有效声音，请重试' });
              return;
            }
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

        return { ok: true };
      }

      // Fallback to WebAudio 8kHz WAV encoder if MediaRecorder unavailable or failed
      if (this.startWebAudioFallback(stream)) {
        this.mode = 'webaudio';
        return { ok: true };
      }

      this.cleanupResources();
      return { ok: false, error: '当前浏览器不支持录音编码，请尝试切换 Chrome / Safari' };
    } catch (err) {
      this.cleanupResources();
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'NO_MEDIA_DEVICES') {
        return { ok: false, error: '当前浏览器未开放麦克风接口，请点击右上角用系统浏览器打开' };
      }
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return { ok: false, error: '未授予麦克风权限：请在手机系统设置或浏览器地址栏开启麦克风' };
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return { ok: false, error: '未检测到可用麦克风设备' };
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return { ok: false, error: '麦克风正被其他应用占用，请关闭通话/录音软件后重试' };
      }
      return { ok: false, error: `无法开启麦克风（${name || '权限受限'}），请检查浏览器权限` };
    }
  }

  public stopAndGetClip(): Promise<RecordedVoiceResult> {
    if (!this.active) {
      return Promise.resolve({ ok: false });
    }
    this.active = false;

    if (this.mode === 'webaudio') {
      const elapsedMs = Date.now() - this.startedAt;
      const samples = this.pcmChunks;
      const sr = this.sampleRate;
      this.cleanupResources();

      if (elapsedMs < MIN_VOICE_MS) {
        return Promise.resolve({ ok: false, error: '录音时间太短啦（至少 0.5 秒）' });
      }
      if (samples.length === 0) {
        return Promise.resolve({ ok: false, error: '未录到声音，请检查手机麦克风权限' });
      }
      try {
        const dataUrl = encodePcmToWavDataUrl(samples, sr);
        if (dataUrl.length > 175_000) {
          return Promise.resolve({ ok: false, error: '语音文件偏大，请缩短录音时长' });
        }
        const durationSec = Math.min(
          MAX_VOICE_SECONDS,
          Math.max(1, Math.round(elapsedMs / 1000))
        );
        return Promise.resolve({ ok: true, audioDataUrl: dataUrl, durationSec });
      } catch {
        return Promise.resolve({ ok: false, error: '语音编码失败，请重试' });
      }
    }

    if (this.mode === 'mediarecorder' && this.recorder) {
      return new Promise<RecordedVoiceResult>((resolve) => {
        this.stopPromiseResolver = resolve;
        try {
          if (this.recorder && this.recorder.state !== 'inactive') {
            this.recorder.stop();
          } else {
            this.cleanupResources();
            resolve({ ok: false });
          }
        } catch {
          this.cleanupResources();
          resolve({ ok: false, error: '停止录音失败' });
        }
      });
    }

    this.cleanupResources();
    return Promise.resolve({ ok: false });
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
    this.cleanupResources();
  }

  private cleanupResources(): void {
    this.active = false;
    this.mode = 'none';
    this.chunks = [];
    this.pcmChunks = [];

    if (this.processorNode) {
      try {
        this.processorNode.disconnect();
        this.processorNode.onaudioprocess = null;
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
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
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    this.unlocked = true;
    try {
      const silentWav =
        'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      const a = new Audio(silentWav);
      a.volume = 0;
      void a.play().catch(() => {});
    } catch {
      // ignore
    }
  }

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
      finish();
    });
  }
}

export const voiceRecorder = new PushToTalkRecorder();
export const voicePlayer = new VoicePlaybackManager();
