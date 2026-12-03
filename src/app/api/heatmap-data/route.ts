import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function GET(request: NextRequest) {
  const latitudes = request.nextUrl.searchParams.getAll("lat");
  const longitudes = request.nextUrl.searchParams.getAll("lon");
  const filtered = latitudes.length > 0 || longitudes.length > 0;
  let coordinates: [number, number] | undefined;

  if (filtered) {
    const latitude = Number(latitudes[0]);
    const longitude = Number(longitudes[0]);
    if (
      latitudes.length !== 1 ||
      longitudes.length !== 1 ||
      !latitudes[0].trim() ||
      !longitudes[0].trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      return NextResponse.json(
        { error: "Provide one valid lat and lon coordinate." },
        { status: 400 }
      );
    }
    coordinates = [latitude, longitude];
  }

  try {
    const result = await pool.query(
      `SELECT
        depth_m,
        grid_latitude,
        grid_longitude,
        n_profiles,
        temperature_c_mean,
        salinity_psu_mean${filtered ? ", period, sound_speed_m_s_mean" : ""}
      FROM heatmap_cells${
        filtered
          ? " WHERE grid_latitude = $1 AND grid_longitude = $2 ORDER BY depth_m, period"
          : ""
      }`,
      coordinates
    );

    if (filtered) return NextResponse.json(result.rows);

    const rows = result.rows.map((row) => ({
      depth_m: row.depth_m,
      grid_latitude: row.grid_latitude,
      grid_longitude: row.grid_longitude,
      n_profiles: row.n_profiles,
      temperature_c_mean: row.temperature_c_mean,
      salinity_psu_mean: row.salinity_psu_mean,
    }));

    return NextResponse.json(rows);
  } catch (error) {
    console.error("Error fetching heatmap data:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to fetch data",
      },
      { status: 500 }
    );
  }
}
