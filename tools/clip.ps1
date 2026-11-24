# Copy a UTF-8 file to the clipboard without mangling CJK.
# ASCII-only source: Windows PowerShell 5.1 parses BOM-less UTF-8 .ps1 as ANSI.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/clip.ps1 -TextFile docs/orders/_relay.txt
param([Parameter(Mandatory = $true)][string]$TextFile)
if (-not (Test-Path $TextFile)) { Write-Output "NO_FILE $TextFile"; exit 2 }
$text = [System.IO.File]::ReadAllText((Resolve-Path $TextFile), [System.Text.UTF8Encoding]::new($false))
Set-Clipboard -Value $text
Write-Output ("CLIP ok bytes=" + [System.Text.Encoding]::UTF8.GetByteCount($text))
exit 0
