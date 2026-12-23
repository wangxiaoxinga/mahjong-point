$ErrorActionPreference = 'Stop'
$local = Join-Path $PSScriptRoot 'local'
$prefix = (Join-Path $local 'nginx').Replace('\', '/') + '/'
$nginxPid = $prefix + 'logs/nginx.pid'
if (Test-Path -LiteralPath $nginxPid) {
    $serviceId = [int](Get-Content -LiteralPath $nginxPid -Raw).Trim()
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    if ($process -and $process.Name -eq 'nginx.exe' -and $process.CommandLine.Contains($prefix)) {
        $nginx = $process.ExecutablePath
        $running = Get-Process -Id $serviceId -ErrorAction SilentlyContinue
        & $nginx -p $prefix -c (Join-Path $local 'nginx.conf') -s quit
        if ($LASTEXITCODE -ne 0) { throw 'Local Nginx shutdown failed.' }
        if ($running -and !$running.WaitForExit(15000)) { throw 'Local Nginx has not exited; wait before restarting.' }
    }
}
$pidFile = Join-Path $local 'java.pid'
if (Test-Path -LiteralPath $pidFile) {
    $serviceId = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    $jar = Join-Path $PSScriptRoot 'target/mahjong-practice.jar'
    $configLocation = '--spring.config.location=classpath:/application.yml'
    if ($process -and $process.Name -eq 'java.exe' -and $process.CommandLine.IndexOf($jar, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $process.CommandLine.Contains($configLocation)) {
        $running = Get-Process -Id $serviceId -ErrorAction SilentlyContinue
        Stop-Process -Id $serviceId
        if ($running -and !$running.WaitForExit(10000)) { throw 'Local JAR has not exited; wait before restarting.' }
    }
}
Write-Output 'Local API and preview shutdown check complete.'
