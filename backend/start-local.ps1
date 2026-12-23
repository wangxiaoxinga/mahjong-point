param([switch]$ApiOnly)

$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$local = Join-Path $backend 'local'
New-Item -ItemType Directory -Path $local -Force | Out-Null
$settingsPath = Join-Path $local 'settings.json'
$settings = if (Test-Path -LiteralPath $settingsPath) { Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json } else { @{} }
$javaHome = if ($settings.javaHome) { $settings.javaHome } else { $env:JAVA_HOME }
$java = if ($javaHome) { Join-Path $javaHome 'bin/java.exe' } else { (Get-Command java.exe -CommandType Application | Select-Object -First 1).Source }
$apiPort = if ($env:SERVER_PORT) { [int]$env:SERVER_PORT } elseif ($settings.apiPort) { [int]$settings.apiPort } else { 8787 }
$previewPort = if ($settings.previewPort) { [int]$settings.previewPort } else { 8080 }
if ($apiPort -lt 1 -or $apiPort -gt 65535 -or $previewPort -lt 1 -or $previewPort -gt 65535) { throw 'Invalid API or preview port.' }
$jar = Join-Path $backend 'target/mahjong-practice.jar'
$configLocation = '--spring.config.location=classpath:/application.yml'
$pidFile = Join-Path $local 'java.pid'
$base = "http://127.0.0.1:$apiPort"

# The photo status endpoint responds even when every optional service is disabled.
function Test-MahjongApi([string]$BaseUrl) {
    try {
        $status = Invoke-RestMethod -Uri ($BaseUrl + '/api/photo/status') -TimeoutSec 2
        return $status.available -is [bool]
    } catch { return $false }
}

function Test-LocalPort([int]$Port) {
    $connection = [Net.Sockets.TcpClient]::new()
    try { $connection.Connect('127.0.0.1', $Port); return $true }
    catch [Net.Sockets.SocketException] { return $false }
    finally { $connection.Dispose() }
}

function Get-OwnedJava {
    if (!(Test-Path -LiteralPath $pidFile)) { return $null }
    $serviceId = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    if ($process -and $process.Name -eq 'java.exe' -and $process.CommandLine.IndexOf($jar, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $process.CommandLine.Contains($configLocation)) { return $process }
    return $null
}

if (!(Test-Path -LiteralPath $java)) { throw 'Java executable not found. Set JAVA_HOME to a JDK 17 installation.' }
if (!(Test-Path -LiteralPath $jar)) { throw 'JAR not found; build backend first.' }
$process = Get-OwnedJava
if (!$process) {
    if (Test-LocalPort $apiPort) { throw "Port $apiPort is already in use by another service." }
    $javaArgs = @('-Xms128m', '-Xmx768m', '-jar', "`"$jar`"", "--server.port=$apiPort", '--server.address=127.0.0.1', $configLocation)
    $process = Start-Process -FilePath $java -ArgumentList $javaArgs -WorkingDirectory $backend -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'java.stdout.log') -RedirectStandardError (Join-Path $local 'java.stderr.log') -PassThru
    $process.Id | Set-Content -LiteralPath $pidFile -Encoding ascii
}
$serviceId = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()

$ready = $false
for ($attempt = 0; $attempt -lt 90; $attempt++) {
    if (!(Get-Process -Id $serviceId -ErrorAction SilentlyContinue)) { throw 'JAR exited; inspect backend/local/java.stderr.log and java.stdout.log.' }
    if (Test-MahjongApi $base) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (!$ready) { throw 'JAR readiness timeout; inspect backend/local/java.stdout.log.' }
Write-Output "API ready: $base"
if ($ApiOnly -or !$settings.nginxHome) { return }

$nginx = Join-Path $settings.nginxHome 'nginx.exe'
$prefix = (Join-Path $local 'nginx').Replace('\', '/') + '/'
$nginxConfig = Join-Path $local 'nginx.conf'
$dist = (Join-Path (Split-Path $backend -Parent) 'dist').Replace('\', '/')
$mime = (Join-Path $settings.nginxHome 'conf/mime.types').Replace('\', '/')
if (!(Test-Path -LiteralPath $nginx) -or !(Test-Path -LiteralPath (Join-Path $dist 'index.html'))) { throw 'Nginx or dist/index.html is missing.' }
New-Item -ItemType Directory -Path ($prefix + 'logs'), ($prefix + 'temp') -Force | Out-Null
$nginxPid = $prefix + 'logs/nginx.pid'
$nginxOwned = $null
if (Test-Path -LiteralPath $nginxPid) {
    $nginxId = [int](Get-Content -LiteralPath $nginxPid -Raw).Trim()
    $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$nginxId"
    if ($candidate -and $candidate.Name -eq 'nginx.exe' -and $candidate.CommandLine.Contains($prefix)) { $nginxOwned = $candidate }
}
if (!$nginxOwned -and (Test-LocalPort $previewPort)) { throw "Preview port $previewPort is already in use by another service." }
$configuration = @"
pid logs/nginx.pid;
error_log logs/error.log;
events { worker_connections 128; }
http {
    include "$mime";
    access_log off;
    server {
        listen 127.0.0.1:$previewPort;
        server_name localhost;
        root "$dist";
        client_max_body_size 8k;
        location /api/ {
            proxy_pass $base;
            proxy_set_header Host `$host;
            proxy_set_header X-Real-IP `$remote_addr;
            proxy_set_header X-Forwarded-For `$remote_addr;
            proxy_read_timeout 15s;
        }
        location /api/photo/ {
            client_max_body_size 6m;
            proxy_http_version 1.1;
            proxy_request_buffering off;
            proxy_pass $base;
            proxy_set_header Host `$host;
            proxy_set_header X-Real-IP `$remote_addr;
            proxy_read_timeout 20s;
        }
        location / { try_files `$uri `$uri/ /index.html; }
    }
}
"@
[IO.File]::WriteAllText($nginxConfig, $configuration, [Text.UTF8Encoding]::new($false))
& $nginx -p $prefix -c $nginxConfig -t
if ($LASTEXITCODE -ne 0) { throw 'Nginx configuration test failed.' }
if (!$nginxOwned) {
    Start-Process -FilePath $nginx -ArgumentList @('-p', "`"$prefix`"", '-c', "`"$nginxConfig`"") -WorkingDirectory $local -WindowStyle Hidden
} else {
    & $nginx -p $prefix -c $nginxConfig -s reload
    if ($LASTEXITCODE -ne 0) { throw 'Nginx configuration reload failed.' }
}
$preview = "http://127.0.0.1:$previewPort"
$proxyReady = $false
for ($attempt = 0; $attempt -lt 10; $attempt++) {
    if (Test-MahjongApi $preview) { $proxyReady = $true; break }
    Start-Sleep -Milliseconds 500
}
if (!$proxyReady) { throw 'Nginx API proxy is not ready; inspect backend/local/nginx/logs/error.log.' }
Write-Output "Preview: $preview/"
