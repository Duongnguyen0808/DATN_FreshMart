'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/auth-api';

type Connection = { origin: string; id: number };
type CameraState = 'idle' | 'connecting' | 'connected' | 'error';
type CameraDeviceStatus = { cameraIp: string; ssid: string; hostIp: string; port: string; updatedAt: string | null };

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    const timer = window.setTimeout(done, ms);
    function done() {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

function extractLatestJpeg(buffer: Uint8Array): { frame: Uint8Array | null; remaining: Uint8Array } {
  let lastEnd = -1;
  for (let i = buffer.length - 2; i >= 0; i--) {
    if (buffer[i] === 0xff && buffer[i + 1] === 0xd9) {
      lastEnd = i + 2;
      break;
    }
  }
  if (lastEnd < 0) return { frame: null, remaining: buffer };

  let lastStart = -1;
  for (let i = lastEnd - 2; i >= 0; i--) {
    if (buffer[i] === 0xff && buffer[i + 1] === 0xd8) {
      lastStart = i;
      break;
    }
  }
  if (lastStart < 0) {
    return { frame: null, remaining: buffer.slice(lastEnd) };
  }
  return {
    frame: buffer.subarray(lastStart, lastEnd),
    remaining: buffer.slice(lastEnd),
  };
}

export function CameraPreview({
  onFrameBytes,
  compact = false,
}: {
  onFrameBytes?: (bytes: Uint8Array) => void;
  onCodeDetected?: (code: string) => void;
  compact?: boolean;
} = {}) {
  const [address, setAddress] = useState('');
  const [connection, setConnection] = useState<Connection | null>(null);
  const [status, setStatus] = useState<CameraState>('connecting');
  const [frame, setFrame] = useState('');
  const [message, setMessage] = useState('Đang kết nối luồng hình trực tiếp từ ESP32-CAM…');
  const autoConnectedIp = useRef('');
  const statusRef = useRef<CameraState>('connecting');
  const currentBlobUrlRef = useRef('');
  const onFrameBytesRef = useRef(onFrameBytes);
  onFrameBytesRef.current = onFrameBytes;

  const updateStatus = useCallback((next: CameraState) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const backendApiBase = useCallback(() => {
    const apiBase = (process.env.NEXT_PUBLIC_API_BASE_URL ?? '').trim().replace(/\/$/, '');
    if (apiBase) return apiBase;
    const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    return `http://${host}:4000/api/v1`;
  }, []);

  const openAddress = useCallback((rawAddress: string) => {
    const trimmed = rawAddress.trim();
    if (!trimmed) {
      updateStatus('connecting');
      setMessage('Đang nhận luồng video trực tiếp từ mạch ESP32-CAM…');
      setConnection({ origin: '', id: Date.now() % 4294967295 });
      return;
    }
    try {
      const parsed = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('invalid');
      parsed.port = parsed.port === '81' ? '' : parsed.port;
      localStorage.setItem('freshmart-camera-preview', trimmed);
      setAddress(trimmed);
      updateStatus('connecting');
      setMessage(`Đang kết nối mạch ESP32-CAM (${parsed.hostname})…`);
      setConnection({ origin: parsed.origin, id: Date.now() % 4294967295 });
    } catch {
      updateStatus('error');
      setMessage('Địa chỉ IP ESP32-CAM chưa hợp lệ.');
    }
  }, [updateStatus]);

  useEffect(() => {
    const saved = localStorage.getItem('freshmart-camera-preview')?.trim() ?? '';
    if (saved) {
      setAddress(saved);
      autoConnectedIp.current = saved;
    }
    openAddress(saved);

    let alive = true;
    const pollDeviceIp = async () => {
      try {
        const info = await api<CameraDeviceStatus>('iot/camera-device-status');
        if (!alive) return;
        if (info.cameraIp && info.cameraIp !== autoConnectedIp.current && statusRef.current !== 'connected') {
          autoConnectedIp.current = info.cameraIp;
          openAddress(info.cameraIp);
        }
      } catch {
        // Ignore background status error
      }
    };
    void pollDeviceIp();
    const timer = window.setInterval(() => {
      if (statusRef.current === 'error') {
        openAddress(address);
      }
    }, 3000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [openAddress]);

  useEffect(() => {
    return () => {
      if (currentBlobUrlRef.current) {
        URL.revokeObjectURL(currentBlobUrlRef.current);
        currentBlobUrlRef.current = '';
      }
    };
  }, []);

  useEffect(() => {
    if (!connection) return;
    const { origin, id } = connection;
    const controller = new AbortController();
    let active = true;
    let rendering = false;
    let pendingBytes: Uint8Array | null = null;

    const showFrame = async (bytes: Uint8Array) => {
      if (!active || bytes.byteLength < 64) return;
      if (rendering) {
        pendingBytes = bytes;
        return;
      }
      rendering = true;
      let currentBytes: Uint8Array | null = bytes;
      try {
        while (active && currentBytes) {
          const frameBytes = currentBytes;
          currentBytes = null;
          const ab = new ArrayBuffer(frameBytes.byteLength);
          new Uint8Array(ab).set(frameBytes);
          const next = URL.createObjectURL(new Blob([ab], { type: 'image/jpeg' }));
          if (!active) {
            URL.revokeObjectURL(next);
            return;
          }
          const previous = currentBlobUrlRef.current;
          currentBlobUrlRef.current = next;
          setFrame(next);
          onFrameBytesRef.current?.(frameBytes);
          if (statusRef.current !== 'connected') {
            updateStatus('connected');
          }
          if (previous && previous !== next) {
            window.setTimeout(() => URL.revokeObjectURL(previous), 250);
          }
          if (pendingBytes) {
            currentBytes = pendingBytes;
            pendingBytes = null;
          }
        }
      } finally {
        rendering = false;
      }
    };

    const request = async (url: string, timeout = 1800) =>
      fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]),
      });

    const backendLatestUrl = () => `${backendApiBase()}/iot/camera-latest.jpg?t=${Date.now()}`;
    const backendStreamUrl = () => `${backendApiBase()}/iot/camera-stream?sid=${id}`;

    const isMixedContentBlocked =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      Boolean(origin) &&
      origin.startsWith('http://');

    const run = async () => {
      if (!frame) {
        updateStatus('connecting');
        setMessage('Đang mở luồng hình trực tiếp ESP32-CAM…');
      }

      let hasInitialFrame = false;
      try {
        const probe = await request(backendLatestUrl(), 1600);
        if (probe.ok && probe.headers.get('content-type')?.includes('image/')) {
          await showFrame(new Uint8Array(await probe.arrayBuffer()));
          hasInitialFrame = true;
          if (active) setMessage('Đã kết nối ESP32-CAM · Đưa mã QR vào khung ngắm để quét tự động.');
        }
      } catch {
        // Ignore probe timeout
      }

      if (!active) return;

      if (!hasInitialFrame && origin && !isMixedContentBlocked) {
        try {
          const directProbe = await request(`${origin}/snapshot?t=${Date.now()}`, 1400);
          if (directProbe.ok && directProbe.headers.get('content-type')?.includes('image/')) {
            await showFrame(new Uint8Array(await directProbe.arrayBuffer()));
            hasInitialFrame = true;
            if (active) setMessage('Đã kết nối trực tiếp ESP32-CAM · Đưa mã QR vào khung ngắm.');
          }
        } catch {
          // Ignore LAN error
        }
      }

      if (!active) return;

      if (!hasInitialFrame) {
        updateStatus('error');
        setMessage('Đang chờ mạch ESP32-CAM kết nối Wi-Fi và gửi hình lên hệ thống…');
        return;
      }

      const streamController = new AbortController();
      let lastFrame = Date.now();
      const watchdog = window.setInterval(() => {
        if (Date.now() - lastFrame > 3500) streamController.abort();
      }, 500);

      try {
        const response = await fetch(backendStreamUrl(), {
          cache: 'no-store',
          credentials: 'omit',
          signal: AbortSignal.any([controller.signal, streamController.signal]),
        });
        if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('multipart/')) {
          throw new Error('stream unavailable');
        }
        const reader = response.body.getReader();
        let pending: Uint8Array = new Uint8Array(0);
        try {
          while (active) {
            const { value, done } = await reader.read();
            if (done) break;
            const joined = new Uint8Array(pending.length + value.length);
            joined.set(pending);
            joined.set(value, pending.length);
            pending = joined;

            const extracted = extractLatestJpeg(pending);
            if (extracted.frame) {
              pending = extracted.remaining;
              lastFrame = Date.now();
              void showFrame(extracted.frame);
              if (active) {
                setMessage('Đã kết nối mượt ESP32-CAM · Đưa mã QR vào khung ngắm, hệ thống tự bắt mã tức thì.');
              }
            } else if (pending.length > 384 * 1024) {
              pending = new Uint8Array(0);
            }
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      } catch {
        // Fallback to snapshot polling
      } finally {
        window.clearInterval(watchdog);
        streamController.abort();
      }

      if (!active) return;
      let failures = 0;
      while (active) {
        try {
          const relayResp = await request(backendLatestUrl(), 1800);
          if (relayResp.ok && relayResp.headers.get('content-type')?.includes('image/')) {
            await showFrame(new Uint8Array(await relayResp.arrayBuffer()));
            failures = 0;
            await pause(100, controller.signal);
            continue;
          }
          throw new Error('no relay frame');
        } catch {
          failures += 1;
          if (failures >= 3) {
            updateStatus('error');
            setMessage('Đang chờ mạch ESP32-CAM gửi lại khung hình…');
            return;
          }
        }
        await pause(120, controller.signal);
      }
    };

    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [backendApiBase, connection, updateStatus]);

  return (
    <section className={`li-camera-preview${compact ? ' is-compact' : ''}`}>
      {!compact && (
        <>
          <h3>Hình trực tiếp từ ESP32-CAM</h3>
          <p>Luồng video trực tiếp từ mạch ESP32-CAM (tự động nhận diện QR và mã vạch).</p>
          <div className="li-camera-controls">
            <label htmlFor="esp-camera-ip">Địa chỉ IP ESP32-CAM</label>
            <div>
              <input
                id="esp-camera-ip"
                value={address}
                onChange={event => setAddress(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    openAddress(address);
                  }
                }}
                placeholder="Tự động đồng bộ từ ESP32-CAM"
                autoComplete="off"
              />
              <button type="button" onClick={() => openAddress(address)}>
                {status === 'connected' ? 'Làm mới' : 'Kết nối lại'}
              </button>
            </div>
          </div>
        </>
      )}

      <div className="li-camera-image" aria-busy={status === 'connecting'}>
        {frame && (
          <img
            src={frame}
            alt="Hình trực tiếp từ ESP32-CAM"
            decoding="async"
            onError={() => setFrame('')}
            style={{
              filter: 'contrast(1.08) brightness(1.02)',
              imageRendering: 'auto',
              transform: 'translateZ(0)',
            }}
          />
        )}
        <span className="li-camera-target" aria-hidden="true" />
        {!frame && (
          <span className="li-camera-placeholder">
            <i className="li-camera-spinner" />
            {status === 'connecting' ? 'Đang kết nối ESP32-CAM…' : 'Đang chờ tín hiệu ESP32-CAM…'}
          </span>
        )}
      </div>

      <div className="li-camera-foot">
        <small className={`li-camera-status ${status}`} role="status">
          {message}
        </small>
        {compact && status === 'error' && (
          <div className="li-camera-compact-actions" style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <button type="button" onClick={() => openAddress(address)}>
              Kết nối lại ESP32-CAM
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
