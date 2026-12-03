import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { NextRequest } from "next/server";
import pg from "pg";
import { GET } from "./route.ts";

const request = (query) => new NextRequest(`http://localhost/api/station-profile${query}`);

test("returns the selected station and its ordered measurements", async () => {
  const station = { profile_id: 17, latitude: 21.02, longitude: -158.03, year: 2020, month: 1, day: 2 };
  const rows = [
    { ...station, depth_m: 0, sound_speed_m_s: 1500 },
    { ...station, depth_m: 25, sound_speed_m_s: 1490 },
  ];
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows }));
  try {
    const response = await GET(request("?lat=21.125&lon=-158.125"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      station: { profileId: 17, latitude: 21.02, longitude: -158.03, year: 2020, month: 1, day: 2 },
      measurements: [{ depthM: 0, soundSpeedMS: 1500 }, { depthM: 25, soundSpeedMS: 1490 }],
    });
    assert.deepEqual(query.mock.calls[0].arguments[1], [21.125, -158.125]);
  } finally {
    query.mock.restore();
  }
});

test("rejects malformed or incomplete coordinates before querying", async () => {
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows: [] }));
  try {
    for (const parameters of ["", "?lat=21", "?lat=&lon=1", "?lat=91&lon=1", "?lat=21&lon=NaN", "?lat=21&lat=22&lon=1"]) {
      assert.equal((await GET(request(parameters))).status, 400, parameters);
    }
    assert.equal(query.mock.callCount(), 0);
  } finally {
    query.mock.restore();
  }
});

test("reports missing stations and database failures", async () => {
  const query = mock.method(pg.Pool.prototype, "query", async () => ({ rows: [] }));
  try {
    assert.equal((await GET(request("?lat=21&lon=-158"))).status, 404);
  } finally {
    query.mock.restore();
  }
  const failure = mock.method(pg.Pool.prototype, "query", async () => { throw new Error("offline"); });
  const log = mock.method(console, "error", () => {});
  try {
    assert.equal((await GET(request("?lat=21&lon=-158"))).status, 500);
    assert.equal(log.mock.callCount(), 1);
  } finally {
    failure.mock.restore();
    log.mock.restore();
  }
});
