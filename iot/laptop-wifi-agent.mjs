import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_PATH = path.join(__dirname, 'wifi-autosync.log');
const PID_PATH = path.join(__dirname, 'wifi-autosync.pid');
const CLOUD_API_URL = 'https://api.freshmart-iot.store/api/v1/iot/events';
const AGENT_PORT = 4099;

function log(msg) {
  const line = `[${new Date().toISOString().replace('T', ' ').slice(0, 19)}] ${msg}\n`;
  try {
    fs.appendFileSync(LOG_PATH, line, 'utf8');
  } catch {}
}

let latestCameraIp = '';
let latestLaptopSsid = '';
const syncedPorts = new Map(); // port -> { ssid, ip, deviceId, connected, updatedAt }
let inFlightSync = null;

async function getActiveLaptopWifi() {
  try {
    const { stdout: ifaceOut } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
    });
    const stateMatch = ifaceOut.match(/^\s*(?:State|Trạng thái)\s*:\s*(.+)$/im);
    if (!stateMatch || !/connected|đã kết nối/i.test(stateMatch[1])) return null;

    const ssidMatch = ifaceOut.match(/^\s*SSID\s*:\s*(.+)$/im);
    if (!ssidMatch) return null;
    const ssid = ssidMatch[1].trim();
    if (!ssid) return null;

    const { stdout: profOut } = await execFileAsync(
      'netsh',
      ['wlan', 'show', 'profile', `name=${ssid}`, 'key=clear'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500 },
    );
    const keyMatch = profOut.match(/^\s*(?:Key Content|Nội dung khóa)\s*:\s*(.+)$/im);
    const password = keyMatch ? keyMatch[1].trim() : '';
    return { ssid, password };
  } catch {
    return null;
  }
}

async function listComPortsFast() {
  try {
    // Fast Windows registry lookup (~25ms vs WMI ~2500ms)
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'],
      { encoding: 'utf8', windowsHide: true, timeout: 1500 },
    );
    const ports = [];
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(/\b(COM\d+)\b/i);
      if (m) ports.push(m[1].toUpperCase());
    }
    return [...new Set(ports)];
  } catch {
    return [];
  }
}

async function syncPortOverSerial(portName, ssid, password, waitForIp = false) {
  const payloadJson = JSON.stringify({
    ssid,
    password,
    apiUrl: CLOUD_API_URL,
    hostIp: 'https://api.freshmart-iot.store',
  });
  const cmdB64 = Buffer.from(`FM_WIFI_SYNC:${payloadJson}`, 'utf8').toString('base64');
  const ssidB64 = Buffer.from(ssid, 'utf8').toString('base64');

  // Non-blocking ReadExisting() loop so PowerShell NEVER hangs on COM timeouts!
  const psScript = `
$ErrorActionPreference = 'Stop'
$port = New-Object System.IO.Ports.SerialPort '${portName}', 115200, 'None', 8, 'One'
$port.DtrEnable = $false
$port.RtsEnable = $false
$port.ReadTimeout = 300
$port.WriteTimeout = 300
$port.Encoding = [System.Text.Encoding]::UTF8
$buf = ''
$status = $null

function Drain-Status([string]$text) {
  foreach ($rawLine in ($text -split "\`n")) {
    $l = $rawLine.Trim()
    if ($l.StartsWith('FM_STATUS:')) {
      try { $script:status = $l.Substring(10) | ConvertFrom-Json } catch {}
    } elseif ($l.StartsWith('FM_SYNC_ACK:')) {
      try { $script:status = $l.Substring(12) | ConvertFrom-Json } catch {}
    }
  }
}

try {
  $port.Open()
  $null = $port.ReadExisting()
  $port.WriteLine('FM_PING')
  $t0 = (Get-Date).AddMilliseconds(900)
  while ((Get-Date) -lt $t0) {
    Start-Sleep -Milliseconds 60
    $chunk = $port.ReadExisting()
    if ($chunk) {
      $buf += $chunk
      if ($buf.Contains("\`n")) {
        Drain-Status $buf
        if ($script:status) { break }
      }
    }
  }

  $targetSsid = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${ssidB64}'))
  if ($script:status -and $script:status.ssid -eq $targetSsid -and $script:status.connected -eq $true -and ([string]$script:status.apiUrl).StartsWith('https://')) {
    Write-Output ("RESULT:" + ($script:status | ConvertTo-Json -Compress))
    exit 0
  }

  $syncCmd = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${cmdB64}'))
  $buf = ''
  $port.WriteLine($syncCmd)
  $waitMs = ${waitForIp ? 7000 : 2500}
  $t1 = (Get-Date).AddMilliseconds($waitMs)
  $lastPing = Get-Date
  while ((Get-Date) -lt $t1) {
    Start-Sleep -Milliseconds 90
    $chunk = $port.ReadExisting()
    if ($chunk) {
      $buf += $chunk
      Drain-Status $buf
      if ($script:status -and $script:status.ssid -eq $targetSsid) {
        if (-not $${waitForIp ? 'true' : 'false'} -or ($script:status.connected -eq $true -and $script:status.ip)) {
          break
        }
      }
    }
    if ($${waitForIp ? 'true' : 'false'} -and ((Get-Date) - $lastPing).TotalMilliseconds -ge 1200) {
      $lastPing = Get-Date
      try { $port.WriteLine('FM_PING') } catch {}
    }
  }
  if ($script:status) {
    Write-Output ("RESULT:" + ($script:status | ConvertTo-Json -Compress))
  }
} finally {
  if ($port.IsOpen) { $port.Close() }
  $port.Dispose()
}
`;

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { encoding: 'utf8', windowsHide: true, timeout: waitForIp ? 11000 : 6000 },
    );
    const resLine = stdout.split(/\r?\n/).find(l => l.trim().startsWith('RESULT:'));
    if (!resLine) return null;
    return JSON.parse(resLine.trim().slice(7));
  } catch {
    return null;
  }
}

async function performSync(forceResync = false, waitForIp = false) {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const [wifi, ports] = await Promise.all([getActiveLaptopWifi(), listComPortsFast()]);

      for (const knownPort of [...syncedPorts.keys()]) {
        if (!ports.includes(knownPort)) {
          syncedPorts.delete(knownPort);
          log(`USB ${knownPort} unplugged.`);
        }
      }

      if (!wifi) {
        return { synced: false, ssid: '', cameraIp: latestCameraIp, message: 'Laptop chưa kết nối Wi-Fi.' };
      }

      if (wifi.ssid !== latestLaptopSsid) {
        if (latestLaptopSsid) {
          log(`Laptop đổi Wi-Fi: '${latestLaptopSsid}' -> '${wifi.ssid}'. Tự động đẩy xuống ESP32...`);
        }
        latestLaptopSsid = wifi.ssid;
        latestCameraIp = '';
        syncedPorts.clear();
      }

      for (const p of ports) {
        const prev = syncedPorts.get(p);
        if (!forceResync && prev && prev.ssid === wifi.ssid && prev.connected) {
          if (prev.deviceId?.includes('CAMERA') && prev.ip) latestCameraIp = prev.ip;
          continue;
        }
        const info = await syncPortOverSerial(p, wifi.ssid, wifi.password, waitForIp);
        if (info) {
          const connected = Boolean(info.connected && info.ip);
          syncedPorts.set(p, {
            ssid: wifi.ssid,
            ip: info.ip || '',
            deviceId: info.deviceId || 'ESP32',
            connected,
            updatedAt: Date.now(),
          });
          if (info.ip && String(info.deviceId || '').includes('CAMERA')) {
            latestCameraIp = info.ip;
          }
          log(`Synced ${p} (${info.deviceId || 'ESP32'}) -> '${wifi.ssid}' (connected=${connected}, ip=${info.ip || 'pending'})`);
        }
      }

      return {
        synced: true,
        ssid: wifi.ssid,
        cameraIp: latestCameraIp,
        ports: Object.fromEntries(syncedPorts.entries()),
      };
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${AGENT_PORT}`);

  if (url.pathname === '/status' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        ssid: latestLaptopSsid,
        cameraIp: latestCameraIp,
        ports: Object.fromEntries(syncedPorts.entries()),
      }),
    );
    return;
  }

  if (url.pathname === '/sync-wifi' && (req.method === 'POST' || req.method === 'GET')) {
    const result = await performSync(true, true);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  if (url.pathname === '/snapshot' && req.method === 'GET') {
    if (!latestCameraIp) await performSync(false, false);
    if (!latestCameraIp) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('ESP32-CAM IP not ready');
      return;
    }
    try {
      const snap = await fetch(`http://${latestCameraIp}/snapshot?t=${Date.now()}`, {
        signal: AbortSignal.timeout(1500),
      });
      if (!snap.ok) throw new Error('bad snapshot');
      const buf = Buffer.from(await snap.arrayBuffer());
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length });
      res.end(buf);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Snapshot unavailable');
    }
    return;
  }

  if (url.pathname === '/stream' && req.method === 'GET') {
    if (!latestCameraIp) await performSync(true, true);
    if (!latestCameraIp) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('ESP32-CAM IP not ready');
      return;
    }
    const controller = new AbortController();
    req.on('close', () => controller.abort());
    try {
      const upstream = await fetch(`http://${latestCameraIp}:81/stream?sid=${Date.now() % 1000000}`, {
        signal: controller.signal,
      });
      if (!upstream.ok || !upstream.body) throw new Error('stream unavailable');
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || 'multipart/x-mixed-replace;boundary=freshmartframe',
        Connection: 'keep-alive',
      });
      const reader = upstream.body.getReader();
      try {
        while (!res.writableEnded) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) res.write(Buffer.from(value));
        }
      } finally {
        await reader.cancel().catch(() => {});
        if (!res.writableEnded) res.end();
      }
    } catch {
      if (!res.headersSent) res.writeHead(503);
      if (!res.writableEnded) res.end();
    }
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

async function pollLoop() {
  try {
    await performSync(false, false);
  } catch {}
  setTimeout(pollLoop, 2500);
}

server.on('error', err => {
  if (err && err.code === 'EADDRINUSE') {
    log(`Port ${AGENT_PORT} already active.`);
    process.exit(0);
  }
  log(`Server error: ${err?.message || err}`);
});

server.listen(AGENT_PORT, '127.0.0.1', () => {
  fs.writeFileSync(PID_PATH, String(process.pid), 'ascii');
  log(`=== FreshMart Laptop Wi-Fi Bridge Active on http://127.0.0.1:${AGENT_PORT} (PID: ${process.pid}) ===`);
  void pollLoop();
});
