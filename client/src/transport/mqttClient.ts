/**
 * Lightweight, zero-dependency MQTT 3.1.1 over WebSocket (WSS) client.
 * Hardened for mobile browsers (iOS Safari, Android Chrome, Huawei Browser):
 * - Detects half-open "zombie" WebSockets via PINGRESP timeout
 * - Exponential backoff reconnect with jitter
 * - Automatically wakes & verifies connection on visibilitychange / online
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 0x80;
    bytes.push(encodedByte);
  } while (x > 0);
  return bytes;
}

function encodeUtf8String(str: string): Uint8Array {
  const payload = textEncoder.encode(str);
  const out = new Uint8Array(2 + payload.length);
  out[0] = (payload.length >> 8) & 0xff;
  out[1] = payload.length & 0xff;
  out.set(payload, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildPacket(firstByte: number, bodyParts: Uint8Array[]): Uint8Array {
  const body = concatBytes(bodyParts);
  const remLen = new Uint8Array(encodeRemainingLength(body.length));
  const out = new Uint8Array(1 + remLen.length + body.length);
  out[0] = firstByte;
  out.set(remLen, 1);
  out.set(body, 1 + remLen.length);
  return out;
}

function buildConnectPacket(
  clientId: string,
  keepAliveSec = 30,
  username?: string,
  password?: string
): Uint8Array {
  const protocolName = encodeUtf8String('MQTT');
  let connectFlags = 0x02; // Clean Session = 1
  if (username) connectFlags |= 0x80;
  if (password) connectFlags |= 0x40;

  const headerRest = new Uint8Array([
    0x04, // MQTT 3.1.1
    connectFlags,
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);
  const parts: Uint8Array[] = [protocolName, headerRest, encodeUtf8String(clientId)];
  if (username) parts.push(encodeUtf8String(username));
  if (password) parts.push(encodeUtf8String(password));
  return buildPacket(0x10, parts);
}

function buildSubscribePacket(packetId: number, topic: string): Uint8Array {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeUtf8String(topic);
  const qosByte = new Uint8Array([0x00]); // QoS 0
  return buildPacket(0x82, [idBytes, topicBytes, qosByte]);
}

function buildPublishPacket(topic: string, payloadStr: string): Uint8Array {
  const topicBytes = encodeUtf8String(topic);
  const payloadBytes = textEncoder.encode(payloadStr);
  return buildPacket(0x30, [topicBytes, payloadBytes]);
}

export interface MqttWsOptions {
  brokerUrl: string;
  clientId: string;
  username?: string;
  password?: string;
  connectTimeoutMs?: number;
  onMessage?: (topic: string, payload: string) => void;
  onReconnected?: () => void;
  onClose?: () => void;
}

export class MqttWsClient {
  private readonly brokerUrl: string;
  private readonly clientId: string;
  private readonly username?: string;
  private readonly password?: string;
  private readonly connectTimeoutMs: number;
  private onMessageCb?: (topic: string, payload: string) => void;
  private onReconnectedCb?: () => void;
  private onCloseCb?: () => void;

  private ws: WebSocket | null = null;
  private recvBuf: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private nextPacketId = 1;
  private subscriptions = new Set<string>();
  private subAckResolvers = new Map<number, () => void>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private disposed = false;
  private connectedOnce = false;
  private isConnected = false;
  private connecting = false;
  private lastInboundAt = 0;

  private onOnline = () => {
    if (!this.disposed) this.ensureAlive();
  };

  private onVisibilityChange = () => {
    if (
      !this.disposed &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      this.ensureAlive();
    }
  };

  constructor(options: MqttWsOptions) {
    this.brokerUrl = options.brokerUrl;
    this.clientId = options.clientId;
    this.username = options.username;
    this.password = options.password;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 7500;
    this.onMessageCb = options.onMessage;
    this.onReconnectedCb = options.onReconnected;
    this.onCloseCb = options.onClose;

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  public setCallbacks(callbacks: {
    onMessage?: (topic: string, payload: string) => void;
    onReconnected?: () => void;
    onClose?: () => void;
  }): void {
    this.onMessageCb = callbacks.onMessage;
    this.onReconnectedCb = callbacks.onReconnected;
    this.onCloseCb = callbacks.onClose;
  }

  public async connectWithRetry(maxAttempts = 2): Promise<void> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.disposed) throw new Error('Client disposed');
      try {
        await this.connect();
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts && !this.disposed) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('连接中继服务器超时');
  }

  public get connected(): boolean {
    return this.isConnected && this.ws?.readyState === WebSocket.OPEN;
  }

  /**
   * Immediately checks socket health (e.g., when mobile app returns to foreground).
   * Sends a PINGREQ to detect zombie TCP connections or triggers reconnect if closed.
   */
  public ensureAlive(): void {
    if (this.disposed) return;
    if (!this.connected) {
      if (!this.connecting) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.connect().catch(() => {
          if (!this.disposed) this.scheduleReconnect();
        });
      }
      return;
    }
    // If no inbound packet in the last 8s, fire an immediate PINGREQ with tight timeout
    if (Date.now() - this.lastInboundAt > 8000) {
      this.sendPingWithWatchdog(6000);
    }
  }

  public connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.disposed) {
        reject(new Error('Client disposed'));
        return;
      }

      // Close any lingering old socket before opening a new one
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onerror = null;
          this.ws.onclose = null;
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }

      this.connecting = true;
      let settled = false;
      const ws = new WebSocket(this.brokerUrl, 'mqtt');
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.recvBuf = new Uint8Array(0);

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.connecting = false;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('连接中继服务器超时'));
        }
      }, this.connectTimeoutMs);

      ws.onopen = () => {
        if (this.disposed || this.ws !== ws) {
          ws.close();
          return;
        }
        ws.send(buildConnectPacket(this.clientId, 30, this.username, this.password));
      };

      ws.onmessage = async (event) => {
        if (this.ws !== ws) return;
        let chunk: Uint8Array<ArrayBufferLike>;
        if (event.data instanceof ArrayBuffer) {
          chunk = new Uint8Array(event.data);
        } else if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
          chunk = new Uint8Array(await event.data.arrayBuffer());
        } else if (ArrayBuffer.isView(event.data)) {
          chunk = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
        } else {
          return;
        }

        this.lastInboundAt = Date.now();
        this.clearPongTimeout();
        this.recvBuf = concatBytes([this.recvBuf, chunk]);
        this.processBuffer(
          () => {
            if (!settled) {
              settled = true;
              this.connecting = false;
              clearTimeout(timeout);
              this.isConnected = true;
              this.reconnectAttempt = 0;
              this.startPing();
              if (this.connectedOnce) {
                void this.resubscribeAll().then(() => {
                  this.onReconnectedCb?.();
                });
              } else {
                this.connectedOnce = true;
              }
              resolve();
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              this.connecting = false;
              clearTimeout(timeout);
              reject(err);
            }
          }
        );
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        if (!settled) {
          settled = true;
          this.connecting = false;
          clearTimeout(timeout);
          reject(new Error('无法连接实时中继服务器'));
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.isConnected = false;
        this.connecting = false;
        this.stopPing();
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('实时连接已关闭'));
          return;
        }
        if (!this.disposed) {
          this.onCloseCb?.();
          this.scheduleReconnect();
        }
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer || this.connecting) return;
    const baseMs = Math.min(6000, 1000 * Math.pow(1.5, this.reconnectAttempt));
    const jitter = Math.floor(Math.random() * 500);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed) return;
      this.connect().catch(() => {
        if (!this.disposed) this.scheduleReconnect();
      });
    }, baseMs + jitter);
  }

  private clearPongTimeout(): void {
    if (this.pongTimeout) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
  }

  private sendPingWithWatchdog(waitMs = 9000): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(new Uint8Array([0xc0, 0x00]));
      this.clearPongTimeout();
      const targetWs = this.ws;
      this.pongTimeout = setTimeout(() => {
        this.pongTimeout = null;
        if (!this.disposed && this.ws === targetWs) {
          // Zombie socket detected: force close so onclose triggers clean reconnect
          try {
            targetWs.close();
          } catch {
            // ignore
          }
        }
      }, waitMs);
    } catch {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      this.sendPingWithWatchdog(9000);
    }, 12000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongTimeout();
  }

  private processBuffer(onConnAck: () => void, onConnErr: (err: Error) => void): void {
    while (this.recvBuf.length >= 2) {
      const firstByte = this.recvBuf[0];
      const packetType = firstByte >> 4;

      let multiplier = 1;
      let remainingLength = 0;
      let idx = 1;
      let encodedByte = 0;
      let headerComplete = false;

      while (idx < this.recvBuf.length) {
        encodedByte = this.recvBuf[idx];
        remainingLength += (encodedByte & 0x7f) * multiplier;
        idx += 1;
        if ((encodedByte & 0x80) === 0) {
          headerComplete = true;
          break;
        }
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128) {
          this.recvBuf = new Uint8Array(0);
          return;
        }
      }

      if (!headerComplete) return;
      const totalPacketLen = idx + remainingLength;
      if (this.recvBuf.length < totalPacketLen) return;

      const body = this.recvBuf.subarray(idx, totalPacketLen);
      this.recvBuf = this.recvBuf.subarray(totalPacketLen);

      if (packetType === 2) {
        const returnCode = body[1] ?? 1;
        if (returnCode === 0) {
          onConnAck();
        } else {
          onConnErr(new Error(`中继服务器拒绝连接 (code ${returnCode})`));
        }
      } else if (packetType === 9) {
        const pid = (body[0] << 8) | body[1];
        const resolver = this.subAckResolvers.get(pid);
        if (resolver) {
          this.subAckResolvers.delete(pid);
          resolver();
        }
      } else if (packetType === 3) {
        const qos = (firstByte >> 1) & 0x03;
        if (body.length < 2) continue;
        const topicLen = (body[0] << 8) | body[1];
        const topicStart = 2;
        const topicEnd = topicStart + topicLen;
        if (body.length < topicEnd) continue;
        const topic = textDecoder.decode(body.subarray(topicStart, topicEnd));
        let payloadStart = topicEnd;
        if (qos > 0) {
          payloadStart += 2;
        }
        const payload = textDecoder.decode(body.subarray(payloadStart));
        this.onMessageCb?.(topic, payload);
      }
    }
  }

  public subscribe(topic: string): Promise<void> {
    this.subscriptions.add(topic);
    if (!this.connected || !this.ws) {
      return Promise.resolve();
    }
    const packetId = this.nextPacketId;
    this.nextPacketId = this.nextPacketId >= 65535 ? 1 : this.nextPacketId + 1;

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.subAckResolvers.delete(packetId);
        resolve();
      }, 4000);

      this.subAckResolvers.set(packetId, () => {
        clearTimeout(timeout);
        resolve();
      });

      this.ws!.send(buildSubscribePacket(packetId, topic));
    });
  }

  private async resubscribeAll(): Promise<void> {
    for (const topic of this.subscriptions) {
      await this.subscribe(topic);
    }
  }

  public publish(topic: string, payloadStr: string): boolean {
    if (!this.connected || !this.ws) return false;
    try {
      this.ws.send(buildPublishPacket(topic, payloadStr));
      return true;
    } catch {
      return false;
    }
  }

  public close(): void {
    this.disposed = true;
    this.isConnected = false;
    this.connecting = false;
    this.stopPing();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.subAckResolvers.clear();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(new Uint8Array([0xe0, 0x00]));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
