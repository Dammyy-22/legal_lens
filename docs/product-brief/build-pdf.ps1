$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$htmlPath = Join-Path $scriptDir 'source\product-brief.html'
$pdfPath = Join-Path $scriptDir 'Legalens_Product_Brief.pdf'

if (-not (Test-Path $htmlPath)) {
  throw "HTML source not found: $htmlPath"
}

$browserCandidates = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)

$browser = $browserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
  throw 'Neither Google Chrome nor Microsoft Edge was found for headless PDF generation.'
}

$fileUri = 'file:///' + ($htmlPath -replace '\\', '/')
$profileDir = Join-Path $env:TEMP 'legallens-product-brief-pdf'
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

Write-Host "Rendering PDF via: $browser"
Write-Host "Input:  $fileUri"
Write-Host "Output: $pdfPath"

$args = @(
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  "--user-data-dir=$profileDir",
  '--no-pdf-header-footer',
  '--allow-file-access-from-files',
  '--virtual-time-budget=10000',
  "--print-to-pdf=$pdfPath",
  $fileUri
)

$proc = Start-Process -FilePath $browser -ArgumentList $args -Wait -PassThru -NoNewWindow
Write-Host "Browser exit code: $($proc.ExitCode)"

if (-not (Test-Path $pdfPath)) {
  throw "PDF output was not created at $pdfPath"
}

$sizeKB = [Math]::Round((Get-Item $pdfPath).Length / 1KB, 1)
Write-Host "PDF generated successfully: $pdfPath ($sizeKB KB)"
