
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Data, Layout } from "plotly.js-dist-min";

const FEATURES = {
  temperature: {
    label: "Temperature",
    units: "°C",
    heatmapColumn: "temperature_c_mean",
  },
  salinity: {
    label: "Salinity",
    units: "PSU",
    heatmapColumn: "salinity_psu_mean",
  },
  depth: {
    label: "Depth",
    units: "m",
    heatmapColumn: "depth_m",
  },
} as const;

const REQUIRED_COLUMNS = [
  "grid_latitude",
  "grid_longitude",
  "temperature_c_mean",
  "salinity_psu_mean",
  "depth_m",
  "n_profiles",
] as const;

type FeatureKey = keyof typeof FEATURES;
type HeatmapRow = Record<string, string | number>;

interface Cell {
  key: string;
  latitude: number;
  longitude: number;
  sums: Record<FeatureKey, number>;
  weights: Record<FeatureKey, number>;
  profileCount: number;
  minimumDepth: number;
  maximumDepth: number;
}

function asFiniteNumber(value: string | number | undefined): number | null {
  if (value == null) return null;
  const stringValue = String(value).trim();
  if (stringValue === "") return null;
  const number = Number(stringValue);
  return Number.isFinite(number) ? number : null;
}

const KEYS = Object.keys(FEATURES) as FeatureKey[];

function colorScaleForFeature(featureKey: FeatureKey): [number, string][] {
  if (featureKey === "temperature") return [
    [0.00, "#fff1f2"],
    [0.20, "#fecdd3"],
    [0.40, "#fda4af"],
    [0.60, "#fb7185"],
    [0.80, "#f43f5e"],
    [1.00, "#be123c"],
  ];

  if (featureKey === "salinity") return [
    [0.00, "#fffde7"],
    [0.20, "#fff9c4"],
    [0.40, "#fff176"],
    [0.60, "#ffee32"],
    [0.80, "#ffe600"],
    [1.00, "#e1b800"],
  ];

  return [
    [0.00, "#eff6ff"],
    [0.20, "#bfdbfe"],
    [0.40, "#93c5fd"],
    [0.60, "#60a5fa"],
    [0.80, "#2563eb"],
    [1.00, "#1e3a8a"],
  ];
}

// Approximate traditional red/yellow/blue paint mixing using eight anchor colors.
// Temperature = red, salinity = yellow, and depth = blue.
function mixPaintColors(
  temperature: number,
  salinity: number,
  depth: number
): [number, number, number] {
  const corners: [number, number, number][] = [
    [255, 255, 255], // No pigments
    [255, 220, 25],  // Yellow = salinity
    [255, 20, 55],   // Red = temperature (made stronger)
    [255, 110, 0],   // Yellow + red = stronger orange
    [30, 89, 220],   // Blue = depth
    [30, 143, 61],   // Yellow + blue = green
    [145, 55, 165],  // Red + blue = stronger purple
    [95, 70, 55],    // All three = brown
  ];

  // Slightly boost temperature so the red shows up more.
  const boostedTemperature = Math.min(1, Math.pow(temperature, 0.82) * 1.08);

  // Order matters here:
  // 0 = salinity (yellow)
  // 1 = temperature (red)
  // 2 = depth (blue)
  const amounts = [salinity, boostedTemperature, depth];

  const rgb = [0, 0, 0];

  for (let corner = 0; corner < 8; corner++) {
    let weight = 1;

    for (let pigment = 0; pigment < 3; pigment++) {
      const amount = amounts[pigment];
      weight *= (corner & (1 << pigment)) ? amount : 1 - amount;
    }

    for (let channel = 0; channel < 3; channel++) {
      rgb[channel] += corners[corner][channel] * weight;
    }
  }

  return rgb.map(channel => Math.round(channel)) as [number, number, number];
}

async function fetchDataFromPostgres(): Promise<HeatmapRow[]> {
  try {
    const response = await fetch("/api/heatmap-data");
    if (!response.ok) {
      throw new Error(`Failed to fetch data: ${response.statusText}`);
    }
    return await response.json();
  } catch (error) {
    throw new Error(
      `Could not fetch data from database: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}

export default function HawaiiMap() {
  const [rows, setRows] = useState<HeatmapRow[]>([]);
  const [selected, setSelected] = useState<FeatureKey[]>(KEYS);
  const router = useRouter();
  const [status, setStatus] = useState("Loading data from database...");
  const mapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      try {
        const data = await fetchDataFromPostgres();
        if (cancelled) return;

        const missingColumns = REQUIRED_COLUMNS.filter(
          (column) =>
            !data.some(
              (row) =>
                row[column] !== undefined &&
                row[column] !== null &&
                row[column] !== ""
            )
        );

        if (missingColumns.length > 0) {
          setRows([]);
          setStatus(
            `Data is missing required columns: ${missingColumns.join(", ")}`
          );
          return;
        }

        setRows(data);
        setStatus(`${data.length.toLocaleString()} rows loaded from database.`);
      } catch (error) {
        if (!cancelled) {
          setRows([]);
          setStatus(
            error instanceof Error ? error.message : "Failed to load data"
          );
        }
      }
    }

    void loadData();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let detach: (() => void) | undefined;
    const map = mapRef.current;

    async function renderMap() {
      const Plotly = await import("plotly.js-dist-min");
      if (cancelled || !map || !rows.length) return;

      const cells = new Map<string, Cell>();

      for (const row of rows) {
        const latitude = asFiniteNumber(row.grid_latitude);
        const longitude = asFiniteNumber(row.grid_longitude);
        if (latitude == null || longitude == null) continue;

        const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;

        if (!cells.has(key)) cells.set(key, {
          key, latitude, longitude,
          sums: { temperature: 0, salinity: 0, depth: 0 },
          weights: { temperature: 0, salinity: 0, depth: 0 },
          profileCount: 0, minimumDepth: Infinity, maximumDepth: -Infinity,
        });

        const cell = cells.get(key)!;
        const weight = Math.max(1, asFiniteNumber(row.n_profiles) ?? 1);

        for (const k of KEYS) {
          const value = asFiniteNumber(row[FEATURES[k].heatmapColumn]);
          if (value == null) continue;

          cell.sums[k] += value * weight;
          cell.weights[k] += weight;
        }

        cell.profileCount += weight;

        const depth = asFiniteNumber(row.depth_m);
        if (depth != null) {
          cell.minimumDepth = Math.min(cell.minimumDepth, depth);
          cell.maximumDepth = Math.max(cell.maximumDepth, depth);
        }
      }

      const points = [...cells.values()];
      if (!points.length) return;

      const xs = [...new Set(points.map(c => c.longitude))].sort((a,b) => a-b);
      const ys = [...new Set(points.map(c => c.latitude))].sort((a,b) => a-b);
      const value = (c: Cell, k: FeatureKey) => c.weights[k]
        ? c.sums[k] / c.weights[k]
        : null;

      // Prepare one numeric grid per selected variable, keeping the original interpolation.
      type FeatureGrid = {
        z: (number | null)[][];
        low: number;
        high: number;
      };

      const featureGrids: Partial<Record<FeatureKey, FeatureGrid>> = {};

      for (const featureKey of selected) {
        const measured = ys.map(y => xs.map(x => {
          const c = cells.get(`${y.toFixed(5)},${x.toFixed(5)}`);
          return c ? value(c, featureKey) : null;
        }));

        // Preserve the central-80%-salinity contrast improvement.
        const measuredValues = measured.flat()
          .filter((n): n is number => n !== null)
          .sort((a, b) => a - b);

        if (measuredValues.length === 0) continue;

        const useContrast = featureKey === "salinity" && measuredValues.length > 1;
        const lowIndex = useContrast
          ? Math.floor((measuredValues.length - 1) * 0.10)
          : 0;
        const highIndex = useContrast
          ? Math.floor((measuredValues.length - 1) * 0.90)
          : measuredValues.length - 1;

        const low = measuredValues[lowIndex];
        const high = measuredValues[highIndex];

        const z = measured.map((row, j) => row.map((v, i) => {
          if (v !== null) return v;

          if (
            i === 0 || j === 0 ||
            i === xs.length - 1 || j === ys.length - 1
          ) return null;

          if (
            !row.slice(0, i).some(n => n !== null) ||
            !row.slice(i + 1).some(n => n !== null) ||
            !measured.slice(0, j).some(r => r[i] !== null) ||
            !measured.slice(j + 1).some(r => r[i] !== null)
          ) return null;

          let sum = 0;
          let weights = 0;
          let count = 0;

          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const sample = measured[j + dy]?.[i + dx];

              if (sample == null || (dx === 0 && dy === 0)) continue;

              const lon = (xs[i + dx] - xs[i]) *
                Math.cos(ys[j] * Math.PI / 180);
              const lat = ys[j + dy] - ys[j];
              const weight = 1 / (lon * lon + lat * lat);

              sum += sample * weight;
              weights += weight;
              count++;
            }
          }

          return count >= 3 ? sum / weights : null;
        }));

        featureGrids[featureKey] = { z, low, high };
      }

      // Only one variable: preserve the original full-color heatmap.
      // Multiple variables: calculate a single RGB image so colors mix like paint.
      const heatmaps: Data[] = [];

      if (selected.length === 1) {
        const featureKey = selected[0];
        const grid = featureGrids[featureKey];

        if (grid) {
          heatmaps.push({
            type: "heatmap",
            x: xs,
            y: ys,
            z: grid.z,
            zsmooth: "best",
            connectgaps: false,
            hoverinfo: "skip",
            colorscale: colorScaleForFeature(featureKey),
            zmin: grid.low,
            zmax: grid.high,
            colorbar: {
              title: {
                text: `${FEATURES[featureKey].label} (${FEATURES[featureKey].units})`,
              },
              thickness: 16,
              len: 0.75,
              y: 0.5,
            },
          } as Data);
        }
      } else if (selected.length > 1) {
        // Use a finer pixel grid to smoothly blend the measured values.
        const subdivisions = 6;
        const imageWidth = (xs.length - 1) * subdivisions + 1;
        const imageHeight = (ys.length - 1) * subdivisions + 1;

        // Bilinear interpolation, without painting across original missing-data cells.
        const sampleGrid = (
          grid: (number | null)[][],
          row: number,
          col: number
        ): number | null => {
          if (grid[Math.round(row)]?.[Math.round(col)] == null) {
  let nearest: number | null = null;
  let bestDistance = Infinity;

  const centerRow = Math.round(row);
  const centerCol = Math.round(col);

  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const sample = grid[centerRow + dr]?.[centerCol + dc];

      if (sample == null) continue;

      const distance =
        (centerRow + dr - row) ** 2 +
        (centerCol + dc - col) ** 2;

      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = sample;
      }
    }
  }

  return nearest;
}

          const r0 = Math.floor(row);
          const c0 = Math.floor(col);
          const r1 = Math.min(r0 + 1, grid.length - 1);
          const c1 = Math.min(c0 + 1, grid[0].length - 1);
          const ry = row - r0;
          const cx = col - c0;

          const neighbors: [number, number, number][] = [
            [r0, c0, (1 - ry) * (1 - cx)],
            [r0, c1, (1 - ry) * cx],
            [r1, c0, ry * (1 - cx)],
            [r1, c1, ry * cx],
          ];

          let sum = 0;
          let total = 0;

          for (const [r, c, weight] of neighbors) {
            const v = grid[r]?.[c];
            if (v == null) continue;

            sum += v * weight;
            total += weight;
          }

          return total > 0 ? sum / total : null;
        };

        const pigmentAmount = (
          featureKey: FeatureKey,
          row: number,
          col: number
        ): number | null => {
          if (!selected.includes(featureKey)) return 0;

          const grid = featureGrids[featureKey];
          if (!grid) return null;

          const measuredValue = sampleGrid(grid.z, row, col);
          if (measuredValue == null) return null;
          if (grid.high <= grid.low) return 0.5;

          return Math.max(
            0,
            Math.min(1, (measuredValue - grid.low) / (grid.high - grid.low))
          );
        };

        const mixedPixels: number[][][] = [];

        for (let row = 0; row < imageHeight; row++) {
          const pixelRow: number[][] = [];

          for (let col = 0; col < imageWidth; col++) {
            const y = row / subdivisions;
            const x = col / subdivisions;

            const t = pigmentAmount("temperature", y, x);
            const s = pigmentAmount("salinity", y, x);
            const d = pigmentAmount("depth", y, x);

            if (t == null || s == null || d == null) {
              pixelRow.push([255, 255, 255, 0]);
            } else {
              pixelRow.push([...mixPaintColors(t, s, d), 255]);
            }
          }

          mixedPixels.push(pixelRow);
        }

        heatmaps.push({
          type: "image",
          z: mixedPixels,
          colormodel: "rgba256",
          x0: xs[0],
          y0: ys[0],
          dx: (xs[xs.length - 1] - xs[0]) / (imageWidth - 1),
          dy: (ys[ys.length - 1] - ys[0]) / (imageHeight - 1),
          hoverinfo: "skip",
        } as unknown as Data);

        // The image trace does not create its own colorbars.
        // Transparent traces keep each selected variable's numeric color legend.
        for (const [index, featureKey] of selected.entries()) {
          const grid = featureGrids[featureKey];
          if (!grid) continue;

          heatmaps.push({
            type: "heatmap",
            x: xs,
            y: ys,
            z: grid.z,
            colorscale: colorScaleForFeature(featureKey),
            zmin: grid.low,
            zmax: grid.high,
            opacity: 0,
            hoverinfo: "skip",
            colorbar: {
              title: {
                text: `${FEATURES[featureKey].label} (${FEATURES[featureKey].units})`,
              },
              thickness: 16,
              len: 0.75 / selected.length,
              y: 1 - (index + 0.5) / selected.length,
            },
          } as Data);
        }
      }

      const markers: Data = {
        type: "scatter", mode: "markers",
        x: points.map(c => c.longitude),
        y: points.map(c => c.latitude),
        marker: {
          size: 6,
          color: "#0b0b0b",
          opacity: 0.95,
          line: { color: "#000000", width: 0.5 },
        },
        text: points.map(c => [
          `Grid: ${c.latitude}, ${c.longitude}`,
          ...selected.map(k => {
            const v = value(c,k);
            return `${FEATURES[k].label}: ${v == null ? "Unavailable" : `${v.toFixed(3)} ${FEATURES[k].units}`}`;
          }),
          ...(selected.includes("depth") && Number.isFinite(c.minimumDepth) ? [`Depth range: ${c.minimumDepth}–${c.maximumDepth} m`] : []),
          "Click to open sound speed simulator",
        ].join("<br>")),
        hovertemplate: "%{text}<extra></extra>",
      };

      // GSHHG intermediate-resolution coastline polygons (embedded locally).
      const islands: number[][][] = [
        [[-155.7869,18.99817],[-155.78802,19.0],[-155.88097,19.03508],[-155.91096,19.08508],[-155.92078,19.13669],[-155.88933,19.3465],[-155.93097,19.46133],[-155.92256,19.47823],[-155.95351,19.48839],[-155.97749,19.60528],[-155.99641,19.64061],[-155.83116,19.98367],[-155.82466,20.03458],[-155.88547,20.10808],[-155.88943,20.25572],[-155.85339,20.27278],[-155.75833,20.24266],[-155.72919,20.20506],[-155.59755,20.12483],[-155.55342,20.13144],[-155.43419,20.09372],[-155.21014,19.975],[-155.08441,19.85355],[-155.0878,19.72997],[-155.00504,19.73822],[-154.97911,19.6897],[-154.98152,19.63897],[-154.94672,19.62414],[-154.94594,19.60419],[-154.90575,19.57056],[-154.80576,19.51913],[-154.82603,19.4722],[-154.97772,19.34642],[-155.19331,19.25594],[-155.26344,19.27172],[-155.29433,19.26395],[-155.44986,19.14999],[-155.50566,19.13661],[-155.55597,19.07967],[-155.60049,18.97028],[-155.62106,18.9698],[-155.67534,18.91306],[-155.7173,18.96194],[-155.7869,18.99817]],
        [[-156.00058,20.69817],[-156.00085,20.69747],[-156.04973,20.65436],[-156.08359,20.65408],[-156.14194,20.62072],[-156.20108,20.63092],[-156.30438,20.58669],[-156.41566,20.58575],[-156.44539,20.60678],[-156.46686,20.78416],[-156.50441,20.79977],[-156.54216,20.77824],[-156.62802,20.81272],[-156.69147,20.88611],[-156.70103,20.93317],[-156.68436,20.98133],[-156.64197,21.02731],[-156.59056,21.03347],[-156.52946,20.98958],[-156.47719,20.89919],[-156.33414,20.94994],[-156.24281,20.94053],[-156.16728,20.86889],[-156.133,20.86288],[-156.11484,20.82994],[-156.08917,20.83319],[-156.00288,20.79697],[-155.97966,20.76897],[-156.00058,20.69817]],
        [[-158.0,21.31392],[-158.00592,21.3127],[-158.11162,21.30014],[-158.1373,21.36825],[-158.17892,21.40402],[-158.19238,21.44753],[-158.23259,21.48409],[-158.23244,21.53647],[-158.28271,21.57709],[-157.9843,21.71469],[-157.96703,21.71214],[-157.91428,21.64972],[-157.9201,21.62825],[-157.87572,21.55894],[-157.85403,21.55961],[-157.83502,21.5106],[-157.842,21.46411],[-157.81664,21.41322],[-157.76169,21.43631],[-157.78163,21.41322],[-157.76169,21.43631],[-157.78011,21.44658],[-157.77519,21.45894],[-157.72319,21.46153],[-157.74422,21.4157],[-157.71046,21.38864],[-157.69592,21.33639],[-157.64908,21.31055],[-157.698,21.26242],[-157.71153,21.26103],[-157.72627,21.28505],[-157.81403,21.25569],[-157.87103,21.29825],[-157.8683,21.31161],[-157.89241,21.31642],[-157.89348,21.33316],[-157.92677,21.31147],[-157.96249,21.32036],[-157.9693,21.35252],[-157.94469,21.35414],[-157.93742,21.37642],[-157.9659,21.38922],[-157.97238,21.37061],[-157.99361,21.38622],[-157.97331,21.34308],[-158.02097,21.37492],[-158.02174,21.36097],[-157.97427,21.33752],[-157.97437,21.32106],[-158.0,21.31392]],
        [[-159.7722,21.99722],[-159.77222,22.0],[-159.79047,22.02827],[-159.78629,22.0658],[-159.74715,22.10083],[-159.72548,22.15164],[-159.66919,22.17039],[-159.58336,22.22705],[-159.5067,22.20541],[-159.48839,22.23209],[-159.42921,22.21956],[-159.4034,22.23875],[-159.29631,22.14914],[-159.29625,22.11166],[-159.33708,22.0475],[-159.33244,21.96044],[-159.37619,21.95047],[-159.34816,21.93883],[-159.44592,21.86891],[-159.57709,21.89288],[-159.59399,21.90825],[-159.60605,21.893],[-159.66814,21.95277],[-159.76064,21.97989],[-159.7722,21.99722]],
        [[-157.0,21.07933],[-157.00192,21.07828],[-157.09802,21.10661],[-157.24747,21.08823],[-157.31416,21.10414],[-157.29425,21.14594],[-157.25778,21.2265],[-157.20273,21.22053],[-157.18913,21.20558],[-157.00006,21.18256],[-156.97456,21.21958],[-156.94498,21.17706],[-156.90337,21.16577],[-156.76848,21.17995],[-156.71019,21.10689],[-156.85049,21.05003],[-157.0,21.07933]],
        [[-157.00101,20.84148],[-157.00258,20.84389],[-157.05302,20.87442],[-157.05817,20.91628],[-157.02621,20.93158],[-156.93817,20.92833],[-156.88217,20.90839],[-156.82108,20.84883],[-156.80661,20.8135],[-156.83922,20.76334],[-156.8918,20.73669],[-156.96556,20.73505],[-156.98662,20.76105],[-157.00101,20.84148]],
        [[-160.08102,21.99897],[-160.07617,22.0],[-160.05081,21.98178],[-160.07851,21.9445],[-160.07372,21.89542],[-160.15848,21.86322],[-160.18916,21.95027],[-160.11302,21.99394],[-160.08102,21.99897]],
        [[-156.61525,20.59064],[-156.61458,20.59125],[-156.57761,20.61005],[-156.55222,20.59825],[-156.53844,20.57317],[-156.55502,20.54053],[-156.53511,20.54164],[-156.5343,20.5298],[-156.54697,20.51649],[-156.58817,20.51164],[-156.60144,20.52725],[-156.6828,20.50853],[-156.70334,20.52919],[-156.69641,20.54453],[-156.61525,20.59064]],
        [[-157.88637,21.30203],[-157.88594,21.31467],[-157.87138,21.30083],[-157.88637,21.30203]],
        [[-157.96252,21.37336],[-157.96141,21.37428],[-157.95016,21.36836],[-157.96716,21.35648],[-157.96252,21.37336]],
        [[-160.09134,22.01522],[-160.09277,22.01469],[-160.10316,22.01261],[-160.10252,22.02736],[-160.09134,22.01522]],
        [[-160.54463,21.66031],[-160.54276,21.66233],[-160.54016,21.64995],[-160.54463,21.66031]]
      ];

      const land: Data[] = islands.map(poly => {
        const closed = [...poly, poly[0]];
        return {
          type: "scatter",
          mode: "lines",
          x: closed.map(p=>p[0]),
          y: closed.map(p=>p[1]),
          fill: "toself",
          fillcolor: "#2a2a2a",
          line: { color: "#111111", width: 1.2 },
          hoverinfo: "skip",
          showlegend: false,
        } as Data;
      });

      // Define the maximum boundaries of the map.
      const minLon = xs[0] - 0.125;
      const maxLon = xs[xs.length - 1] + 0.125;
      const minLat = ys[0] - 0.125;
      const maxLat = ys[ys.length - 1] + 0.125;

      const layout: Partial<Layout> = {
        autosize: true,
        showlegend: false,
        dragmode: "pan",
        uirevision: "hawaii-balanced",

        margin: { t: 12, r: 105, b: 48, l: 54 },
        plot_bgcolor: "#ffffff",

        xaxis: {
          range: [minLon, maxLon],
          showgrid: false,
          constrain: "range",
          title: { text: "Longitude" },
        },

        yaxis: {
          range: [minLat, maxLat],
          showgrid: false,
          scaleanchor: "x",
          scaleratio: 1 / Math.cos(21 * Math.PI / 180),
          constrain: "range",
          title: { text: "Latitude" },
        },
      };

      await Plotly.react(map, [...heatmaps, ...land, markers], layout, {
        responsive: true,
        displaylogo: false,
        displayModeBar: false,
        scrollZoom: true,
      });

      if (cancelled) return;

      const graph = map as HTMLDivElement & {
        on: (
          name: string,
          handler: (event: {
            points: { curveNumber: number; pointNumber: number }[];
          }) => void
        ) => void;
        removeListener: (
          name: string,
          handler: (event: {
            points: { curveNumber: number; pointNumber: number }[];
          }) => void
        ) => void;
      };

      // Keep the existing functionality for clicking a station.
      const click = (event: {
        points: { curveNumber: number; pointNumber: number }[];
      }) => {
        const hit = event.points.find(
          p => p.curveNumber === heatmaps.length + land.length
        );

        const cell = hit && points[hit.pointNumber];
        if (!cell) return;

        const params = new URLSearchParams({
          lat: String(cell.latitude),
          lon: String(cell.longitude),
        });

        router.push(`/simulator?${params.toString()}`);
      };

      graph.on("plotly_click", click);

      // Resize the map when its container changes size.
      const observer = new ResizeObserver(() => {
        if (cancelled || !map.isConnected || map.getClientRects().length === 0) return;

        void Promise.resolve(Plotly.Plots.resize(map)).catch((error: unknown) => {
          if (!cancelled) {
            setStatus(`Could not resize map: ${error instanceof Error ? error.message : String(error)}`);
          }
        });
      });

      observer.observe(map);

      // Read the current map position after zooming or dragging.
      const plotted = map as HTMLDivElement & {
        _fullLayout?: {
          xaxis?: { range?: number[] };
          yaxis?: { range?: number[] };
        };
      };

      let correctingBounds = false;

      // Adjust a coordinate range without changing its zoom level.
      const clampRange = (
        range: number[],
        min: number,
        max: number
      ): [number, number] => {
        const span = range[1] - range[0];

        if (span >= max - min) return [min, max];

        const start = Math.max(min, Math.min(range[0], max - span));

        return [start, start + span];
      };

      // Keep the map inside our data boundaries.
      const keepMapInBounds = () => {
        if (correctingBounds) return;

        const xRange = plotted._fullLayout?.xaxis?.range;
        const yRange = plotted._fullLayout?.yaxis?.range;

        if (!xRange || !yRange) return;

        const xFixed = clampRange(xRange, minLon, maxLon);
        const yFixed = clampRange(yRange, minLat, maxLat);

        const changed =
          Math.abs(xFixed[0] - xRange[0]) > 1e-7 ||
          Math.abs(xFixed[1] - xRange[1]) > 1e-7 ||
          Math.abs(yFixed[0] - yRange[0]) > 1e-7 ||
          Math.abs(yFixed[1] - yRange[1]) > 1e-7;

        if (!changed) return;

        correctingBounds = true;

        void Plotly.relayout(map, {
          "xaxis.range": xFixed,
          "yaxis.range": yFixed,
        }).finally(() => {
          correctingBounds = false;
        });
      };

      graph.on("plotly_relayout", keepMapInBounds);
      keepMapInBounds();

      // Clean up both features when the component updates or unmounts.
      detach = () => {
        graph.removeListener("plotly_click", click);
        graph.removeListener("plotly_relayout", keepMapInBounds);
        observer.disconnect();
      };

    }

    void renderMap().catch(error => {
  console.error("Hawaii map error:", error);

  if (!cancelled) {
    setStatus(`Could not render map: ${String(error)}`);
  }
});

    return () => {
      cancelled = true;
      detach?.();
    };
  }, [selected, rows, router]);

  useEffect(
    () => () => {
      const map = mapRef.current;
      if (map) {
        void import("plotly.js-dist-min").then((Plotly) => Plotly.purge(map));
      }
    },
    []
  );

  return (
    <section className="mx-auto w-full max-w-[920px] space-y-3 bg-white px-4 py-4 text-zinc-900 sm:px-6">
      <h1 className="text-2xl font-semibold">Hawaiʻi Ocean Data</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <fieldset className="flex flex-wrap items-center gap-4">
          <legend className="mb-2 text-sm font-medium">Visible features</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.length === KEYS.length}
              ref={el => { if (el) el.indeterminate = selected.length > 0 && selected.length < KEYS.length; }}
              onChange={e => setSelected(e.target.checked ? [...KEYS] : [])} /> Select all
          </label>
          {KEYS.map(k => <label key={k} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.includes(k)} onChange={e => setSelected(prev => e.target.checked ? [...prev, k] : prev.filter(v => v !== k))} />
            {FEATURES[k].label}
          </label>)}
        </fieldset>
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-sm text-zinc-600">
        <p role="status">{status}</p><p>Click a point to open the sound speed simulator.</p>
      </div>
      <div ref={mapRef} aria-label="Interactive map of gridded Hawaii ocean data" className="aspect-[1.15] w-full rounded-md border border-zinc-200" />
      <p className="text-xs text-zinc-500">Smoothed grid averages across available depths. Coastlines: GSHHG (intermediate resolution). Geographic proportions are preserved approximately at 21° N. Interior gaps may be estimated using inverse distance weighting for display only. Dots represent original database locations; outside coverage remains blank.</p>
    </section>
  );
}
