param([Parameter(Mandatory = $true, Position = 0)][string]$FilePath)
$ErrorActionPreference = 'Stop'
foreach ($name in @('GITKITTEN_SIGNTOOL_PATH', 'GITKITTEN_SIGNING_LIBRARY', 'GITKITTEN_SIGNING_METADATA')) {
  $value = [Environment]::GetEnvironmentVariable($name)
  if (!$value -or !(Test-Path -LiteralPath $value -PathType Leaf)) { throw "Missing signing input: $name" }
}
if (!(Test-Path -LiteralPath $FilePath -PathType Leaf)) { throw 'The file to sign does not exist.' }
& $env:GITKITTEN_SIGNTOOL_PATH sign /fd SHA256 /td SHA256 /tr http://timestamp.acs.microsoft.com /d GitKitten /dlib $env:GITKITTEN_SIGNING_LIBRARY /dmdf $env:GITKITTEN_SIGNING_METADATA $FilePath
if ($LASTEXITCODE -ne 0) { throw 'Windows code signing failed.' }
& $env:GITKITTEN_SIGNTOOL_PATH verify /pa $FilePath
if ($LASTEXITCODE -ne 0) { throw 'Windows signature verification failed.' }
