import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_PATH = path.join(__dirname, 'wifi-autosync.log');
const PID_PATH = path.join(__dirname, 'wifi-autosync.pid');
const CLOUD_API_URL = 'https://api.freshmart-iot.store/api/v1/iot/events';
const CLOUD_ORIGIN = 'https://api.freshmart-iot.store';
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

// =========================================================================
// Persistent PowerShell Serial Worker (~35ms per command, zero cold startup!)
// =========================================================================
class PersistentSerialWorker {
  constructor() {
    this.proc = null;
    this.buffer = '';
    this.pending = null;
    this.queue = Promise.resolve();
    this.start();
  }

  start() {
    if (this.proc && !this.proc.killed) return;
    this.proc = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', chunk => {
      this.buffer += chunk;
      let nl;
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (line.startsWith('__RES__:') && this.pending) {
          const resolve = this.pending.resolve;
          clearTimeout(this.pending.timer);
          this.pending = null;
          try {
            resolve(JSON.parse(line.slice(8)));
          } catch {
            resolve(null);
          }
        }
      }
    });
    this.proc.on('exit', () => {
      if (this.pending) {
        clearTimeout(this.pending.timer);
        this.pending.resolve(null);
        this.pending = null;
      }
      this.proc = null;
    });

    // Load helper function once into persistent PowerShell session
    const initPs = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function global:Invoke-FmPortSync([string]$portName, [string]$targetSsid, [string]$syncCmd, [bool]$waitIp) {
  $port = New-Object System.IO.Ports.SerialPort $portName, 115200, 'None', 8, 'One'
  $port.DtrEnable = $false
  $port.RtsEnable = $false
  $port.ReadTimeout = 200
  $port.WriteTimeout = 200
  $port.Encoding = [System.Text.Encoding]::UTF8
  $script:fmSt = $null
  function Parse-Lines([string]$raw) {
    foreach ($r in ($raw -split "\`n")) {
      $l = $r.Trim()
      if ($l.StartsWith('FM_STATUS:')) {
        try { $script:fmSt = $l.Substring(10) | ConvertFrom-Json } catch {}
      } elseif ($l.StartsWith('FM_SYNC_ACK:')) {
        try { $script:fmSt = $l.Substring(12) | ConvertFrom-Json } catch {}
      }
    }
  }
  try {
    $port.Open()
    $null = $port.ReadExisting()
    $port.WriteLine('FM_PING')
    $t0 = (Get-Date).AddMilliseconds(550)
    $buf = ''
    while ((Get-Date) -lt $t0) {
      Start-Sleep -Milliseconds 35
      $c = $port.ReadExisting()
      if ($c) {
        $buf += $c
        if ($buf.Contains("\`n")) {
          Parse-Lines $buf
          if ($script:fmSt) { break }
        }
      }
    }
    if ($script:fmSt -and $script:fmSt.ssid -eq $targetSsid -and $script:fmSt.connected -eq $true -and ([string]$script:fmSt.apiUrl).StartsWith('https://')) {
      return ($script:fmSt | ConvertTo-Json -Compress)
    }
    $buf = ''
    $port.WriteLine($syncCmd)
    $waitMs = if ($waitIp) { 4500 } else { 1500 }
    $t1 = (Get-Date).AddMilliseconds($waitMs)
    $lastPing = Get-Date
    while ((Get-Date) -lt $t1) {
      Start-Sleep -Milliseconds 60
      $c = $port.ReadExisting()
      if ($c) {
        $buf += $c
        Parse-Lines $buf
        if ($script:fmSt -and $script:fmSt.ssid -eq $targetSsid) {
          if (-not $waitIp -or ($script:fmSt.connected -eq $true -and $script:fmSt.ip)) { break }
        }
      }
      if ($waitIp -and ((Get-Date) - $lastPing).TotalMilliseconds -ge 900) {
        $lastPing = Get-Date
        try { $port.WriteLine('FM_PING') } catch {}
      }
    }
    if ($script:fmSt) { return ($script:fmSt | ConvertTo-Json -Compress) }
    return 'null'
  } catch {
    return 'null'
  } finally {
    if ($port.IsOpen) { $port.Close() }
    $port.Dispose()
  }
}
`;
    this.proc.stdin.write(initPs + '\n');
  }

  syncPort(portName, ssid, cmdLine, waitIp) {
    this.queue = this.queue.then(
      () =>
        new Promise(resolve => {
          this.start();
          if (!this.proc?.stdin.writable) {
            resolve(null);
            return;
          }
          const b64Ssid = Buffer.from(ssid, 'utf8').toString('base64');
          const b64Cmd = Buffer.from(cmdLine, 'utf8').toString('base64');
          const call =
            `$s=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Ssid}'));` +
            `$c=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Cmd}'));` +
            `$out=Invoke-FmPortSync '${portName}' $s $c $${waitIp ? 'true' : 'false'};` +
            `Write-Output ("__RES__:" + $out)`;

          const timer = setTimeout(() => {
            if (this.pending) {
              this.pending = null;
              resolve(null);
            }
          }, waitIp ? 6500 : 3200);

          this.pending = { resolve, timer };
          this.proc.stdin.write(call + '\n');
        }),
    );
    return this.queue;
  }
}

const serialWorker = new PersistentSerialWorker();

async function getActiveLaptopWifi() {
  try {
    const { stdout: ifaceOut } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2000,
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
      { encoding: 'utf8', windowsHide: true, timeout: 2000 },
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
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'],
      { encoding: 'utf8', windowsHide: true, timeout: 1200 },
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

      const ssidChanged = wifi.ssid !== latestLaptopSsid;
      if (ssidChanged) {
        if (latestLaptopSsid) {
          log(`Laptop đổi Wi-Fi: '${latestLaptopSsid}' -> '${wifi.ssid}'. Tự động đẩy sang toàn bộ mạch IoT (Camera + RFID)...`);
        }
        latestLaptopSsid = wifi.ssid;
        latestCameraIp = '';
        syncedPorts.clear();
      }

      const cmdJson = JSON.stringify({
        ssid: wifi.ssid,
        password: wifi.password,
        apiUrl: CLOUD_API_URL,
        hostIp: CLOUD_ORIGIN,
      });
      const cmdLine = `FM_WIFI_SYNC:${cmdJson}`;

      for (const p of ports) {
        const prev = syncedPorts.get(p);
        // Fast path (<1ms): if already synced and connected (and camera IP known if camera), skip serial round-trip!
        if (!forceResync && prev && prev.ssid === wifi.ssid && prev.connected) {
          if (prev.deviceId?.includes('CAMERA') && prev.ip) latestCameraIp = prev.ip;
          continue;
        }
        // On /sync-wifi button/open: if ALREADY synced & connected with IP, do instant return unless waitForIp without IP
        if (forceResync && prev && prev.ssid === wifi.ssid && prev.connected && (!prev.deviceId?.includes('CAMERA') || prev.ip)) {
          if (prev.deviceId?.includes('CAMERA') && prev.ip) latestCameraIp = prev.ip;
          continue;
        }

        const info = await serialWorker.syncPort(p, wifi.ssid, cmdLine, waitForIp);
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
    const force = url.searchParams.get('force') === '1';
    const result = await performSync(force, true);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  if (url.pathname === '/snapshot' && req.method === 'GET') {
    if (!latestCameraIp) await performSync(false, true);
    if (!latestCameraIp) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('ESP32-CAM IP not ready');
      return;
    }
    try {
      const snap = await fetch(`http://${latestCameraIp}/snapshot?t=${Date.now()}`, {
        signal: AbortSignal.timeout(1200),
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
    if (!latestCameraIp) await performSync(false, true);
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
  setTimeout(pollLoop, 1500);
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
  log(`=== FreshMart Fast IoT Bridge Active on http://127.0.0.1:${AGENT_PORT} (PID: ${process.pid}) ===`);
  void pollLoop();
});
