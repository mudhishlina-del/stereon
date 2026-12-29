# STEREON USB clip reader (r16g firmware). Reads clips that STEREON streams over the USB cable
# and saves them as WAV files in MATLAB Drive\DroneRecorder, where STEREON_DASHBOARD_SYNC
# picks up the newest one. Names: 1xxxxxxxx.WAV (sorts after the Wi-Fi/SD clips 000xxxxxx).
# Uses only what ships with Windows. Close the Arduino Serial Monitor first (same port).
param(
  [string]$Port = 'auto',
  [string]$Out = (Join-Path $env:USERPROFILE 'MATLAB Drive\DroneRecorder'),
  [int]$Keep = 120
)
$ErrorActionPreference = 'Stop'
# r16i: read the USB port at high priority - if this reader stalls, STEREON's USB-Serial-JTAG port drops data
try { [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'High' } catch {}
$Host.UI.RawUI.WindowTitle = 'STEREON USB'
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$latin = [System.Text.Encoding]::GetEncoding(28591)   # 1 byte <-> 1 char, lossless
$StatusFile = Join-Path (Split-Path $PSScriptRoot -Parent) 'dashboard-v2\usb-status.json'

# r16h firmware prints 'STAT {json}' twice a second: keep the newest one for the dashboard.
function Save-Status([string]$text) {
  $j = $text.LastIndexOf('STAT {', [StringComparison]::Ordinal)
  while ($j -ge 0) {
    $k = $text.IndexOf("`n", $j)
    if ($k -gt $j) {
      $json = $text.Substring($j + 5, $k - $j - 5).Trim()
      if ($json.EndsWith('}')) {
        [System.IO.File]::WriteAllText("$StatusFile.tmp", $json)
        Move-Item -Force "$StatusFile.tmp" $StatusFile
        # r16i: device uptime -> laptop clock, so each clip gets a real capture time
        if ($json -match '"uptime_ms":(\d+)') { $script:ClockOffset = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [int64]$Matches[1] }
        return
      }
    }
    if ($j -eq 0) { return }
    $j = $text.LastIndexOf('STAT {', $j - 1, [StringComparison]::Ordinal)
  }
}

function Find-Port {
  if ($Port -ne 'auto') { return $Port }
  $names = [System.IO.Ports.SerialPort]::GetPortNames()
  if ($names -contains 'COM10') { return 'COM10' }
  $esp = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
         Where-Object { $_.Name -match '\((COM\d+)\)' -and $_.Name -match 'USB|JTAG|Serial' } |
         ForEach-Object { if ($_.Name -match '\((COM\d+)\)') { $Matches[1] } }
  if ($esp) { return @($esp)[0] }
  if ($names) { return $names[-1] }
  return $null
}

function Next-Number {
  $max = 100000000
  Get-ChildItem -LiteralPath $Out -Filter '1????????.WAV' -ErrorAction SilentlyContinue |
    ForEach-Object { $n = [int64]$_.BaseName; if ($n -gt $max) { $max = $n } }
  return $max + 1
}

function Trim-Old {
  $usb = Get-ChildItem -LiteralPath $Out -Filter '1????????.WAV' | Sort-Object Name
  if ($usb.Count -gt $Keep) { $usb | Select-Object -First ($usb.Count - $Keep) | Remove-Item -Force }
}

$next = Next-Number
$script:ClockOffset = $null
$script:LastSeq = $null
$ClipLog = Join-Path $Out 'usb-clips.jsonl'   # r16i: one line per clip: device seq, capture time, gaps
Write-Host "STEREON USB reader -> $Out"
while ($true) {
  $name = Find-Port
  if (-not $name) { Write-Host 'No COM port found - is STEREON plugged in? retrying...'; Start-Sleep 3; continue }
  $sp = New-Object System.IO.Ports.SerialPort $name, 115200, 'None', 8, 'One'
  $sp.ReadBufferSize = 4MB; $sp.ReadTimeout = 2000; $sp.DtrEnable = $true; $sp.RtsEnable = $false
  try { $sp.Open() } catch { Write-Host "Cannot open $name ($($_.Exception.Message)). Close the Arduino Serial Monitor. Retrying..."; Start-Sleep 3; continue }
  Write-Host "Listening on $name. Clips will appear here as they arrive."
  $acc = ''
  $buf = New-Object byte[] 65536
  $lastLine = Get-Date
  try {
    while ($true) {
      try { $n = $sp.BaseStream.Read($buf, 0, $buf.Length) } catch [System.TimeoutException] { continue } catch [System.IO.IOException] { continue }
      if ($n -le 0) { continue }
      $acc += $latin.GetString($buf, 0, $n)
      while ($true) {
        $i = $acc.IndexOf('STRNWAV', [StringComparison]::Ordinal)
        if ($i -lt 0) {
          Save-Status $acc
          # show the newest LIVE line now and then, drop finished text lines
          $j = $acc.LastIndexOf('LIVE #', [StringComparison]::Ordinal)
          if ($j -ge 0 -and ((Get-Date) - $lastLine).TotalSeconds -gt 5) {
            $k = $acc.IndexOf("`n", $j); if ($k -gt $j) { Write-Host ('  ' + $acc.Substring($j, [Math]::Min(90, $k - $j)).Trim()); $lastLine = Get-Date }
          }
          $nl = $acc.LastIndexOf("`n")
          if ($nl -ge 0) { $acc = $acc.Substring($nl + 1) }
          if ($acc.Length -gt 8000) { $acc = $acc.Substring($acc.Length - 7) }
          break
        }
        if ($i -gt 0) { Save-Status $acc.Substring(0, $i) }
        if ($acc.Length -lt $i + 24) { $acc = $acc.Substring($i); break }
        $ver = $acc[$i + 7]
        if ($ver -ne '1' -and $ver -ne '2') { $acc = $acc.Substring($i + 7); continue }
        $hdr = if ($ver -eq '2') { 24 } else { 16 }   # r16i frames carry capture times (STRNWAV2)
        $seq = [BitConverter]::ToUInt32($latin.GetBytes($acc.Substring($i + 8, 4)), 0)
        $len = [BitConverter]::ToUInt32($latin.GetBytes($acc.Substring($i + 12, 4)), 0)
        $endMs = if ($ver -eq '2') { [BitConverter]::ToUInt32($latin.GetBytes($acc.Substring($i + 16, 4)), 0) } else { $null }
        if ($len -lt 44 -or $len -gt 4000000) { $acc = $acc.Substring($i + 8); continue }
        if ($acc.Length -lt $i + $hdr + $len) { $acc = $acc.Substring($i); break }
        $wav = $latin.GetBytes($acc.Substring($i + $hdr, $len))
        $acc = $acc.Substring($i + $hdr + $len)
        if ($latin.GetString($wav, 0, 4) -ne 'RIFF' -or $latin.GetString($wav, 8, 4) -ne 'WAVE') { Write-Host '  damaged clip skipped'; continue }
        $file = Join-Path $Out ('{0:D9}.WAV' -f $next); $next++
        [System.IO.File]::WriteAllBytes("$file.partial", $wav)
        Move-Item -Force "$file.partial" $file
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $gap = 0; $restart = $false
        if ($null -ne $script:LastSeq) { if ($seq -gt $script:LastSeq + 1) { $gap = $seq - $script:LastSeq - 1 } elseif ($seq -le $script:LastSeq) { $restart = $true } }
        $script:LastSeq = $seq
        $endPc = if ($null -ne $endMs -and $null -ne $script:ClockOffset) { [int64]$endMs + $script:ClockOffset } else { $nowMs }
        $durMs = [int](($len - 44) / 64)   # 16 kHz x 2 ch x 2 bytes = 64 bytes per ms
        $line = '{{"file":"{0}","dev_seq":{1},"frame":"v{2}","capture_start_ms":{3},"capture_end_ms":{4},"received_ms":{5},"missing_before":{6},"device_restart":{7}}}' -f (Split-Path $file -Leaf), $seq, $ver, ($endPc - $durMs), $endPc, $nowMs, $gap, $restart.ToString().ToLower()
        [System.IO.File]::AppendAllText($ClipLog, $line + "`n")
        if ($gap -gt 0) { Write-Host ('  WARNING: {0} clip(s) missing before device clip #{1}' -f $gap, $seq) }
        Write-Host ('{0:HH:mm:ss}  clip {1}  dev #{2}  ({3} KB)' -f (Get-Date), (Split-Path $file -Leaf), $seq, [int]($len / 1024))
        Trim-Old
      }
    }
  } catch { Write-Host "Port closed ($($_.Exception.Message)). Reconnecting..." } finally { if ($sp.IsOpen) { $sp.Close() } }
  Start-Sleep 2
}
