# Drive a chat window like a human: foreground-unlock -> click input -> paste -> Enter.
# Pixel-level "computer use" for apps whose webview exposes no UI Automation tree (Trae/Electron).
# ASCII-only: PS 5.1 parses BOM-less UTF-8 .ps1 as ANSI.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/drive-trae.ps1 -TitlePattern traeRace -TextFile msg.txt
#   ... -RatioX 0.37 -RatioY 0.84     (click point as a fraction of the window rect; default)
#   ... -ClickX 400 -ClickY 1150      (absolute screen coords, overrides ratio)
#   ... -Dry                          (activate + report the plan, type nothing)
param(
  [string]$TitlePattern = 'traeRace',
  [Parameter(Mandatory = $true)][string]$TextFile,
  [int]$ClickX = 0,
  [int]$ClickY = 0,
  [double]$RatioX = 0.32,
  [double]$RatioY = 0.90,
  [switch]$Dry
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class W32 {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

if (-not (Test-Path $TextFile)) { Write-Output "NO_FILE $TextFile"; exit 2 }
$text = [System.IO.File]::ReadAllText((Resolve-Path $TextFile), [System.Text.UTF8Encoding]::new($false))

$p = Get-Process | Where-Object { $_.MainWindowTitle -like "*$TitlePattern*" } | Select-Object -First 1
if (-not $p) {
  Write-Output "NO_WINDOW '$TitlePattern'. Windows:"
  Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { Write-Output ("  - " + $_.ProcessName + " :: " + $_.MainWindowTitle) }
  exit 3
}
$h = $p.MainWindowHandle
Write-Output ("TARGET " + $p.ProcessName + " :: " + $p.MainWindowTitle + " bytes=" + [System.Text.Encoding]::UTF8.GetByteCount($text))

# foreground unlock: ALT pulse marks us as the "recent input" process, then SwitchToThisWindow
[W32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [W32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 120
[W32]::ShowWindow($h, 9) | Out-Null
[W32]::SwitchToThisWindow($h, $true)
[W32]::BringWindowToTop($h) | Out-Null
[W32]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 600
if ([W32]::GetForegroundWindow() -ne $h) { Write-Output "FOREGROUND_FAILED"; exit 4 }
Write-Output "foreground=True"

$r = New-Object W32+RECT
[W32]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.Right - $r.Left
$hh = $r.Bottom - $r.Top
if ($ClickX -le 0 -or $ClickY -le 0) {
  $ClickX = [int]($r.Left + $w * $RatioX)
  $ClickY = [int]($r.Top + $hh * $RatioY)
}
Write-Output ("rect=" + $r.Left + "," + $r.Top + "," + $r.Right + "," + $r.Bottom + " click=" + $ClickX + "," + $ClickY)

if ($Dry) { Write-Output "DRY_RUN: nothing typed"; exit 0 }

[W32]::SetCursorPos($ClickX, $ClickY) | Out-Null
Start-Sleep -Milliseconds 180
[W32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[W32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 400

Set-Clipboard -Value $text
Start-Sleep -Milliseconds 250
[System.Windows.Forms.SendKeys]::SendWait('^v')
Start-Sleep -Milliseconds 900
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
Write-Output "SENT"
exit 0
