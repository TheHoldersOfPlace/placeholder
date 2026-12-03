import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { NextRequest } from "next/server";
import pg from "pg";
import { GET } from "./route.ts";

const request = (query = "") =>
  new NextRequest(`http://localhost/api/heatmap-data${query}`);

test("returns only the requested grid point's depth and sound-speed rows", async () => {
  const rows = [
    { depth_m: 10, period: "a", sound_speed_m_s_mean: 1500, n_profiles: 2 },
    { depth_m: 10, period: "b", sound_speed_m_s_mean: 1501, n_profiles: 3 },
  ];
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows }));
  try {
    const response = await GET(request("?lat=21&lon=-158"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), rows);
    assert.match(query.mock.calls[0].arguments[0], /WHERE grid_latitude = \$1 AND grid_longitude = \$2 ORDER BY depth_m, period/);
    assert.deepEqual(query.mock.calls[0].arguments[1], [21, -158]);
  } finally {
    query.mock.restore();
  }
});

test("rejects incomplete, repeated, or invalid coordinates before querying", async () => {
  const query = mock.method(pg.Pool.prototype, "query", async () => {
    throw new Error("Unexpected database query");
  });
  try {
    for (const parameters of [
      "?lat=21",
      "?lon=-158",
      "?lat=&lon=-158",
      "?lat=21&lon=NaN",
      "?lat=91&lon=-158",
      "?lat=21&lon=-181",
      "?lat=21&lat=22&lon=-158",
    ]) {
      assert.equal((await GET(request(parameters))).status, 400, parameters);
    }
    assert.equal(query.mock.callCount(), 0);
  } finally {
    query.mock.restore();
  }
});

test("preserves the unfiltered map response", async () => {
  const row = {
    depth_m: 10,
    grid_latitude: 21,
    grid_longitude: -158,
    n_profiles: 2,
    temperature_c_mean: 25,
    salinity_psu_mean: 35,
    extra: "not returned",
  };
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows: [row] }));
  try {
    const response = await GET(request());
    assert.deepEqual(await response.json(), [{
      depth_m: 10,
      grid_latitude: 21,
      grid_longitude: -158,
      n_profiles: 2,
      temperature_c_mean: 25,
      salinity_psu_mean: 35,
    }]);
    assert.doesNotMatch(query.mock.calls[0].arguments[0], /WHERE/);
  } finally {
    query.mock.restore();
  }
});

test("returns an empty array when the grid point has no rows", async () => {
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows: [] }));
  try {
    const response = await GET(request("?lat=21&lon=-158"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  } finally {
    query.mock.restore();
  }
});

test("reports database connection failures", async () => {
  const query = mock.method(pg.Pool.prototype, "query", async () => {
    throw new Error("Database unavailable");
  });
  const log = mock.method(console, "error", () => {});
  try {
    const response = await GET(request("?lat=21&lon=-158"));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Database unavailable" });
    assert.equal(log.mock.callCount(), 1);
  } finally {
    query.mock.restore();
    log.mock.restore();
  }
});
