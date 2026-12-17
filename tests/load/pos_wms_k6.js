import http from "k6/http";
import { check, sleep } from "k6";

// Stockvera Phase 4 Load & Performance Benchmark (PRD Gate: P95 < 150ms, Error Rate < 0.1%)
export const options = {
  scenarios: {
    pos_and_wms_read_mix: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "30s", target: 100 },
        { duration: "1m", target: 500 },
        { duration: "30s", target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<150"],
    http_req_failed: ["rate<0.001"],
  },
};

const BASE_URL = __ENV.STOCKVERA_API_URL || "http://127.0.0.1:8080";
const ACCESS_TOKEN = __ENV.STOCKVERA_JWT || "";
const LOCATION_ID = __ENV.STOCKVERA_LOCATION_ID || "";

export default function () {
  const headers = {
    "Content-Type": "application/json",
    ...(ACCESS_TOKEN ? { Authorization: `Bearer ${ACCESS_TOKEN}` } : {}),
  };

  const healthRes = http.get(`${BASE_URL}/healthz`);
  check(healthRes, {
    "healthz status 200": (r) => r.status === 200,
  });

  if (ACCESS_TOKEN && LOCATION_ID) {
    const syncRes = http.get(
      `${BASE_URL}/v1/pos/sync/pull?location_id=${LOCATION_ID}&since_seq=0`,
      { headers }
    );
    check(syncRes, {
      "pos sync pull 200": (r) => r.status === 200,
    });

    const invRes = http.get(`${BASE_URL}/v1/inventory/balances`, { headers });
    check(invRes, {
      "wms inventory balances 200": (r) => r.status === 200,
    });
  }

  sleep(0.5);
}
