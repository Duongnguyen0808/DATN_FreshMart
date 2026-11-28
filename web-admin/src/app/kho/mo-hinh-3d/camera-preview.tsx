'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/auth-api';
import { PosScannerEngine, type NativeBarcodeDetector } from '../../../lib/pos-camera-scanner';

type Connection = { origin: string; id: number };
type CameraState = 'idle' | 'connecting' | 'connected' | 'error';
type CameraDeviceStatus = { cameraIp: string; ssid: string; hostIp: string; port: string; updatedAt: string | null };
type SyncWifiResult = { synced: boolean; ssid: string; hostIp: string; cameraIp: string; port: string; message: string };
type PosScanResult = { decoded: boolean; reason?: string; code: string | null; format: string | null; resolvedSkuId: string | null; resolvedBarcode: string | null };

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

function dataUrlToUint8(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1]! : dataUrl;
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function CameraPreview({
  onFrameBytes,
  onCodeDetected,
  compact = false,
}: {
  onFrameBytes?: (bytes: Uint8Array) => void;
  onCodeDetected?: (code: string) => void;
  compact?: boolean;
} = {}) {
  const [sourceMode, setSourceMode] = useState<'esp32' | 'webcam'>('esp32');
  const [address, setAddress] = useState('');
  const [connection, setConnection] = useState<Connection | null>(null);
  const [status, setStatus] = useState<CameraState>('idle');
  const [frame, setFrame] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('Đang kiểm tra tín hiệu ESP32-CAM…');
  const autoConnectedIp = useRef('');
  const statusRef = useRef<CameraState>('idle');
  const currentBlobUrlRef = useRef('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastDetectedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onFrameBytesRef = useRef(onFrameBytes);
  onFrameBytesRef.current = onFrameBytes;
  const onCodeDetectedRef = useRef(onCodeDetected);
  onCodeDetectedRef.current = onCodeDetected;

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
      setMessage('Đang kiểm tra luồng ESP32-CAM từ hệ thống…');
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
      setMessage(`Đang kết nối ESP32-CAM (${parsed.hostname})…`);
      setConnection({ origin: parsed.origin, id: Date.now() % 4294967295 });
    } catch {
      updateStatus('error');
      setMessage('Địa chỉ IP chưa hợp lệ. Bạn có thể chuyển sang Camera máy / ĐT để quét mã ngay.');
    }
  }, [updateStatus]);

  const syncWifiWithLaptop = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    setMessage('Đang đồng bộ Wi-Fi và IP với ESP32-CAM…');
    try {
      const result = await api<SyncWifiResult>('iot/camera-sync-wifi', 'POST', {});
      if (result.cameraIp) {
        autoConnectedIp.current = result.cameraIp;
        openAddress(result.cameraIp);
      } else {
        openAddress(address);
      }
    } catch {
      setMessage('Không tìm thấy ESP32-CAM. Bấm "Camera máy / ĐT" để dùng webcam quét QR.');
      updateStatus('error');
    } finally {
      setSyncing(false);
    }
  }, [address, openAddress, syncing, updateStatus]);

  useEffect(() => {
    if (sourceMode !== 'esp32') return;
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
      if (statusRef.current === 'error') void pollDeviceIp();
    }, 3500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [openAddress, sourceMode]);

  useEffect(() => {
    return () => {
      if (currentBlobUrlRef.current) {
        URL.revokeObjectURL(currentBlobUrlRef.current);
        currentBlobUrlRef.current = '';
      }
    };
  }, []);

  // ESP32-CAM Stream Effect (Fast-fail within ~1.4s when hardware is offline instead of hanging!)
  useEffect(() => {
    if (sourceMode !== 'esp32' || !connection) return;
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

    const request = async (url: string, timeout = 1500) =>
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
      updateStatus('connecting');
      setMessage('Đang kết nối nhanh tới ESP32-CAM…');

      // Step 1: Fast probe (1.2s) on Backend latest frame so we NEVER hang on an idle multipart stream!
      let hasInitialFrame = false;
      try {
        const probe = await request(backendLatestUrl(), 1200);
        if (probe.ok && probe.headers.get('content-type')?.includes('image/')) {
          await showFrame(new Uint8Array(await probe.arrayBuffer()));
          hasInitialFrame = true;
          if (active) setMessage('Đã kết nối ESP32-CAM · Đưa mã QR vào khung ngắm.');
        }
      } catch {
        // Ignore probe timeout
      }

      if (!active) return;

      // Step 2: If backend didn't have a recent pushed frame, try direct LAN snapshot ONLY when HTTP is allowed
      if (!hasInitialFrame && origin && !isMixedContentBlocked) {
        try {
          const directProbe = await request(`${origin}/snapshot?t=${Date.now()}`, 1200);
          if (directProbe.ok && directProbe.headers.get('content-type')?.includes('image/')) {
            await showFrame(new Uint8Array(await directProbe.arrayBuffer()));
            hasInitialFrame = true;
            if (active) setMessage('Đã kết nối trực tiếp ESP32-CAM · Đưa mã QR vào khung ngắm.');
          }
        } catch {
          // Direct LAN unreachable
        }
      }

      if (!active) return;

      // Fast fail if neither Cloud relay nor LAN ESP32-CAM responded within ~1.2s!
      if (!hasInitialFrame) {
        updateStatus('error');
        setMessage('ESP32-CAM hiện chưa cấp nguồn hoặc chưa gửi hình. Hãy chuyển sang "Camera máy / ĐT" để quét QR ngay!');
        return;
      }

      // Step 3: Stream smooth MJPEG frames now that we know camera is online
      const streamController = new AbortController();
      let lastFrame = Date.now();
      const watchdog = window.setInterval(() => {
        if (Date.now() - lastFrame > 3200) streamController.abort();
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
                setMessage('Đã kết nối ESP32-CAM · Đưa mã QR vào khung ngắm.');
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
          const relayResp = await request(backendLatestUrl(), 1500);
          if (relayResp.ok && relayResp.headers.get('content-type')?.includes('image/')) {
            await showFrame(new Uint8Array(await relayResp.arrayBuffer()));
            failures = 0;
            await pause(110, controller.signal);
            continue;
          }
          throw new Error('no relay frame');
        } catch {
          failures += 1;
          if (failures >= 2) {
            updateStatus('error');
            setMessage('Mất tín hiệu ESP32-CAM. Bấm "Thử lại" hoặc dùng "Camera máy / ĐT".');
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
  }, [backendApiBase, connection, sourceMode, updateStatus]);

  // Browser Webcam / Phone Camera Mode Effect
  useEffect(() => {
    if (sourceMode !== 'webcam') return;
    let active = true;
    let mediaStream: MediaStream | null = null;
    let detector: NativeBarcodeDetector | null = null;
    let engine: PosScannerEngine | null = null;
    let scanBusy = false;
    let tick = 0;

    try {
      engine = new PosScannerEngine();
    } catch {
      engine = null;
    }

    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      void (async () => {
        try {
          const BD = (window as unknown as {
            BarcodeDetector: {
              new (opts?: { formats: string[] }): NativeBarcodeDetector;
              getSupportedFormats?: () => Promise<string[]>;
            };
          }).BarcodeDetector;
          let formats = ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39'];
          if (typeof BD.getSupportedFormats === 'function') {
            const sup = await BD.getSupportedFormats();
            formats = formats.filter(f => sup.includes(f));
          }
          if (formats.length) detector = new BD({ formats });
        } catch {
          detector = null;
        }
      })();
    }

    updateStatus('connecting');
    setMessage('Đang mở Camera máy tính / điện thoại…');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      updateStatus('error');
      setMessage('Trình duyệt không hỗ trợ mở camera trực tiếp.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .then(stream => {
        if (!active) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        mediaStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        updateStatus('connected');
        setMessage('Camera máy đang hoạt động · Đưa mã QR / mã vạch vào khung ngắm.');
      })
      .catch(() => {
        if (!active) return;
        updateStatus('error');
        setMessage('Chưa cấp quyền Camera trên trình duyệt. Hãy cho phép quyền Camera hoặc bấm nút Xác nhận bên dưới.');
      });

    const emitCode = (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const now = Date.now();
      if (lastDetectedRef.current.code === code && now - lastDetectedRef.current.at < 1800) return;
      lastDetectedRef.current = { code, at: now };
      setMessage(`✓ Đã đọc mã: ${code}`);
      onCodeDetectedRef.current?.(code);
    };

    const offscreen = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const interval = window.setInterval(async () => {
      if (!active || scanBusy || !videoRef.current || videoRef.current.readyState < 2) return;
      scanBusy = true;
      tick += 1;
      try {
        const video = videoRef.current;
        if (offscreen && video.videoWidth > 0 && video.videoHeight > 0) {
          const side = Math.min(video.videoWidth, video.videoHeight);
          const sx = Math.floor((video.videoWidth - side) / 2);
          const sy = Math.floor((video.videoHeight - side) / 2);
          offscreen.width = 480;
          offscreen.height = 480;
          const ctx = offscreen.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, sx, sy, side, side, 0, 0, 480, 480);
            const dataUrl = offscreen.toDataURL('image/jpeg', 0.8);
            onFrameBytesRef.current?.(dataUrlToUint8(dataUrl));

            if (engine) {
              const { outcome } = await engine.scanVideoFrame(video, detector, tick);
              if (outcome.qrList.length > 0) {
                emitCode(outcome.qrList[0]!.code);
                return;
              }
              if (outcome.oneD) {
                emitCode(outcome.oneD.code);
                return;
              }
            }

            if (tick % 3 === 0) {
              const res = await api<PosScanResult>('iot/camera/pos-scan', 'POST', { source: 'image', imageDataUrl: dataUrl }, 2200);
              if (active && res.decoded && (res.code || res.resolvedBarcode)) {
                emitCode(res.code ?? res.resolvedBarcode!);
              }
            }
          }
        }
      } catch {
        // Ignore transient decode error
      } finally {
        scanBusy = false;
      }
    }, 320);

    return () => {
      active = false;
      window.clearInterval(interval);
      if (mediaStream) mediaStream.getTracks().forEach(t => t.stop());
    };
  }, [sourceMode, updateStatus]);

  const connect = (event: { preventDefault(): void }) => {
    event.preventDefault();
    openAddress(address);
  };

  return (
    <section className={`li-camera-preview${compact ? ' is-compact' : ''}`}>
      <div
        className="li-camera-mode-switch"
        style={{
          display: 'flex',
          gap: 6,
          marginBottom: 8,
          justifyContent: compact ? 'center' : 'flex-start',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          onClick={() => setSourceMode('esp32')}
          style={{
            minHeight: 30,
            padding: '4px 10px',
            fontSize: 12,
            fontWeight: 700,
            borderRadius: 8,
            border: sourceMode === 'esp32' ? '1px solid #0d9488' : '1px solid #cbd5e1',
            background: sourceMode === 'esp32' ? '#0d9488' : '#ffffff',
            color: sourceMode === 'esp32' ? '#ffffff' : '#334155',
            cursor: 'pointer',
          }}
        >
          ESP32-CAM
        </button>
        <button
          type="button"
          onClick={() => setSourceMode('webcam')}
          style={{
            minHeight: 30,
            padding: '4px 10px',
            fontSize: 12,
            fontWeight: 700,
            borderRadius: 8,
            border: sourceMode === 'webcam' ? '1px solid #0d9488' : '1px solid #cbd5e1',
            background: sourceMode === 'webcam' ? '#0d9488' : '#ffffff',
            color: sourceMode === 'webcam' ? '#ffffff' : '#334155',
            cursor: 'pointer',
          }}
        >
          Camera máy / ĐT
        </button>
      </div>

      {!compact && sourceMode === 'esp32' && (
        <>
          <h3>Hình trực tiếp từ ESP32-CAM</h3>
          <p>Đồng bộ Wi-Fi và IP với thiết bị (tự động lấy nét tương phản QR).</p>
          <div className="li-camera-controls">
            <label htmlFor="esp-camera-ip">Địa chỉ IP camera</label>
            <div>
              <input
                id="esp-camera-ip"
                value={address}
                onChange={event => setAddress(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') connect(event);
                }}
                placeholder="Tự động nhận IP (VD: 192.168.1.86)"
                autoComplete="off"
              />
              <button type="button" onClick={() => openAddress(address)}>
                {status === 'connected' ? 'Làm mới' : status === 'error' ? 'Thử lại' : status === 'connecting' ? 'Đang mở…' : 'Kết nối'}
              </button>
              <button
                type="button"
                onClick={() => void syncWifiWithLaptop()}
                disabled={syncing}
                style={{ background: '#0c5e58' }}
              >
                {syncing ? 'Đang đồng bộ…' : 'Đồng bộ Wi-Fi'}
              </button>
            </div>
          </div>
        </>
      )}

      <div className="li-camera-image" aria-busy={status === 'connecting'}>
        {sourceMode === 'webcam' ? (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: status === 'connected' ? 'block' : 'none' }}
          />
        ) : (
          frame &&
          status !== 'error' && (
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
          )
        )}
        <span className="li-camera-target" aria-hidden="true" />
        {((sourceMode === 'esp32' && (!frame || status === 'error')) ||
          (sourceMode === 'webcam' && status !== 'connected')) && (
          <span className="li-camera-placeholder">
            {status === 'connecting' && <i className="li-camera-spinner" />}
            {status === 'connecting'
              ? 'Đang mở camera…'
              : status === 'error'
                ? sourceMode === 'esp32'
                  ? 'ESP32-CAM chưa bật'
                  : 'Chưa mở được camera'
                : 'Chưa kết nối camera'}
          </span>
        )}
      </div>

      <div className="li-camera-foot">
        <small className={`li-camera-status ${status}`} role="status">
          {message}
        </small>
        {status === 'error' && sourceMode === 'esp32' && (
          <div className="li-camera-compact-actions" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            <button type="button" onClick={() => setSourceMode('webcam')} style={{ background: '#0d9488', color: '#fff', borderColor: '#0d9488' }}>
              Dùng Camera máy / ĐT
            </button>
            <button type="button" onClick={() => openAddress(address)}>Thử lại ESP32</button>
          </div>
        )}
      </div>
    </section>
  );
}
