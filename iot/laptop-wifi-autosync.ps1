# FreshMart IoT Automatic Laptop Wi-Fi Sync Agent
# Watches the laptop's active Wi-Fi connection and plugged-in ESP32 USB-Serial ports.
# Whenever the laptop switches Wi-Fi OR an ESP32 board (ESP32-CAM / ESP32-RC522) is plugged in,
# automatically pushes the laptop's current Wi-Fi SSID + Password + Cloud API URL to the board!

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$CloudApiUrl = 'https://api.freshmart-iot.store/api/v1/iot/events'
$LogPath = Join-Path $PSScriptRoot 'wifi-autosync.log'
$PidPath = Join-Path $PSScriptRoot 'wifi-autosync.pid'

# Ensure single instance
if (Test-Path $PidPath) {
  $oldPid = Get-Content $PidPath -ErrorAction SilentlyContinue
  if ($oldPid -and $oldPid -ne $PID) {
    $proc = Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -match 'powershell|pwsh') {
      Stop-Process -Id ([int]$oldPid) -Force -ErrorAction SilentlyContinue
    }
  }
}
Set-Content -Path $PidPath -Value $PID -Encoding ASCII

function Write-SyncLog([string]$msg) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"
  Add-Content -Path $LogPath -Value $line -Encoding UTF8
}

function Get-CurrentLaptopWifi {
  $iface = netsh wlan show interfaces
  $stateLine = $iface | Select-String '^\s*(State|Trạng thái)\s*:\s*(.+)$' | Select-Object -First 1
  if (-not $stateLine) { return $null }
  $stateVal = ($stateLine.Line -split ':', 2)[1].Trim()
  if ($stateVal -notmatch 'connected|đã kết nối') { return $null }

  $ssidLine = $iface | Select-String '^\s*SSID\s*:\s*(.+)$' | Select-Object -First 1
  if (-not $ssidLine) { return $null }
  $ssid = ($ssidLine.Line -split ':', 2)[1].Trim()
  if ([string]::IsNullOrWhiteSpace($ssid)) { return $null }

  $profileOut = netsh wlan show profile name="$ssid" key=clear
  $keyLine = $profileOut | Select-String 'Key Content\s*:\s*(.+)$|Nội dung khóa\s*:\s*(.+)$' | Select-Object -First 1
  $password = if ($keyLine) { ($keyLine.Line -split ':', 2)[1].Trim() } else { '' }

  return @{ Ssid = $ssid; Password = $password }
}

function Get-EspComPorts {
  $ports = @()
  $devs = Get-CimInstance Win32_PnPEntity | Where-Object {
    $_.Name -match '\((COM\d+)\)' -and $_.Name -match 'CH340|CP210|USB-SERIAL|USB Serial|Silicon Labs|FTDI|UART'
  }
  foreach ($d in $devs) {
    if ($d.Name -match '\((COM\d+)\)') {
      $ports += $Matches[1]
    }
  }
  return $ports | Select-Object -Unique
}

function Sync-WifiToPort([string]$portName, [string]$ssid, [string]$password) {
  $port = New-Object System.IO.Ports.SerialPort $portName, 115200, 'None', 8, 'One'
  $port.DtrEnable = $false
  $port.RtsEnable = $false
  $port.ReadTimeout = 900
  $port.WriteTimeout = 900
  $port.Encoding = [System.Text.Encoding]::UTF8
  try {
    $port.Open()
    $port.DiscardInBuffer()
    $port.WriteLine('FM_PING')
    $statusJson = $null
    $deadline = (Get-Date).AddMilliseconds(1600)
    while ((Get-Date) -lt $deadline) {
      try {
        $line = $port.ReadLine().Trim()
        if ($line.StartsWith('FM_STATUS:')) {
          $statusJson = $line.Substring(10) | ConvertFrom-Json
          break
        }
      } catch {}
    }

    $boardId = if ($statusJson -and $statusJson.deviceId) { $statusJson.deviceId } else { 'ESP32' }
    $alreadyMatched = (
      $statusJson -and
      $statusJson.ssid -eq $ssid -and
      $statusJson.connected -eq $true -and
      ([string]$statusJson.apiUrl).StartsWith('https://')
    )

    if ($alreadyMatched) {
      Write-SyncLog "$portName ($boardId) already connected to '$ssid' (IP: $($statusJson.ip))."
      return $true
    }

    $payloadObj = @{
      ssid = $ssid
      password = $password
      apiUrl = $CloudApiUrl
      hostIp = 'https://api.freshmart-iot.store'
    } | ConvertTo-Json -Compress

    $port.WriteLine("FM_WIFI_SYNC:$payloadObj")
    $ackReceived = $false
    $ackDeadline = (Get-Date).AddMilliseconds(2200)
    while ((Get-Date) -lt $ackDeadline) {
      try {
        $line = $port.ReadLine().Trim()
        if ($line.StartsWith('FM_SYNC_ACK:')) {
          $ackReceived = $true
          Write-SyncLog "Synced Wi-Fi '$ssid' -> $portName ($boardId) [ACK OK]."
          break
        }
      } catch {}
    }
    if (-not $ackReceived) {
      Write-SyncLog "Sent Wi-Fi '$ssid' -> $portName ($boardId) (no ACK yet, will re-check)."
    }
    return $ackReceived
  } catch {
    return $false
  } finally {
    if ($port.IsOpen) { $port.Close() }
    $port.Dispose()
  }
}

Write-SyncLog "=== FreshMart IoT Wi-Fi Auto-Sync Daemon Started (PID: $PID) ==="

$syncedPortMap = @{}
$lastLaptopSsid = ''

while ($true) {
  $wifi = Get-CurrentLaptopWifi
  $activePorts = @(Get-EspComPorts)

  # Clean unplugged ports so re-plugging always triggers an immediate check
  $knownKeys = @($syncedPortMap.Keys)
  foreach ($k in $knownKeys) {
    if ($activePorts -notcontains $k) {
      $syncedPortMap.Remove($k)
      Write-SyncLog "USB port $k unplugged."
    }
  }

  if ($wifi -and $activePorts.Count -gt 0) {
    if ($wifi.Ssid -ne $lastLaptopSsid) {
      if ($lastLaptopSsid) {
        Write-SyncLog "Laptop switched Wi-Fi: '$lastLaptopSsid' -> '$($wifi.Ssid)'. Updating all connected ESP32 boards..."
      }
      $lastLaptopSsid = $wifi.Ssid
      $syncedPortMap.Clear()
    }

    foreach ($p in $activePorts) {
      if ($syncedPortMap[$p] -ne $wifi.Ssid) {
        $ok = Sync-WifiToPort -portName $p -ssid $wifi.Ssid -password $wifi.Password
        if ($ok) {
          $syncedPortMap[$p] = $wifi.Ssid
        }
      }
    }
  }

  Start-Sleep -Seconds 4
}
