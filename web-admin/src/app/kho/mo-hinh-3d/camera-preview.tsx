'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/auth-api';

type CameraState = 'connecting' | 'connected' | 'error';
type CameraDeviceStatus = { cameraIp: string; ssid: string; hostIp: string; port: string; updatedAt: string | null };
type LocalBridgeSync = {
  synced: boolean;
  ssid?: string;
  cameraIp?: string;
  ports?: Record<string, { deviceId?: string; connected?: boolean; ip?: string; ssid?: string }>;
};

const LOCAL_WIFI_BRIDGE = 'http://127.0.0.1:4099';

export function CameraPreview({
  onFrameBytes: _onFrameBytes,
  compact = false,
  scanShape = 'qr',
}: {
  onFrameBytes?: (bytes: Uint8Array) => void;
  onCodeDetected?: (code: string) => void;
  compact?: boolean;
  scanShape?: 'qr' | 'barcode';
} = {}) {
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<CameraState>('connecting');
  const [streamUrl, setStreamUrl] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('Đang nhận Wi-Fi từ Laptop và mở ESP32-CAM…');
  const autoConnectedIp = useRef('');
  const statusRef = useRef<CameraState>('connecting');
  const localActiveRef = useRef(false);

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

  const openStream = useCallback((forceLocal?: boolean) => {
    const sid = Date.now() % 10000000;
    if (forceLocal ?? localActiveRef.current) {
      setStreamUrl(`${LOCAL_WIFI_BRIDGE}/stream?sid=${sid}`);
    } else {
      setStreamUrl(`${backendApiBase()}/iot/camera-stream?sid=${sid}`);
    }
  }, [backendApiBase]);

  const syncWithLaptopAndConnect = useCallback(async (forceSync = false) => {
    setSyncing(true);
    updateStatus('connecting');
    setMessage('Đang đồng bộ Wi-Fi từ Laptop sang ESP32-CAM & RC522…');

    // 1) Try ultra-fast local Laptop Bridge (127.0.0.1:4099) first — streams 30 FPS directly over LAN!
    try {
      const url = `${LOCAL_WIFI_BRIDGE}/sync-wifi${forceSync ? '?force=1' : ''}`;
      const resp = await fetch(url, {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(7000),
      });
      if (resp.ok) {
        const data = (await resp.json()) as LocalBridgeSync;
        const portCount = Object.keys(data.ports ?? {}).length;
        if (data.cameraIp) {
          localActiveRef.current = true;
          autoConnectedIp.current = data.cameraIp;
          setAddress(data.cameraIp);
          openStream(true);
          setMessage(
            `Wi-Fi "${data.ssid}" · ESP32-CAM (${data.cameraIp})${portCount > 1 ? ' + RC522' : ''} đã sẵn sàng`,
          );
          setSyncing(false);
          return;
        }
        if (data.synced && data.ssid) {
          localActiveRef.current = false;
          setMessage(`Đã gửi Wi-Fi "${data.ssid}" sang mạch · Đang nhận luồng Cloud…`);
        }
      }
    } catch {
      localActiveRef.current = false;
    }

    // 2) Fallback: check Cloud camera-device-status + open Cloud MJPEG relay
    try {
      const info = await api<CameraDeviceStatus>('iot/camera-device-status');
      if (info.cameraIp) {
        autoConnectedIp.current = info.cameraIp;
        setAddress(info.cameraIp);
      }
    } catch {
      // Ignore
    }

    openStream(false);
    setSyncing(false);
  }, [openStream, updateStatus]);

  useEffect(() => {
    const saved = localStorage.getItem('freshmart-camera-preview')?.trim() ?? '';
    if (saved) setAddress(saved);

    // Connect immediately on mount
    void syncWithLaptopAndConnect(false);

    // Auto-retry softly if connection hasn't rendered first frame yet
    const watchdog = window.setInterval(() => {
      if (statusRef.current !== 'connected') {
        void syncWithLaptopAndConnect(false);
      }
    }, 5000);

    return () => {
      window.clearInterval(watchdog);
    };
  }, [syncWithLaptopAndConnect]);

  return (
    <section className={`li-camera-preview${compact ? ' is-compact' : ''}`}>
      {!compact && (
        <>
          <h3>Hình trực tiếp từ ESP32-CAM</h3>
          <p>Tự động lấy Wi-Fi từ Laptop cho ESP32-CAM và RFID RC522, phát video 30 FPS sắc nét.</p>
          <div className="li-camera-controls">
            <label htmlFor="esp-camera-ip">IP ESP32-CAM (tự nhận từ Laptop)</label>
            <div>
              <input
                id="esp-camera-ip"
                value={address}
                onChange={event => {
                  setAddress(event.target.value);
                  localStorage.setItem('freshmart-camera-preview', event.target.value.trim());
                }}
                placeholder="Tự động đồng bộ từ Laptop"
                autoComplete="off"
              />
              <button type="button" onClick={() => void syncWithLaptopAndConnect(true)} disabled={syncing}>
                {syncing ? 'Đang kết nối…' : status === 'connected' ? 'Làm mới' : 'Kết nối lại'}
              </button>
            </div>
          </div>
        </>
      )}

      <div className="li-camera-image" aria-busy={status === 'connecting'}>
        {streamUrl && (
          <img
            key={streamUrl}
            src={streamUrl}
            alt="Hình trực tiếp từ ESP32-CAM"
            crossOrigin="anonymous"
            decoding="async"
            onLoad={() => {
              if (statusRef.current !== 'connected') {
                updateStatus('connected');
                setMessage(prev =>
                  prev.includes('đã sẵn sàng') || prev.includes('30 FPS')
                    ? prev
                    : 'Đã kết nối mượt ESP32-CAM · Đưa mã QR / mã vạch vào khung ngắm.',
                );
              }
            }}
            onError={() => {
              // If direct local 127.0.0.1 stream drops, seamlessly switch to Cloud stream or retry
              if (localActiveRef.current) {
                localActiveRef.current = false;
                openStream(false);
              } else {
                updateStatus('error');
                setMessage('Đang chờ tín hiệu từ ESP32-CAM… Bấm Đồng bộ lại nếu vừa đổi Wi-Fi.');
              }
            }}
          />
        )}
        <span
          className={`li-camera-target ${scanShape === 'barcode' ? 'is-barcode' : 'is-qr'}`}
          aria-hidden="true"
        />
        {status !== 'connected' && (
          <span className="li-camera-placeholder">
            <i className="li-camera-spinner" />
            {syncing ? 'Đang cấp Wi-Fi và mở ESP32-CAM…' : 'Đang mở luồng hình ESP32-CAM…'}
          </span>
        )}
      </div>

      <div className="li-camera-foot">
        <small className={`li-camera-status ${status}`} role="status">
          {message}
        </small>
        <div className="li-camera-compact-actions">
          <button type="button" onClick={() => void syncWithLaptopAndConnect(true)} disabled={syncing}>
            {syncing ? 'Đang đồng bộ…' : 'Đồng bộ Wi-Fi & Làm mới'}
          </button>
        </div>
      </div>
    </section>
  );
}
