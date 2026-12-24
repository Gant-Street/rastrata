# Install the Rastrata command line for the current user: copies rastrata.exe into
# %LOCALAPPDATA%\Rastrata\bin (or $env:RASTRATA_BIN_DIR) and adds that folder to your user Path.
# No administrator password, no background service, and no network access.
#
#   .\install.ps1                   install, or install again over an older copy
#
# To remove it later, delete %LOCALAPPDATA%\Rastrata\bin\rastrata.exe.
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$here = $PSScriptRoot

function Fail {
  param([string]$Message)
  [Console]::Error.WriteLine("install: $Message")
  exit 1
}

# This package is for one kind of computer.
$platformFile = Join-Path $here "PLATFORM"
if (-not (Test-Path -LiteralPath $platformFile -PathType Leaf)) {
  Fail "PLATFORM is missing: the package was damaged or changed. Download it again."
}
$want = (Get-Content -LiteralPath $platformFile -Raw).Trim()

$osArch = $null
try {
  $osArch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
} catch {
  $osArch = $null
}
if ([string]::IsNullOrWhiteSpace($osArch)) {
  $osArch = if ($env:PROCESSOR_ARCHITEW6432) {
    $env:PROCESSOR_ARCHITEW6432
  } else {
    $env:PROCESSOR_ARCHITECTURE
  }
}
switch -Regex ($osArch) {
  '^(?i)(X64|AMD64)$' { $machine = "amd64" }
  '^(?i)(Arm64|ARM64)$' { $machine = "arm64" }
  default {
    $machine = if ([string]::IsNullOrWhiteSpace($osArch)) {
      "unknown"
    } else {
      $osArch.ToLowerInvariant()
    }
  }
}
$actual = "windows-$machine"
if ($actual -ne $want) {
  Fail "this package is for $want, and this computer is $actual."
}

# Verify every file matches SHA256SUMS before installing anything.
$sumsPath = Join-Path $here "SHA256SUMS"
if (-not (Test-Path -LiteralPath $sumsPath -PathType Leaf)) {
  Fail "SHA256SUMS is missing: the package was damaged or changed. Download it again."
}
$checked = 0
foreach ($line in Get-Content -LiteralPath $sumsPath) {
  if ([string]::IsNullOrWhiteSpace($line)) {
    continue
  }
  if ($line -notmatch '^([0-9a-fA-F]{64})  (.+)$') {
    Fail "the files do not match SHA256SUMS: the package was damaged or changed. Download it again."
  }
  $expected = $Matches[1].ToLowerInvariant()
  $rel = $Matches[2] -replace '/', '\'
  $target = Join-Path $here $rel
  if (-not (Test-Path -LiteralPath $target -PathType Leaf)) {
    Fail "the files do not match SHA256SUMS: the package was damaged or changed. Download it again."
  }
  $got = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($got -ne $expected) {
    Fail "the files do not match SHA256SUMS: the package was damaged or changed. Download it again."
  }
  $checked += 1
}
if ($checked -eq 0) {
  Fail "the files do not match SHA256SUMS: the package was damaged or changed. Download it again."
}

$bin = if ($env:RASTRATA_BIN_DIR) {
  $env:RASTRATA_BIN_DIR
} else {
  if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    Fail "LOCALAPPDATA is not set, so there is nowhere to install to."
  }
  Join-Path $env:LOCALAPPDATA "Rastrata\bin"
}
New-Item -ItemType Directory -Path $bin -Force | Out-Null

# Copy beside the existing binary and move into place so a running copy is never half replaced.
$source = Join-Path $here "bin\rastrata.exe"
$dest = Join-Path $bin "rastrata.exe"
$temp = Join-Path $bin ".rastrata.new.$PID.exe"
Copy-Item -LiteralPath $source -Destination $temp -Force
try {
  Move-Item -LiteralPath $temp -Destination $dest -Force
} catch {
  Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  Fail "could not replace $dest. Close any running rastrata process and try again."
}

try {
  & $dest version | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Fail "$dest does not run here."
  }
} catch {
  Fail "$dest does not run here."
}

# Add $bin to the user Path if it is not already there.
$binNorm = $bin.TrimEnd('\', '/')
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$entries = @()
if (-not [string]::IsNullOrEmpty($userPath)) {
  $entries = @($userPath -split ';' | Where-Object { $_ -ne "" })
}
$hasBin = $false
foreach ($entry in $entries) {
  if ($entry.TrimEnd('\', '/') -ieq $binNorm) {
    $hasBin = $true
    break
  }
}
$addedToPath = $false
if (-not $hasBin) {
  $newUserPath = if ($entries.Count -gt 0) { ($entries + $binNorm) -join ';' } else { $binNorm }
  [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
  $addedToPath = $true
}

$inSessionPath = $false
if ($env:Path) {
  foreach ($entry in ($env:Path -split ';')) {
    if ($entry.TrimEnd('\', '/') -ieq $binNorm) {
      $inSessionPath = $true
      break
    }
  }
}

$version = (Get-Content -LiteralPath (Join-Path $here "VERSION") -Raw).Trim()
Write-Output "Installed rastrata $version in $bin."
Write-Output ""
Write-Output "Next, in the folder where your agent works:"
Write-Output "  rastrata login                  # sign in through your browser"
Write-Output "  rastrata connect <CODE>         # or use a one-time code from Settings, Agents (SSH or headless)"
if ($addedToPath) {
  Write-Output ""
  Write-Output "Added $binNorm to your user Path. Open a new terminal to run rastrata."
} elseif (-not $inSessionPath) {
  Write-Output ""
  Write-Output "Open a new terminal to run rastrata."
}
