# Probe Trae's UI Automation tree (read-only). ASCII-only: PS 5.1 parses BOM-less UTF-8 as ANSI.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/uia-probe.ps1 -TitlePattern Trae -Max 40
param(
  [string]$TitlePattern = 'Trae',
  [int]$Max = 40
)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$AE = [System.Windows.Automation.AutomationElement]
$root = $AE::RootElement
$kids = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)

Write-Output "== top-level windows =="
$windows = @()
foreach ($k in $kids) {
  $n = $k.Current.Name
  if ($n) {
    $windows += $k
    Write-Output ("  [" + $k.Current.ProcessId + "] " + $n)
  }
}

$win = $windows | Where-Object { $_.Current.Name -like "*$TitlePattern*" } | Select-Object -First 1
if (-not $win) {
  Write-Output "NO_WINDOW matching '$TitlePattern'"
  exit 3
}
Write-Output ("`n== target: " + $win.Current.Name + " (pid " + $win.Current.ProcessId + ") ==")

$all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
Write-Output ("total descendants: " + $all.Count)

$shown = 0
$n = 0
foreach ($e in $all) {
  $n++
  try {
    $ct = $e.Current.ControlType.ProgrammaticName
    $cls = $e.Current.ClassName
    $auto = $e.Current.AutomationId
    $name = $e.Current.Name
    $focusable = $e.Current.IsKeyboardFocusable
    $interesting = ($ct -match 'Edit|Document|Button|ComboBox') -or ($auto -match 'input|chat|send|prompt|editor')
    if (-not $interesting) { continue }
    $shown++
    $nm = ($name -replace "\s+", " ")
    if ($nm.Length -gt 60) { $nm = $nm.Substring(0, 60) }
    Write-Output ("{0}`t{1}`tname='{2}'`tclass='{3}'`tautoid='{4}'`tfocus={5}" -f $shown, $ct, $nm, $cls, $auto, $focusable)
    if ($shown -ge $Max) { break }
  } catch { }
}

Write-Output ("`nmatched interesting controls: " + $shown + " (scanned " + $n + ")")
