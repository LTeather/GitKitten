$ErrorActionPreference = 'Stop'
$signingDirectory = Join-Path $env:RUNNER_TEMP 'gitkitten-signing'
New-Item -ItemType Directory -Path $signingDirectory -Force | Out-Null
& nuget install Microsoft.ArtifactSigning.Client -Version 1.0.146 -OutputDirectory $signingDirectory -NonInteractive -Source https://api.nuget.org/v3/index.json
if ($LASTEXITCODE -ne 0) { throw 'Could not install the Artifact Signing client.' }
$signingLibrary = Join-Path $signingDirectory 'Microsoft.ArtifactSigning.Client.1.0.146/bin/x64/Azure.CodeSigning.Dlib.dll'
if (!(Test-Path -LiteralPath $signingLibrary)) { throw 'Artifact Signing x64 library was not found.' }
$sdkDirectory = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$signTool = Get-ChildItem -LiteralPath $sdkDirectory -Directory |
  Where-Object { $_.Name -match '^10\.0\.\d+\.\d+$' -and [version]$_.Name -ge [version]'10.0.22621.0' } |
  Sort-Object { [version]$_.Name } -Descending |
  ForEach-Object { Join-Path $_.FullName 'x64/signtool.exe' } |
  Where-Object { Test-Path -LiteralPath $_ } |
  Select-Object -First 1
if (!$signTool) { throw 'A recent Windows SDK x64 SignTool is required.' }
$metadataPath = Join-Path $signingDirectory 'metadata.json'
@{
  Endpoint = $env:AZURE_SIGNING_ENDPOINT
  CodeSigningAccountName = $env:AZURE_SIGNING_ACCOUNT
  CertificateProfileName = $env:AZURE_SIGNING_CERTIFICATE_PROFILE
  ExcludeCredentials = @(
    'EnvironmentCredential', 'WorkloadIdentityCredential', 'ManagedIdentityCredential',
    'SharedTokenCacheCredential', 'VisualStudioCredential', 'VisualStudioCodeCredential',
    'AzurePowerShellCredential', 'AzureDeveloperCliCredential', 'InteractiveBrowserCredential'
  )
} | ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding utf8
@(
  "GITKITTEN_SIGNTOOL_PATH=$signTool"
  "GITKITTEN_SIGNING_LIBRARY=$signingLibrary"
  "GITKITTEN_SIGNING_METADATA=$metadataPath"
) | Add-Content -LiteralPath $env:GITHUB_ENV -Encoding utf8
