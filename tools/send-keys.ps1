# Deliver a text file into another window: focus -> clipboard -> Ctrl+V -> Enter
# ASCII-only on purpose: Windows PowerShell 5.1 parses BOM-less UTF-8 .ps1 as ANSI and chokes on CJK.
# Usage: powershell -ExecutionPolicy Bypass -File tools/send-keys.ps1 -TitlePattern Trae -TextFile docs/orders/_relay.txt [-Dry:$true]
param(
  [string]$TitlePattern = 'Trae',
  [Parameter(Mandatory = $true)][string]$TextFile,
  [switch]$Dry,
  [int]$PasteDelayMs = 800
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Focus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
"@

if (-not (Test-Path $TextFile)) { Write-Output "NO_FILE $TextFile"; exit 2 }
$bytes = [System.IO.File]::ReadAllBytes((Resolve-Path $TextFile))
$text  = [System.Text.Encoding]::UTF8.GetString($bytes)

$targets = @(Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle -like "*$TitlePattern*" })
if ($targets.Count -eq 0) {
  Write-Output "NO_WINDOW no window matching '$TitlePattern'. Current windows:"
  Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { Write-Output ("  - " + $_.ProcessName + " :: " + $_.MainWindowTitle) }
  exit 3
}
$p = $targets[0]
$nbytes = [System.Text.Encoding]::UTF8.GetByteCount($text)
Write-Output ("TARGET " + $p.ProcessName + " | " + $p.MainWindowTitle + " | bytes=" + $nbytes)

if ($Dry) {
  Write-Output "DRY_RUN plan: ShowWindow(SW_RESTORE) -> SetForegroundWindow -> Set-Clipboard -> SendKeys ^v -> SendKeys {ENTER}"
  Write-Output "DRY_RUN nothing was typed. Re-run without -Dry:`$true to actually send."
  exit 0
}

[Win32Focus]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
[Win32Focus]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
Start-Sleep -Milliseconds 500
if ([Win32Focus]::GetForegroundWindow() -ne $p.MainWindowHandle) {
  Write-Output "FOREGROUND_FAILED target window did not take focus; aborted without typing."
  exit 4
}

Set-Clipboard -Value $text
Start-Sleep -Milliseconds 250
[System.Windows.Forms.SendKeys]::SendWait('^v')
Start-Sleep -Milliseconds $PasteDelayMs
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
Write-Output ("SENT window=" + $p.MainWindowTitle + " bytes=" + $nbytes)
exit 0
