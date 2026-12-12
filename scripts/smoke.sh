#!/bin/bash
set -euo pipefail

BACKEND_URL="${FLOWOPS_BACKEND_URL:-http://localhost:8080}"
BASE_URL="${BACKEND_URL}/api/v1"
ORIGIN="${FLOWOPS_ORIGIN:-http://localhost:5173}"
USERNAME="${FLOWOPS_SMOKE_USER:-admin}"
PASSWORD="${FLOWOPS_SMOKE_PASS:-admin123}"

echo "=== FlowOps Smoke Test ==="
echo "Target: ${BASE_URL} | Origin: ${ORIGIN} | User: ${USERNAME}"

echo "1. Checking Backend Health..."
curl -s -f "${BACKEND_URL}/actuator/health" | grep -q '"status":"UP"' && echo " [PASS] Backend is UP"

echo "2. Testing Login (${USERNAME}) with Origin & CSRF headers..."
LOGIN_RES=$(curl -s -X POST "${BASE_URL}/auth/login" \
  -H "Content-Type: application/json" \
  -H "Origin: ${ORIGIN}" \
  -H "X-FlowOps-CSRF: 1" \
  -d "{\"username\":\"${USERNAME}\",\"password\":\"${PASSWORD}\"}")

TOKEN=$(echo "${LOGIN_RES}" | grep -o '"accessToken":"[^"]*' | cut -d'"' -f4 || true)

if [ -n "${TOKEN}" ]; then
  echo " [PASS] Login successful, access token acquired."
else
  echo " [FAIL] Login failed: ${LOGIN_RES}"
  echo " Hint: Set FLOWOPS_SMOKE_USER and FLOWOPS_SMOKE_PASS to match an active DB account."
  exit 1
fi

echo "3. Testing GET /api/v1/me..."
curl -s -f -H "Authorization: Bearer ${TOKEN}" "${BASE_URL}/me" | grep -q "${USERNAME}" && echo " [PASS] /me passed"

echo "4. Testing GET /api/v1/workflows/available..."
curl -s -f -H "Authorization: Bearer ${TOKEN}" "${BASE_URL}/workflows/available" >/dev/null && echo " [PASS] /workflows/available passed"

echo "5. Testing GET /api/v1/requests..."
curl -s -f -H "Authorization: Bearer ${TOKEN}" "${BASE_URL}/requests?page=0&size=5" >/dev/null && echo " [PASS] /requests passed"

echo "=== Smoke Test Complete! All basic flows operating as designed. ==="
