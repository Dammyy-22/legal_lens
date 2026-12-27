$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HtmlPath = Join-Path $ScriptDir "source\blueprint.html"
$PdfPath = Join-Path $ScriptDir "LegalLens_Company_Blueprint_Investor_and_Partnership_Profile.pdf"

$ChromeCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)

$Browser = $ChromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Browser) {
  throw "No Chromium-based browser (Chrome or Edge) found to render PDF."
}

$HtmlUri = ([System.Uri]$HtmlPath).AbsoluteUri
Write-Host "Rendering PDF via: $Browser"
Write-Host "Input:  $HtmlUri"
Write-Host "Output: $PdfPath"

$UserDataDir = Join-Path $env:TEMP "legallens-chrome-pdf-profile"
New-Item -ItemType Directory -Force -Path $UserDataDir | Out-Null

$ArgsList = @(
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--no-pdf-header-footer",
  "--allow-file-access-from-files",
  "--user-data-dir=$UserDataDir",
  "--virtual-time-budget=8000",
  "--print-to-pdf=$PdfPath",
  "$HtmlUri"
)

$Proc = Start-Process -FilePath $Browser -ArgumentList $ArgsList -Wait -PassThru -NoNewWindow
Write-Host "Browser exit code: $($Proc.ExitCode)"

if (-not (Test-Path $PdfPath)) {
  throw "PDF generation failed: output file not found at $PdfPath (exit $($Proc.ExitCode))"
}

$Info = Get-Item $PdfPath
Write-Host "PDF generated successfully: $($Info.FullName) ($([math]::Round($Info.Length / 1KB, 1)) KB)"
