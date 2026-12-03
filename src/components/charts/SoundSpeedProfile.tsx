
'use client';

// This tells Next.js that this component runs in the browser.
// We need this because Plotly creates interactive graphs.

import dynamic from 'next/dynamic';
import { memo, useRef, type MouseEvent } from 'react';

// This imports Plotly dynamically and prevents it from rendering on the server.
// Plotly needs the browser to work properly.
const Plot = dynamic(() => import('react-plotly.js'), {
  ssr: false,
});

// This defines the structure of one measurement.
// Each measurement contains a depth in meters and a sound speed in meters per second.
export type SoundSpeedPoint = {
  depthM: number;
  soundSpeedMS: number;
};

// This tells the component to expect an array of sound speed measurements.
type SoundSpeedProfileProps = {
  measurements: SoundSpeedPoint[];
};

// These values let us translate the measurements into screen positions.
type PlotAxis = {
  l2p: (value: number) => number;
  _offset: number;
};

type PlotGraph = HTMLDivElement & {
  _fullLayout?: {
    xaxis?: PlotAxis;
    yaxis?: PlotAxis;
  };
};

// This is the main Sound Speed Profile component.
// It receives the measurements and uses them to create the graph.
function SoundSpeedProfile({
  measurements,
}: SoundSpeedProfileProps) {

  // References for our small custom hover information box.
  const graphRef = useRef<PlotGraph | null>(null);
  const hoverBoxRef = useRef<HTMLDivElement>(null);
  const hoverSpeedRef = useRef<HTMLSpanElement>(null);
  const hoverDepthRef = useRef<HTMLSpanElement>(null);

  // First, we filter out any measurements that have invalid numerical values.
  // Then we sort the remaining measurements by depth, from shallowest to deepest.
  // This ensures the line connects the measurements in the correct order.
  const points = measurements
    .filter(
      (point) =>
        Number.isFinite(point.depthM) &&
        Number.isFinite(point.soundSpeedMS)
    )
    .sort((a, b) => a.depthM - b.depthM);

  const hideHoverBox = () => {
    if (hoverBoxRef.current) {
      hoverBoxRef.current.style.display = 'none';
    }
  };

  // Look for a real measurement close to the cursor, instead of keeping
  // Plotly's last hover event visible after the mouse moves away.
  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    const graph = graphRef.current;
    const xaxis = graph?._fullLayout?.xaxis;
    const yaxis = graph?._fullLayout?.yaxis;

    if (
      !graph ||
      !xaxis ||
      !yaxis ||
      typeof xaxis.l2p !== 'function' ||
      typeof yaxis.l2p !== 'function'
    ) {
      hideHoverBox();
      return;
    }

    const rect = graph.getBoundingClientRect();

    if (!rect.width || !rect.height) {
      hideHoverBox();
      return;
    }

    // Convert mouse coordinates to Plotly graph pixels.
    const mouseX =
      (event.clientX - rect.left) * graph.clientWidth / rect.width;

    const mouseY =
      (event.clientY - rect.top) * graph.clientHeight / rect.height;

    // Only show data when the cursor is within 10 pixels of a measurement.
    let nearest: SoundSpeedPoint | null = null;
    let closestDistanceSquared = 10 * 10;

    for (const point of points) {
      const pointX =
        xaxis.l2p(point.soundSpeedMS) + xaxis._offset;

      const pointY =
        yaxis.l2p(point.depthM) + yaxis._offset;

      const distanceSquared =
        (mouseX - pointX) ** 2 +
        (mouseY - pointY) ** 2;

      if (distanceSquared <= closestDistanceSquared) {
        closestDistanceSquared = distanceSquared;
        nearest = point;
      }
    }

    // Hide the box if the cursor is not close enough to the line.
    if (!nearest) {
      hideHoverBox();
      return;
    }

    // Update the box with the closest actual measurement.
    if (
      hoverBoxRef.current &&
      hoverSpeedRef.current &&
      hoverDepthRef.current
    ) {
      hoverSpeedRef.current.textContent =
        nearest.soundSpeedMS.toFixed(2);

      hoverDepthRef.current.textContent =
        nearest.depthM.toFixed(1);

      hoverBoxRef.current.style.display = 'block';
    }
  };

  return (
    // The relative positioning lets us keep the hover box inside this container.
    <div
      className="relative h-[303px] w-full overflow-hidden rounded-lg border border-white/20 bg-slate-950/90"
      onMouseMove={handleMouseMove}
      onMouseLeave={hideHoverBox}
    >

      {/* This displays the title at the top of the graph. */}
      <h2 className="p-3 text-center text-sm font-semibold text-white">
        Sound Speed Profile
      </h2>

      {/* If there are no valid measurements, we display a message instead of an empty graph. */}
      {points.length === 0 ? (
        <p className="p-4 text-center text-sm text-gray-300">
          No station profile loaded.
        </p>
      ) : (
        <>
          {/* This is the Plotly graph that displays the sound speed profile. */}
          <Plot
            data={[
              {
                // The X-axis represents sound speed in meters per second.
                x: points.map((point) => point.soundSpeedMS),

                // The Y-axis represents ocean depth in meters.
                y: points.map((point) => point.depthM),

                // We use a scatter plot with lines to connect the measurements.
                type: 'scatter',
                mode: 'lines+markers',

                // These settings make the profile line cyan and 3 pixels thick.
                line: {
                  color: '#22d3ee',
                  width: 3,
                },

                // Our custom box handles hover values, not Plotly's popup.
                hoverinfo: 'skip',
              },
            ]}

            // Keep the graph element so we can locate the points accurately.
            onInitialized={(_, graphDiv) => {
              graphRef.current = graphDiv as PlotGraph;
            }}

            onUpdate={(_, graphDiv) => {
              graphRef.current = graphDiv as PlotGraph;
            }}

            // These are the appearance and layout settings for the graph.
            layout={{
              // This allows Plotly to adjust the graph to its container.
              autosize: true,

              // Disable dragging to zoom or pan.
              dragmode: false,

              // Our custom box handles proximity instead of Plotly hover.
              hovermode: false,

              // These make the graph background transparent.
              paper_bgcolor: 'rgba(0,0,0,0)',
              plot_bgcolor: 'rgba(0,0,0,0)',

              // This makes the graph's text light-colored so it is visible.
              font: { color: '#e2e8f0' },

              // These control the spacing around the graph.
              margin: { l: 65, r: 15, t: 65, b: 20 },

              // We don't need a legend because there is only one line.
              showlegend: false,

              // This configures the X-axis with a title and grid lines.
              xaxis: {
                title: { text: 'Sound Speed (m/s)' },
                side: 'top',
                gridcolor: '#334155',

                // Prevent zooming or panning on the X-axis.
                fixedrange: true,
              },

              // This configures the Y-axis to represent ocean depth.
              // Reversing the axis puts the surface at the top
              // and deeper measurements toward the bottom.
              yaxis: {
                title: { text: 'Depth (m)' },
                autorange: 'reversed',
                gridcolor: '#334155',

                // Prevent zooming or panning on the Y-axis.
                fixedrange: true,
              },
            }}

            // These settings make the graph responsive and hide Plotly's toolbar.
            config={{
              responsive: true,
              displayModeBar: false,

              // Disable scroll-wheel and double-click zooming.
              scrollZoom: false,
              doubleClick: false,
            }}

            // I adjusted the graph's dimensions to fit inside the SSP container.
            style={{ width: '100%', height: '248px' }}
          />

          {/* Small hover information box that stays inside the container. */}
          <div
            ref={hoverBoxRef}
            className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-[170px] rounded border border-slate-600 bg-slate-900 px-2 py-1 text-slate-100 shadow-lg"
            style={{
              display: 'none',
              fontSize: '11px',
              lineHeight: '16px',
            }}
          >
            <div className="whitespace-nowrap">
              Speed: <span ref={hoverSpeedRef}></span> m/s
            </div>
            <div className="whitespace-nowrap">
              Depth: <span ref={hoverDepthRef}></span> m
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// memo helps prevent unnecessary re-rendering when the component's props haven't changed.
export default memo(SoundSpeedProfile);
