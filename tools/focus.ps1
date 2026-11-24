# Bring a window to the foreground reliably (bypasses the SetForegroundWindow foreground-lock).
# ASCII-only: PS 5.1 parses BOM-less UTF-8 .ps1 as ANSI.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/focus.ps1 -TitlePattern "TRAE" [-ProcessName msedge]
param(
  [Parameter(Mandatory = $true)][string]$TitlePattern,
  [string]$ProcessName = ''
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Fg {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@

$procs = @(Get-Process | Where-Object { $_.MainWindowTitle -like "*$TitlePattern*" -and ($ProcessName -eq '' -or $_.ProcessName -like "*$ProcessName*") })
if ($procs.Count -eq 0) {
  Write-Output "NO_WINDOW '$TitlePattern' (proc filter '$ProcessName')"
  Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { Write-Output ("  - " + $_.ProcessName + " :: " + $_.MainWindowTitle) }
  exit 3
}
$p = $procs[0]
$h = $p.MainWindowHandle
Write-Output ("TARGET " + $p.ProcessName + " :: " + $p.MainWindowTitle)

if ([Fg]::IsIconic($h)) { [Fg]::ShowWindow($h, 9) | Out-Null }
$fgH = [Fg]::GetForegroundWindow()
$fgPid = 0
$fgThread = [Fg]::GetWindowThreadProcessId($fgH, [ref]$fgPid)
$myThread = [Fg]::GetCurrentThreadId()
$attached = $false
if ($fgThread -ne 0 -and $fgThread -ne $myThread) { $attached = [Fg]::AttachThreadInput($myThread, $fgThread, $true) }

[Fg]::BringWindowToTop($h) | Out-Null
[Fg]::ShowWindow($h, 5) | Out-Null
[Fg]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 350
$now = [Fg]::GetForegroundWindow()

if ($attached) { [Fg]::AttachThreadInput($myThread, $fgThread, $false) | Out-Null }

if ($now -eq $h) { Write-Output "FOREGROUND_OK" ; exit 0 }
Write-Output ("FOREGROUND_FAILED hwnd=" + $h + " now=" + $now)
exit 4
