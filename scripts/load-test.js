import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * FlowOps k6 Load Test (AT14 — Performance & Stability Verification)
 *
 * Usage:
 *   k6 run -e FLOWOPS_BASE_URL=http://localhost:8080 \
 *          -e FLOWOPS_ORIGIN=http://localhost:5173 \
 *          -e FLOWOPS_LOAD_USER=employee \
 *          -e FLOWOPS_LOAD_PASS=<valid-password> \
 *          scripts/load-test.js
 */
export const options = {
  stages: [
    { duration: '15s', target: 10 }, // ramp-up to 10 VUs
    { duration: '30s', target: 20 }, // sustain 20 VUs
    { duration: '15s', target: 0 },  // ramp-down
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],     // < 1% request errors
    http_req_duration: ['p(95)<500'],   // 95% of requests under 500ms
  },
};

const BASE_URL = __ENV.FLOWOPS_BASE_URL || 'http://localhost:8080';
const ORIGIN = __ENV.FLOWOPS_ORIGIN || 'http://localhost:5173';
const USERNAME = __ENV.FLOWOPS_LOAD_USER || 'employee';
const PASSWORD = __ENV.FLOWOPS_LOAD_PASS || 'employee123';

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    {
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        'X-FlowOps-CSRF': '1',
      },
    }
  );

  const ok = check(loginRes, {
    'setup login status is 200': (r) => r.status === 200,
    'setup login returns accessToken': (r) => Boolean(r.json('accessToken')),
  });

  if (!ok) {
    throw new Error(
      `Setup login failed (status=${loginRes.status}): ${loginRes.body}. ` +
        'Ensure backend is running and FLOWOPS_LOAD_USER / FLOWOPS_LOAD_PASS match a valid account.'
    );
  }

  return { token: loginRes.json('accessToken') };
}

export default function (data) {
  const authHeaders = {
    Authorization: `Bearer ${data.token}`,
    Accept: 'application/json',
  };

  const healthRes = http.get(`${BASE_URL}/actuator/health`);
  check(healthRes, {
    'health status 200': (r) => r.status === 200,
  });

  const meRes = http.get(`${BASE_URL}/api/v1/me`, { headers: authHeaders });
  check(meRes, {
    'me status 200': (r) => r.status === 200,
  });

  const workflowsRes = http.get(`${BASE_URL}/api/v1/workflows/available`, {
    headers: authHeaders,
  });
  check(workflowsRes, {
    'workflows status 200': (r) => r.status === 200,
  });

  const requestsRes = http.get(`${BASE_URL}/api/v1/requests?page=0&size=20`, {
    headers: authHeaders,
  });
  check(requestsRes, {
    'requests list status 200': (r) => r.status === 200,
  });

  sleep(0.5);
}
