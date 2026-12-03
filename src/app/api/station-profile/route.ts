import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function GET(request: NextRequest) {
  const latitudes = request.nextUrl.searchParams.getAll("lat");
  const longitudes = request.nextUrl.searchParams.getAll("lon");
  const latitude = Number(latitudes[0]);
  const longitude = Number(longitudes[0]);
  if (
    latitudes.length !== 1 || longitudes.length !== 1 ||
    !latitudes[0].trim() || !longitudes[0].trim() ||
    !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) || Math.abs(longitude) > 180
  ) {
    return NextResponse.json({ error: "Provide one valid lat and lon coordinate." }, { status: 400 });
  }

  try {
    const result = await pool.query<{
      profile_id: number;
      latitude: number;
      longitude: number;
      year: number;
      month: number;
      day: number;
      depth_m: number;
      sound_speed_m_s: number;
    }>(
      `WITH cell AS (
        SELECT DISTINCT grid_lat_min, grid_lon_min
        FROM heatmap_cells
        WHERE grid_latitude = $1 AND grid_longitude = $2
      ), selected_station AS (
        SELECT s.profile_id, s.latitude, s.longitude, s.year, s.month, s.day
        FROM stations s
        JOIN cell c ON s.latitude >= c.grid_lat_min AND s.latitude < c.grid_lat_min + 0.25
                   AND s.longitude >= c.grid_lon_min AND s.longitude < c.grid_lon_min + 0.25
        JOIN LATERAL (
          SELECT m.depth_m
          FROM measurements m
          WHERE m.profile_id = s.profile_id
            AND m.depth_m >= 0 AND m.depth_m < 'Infinity'::float8
            AND m.sound_speed_m_s > 0 AND m.sound_speed_m_s < 'Infinity'::float8
          ORDER BY m.depth_m
          LIMIT 1
        ) shallowest ON true
        ORDER BY shallowest.depth_m ASC, s.year DESC, s.month DESC,
                 s.day DESC, s.time_utc_hours DESC, s.profile_id DESC
        LIMIT 1
      )
      SELECT s.profile_id, s.latitude, s.longitude, s.year, s.month, s.day,
             m.depth_m, m.sound_speed_m_s
      FROM selected_station s
      JOIN measurements m ON m.profile_id = s.profile_id
      WHERE m.depth_m >= 0 AND m.depth_m < 'Infinity'::float8
        AND m.sound_speed_m_s > 0 AND m.sound_speed_m_s < 'Infinity'::float8
      ORDER BY m.depth_m`,
      [latitude, longitude]
    );

    if (result.rows.length === 0) {
      return NextResponse.json({ error: "No station profile found in this grid cell." }, { status: 404 });
    }

    const station = result.rows[0];
    return NextResponse.json({
      station: {
        profileId: station.profile_id,
        latitude: station.latitude,
        longitude: station.longitude,
        year: station.year,
        month: station.month,
        day: station.day,
      },
      measurements: result.rows.map((row) => ({
        depthM: row.depth_m,
        soundSpeedMS: row.sound_speed_m_s,
      })),
    });
  } catch (error) {
    console.error("Error fetching station profile:", error);
    return NextResponse.json({ error: "Failed to fetch station profile." }, { status: 500 });
  }
}
