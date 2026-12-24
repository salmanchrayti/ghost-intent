$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$payloadText = [Console]::In.ReadToEnd()
try {
  $payload = $payloadText | ConvertFrom-Json
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GhostNative {
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("shcore.dll", PreserveSig=true)] public static extern int SetProcessDpiAwareness(int value);
  public static void EnableDpiAwareness() { try { SetProcessDpiAwareness(2); } catch { SetProcessDPIAware(); } }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  public static uint SendMouse(int x, int y, uint data, uint flags) { INPUT i = new INPUT(); i.type=0; i.U.mi.dx=x; i.U.mi.dy=y; i.U.mi.mouseData=data; i.U.mi.dwFlags=flags; return SendInput(1,new INPUT[]{i},Marshal.SizeOf(typeof(INPUT))); }
  public static uint SendKey(ushort vk, bool up) { INPUT i=new INPUT(); i.type=1; i.U.ki.wVk=vk; i.U.ki.dwFlags=up?2u:0u; return SendInput(1,new INPUT[]{i},Marshal.SizeOf(typeof(INPUT))); }
  public static uint SendUnicode(char ch, bool up) { INPUT i=new INPUT(); i.type=1; i.U.ki.wScan=ch; i.U.ki.dwFlags=4u|(up?2u:0u); return SendInput(1,new INPUT[]{i},Marshal.SizeOf(typeof(INPUT))); }
}
'@

  [GhostNative]::EnableDpiAwareness()

  function Resolve-App($name) {
    $map = @{
      paint='mspaint.exe'; mspaint='mspaint.exe'; notepad='notepad.exe'; calculator='calc.exe'; calc='calc.exe';
      explorer='explorer.exe'; files='explorer.exe'; settings='ms-settings:';
    }
    $key = ([string]$name).ToLowerInvariant()
    if ($map.ContainsKey($key)) { return $map[$key] }
    $cmd = Get-Command -Name ([string]$name) -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source) { return $cmd.Source }
    if ([System.IO.Path]::IsPathRooted([string]$name) -and (Test-Path -LiteralPath ([string]$name))) { return [string]$name }
    throw "APPLICATION_NOT_FOUND:$name"
  }


  function Send-MouseChecked([int]$x, [int]$y, [uint32]$data, [uint32]$flags) {
    if ([GhostNative]::SendMouse($x, $y, $data, $flags) -ne 1) { throw 'SENDINPUT_FAILED:mouse' }
  }
  function Send-KeyChecked([uint16]$key, [bool]$up) {
    if ([GhostNative]::SendKey($key, $up) -ne 1) { throw 'SENDINPUT_FAILED:keyboard' }
  }
  function Send-UnicodeChecked([char]$character, [bool]$up) {
    if ([GhostNative]::SendUnicode($character, $up) -ne 1) { throw 'SENDINPUT_FAILED:unicode' }
  }

  function Get-ActiveInfo {
    $hwnd = [GhostNative]::GetForegroundWindow()
    if ($hwnd -eq [IntPtr]::Zero) { return @{ active=$false; processId=0; processName=$null; title='' } }
    [uint32]$processId = 0
    [void][GhostNative]::GetWindowThreadProcessId($hwnd, [ref]$processId)
    $p = Get-Process -Id $processId -ErrorAction SilentlyContinue
    $title = if ($p) { $p.MainWindowTitle } else { '' }
    return @{ active=$true; processId=$processId; processName=$(if($p){$p.ProcessName}else{$null}); title=$title; handle=$hwnd.ToInt64() }
  }

  $result = $null
  switch ([string]$payload.operation) {
    'resolve' {
      $exe = Resolve-App $payload.application
      $result = @{ resolved=$true; application=$payload.application; executable=$exe }
    }
    'launch' {
      $exe = Resolve-App $payload.application
      $running = $false
      if ($exe -notlike 'ms-settings:*') {
        $base = [System.IO.Path]::GetFileNameWithoutExtension($exe)
        $running = [bool](Get-Process -Name $base -ErrorAction SilentlyContinue | Select-Object -First 1)
      }
      if (-not $running) { Start-Process -FilePath $exe | Out-Null }
      $result = @{ running=$true; launched=(-not $running); application=$payload.application; executable=$exe }
    }
    'process_running' {
      $exe = Resolve-App $payload.application
      $base = [System.IO.Path]::GetFileNameWithoutExtension($exe)
      if ($exe -eq 'ms-settings:') { $base = 'SystemSettings' }
      $running = [bool](Get-Process -Name $base -ErrorAction SilentlyContinue | Select-Object -First 1)
      $result = @{ running=$running; application=$payload.application; processName=$base }
    }
    'active' { $result = Get-ActiveInfo }
    'inspect_region' {
      Add-Type -AssemblyName System.Drawing
      $bounds = $payload.bounds
      $x=[int][Math]::Floor([double]$bounds.x); $y=[int][Math]::Floor([double]$bounds.y)
      $width=[int][Math]::Ceiling([double]$bounds.width); $height=[int][Math]::Ceiling([double]$bounds.height)
      if ($width -le 0 -or $height -le 0 -or $width -gt 10000 -or $height -gt 10000) { throw 'INVALID_CAPTURE_BOUNDS' }
      $bitmap = New-Object System.Drawing.Bitmap -ArgumentList $width, $height
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.CopyFromScreen($x, $y, 0, 0, $bitmap.Size)
        $stepX=[Math]::Max(1,[int][Math]::Floor($width/300)); $stepY=[Math]::Max(1,[int][Math]::Floor($height/200))
        $sampleCount=0; $nonBackground=0; $colors=[System.Collections.Generic.HashSet[string]]::new()
        for ($py=0; $py -lt $height; $py += $stepY) {
          for ($px=0; $px -lt $width; $px += $stepX) {
            $color=$bitmap.GetPixel($px,$py); $sampleCount++
            [void]$colors.Add(("{0:X1}{1:X1}{2:X1}" -f ($color.R -shr 4),($color.G -shr 4),($color.B -shr 4)))
            if ($color.R -lt 245 -or $color.G -lt 245 -or $color.B -lt 245) { $nonBackground++ }
          }
        }
        $result = @{ samples=$sampleCount; nonBackgroundSamples=$nonBackground; distinctColorBuckets=$colors.Count; bounds=@{x=$x;y=$y;width=$width;height=$height} }
      } finally { $graphics.Dispose(); $bitmap.Dispose() }
    }
    'focus' {
      $name = [string]$payload.application
      $exe = Resolve-App $name
      $base = [System.IO.Path]::GetFileNameWithoutExtension($exe)
      if ($exe -eq 'ms-settings:') { $base = 'SystemSettings' }
      $p = Get-Process -Name $base -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if (-not $p) { throw "WINDOW_NOT_FOUND:$name" }
      [void][GhostNative]::ShowWindow($p.MainWindowHandle, 9)
      $ok = [GhostNative]::SetForegroundWindow($p.MainWindowHandle)
      $result = @{ focused=[bool]$ok; processName=$p.ProcessName; title=$p.MainWindowTitle }
    }
    'input' {
      if (-not [bool]$payload.allowInputInjection) { throw 'INPUT_INJECTION_DISABLED: construct the driver with allowInputInjection=true to enable keyboard/mouse operations.' }
      $action = [string]$payload.action
      switch ($action) {
        'type' {
          foreach ($ch in [string]$payload.text) { Send-UnicodeChecked $ch $false; Send-UnicodeChecked $ch $true }
          $result = @{ ok=$true; action='type' }
        }
        'press' {
          $keys = @{ ENTER=13; TAB=9; ESC=27; ESCAPE=27; BACKSPACE=8; DELETE=46; SPACE=32; UP=38; DOWN=40; LEFT=37; RIGHT=39; CTRL=17; ALT=18; SHIFT=16 }
          $key = ([string]$payload.text).ToUpperInvariant()
          if (-not $keys.ContainsKey($key)) { throw "UNSUPPORTED_KEY:$key" }
          Send-KeyChecked ([uint16]$keys[$key]) $false; Send-KeyChecked ([uint16]$keys[$key]) $true
          $result = @{ ok=$true; action='press'; key=$key }
        }
        'scroll' {
          $wheelBytes = [BitConverter]::GetBytes([int](-1 * [int]$payload.dy * 120))
          $wheelData = [BitConverter]::ToUInt32($wheelBytes, 0)
          Send-MouseChecked 0 0 $wheelData 0x0800
          $result = @{ ok=$true; action='scroll' }
        }
        'click' {
          $x=[int]$payload.x; $y=[int]$payload.y
          $left=[GhostNative]::GetSystemMetrics(76); $top=[GhostNative]::GetSystemMetrics(77); $width=[GhostNative]::GetSystemMetrics(78); $height=[GhostNative]::GetSystemMetrics(79)
          if ($x -lt $left -or $y -lt $top -or $x -ge ($left+$width) -or $y -ge ($top+$height)) { throw 'COORDINATE_OUTSIDE_VIRTUAL_DESKTOP' }
          $nx=[int](($x-$left)*65535/[Math]::Max(1,$width-1)); $ny=[int](($y-$top)*65535/[Math]::Max(1,$height-1))
          Send-MouseChecked $nx $ny 0 0xC001; Send-MouseChecked 0 0 0 0x0002; Send-MouseChecked 0 0 0 0x0004
          $result = @{ ok=$true; action='click'; x=$x; y=$y }
        }
        'drag' {
          $left=[GhostNative]::GetSystemMetrics(76); $top=[GhostNative]::GetSystemMetrics(77); $width=[GhostNative]::GetSystemMetrics(78); $height=[GhostNative]::GetSystemMetrics(79)
          $x1=[int]$payload.from.x; $y1=[int]$payload.from.y; $x2=[int]$payload.to.x; $y2=[int]$payload.to.y
          if ($x1 -lt $left -or $y1 -lt $top -or $x2 -lt $left -or $y2 -lt $top -or $x1 -ge ($left+$width) -or $x2 -ge ($left+$width) -or $y1 -ge ($top+$height) -or $y2 -ge ($top+$height)) { throw 'COORDINATE_OUTSIDE_VIRTUAL_DESKTOP' }
          $nx1=[int](($x1-$left)*65535/[Math]::Max(1,$width-1)); $ny1=[int](($y1-$top)*65535/[Math]::Max(1,$height-1))
          $nx2=[int](($x2-$left)*65535/[Math]::Max(1,$width-1)); $ny2=[int](($y2-$top)*65535/[Math]::Max(1,$height-1))
          Send-MouseChecked $nx1 $ny1 0 0xC001; Send-MouseChecked 0 0 0 0x0002
          Send-MouseChecked $nx2 $ny2 0 0xC001; Send-MouseChecked 0 0 0 0x0004
          $result = @{ ok=$true; action='drag'; from=@{x=$x1;y=$y1}; to=@{x=$x2;y=$y2} }
        }
        default { throw "UNSUPPORTED_INPUT_ACTION:$action" }
      }
    }
    default { throw 'UNSUPPORTED_WIN32_OPERATION' }
  }
  $result | ConvertTo-Json -Depth 8 -Compress
} catch {
  @{ error=$_.Exception.Message } | ConvertTo-Json -Compress
  exit 1
}
