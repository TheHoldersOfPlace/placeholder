"use client";

import { useEffect, useState } from "react";
import SimulationUI, { type StationProfile } from "./SimulationUI";

function isStationProfile(value: unknown): value is StationProfile {
  if (typeof value !== "object" || value === null || !("station" in value) || !("measurements" in value)) return false;
  const { station, measurements } = value;
  return typeof station === "object" && station !== null &&
    "profileId" in station && typeof station.profileId === "number" && Number.isFinite(station.profileId) &&
    Array.isArray(measurements) && measurements.length > 0 &&
    measurements.every((point) =>
      point !== null && typeof point === "object" &&
      typeof point.depthM === "number" && Number.isFinite(point.depthM) && point.depthM >= 0 &&
      typeof point.soundSpeedMS === "number" && Number.isFinite(point.soundSpeedMS) && point.soundSpeedMS > 0
    );
}

export default function StationSimulation({ locationQuery }: { locationQuery: string }) {
  const [profile, setProfile] = useState<StationProfile | null>(null);
  const [status, setStatus] = useState(locationQuery ? "Loading station profile..." : "");

  useEffect(() => {
    if (!locationQuery) return;
    const controller = new AbortController();
    async function loadProfile() {
      try {
        const response = await fetch(`/api/station-profile?${locationQuery}`, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404
            ? "No station profile found in this grid cell."
            : `Could not load station profile (${response.status}).`);
        }
        const data: unknown = await response.json();
        if (!isStationProfile(data)) throw new Error("The station profile response is invalid.");
        if (controller.signal.aborted) return;
        setProfile(data);
        const shallowest = data.measurements[0].depthM;
        setStatus(`Station ${data.station.profileId}${shallowest > 0 ? `: no surface measurement; starting at ${shallowest} m.` : ": starting at 0 m."}`);
      } catch (error) {
        if (!controller.signal.aborted) {
          setStatus(`${error instanceof Error ? error.message : "Could not load station profile."} Showing the default simulation.`);
        }
      }
    }
    void loadProfile();
    return () => controller.abort();
  }, [locationQuery]);

  return (
    <>
      {status && <p className="relative -top-6 text-center" role="status">{status}</p>}
      <SimulationUI key={profile?.station.profileId ?? "default"} profile={profile} />
    </>
  );
}
