import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * FlowOps k6 Load Test (AT14 — Performance & Stability Verification)
 *
 * Cải tiến so với bản chỉ đọc:
 *  - Tách /actuator/health ra setup() để không làm lệch trung bình độ trễ API có xác thực.
 *  - Chạy song song 2 kịch bản (tổng đỉnh 20 VUs trong 60s):
 *      1. read_workload  (đỉnh 16 VUs): các endpoint đọc có xác thực (session-backed JWT).
 *      2. write_workload (đỉnh  4 VUs): luồng ghi thật có Idempotency-Key & transaction
 *         (Create Draft -> Save Draft -> Submit -> Cancel để dọn trạng thái).
 *  - Tách ngưỡng thresholds theo tag endpoint_group (read vs write).
 *
 * Usage:
 *   k6 run -e FLOWOPS_BASE_URL=http://localhost:8080 \
 *          -e FLOWOPS_ORIGIN=http://localhost:5173 \
 *          -e FLOWOPS_LOAD_USER=employee \
 *          -e FLOWOPS_LOAD_PASS=<valid-password> \
 *          scripts/load-test.js
 */
export const options = {
  scenarios: {
    read_workload: {
      executor: 'ramping-vus',
      exec: 'readScenario',
      startVUs: 0,
      stages: [
        { duration: '15s', target: 8 },
        { duration: '30s', target: 16 },
        { duration: '15s', target: 0 },
      ],
    },
    write_workload: {
      executor: 'ramping-vus',
      exec: 'writeScenario',
      startVUs: 0,
      stages: [
        { duration: '15s', target: 2 },
        { duration: '30s', target: 4 },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_failed{endpoint_group:read}': ['rate<0.01'],
    'http_req_duration{endpoint_group:read}': ['p(95)<500'],
    'http_req_failed{endpoint_group:write}': ['rate<0.01'],
    'http_req_duration{endpoint_group:write}': ['p(95)<800'],
  },
};

const BASE_URL = __ENV.FLOWOPS_BASE_URL || 'http://localhost:8080';
const ORIGIN = __ENV.FLOWOPS_ORIGIN || 'http://localhost:5173';
const USERNAME = __ENV.FLOWOPS_LOAD_USER || 'employee';
const PASSWORD = __ENV.FLOWOPS_LOAD_PASS || 'employee123';
const APPROVER_USER = __ENV.FLOWOPS_LOAD_APPROVER_USER || '';
const APPROVER_PASS = __ENV.FLOWOPS_LOAD_APPROVER_PASS || '';

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function login(username, password) {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username, password }),
    {
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        'X-FlowOps-CSRF': '1',
      },
      tags: { endpoint_group: 'setup' },
    }
  );

  const ok = check(loginRes, {
    [`setup login (${username}) status is 200`]: (r) => r.status === 200,
    [`setup login (${username}) returns accessToken`]: (r) => Boolean(r.json('accessToken')),
  });

  if (!ok) {
    throw new Error(
      `Setup login failed for ${username} (status=${loginRes.status}): ${loginRes.body}.`
    );
  }
  return loginRes.json('accessToken');
}

export function setup() {
  // Kiểm tra health 1 lần trước khi chạy tải (không tính vào metric nghiệp vụ)
  const healthRes = http.get(`${BASE_URL}/actuator/health`, {
    tags: { endpoint_group: 'health' },
  });
  check(healthRes, { 'setup health status 200': (r) => r.status === 200 });

  const employeeToken = login(USERNAME, PASSWORD);
  const approverToken = APPROVER_USER && APPROVER_PASS ? login(APPROVER_USER, APPROVER_PASS) : null;

  const wfRes = http.get(`${BASE_URL}/api/v1/workflows/available`, {
    headers: { Authorization: `Bearer ${employeeToken}`, Accept: 'application/json' },
    tags: { endpoint_group: 'setup' },
  });
  const workflows = wfRes.status === 200 ? wfRes.json() : [];
  const procurement = Array.isArray(workflows)
    ? workflows.find((w) => w.code === 'PROCUREMENT')
    : null;

  if (!procurement || !procurement.activeVersionId) {
    throw new Error('Không tìm thấy quy trình PROCUREMENT đang PUBLISHED để chạy kịch bản ghi.');
  }

  return {
    employeeToken,
    approverToken,
    procurementVersionId: String(procurement.activeVersionId),
  };
}

export function readScenario(data) {
  const authHeaders = {
    Authorization: `Bearer ${data.employeeToken}`,
    Accept: 'application/json',
  };
  const readParams = { headers: authHeaders, tags: { endpoint_group: 'read' } };

  const meRes = http.get(`${BASE_URL}/api/v1/me`, readParams);
  check(meRes, { 'read /me 200': (r) => r.status === 200 });

  const workflowsRes = http.get(`${BASE_URL}/api/v1/workflows/available`, readParams);
  check(workflowsRes, { 'read /workflows/available 200': (r) => r.status === 200 });

  const requestsRes = http.get(`${BASE_URL}/api/v1/requests?page=0&size=20`, readParams);
  check(requestsRes, { 'read /requests 200': (r) => r.status === 200 });

  const notifRes = http.get(`${BASE_URL}/api/v1/notifications?page=0&size=10`, readParams);
  check(notifRes, { 'read /notifications 200': (r) => r.status === 200 });

  if (data.approverToken) {
    const inboxRes = http.get(`${BASE_URL}/api/v1/tasks?scope=mine&page=0&size=20`, {
      headers: { Authorization: `Bearer ${data.approverToken}`, Accept: 'application/json' },
      tags: { endpoint_group: 'read' },
    });
    check(inboxRes, { 'read approver /tasks 200': (r) => r.status === 200 });
  }

  sleep(0.5);
}

export function writeScenario(data) {
  const baseHeaders = {
    Authorization: `Bearer ${data.employeeToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  // 1. Tạo bản nháp (Idempotency-Key)
  const createRes = http.post(
    `${BASE_URL}/api/v1/requests`,
    JSON.stringify({
      workflowVersionId: data.procurementVersionId,
      title: `LoadTest k6 VU${__VU}-${__ITER}`,
    }),
    {
      headers: { ...baseHeaders, 'Idempotency-Key': uuidv4() },
      tags: { endpoint_group: 'write' },
    }
  );
  if (!check(createRes, { 'write create draft 201': (r) => r.status === 201 })) {
    sleep(1);
    return;
  }

  const created = createRes.json();
  const requestId = created.id;

  // 2. Lưu nội dung biểu mẫu
  const patchRes = http.patch(
    `${BASE_URL}/api/v1/requests/${requestId}/draft`,
    JSON.stringify({
      requestVersion: created.requestVersion,
      editVersion: created.editVersion,
      formData: { item: 'Thiết bị tải k6', quantity: 1, amount: '5000000' },
    }),
    { headers: baseHeaders, tags: { endpoint_group: 'write' } }
  );
  if (!check(patchRes, { 'write patch draft 200': (r) => r.status === 200 })) {
    sleep(1);
    return;
  }

  const saved = patchRes.json();

  // 3. Nộp hồ sơ (sinh revision + task + khóa bi quan)
  const submitRes = http.post(
    `${BASE_URL}/api/v1/requests/${requestId}/submit`,
    JSON.stringify({
      requestVersion: saved.requestVersion,
      editVersion: saved.editVersion,
    }),
    {
      headers: { ...baseHeaders, 'Idempotency-Key': uuidv4() },
      tags: { endpoint_group: 'write' },
    }
  );
  if (!check(submitRes, { 'write submit request 200': (r) => r.status === 200 })) {
    sleep(1);
    return;
  }

  const submitted = submitRes.json();

  // 4. Hủy hồ sơ để giữ sạch hộp thư duyệt sau load test
  const cancelRes = http.post(
    `${BASE_URL}/api/v1/requests/${requestId}/cancel`,
    JSON.stringify({
      requestVersion: submitted.requestVersion,
      reason: 'Dọn dữ liệu kiểm thử tải k6',
    }),
    {
      headers: { ...baseHeaders, 'Idempotency-Key': uuidv4() },
      tags: { endpoint_group: 'write' },
    }
  );
  check(cancelRes, { 'write cancel request 200': (r) => r.status === 200 });

  sleep(1);
}
