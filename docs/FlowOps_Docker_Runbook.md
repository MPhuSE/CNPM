# FlowOps — Runbook chạy full stack bằng Docker

**Chọn đúng hệ điều hành trước khi copy lệnh.** Trên Mac, prompt thường có dạng `MacBook ... CNPM %`; dùng [Phần A — macOS Terminal zsh](#phần-a--macos-terminal-zsh). Trên Windows với prompt `PS C:\...`, dùng [Phần B — Windows PowerShell](#phần-b--windows-powershell). Nếu terminal Mac hiện `bquote>` hoặc `>....`, nhấn **Ctrl+C** để quay về prompt `%` trước khi dán khối mới.

Chạy lần lượt **kiểm tra hạ tầng → cấu hình env → khởi động → kiểm tra qua Nginx → thử trên trình duyệt**. Giữ cùng terminal trong ba bước A hoặc ba bước B để các biến và lệnh trợ giúp dùng được trong những bước sau.

Luồng thực thi là **trình duyệt → Nginx → Spring Boot → PostgreSQL**. Docker build backend bằng Maven Wrapper và Java 21 trong image. Frontend build bằng Node trong image. Máy host cần Git, Docker Desktop và trình duyệt.

## Kiểm nhanh trên Mac khi FlowOps đã chạy

Chạy khối sau trong Terminal `zsh` tại thư mục `CNPM`. Khối này đọc trạng thái stack `infra` hiện tại, hữu ích khi chỉ muốn xác minh Docker và Nginx trước khi thử trên trình duyệt.

```zsh
docker compose -p infra --env-file infra/.env -f infra/compose.yaml config --quiet &&
docker compose -p infra --env-file infra/.env -f infra/compose.yaml ps &&
curl -fsS http://localhost:8080/actuator/health && printf '\n' &&
curl -fsS -o /dev/null -w 'Web HTTP %{http_code}\n' http://localhost:5173/login &&
curl -sS -o /dev/null -w 'API qua Nginx HTTP %{http_code}\n' http://localhost:5173/api/v1/me
```

Kỳ vọng `postgres`, `server` và `client` đều `healthy`, health `UP`, Web HTTP `200` và API qua Nginx HTTP `401` khi chưa đăng nhập. Sau đó mở `http://localhost:5173`. Để chạy một demo mới với volume riêng, tiếp tục [Phần A](#phần-a--macos-terminal-zsh).

## 0. Chọn môi trường

| Dùng khi | Compose project | File env | DB | Cổng DB / API / Web mặc định |
|---|---|---|---|---|
| Người mới hoặc demo cần dữ liệu riêng | `flowops-qa-demo` | `infra/.env.qa-demo.local` | `flowops_qa_demo` | `25432 / 28080 / 25173` |
| Tiếp tục DB local đã có của chủ checkout | `infra` | `infra/.env` | Giữ DB hiện hành, thường là `flowops` | `5432 / 8080 / 5173` |

Mặc định trong các lệnh dưới là **demo cách ly**. Nếu dùng DB local hiện có, đổi biến `qaDemo` hoặc `qa_demo` sang `false` ở bước đầu. Hỏi người bàn giao tài khoản nếu chọn DB đã có. File env cũ và volume của project đi cùng nhau. Giữ nguyên tên project, tên DB, username và password khi muốn mở lại dữ liệu.

Checkout phải có `server/Dockerfile`, `client/Dockerfile`, `client/nginx.conf` và `infra/compose.yaml` khai báo ba service. Nếu thiếu, lấy bản checkout đã chứa thay đổi Deployment & QA trước khi chạy. Phiên đã đối chiếu có baseline `0f6582d7` và phần triển khai trên nhánh `chore/flowops-deployment-qa`.

| Thành phần | Cấu hình cần kiểm tra |
|---|---|
| Docker Desktop | Engine đang chạy Linux containers. Compose CLI có `up --wait` và `config --format json`. |
| Windows | PowerShell có `curl.exe`. Nếu Docker Desktop dùng WSL 2, `wsl --status` phải chạy được. |
| macOS | Dùng zsh, `curl`, `openssl` và `plutil` sẵn trên hệ thống. |
| Mạng và cổng | Lượt build đầu cần Docker Hub, Maven Central và npm registry. Kiểm các cổng host được chọn trước khi chạy. |
| Secret | `SPRING_DATASOURCE_PASSWORD` cần giá trị thật cho volume. `FLOWOPS_JWT_SECRET` cần ít nhất 32 byte. Giữ file env ở máy local. |
| Browser | Dùng đúng URL `http://localhost:<cổng web>` đã có trong `FLOWOPS_CORS_ORIGINS`. Compose chạy backend bằng profile `prod` và cookie refresh `Secure`. |

Phiên kiểm chứng dùng Docker Engine `29.8.2`, Compose `v5.5.1`, Java 21 trong backend image và PostgreSQL 16. Khi dùng phiên bản Docker khác, lấy kết quả kiểm tra CLI và container ở các bước dưới làm điều kiện chạy tiếp.

Giá trị `FLOWOPS_LOGIN_IP_LIMIT` có thể để comment. Compose dùng mặc định 30 lượt thử đăng nhập trên mỗi IP trong 15 phút. `SPRING_DATASOURCE_URL`, `SERVER_PORT` và `FLOWOPS_COOKIE_SECURE` trong template phục vụ chạy trên host. Compose đặt JDBC nội bộ `postgres:5432`, port nội bộ `8080` và bật cookie `Secure`.

Tham khảo yêu cầu hệ điều hành và cách cài đặt tại [Docker Desktop Windows](https://docs.docker.com/desktop/setup/install/windows-install/) và [Docker Desktop macOS](https://docs.docker.com/desktop/setup/install/mac-install/).

## Phần A — macOS Terminal zsh

### A1. Kiểm tra checkout và Docker

Mở Docker Desktop, rồi mở Terminal ở thư mục gốc `CNPM`. Khối Mac dùng `zsh`. Nếu đã đứng ở `CNPM`, bỏ qua dòng `cd /duong/dan/den/CNPM`.

```zsh
cd /duong/dan/den/CNPM

git --version
git status --short --branch
git log -1 --oneline
docker version --format '{{.Client.Version}} / {{.Server.Version}}'
docker compose version
docker info --format '{{.OSType}} / {{.Architecture}}'
docker compose up --help | grep -- '--wait'
command -v curl openssl plutil

for file in server/Dockerfile client/Dockerfile client/nginx.conf infra/compose.yaml infra/.env.example; do
  test -f "$file" || printf 'Thiếu %s trong checkout này\n' "$file"
done
```

Tiếp tục khi Docker có Server version, OSType là `linux`, Compose có `--wait` và đủ năm file.

### A2. Chọn project, chuẩn bị env và kiểm tra cổng

```zsh
qa_demo=true                # Đổi thành false để dùng infra/.env và volume local hiện có

if [[ "$qa_demo" == true ]]; then
  project=flowops-qa-demo
  env_file=infra/.env.qa-demo.local
  mode=qa
  db_name=flowops_qa_demo
  db_port=25432
  api_port=28080
  web_port=25173
else
  project=infra
  env_file=infra/.env
  mode=dev
  db_name=flowops
  db_port=5432
  api_port=8080
  web_port=5173
fi
dc() { docker compose -p "$project" --env-file "$env_file" -f infra/compose.yaml "$@"; }

if [[ ! -f "$env_file" ]]; then
  if docker volume inspect "$project"_flowops_pgdata >/dev/null 2>&1; then
    printf 'Volume đã tồn tại. Lấy lại file env đúng trước khi tiếp tục.\n'
  else
    (umask 077
     set -o noclobber
     db_pass=$(openssl rand -hex 48) && jwt_secret=$(openssl rand -hex 48) &&
     cat > "$env_file" <<EOF
FLOWOPS_ENVIRONMENT=$mode
FLOWOPS_DB_NAME=$db_name
SPRING_DATASOURCE_USERNAME=flowops
SPRING_DATASOURCE_PASSWORD=$db_pass
FLOWOPS_JWT_SECRET=$jwt_secret
FLOWOPS_CORS_ORIGINS=http://localhost:$web_port
FLOWOPS_DB_HOST_PORT=$db_port
FLOWOPS_API_HOST_PORT=$api_port
FLOWOPS_WEB_HOST_PORT=$web_port
EOF
    )
  fi
fi
git check-ignore -- "$env_file"
dc config --quiet && dc config --services

cfg() { dc config --format json | /usr/bin/plutil -extract "$1" raw -o - -; }
jwt_secret=$(cfg services.server.environment.FLOWOPS_JWT_SECRET)
printf 'JWT secret: %s byte\n' "$(printf '%s' "$jwt_secret" | wc -c | tr -d ' ')"
case "$jwt_secret" in
  replace-*|change-*|changeme*) printf 'Dừng và thay JWT secret mẫu bằng key riêng.\n' ;;
esac
unset jwt_secret
web_port=$(cfg services.client.ports.0.published)
api_port=$(cfg services.server.ports.0.published)
db_port=$(cfg services.postgres.ports.0.published)
db_name=$(cfg services.postgres.environment.POSTGRES_DB)
db_user=$(cfg services.postgres.environment.POSTGRES_USER)
web_url="http://localhost:$web_port"
api_url="http://localhost:$api_port"
printf 'Project=%s | Volume=%s | DB=%s | Web=%s | API=%s\n' "$project" "$(cfg volumes.flowops_pgdata.name)" "$db_name" "$web_url" "$api_url"
printf 'CORS=%s\n' "$(cfg services.server.environment.FLOWOPS_CORS_ORIGINS)"

dc ps -a
docker ps --format '{{.Names}}  {{.Ports}}'
for port in "$db_port" "$api_port" "$web_port"; do
  lsof -nP -iTCP:"$port" -sTCP:LISTEN || true
done
```

Chỉ tiếp tục khi `config --services` có đủ `postgres`, `server`, `client`, JWT secret từ 32 byte và CORS chứa đúng Web URL. Nếu có listener, đối chiếu với `dc ps -a`. Đổi cổng và Origin trong env nếu listener thuộc ứng dụng khác, rồi chạy lại bước A2.

### A3. Khởi động và xác minh

```zsh
dc up -d --build --wait --wait-timeout 180 &&
dc ps &&
dc exec -T server java -version &&
dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "$db_user" -d "$db_name"   -c 'SELECT version, success FROM flyway_schema_history ORDER BY installed_rank;' &&
curl -fsS "$api_url/actuator/health" &&
curl -fsS -o /dev/null -w 'Web HTTP %{http_code}\n' "$web_url/login" &&
curl -sS -o /dev/null -w 'API qua Nginx HTTP %{http_code}\n' "$web_url/api/v1/me"
```

Kỳ vọng ba service `healthy`, Java 21, Flyway áp dụng đến `V11`, health API `UP`, trang `/login` trả `200` và `/api/v1/me` qua Nginx trả `401` trước khi đăng nhập.

```zsh
open "$web_url"
```

## Phần B — Windows PowerShell

### B1. Kiểm tra checkout và Docker

Trên Windows, mở Docker Desktop và PowerShell. Prompt thường bắt đầu bằng `PS C:\...`. Đổi đường dẫn bên dưới tới thư mục gốc `CNPM`.

```powershell
Set-Location 'C:\Projects\CNPM'

git --version
git status --short --branch
git log -1 --oneline
docker version --format '{{.Client.Version}} / {{.Server.Version}}'
docker compose version
docker info --format '{{.OSType}} / {{.Architecture}}'
docker compose up --help | Select-String -- '--wait'
Get-Command curl.exe

# Chạy thêm nếu Docker Desktop sử dụng WSL 2
wsl --status

foreach ($file in 'server/Dockerfile','client/Dockerfile','client/nginx.conf','infra/compose.yaml','infra/.env.example') {
    if (-not (Test-Path $file)) { throw "Thiếu $file trong checkout này" }
}
```

Tiếp tục khi Docker có Server version, OSType là `linux` và Compose liệt kê tùy chọn `--wait`.

### B2. Chọn project, chuẩn bị env và kiểm tra cổng

```powershell
$qaDemo = $true             # Đổi thành $false để dùng infra/.env và volume local hiện có

if ($qaDemo) {
    $project = 'flowops-qa-demo'
    $envFile = 'infra/.env.qa-demo.local'
    $mode = 'qa'
    $dbName = 'flowops_qa_demo'
    $dbPort = 25432
    $apiPort = 28080
    $webPort = 25173
} else {
    $project = 'infra'
    $envFile = 'infra/.env'
    $mode = 'dev'
    $dbName = 'flowops'
    $dbPort = 5432
    $apiPort = 8080
    $webPort = 5173
}
$dc = @('-p', $project, '--env-file', $envFile, '-f', 'infra/compose.yaml')

function New-LocalSecret {
    param([int]$Size = 48)
    $bytes = New-Object byte[] $Size
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

if (-not (Test-Path $envFile)) {
    docker volume inspect "${project}_flowops_pgdata" 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { throw "Volume đã tồn tại. Lấy lại file env đúng trước khi tiếp tục." }

    @(
        "FLOWOPS_ENVIRONMENT=$mode"
        "FLOWOPS_DB_NAME=$dbName"
        'SPRING_DATASOURCE_USERNAME=flowops'
        "SPRING_DATASOURCE_PASSWORD=$(New-LocalSecret)"
        "FLOWOPS_JWT_SECRET=$(New-LocalSecret)"
        "FLOWOPS_CORS_ORIGINS=http://localhost:$webPort"
        "FLOWOPS_DB_HOST_PORT=$dbPort"
        "FLOWOPS_API_HOST_PORT=$apiPort"
        "FLOWOPS_WEB_HOST_PORT=$webPort"
    ) | Out-File -LiteralPath $envFile -NoClobber -Encoding ascii
}
git check-ignore -- $envFile
docker compose @dc config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Compose config không hợp lệ' }
docker compose @dc config --services

$cfg = docker compose @dc config --format json | ConvertFrom-Json
$jwt = [string]$cfg.services.server.environment.FLOWOPS_JWT_SECRET
if ([Text.Encoding]::UTF8.GetByteCount($jwt) -lt 32 -or $jwt -match '^(replace-|change-|changeme)') {
    throw 'Điền JWT secret riêng ít nhất 32 byte vào file env'
}
$webPort = [int]$cfg.services.client.ports[0].published
$apiPort = [int]$cfg.services.server.ports[0].published
$dbPort = [int]$cfg.services.postgres.ports[0].published
$dbName = $cfg.services.postgres.environment.POSTGRES_DB
$dbUser = $cfg.services.postgres.environment.POSTGRES_USER
$qaLabel = $cfg.services.postgres.labels.'com.flowops.environment'
$webUrl = "http://localhost:$webPort"
$apiUrl = "http://localhost:$apiPort"
$origins = $cfg.services.server.environment.FLOWOPS_CORS_ORIGINS -split ',' | ForEach-Object { $_.Trim() }
if ($webUrl -notin $origins) { throw "Thêm $webUrl vào FLOWOPS_CORS_ORIGINS của $envFile" }
"Project=$project; DB=$dbName; Volume=$($cfg.volumes.flowops_pgdata.name); Web=$webUrl; API=$apiUrl"
Remove-Variable cfg, jwt

docker compose @dc ps -a
docker ps --format '{{.Names}}  {{.Ports}}'
Get-NetTCPConnection -State Listen -LocalPort $dbPort,$apiPort,$webPort -ErrorAction SilentlyContinue |
    Select-Object LocalAddress,LocalPort,OwningProcess
```

`config --services` phải có `postgres`, `server` và `client`. Nếu có listener trên cổng đã chọn, đối chiếu với `docker compose @dc ps -a`. Listener của đúng project là bình thường. Nếu là project hoặc ứng dụng khác, sửa cổng trong file env và cập nhật Origin theo cổng web, rồi chạy lại bước B2.

### B3. Khởi động và xác minh

```powershell
docker compose @dc up -d --build --wait --wait-timeout 180
if ($LASTEXITCODE -ne 0) { throw 'Compose chưa healthy; xem mục xử lý lỗi' }

docker compose @dc ps
docker compose @dc exec -T server java -version
docker compose @dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U $dbUser -d $dbName -c 'SELECT version, success FROM flyway_schema_history ORDER BY installed_rank;'

curl.exe -fsS "$apiUrl/actuator/health"
curl.exe -fsS -o NUL -w "Web HTTP %{http_code}
" "$webUrl/login"
curl.exe -sS -o NUL -w "API qua Nginx HTTP %{http_code}
" "$webUrl/api/v1/me"
Start-Process $webUrl
```

Kỳ vọng ba service `healthy`, Java 21, Flyway áp dụng đến `V11`, health API `UP`, trang `/login` trả `200` và `/api/v1/me` qua Nginx trả `401` trước khi đăng nhập. Tiếp tục [thử nghiệp vụ trên trình duyệt](#3-thử-nghiệp-vụ-trên-trình-duyệt).

## 3. Thử nghiệp vụ trên trình duyệt

Dùng đúng Web URL ở cuối bước preflight, ví dụ `http://localhost:25173` cho demo. Mở cửa sổ riêng tư khi thử stack demo để tách phiên với stack local đang dùng. Chờ `/login` xuất hiện. Dùng tài khoản local do người bàn giao cung cấp. Nếu vừa tạo volume demo và chưa có tài khoản đăng nhập được, [tạo mật khẩu QA ở mục 4](#4-tùy-chọn-cấp-mật-khẩu-cho-demo-mới), rồi quay lại đây.

1. Đăng nhập bằng Employee. Trong DevTools → Network, kiểm tra `POST /api/v1/auth/login` và `GET /api/v1/me` đều trả `200` từ **cùng host và cổng với trang web**. Mở lại trang để kiểm tra phiên được khôi phục.
2. Chọn **Tạo hồ sơ mới → Mua sắm thiết bị**. Nhập tên thiết bị, số lượng `1` và tổng tiền `5000000`. Lưu nháp, mở lại hồ sơ và chọn **Gửi phê duyệt**. Kiểm tra hồ sơ chuyển sang chờ duyệt.
3. Đăng xuất, đăng nhập bằng manager của Employee. Mở **Hộp thư duyệt** và tìm hồ sơ vừa gửi. Có thể duyệt để kiểm tra kết quả. Đăng nhập lại bằng Employee, kiểm tra trạng thái và lịch sử của cùng hồ sơ.

Lượt này kiểm UI qua Nginx, login/session trên API và một hồ sơ được lưu, gửi và đọc lại qua PostgreSQL. Mã `401` ở bước hạ tầng là hành vi mong đợi trước đăng nhập. `401` sau khi đã đăng nhập cần kiểm tra Origin, cookie và log API.

## 4. Tùy chọn cấp mật khẩu cho demo mới

Chỉ dùng khi đã chọn project `flowops-qa-demo`, DB `flowops_qa_demo` và chưa có hồ sơ hoặc session. V7 tạo `employee` và `manager_alice` với quan hệ quản lý sẵn, nhưng mật khẩu minh họa trong README không khớp hash V7. Lệnh dưới tạo một mật khẩu ngẫu nhiên dùng một lần cho hai tài khoản demo, giữ nguyên quan hệ và migration. Container `httpd:2.4-alpine` chỉ tạo BCrypt, chạy với `--network none` và không gắn volume. Lần đầu Docker cần tải image này.

### Windows — PowerShell

```powershell
$actualDb = (docker compose @dc exec -T postgres printenv POSTGRES_DB | Out-String).Trim()
$pgId = (docker compose @dc ps --status running -q postgres | Out-String).Trim()
if (-not $pgId) { throw 'PostgreSQL chưa chạy' }
$pgInfo = docker inspect $pgId | ConvertFrom-Json
if ($project -ne 'flowops-qa-demo' -or $qaLabel -ne 'qa' -or
    $pgInfo.Config.Labels.'com.flowops.environment' -ne 'qa' -or
    $pgInfo.Config.Labels.'com.docker.compose.project' -ne $project -or $actualDb -ne 'flowops_qa_demo') {
    throw 'Chỉ cấp mật khẩu trên project demo QA mới'
}

$demoPassword = New-LocalSecret -Size 24
$hashLine = $demoPassword | docker run --rm --network none -i --entrypoint htpasswd httpd:2.4-alpine -niBC 12 demo
if ($LASTEXITCODE -ne 0) { throw 'Không tạo được BCrypt hash' }
$demoHash = ($hashLine -split ':',2)[1].Trim()
if ($demoHash -notmatch '^\$2[aby]\$12\$[./A-Za-z0-9]{53}$') { throw 'BCrypt hash không hợp lệ' }

$sql = @"
WITH candidates AS (
    SELECT id FROM users WHERE username IN ('employee', 'manager_alice') AND is_active AND auth_version = 0
)
UPDATE users SET password_hash = '$demoHash', auth_version = auth_version + 1
WHERE current_database() = 'flowops_qa_demo'
  AND id IN (SELECT id FROM candidates)
  AND (SELECT count(*) FROM candidates) = 2
  AND NOT EXISTS (SELECT 1 FROM requests)
  AND NOT EXISTS (SELECT 1 FROM user_sessions);
"@
$result = $sql | docker compose @dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U $dbUser -d $actualDb
if ($LASTEXITCODE -ne 0 -or $result -notcontains 'UPDATE 2') { throw 'DB không còn là demo mới hoặc hai tài khoản chưa sẵn sàng' }
Write-Host "Mật khẩu local của employee và manager_alice: $demoPassword"
Remove-Variable demoPassword, demoHash, hashLine, sql
```

### macOS — zsh

```zsh
(
  set -e
  set -o pipefail
  [[ "$project" == flowops-qa-demo ]]
  pg_id=$(dc ps --status running -q postgres)
  [[ -n "$pg_id" ]]
  labels=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.flowops.environment"}}' "$pg_id")
  [[ "$labels" == "$project qa" ]]
  actual_db=$(dc exec -T postgres printenv POSTGRES_DB)
  [[ "$actual_db" == flowops_qa_demo ]]

  demo_password=$(openssl rand -hex 24)
  demo_hash=$(printf '%s\n' "$demo_password" |
    docker run --rm --network none -i --entrypoint htpasswd httpd:2.4-alpine -niBC 12 demo |
    cut -d: -f2)
  printf '%s\n' "$demo_hash" | grep -Eq '^\$2[aby]\$12\$[./A-Za-z0-9]{53}$'

  result=$(dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "$db_user" -d "$actual_db" <<SQL
WITH candidates AS (
    SELECT id FROM users WHERE username IN ('employee', 'manager_alice') AND is_active AND auth_version = 0
)
UPDATE users SET password_hash = '$demo_hash', auth_version = auth_version + 1
WHERE current_database() = 'flowops_qa_demo'
  AND id IN (SELECT id FROM candidates)
  AND (SELECT count(*) FROM candidates) = 2
  AND NOT EXISTS (SELECT 1 FROM requests)
  AND NOT EXISTS (SELECT 1 FROM user_sessions);
SQL
  )
  test "$result" = 'UPDATE 2'
  printf 'Mật khẩu local của employee và manager_alice: %s\n' "$demo_password"
)
```

Chỉ dùng mật khẩu vừa tạo trong trình duyệt local. Nếu thấy `UPDATE 0` hoặc bước cấp mật khẩu báo lỗi, dừng bước này và kiểm tra project, DB hoặc hỏi người bàn giao. Lệnh được thiết kế cho lượt đầu trên volume demo và ngừng cập nhật sau khi đã cấp mật khẩu.

## 5. Chạy lại, dừng và xử lý lỗi

| Việc | Windows PowerShell | macOS zsh |
|---|---|---|
| Chạy lại image đã build | `docker compose @dc up -d --wait` | `dc up -d --wait` |
| Build lại sau khi đổi code | `docker compose @dc up -d --build --wait --wait-timeout 180` | `dc up -d --build --wait --wait-timeout 180` |
| Xem log | `docker compose @dc logs --tail=100 postgres server client` | `dc logs --tail=100 postgres server client` |
| Dừng container và giữ dữ liệu | `docker compose @dc stop` | `dc stop` |

| Triệu chứng | Cách xác định và xử lý |
|---|---|
| `couldn't find env file` hoặc `no such file` | Quay về thư mục gốc `CNPM`. Đối chiếu `infra/compose.yaml`, file env đúng với project và các file Dockerfile. |
| `Cannot connect to Docker daemon` | Mở Docker Desktop, chờ Engine chạy và kiểm lại `docker version`. Trên Windows kiểm tra Docker đang chạy Linux containers. |
| `port is already allocated` | Xem `docker ps` và listener từ bước preflight. Dừng tiến trình xung đột mà bạn quản lý hoặc chọn cổng khác. Khi đổi cổng web, sửa luôn Origin. |
| PostgreSQL `unhealthy` hoặc API báo lỗi Flyway | Đọc log `postgres` trước. Kiểm tra password, username, DB name và volume đã được init. Việc sửa password trong env không đổi password đang lưu trong volume cũ. |
| API báo JWT key yếu | Kiểm tra JWT secret trong đúng env đã chọn, rồi chạy lại `up -d --wait`. |
| Trang login hiện nhưng `/api/...` trả `502` | Xem health và log của service `server`. Nginx chuyển tiếp tới `server:8080` trong mạng Compose. |
| `403` khi login hoặc refresh | Đối chiếu hostname, scheme và port trên trình duyệt với `FLOWOPS_CORS_ORIGINS`. Dùng đúng `localhost` và mở lại bằng Web URL từ preflight. |
| `429` khi thử đăng nhập liên tục | Dừng retry và chờ hết khoảng khóa tạm. Suite tự động nhiều login chỉ tăng giới hạn trên project QA riêng. |

Dùng `stop` để giữ dữ liệu. Tránh `docker compose down -v` vì tùy chọn đó xóa named volume. Chỉ thay env hoặc rebuild image khi đã biết project và volume đang thao tác. [Tùy chọn docker compose up](https://docs.docker.com/reference/cli/docker/compose/up/) · [Tùy chọn docker compose config](https://docs.docker.com/reference/cli/docker/compose/config/)

**Phạm vi kiểm chứng.** Luồng Compose, Java 21, PostgreSQL 16, Flyway V11, Nginx và session đã được chạy trên Docker Desktop for Mac. Các khối Windows đã qua kiểm tra cú pháp bằng PowerShell 7.4. Chạy và đối chiếu từng điểm kiểm tra trên máy Windows dùng Docker Desktop Linux containers.
