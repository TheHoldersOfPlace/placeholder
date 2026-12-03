
'use client' // adding reactivity

import { useState, useEffect } from "react";
import { Card, Col, Form, Row } from "react-bootstrap";
import { useRouter } from "next/navigation";
import SoundSpeedProfile, {
  type SoundSpeedPoint,
} from "@/components/charts/SoundSpeedProfile";
import * as d3 from "d3";

// data inputs; will change later to pipe in from map
let theta = 0.; // launch angle
let z_s = 10; // source depth
let g_t = -2.; // thermocline gradient
let d = 500; // total ocean depth (m)

const EMPTY_MEASUREMENTS: SoundSpeedPoint[] = [];

export type StationProfile = {
    station: { profileId: number };
    measurements: SoundSpeedPoint[];
};
// helper functions

// ui labels and buttons
export default function SimulationUI({ profile = null }: { profile?: StationProfile | null }) {
    const y_height = 300;
    const x_length = 500;

    // updatable variables
    const [time, setTime] = useState(0); // so we can update per-frame
    const [theta, setTheta] = useState(10); // launch angle (degrees)
    const [manualSource, setManualSource] = useState(1500);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const selectedMeasurement = profile?.measurements[selectedIndex];
    const source = selectedMeasurement?.depthM ?? manualSource;
    const sourceTickIndices = profile && profile.measurements.length > 0
        ? Array.from(new Set([
            0,
            ...Array.from({ length: 3 }, (_, index) =>
                Math.round((index + 1) * (profile.measurements.length - 1) / 4)
            ),
            profile.measurements.length - 1,
        ]))
        : [];
    const [thermocline, setThermocline] = useState(-2);
    //const [depth, setDepth] = useState(2500);
    const depth = Math.max(2500, profile?.measurements[profile.measurements.length - 1]?.depthM ?? 0);

    // ui vars
    const x_pad = 50;
    const y_max = y_height - 5;
    const y_min = 10;
    const label_num = 6; // 6 total labels from 0-2500m
    let spacing = (i: number) => {return y_min + i * (y_max-y_min)/(label_num-1)}; // inputs 0-5
    // ^ basically represents ui-space 500m

    // all the math calculation stuff here (i.e. calculating inputs to the ray)
    let angleRad = (theta * Math.PI) / 180; // convert to radians
    let dx = Math.cos(angleRad);
    let dy = Math.sin(angleRad);
    let convertDepth = (m: number) => y_min + (m / depth) * (y_max - y_min);
    let source_coords = {x: x_pad, y: convertDepth(source)}; // coords in ui space
    const surfaceY = convertDepth(0); // water surface

    // reflection
    const hitDistance =
    Math.abs(dy) < 1e-6
        ? -1
        : (surfaceY - source_coords.y) / dy;

    const distanceToSvgEdge = (
        x: number,
        y: number,
        directionX: number,
        directionY: number
    ) => {
        const xDistance = directionX > 0
            ? (x_length - x) / directionX
            : directionX < 0
                ? -x / directionX
                : Infinity;
        const yDistance = directionY > 0
            ? (y_height - y) / directionY
            : directionY < 0
                ? -y / directionY
                : Infinity;
        const distance = Math.min(xDistance, yDistance);

        return {
            x: x + distance * directionX,
            y: y + distance * directionY,
        };
    };

    const initialRayEdge = distanceToSvgEdge(
        source_coords.x,
        source_coords.y,
        dx,
        dy
    );
    const edgeDistance = Math.hypot(
        initialRayEdge.x - source_coords.x,
        initialRayEdge.y - source_coords.y
    );
    const hitsTop =
        dy < 0 && hitDistance >= 0 && hitDistance < edgeDistance;

    const endpoint = hitsTop
    ? { x: source_coords.x + hitDistance * dx, y: surfaceY }
    : initialRayEdge;

    const reflectedEnd = distanceToSvgEdge(endpoint.x, endpoint.y, dx, -dy);

    // circle to show sound speed
    const speed = selectedMeasurement?.soundSpeedMS ?? 1500;
    const xAxisMeters = 2500;
    const scaled_units = x_length/xAxisMeters;
    const circleSpeed = speed * scaled_units;

    const firstSegmentLength = Math.hypot(
    endpoint.x - source_coords.x,
    endpoint.y - source_coords.y
    );

    const secondSegmentLength = hitsTop
        ? Math.hypot(
            reflectedEnd.x - endpoint.x,
            reflectedEnd.y - endpoint.y
        )
        : 0;

    const totalLength = firstSegmentLength + secondSegmentLength;
    const particlePositions = [0, 0.5, 1].map((timeOffset) => {
        const distance = (
            (circleSpeed * (time - timeOffset)) % totalLength + totalLength
        ) % totalLength;

        if (firstSegmentLength > 0 && distance <= firstSegmentLength) {
            const progress = distance / firstSegmentLength;

            return {
                x: source_coords.x + (endpoint.x - source_coords.x) * progress,
                y: source_coords.y + (endpoint.y - source_coords.y) * progress,
            };
        }

        const progress =
            (distance - firstSegmentLength) / secondSegmentLength;

        return {
            x: endpoint.x + (reflectedEnd.x - endpoint.x) * progress,
            y: endpoint.y + (reflectedEnd.y - endpoint.y) * progress,
        };
    });

    // enabling animation with requestAnimationFrame
    useEffect(() => {
        const start = performance.now();
        let frame: number;

        const animate = (now: number) => {
            setTime((now - start) / 1000); // converts from ms
            frame = requestAnimationFrame(animate);
        };

        frame = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(frame);
    }, []);

    // ui / visual formatting here

    return (
        <div id="sim-main" className="absolute left-8 top-[15%] z-10 origin-top-left scale-[1.65]">
            <Row>
                <Col className="relative">
                    {/* Sound speed profile graph */}
                    <div className="absolute left-0 top-4 w-[240px]">
                        <SoundSpeedProfile measurements={profile?.measurements ?? EMPTY_MEASUREMENTS} />
                    </div>

                    {/* Sliders below sound speed profile */}
                    <div className="absolute left-0 top-[320px] w-[320px] origin-top-left scale-[0.606]">
                        <Form>
                            <div className="grid grid-cols-2 gap-4">
                                <Form.Group className="mb-3">
                                    <Form.Label htmlFor="angle" className="d-block">
                                        Launch angle: {theta}°
                                    </Form.Label>
                                    <Form.Range
                                        id="angle"
                                        min={-45}
                                        max={45}
                                        step={1}
                                        value={theta}
                                        className="w-[150px]"
                                        onChange={(event) => setTheta(Number(event.target.value))}
                                    />
                                </Form.Group>

                                <Form.Group className="mb-3">
                                    <Form.Label htmlFor="source" className="d-block whitespace-nowrap">
                                        *Source depth: {source} m
                                    </Form.Label>
                                    {profile ? (
                                        <>
                                            <div className="relative w-[150px]">
                                                <Form.Range
                                                    id="source"
                                                    min={0}
                                                    max={Math.max(profile.measurements.length - 1, 0)}
                                                    step={1}
                                                    value={selectedIndex}
                                                    className="w-full"
                                                    onChange={(event) => setSelectedIndex(Number(event.target.value))}
                                                />
                                                <div className="pointer-events-none absolute inset-x-2 top-7 h-1" aria-hidden="true">
                                                    {sourceTickIndices.map((index) => (
                                                        <span
                                                            key={index}
                                                            className="absolute h-1 w-px -translate-x-1/2 bg-white/70"
                                                            style={{
                                                                left: `${profile.measurements.length > 1
                                                                    ? index / (profile.measurements.length - 1) * 100
                                                                    : 50}%`,
                                                            }}
                                                            title={`${profile.measurements[index].depthM} m`}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                            {selectedMeasurement && (
                                                <span className="text-sm">Sound speed: {selectedMeasurement.soundSpeedMS.toFixed(2)} m/s</span>
                                            )}
                                        </>
                                    ) : (
                                        <Form.Range
                                            id="source"
                                            min={0}
                                            max={depth}
                                            step={10}
                                            value={source}
                                            className="w-[150px]"
                                            onChange={(event) => setManualSource(Number(event.target.value))}
                                        />
                                    )}
                                </Form.Group>
                                <p className="whitespace-nowrap -top-5 relative">
                                    *Source depth is pulled from sound speed profile depth.
                                </p>
                            </div>

                        </Form>
                    </div>
                </Col>

                <Col className="w-170 translate-x-1/3">

                    {/* main simulation ui */}
                    <svg
                        viewBox="0 0 500 300"
                        role="img"
                    >
                        {/* y axis*/}
                        <line
                            x1={x_pad}
                            y1="0"
                            x2={x_pad}
                            y2={y_height}
                            stroke="white"
                            strokeWidth="1"
                        />

                        {/* ray */}
                        <line
                            x1={source_coords.x}
                            y1={source_coords.y}
                            x2={endpoint.x}
                            y2={endpoint.y}
                            stroke="cyan"
                            strokeWidth="1.5"
                        />
                        {/* reflected ray, if any */}
                        {hitsTop && (
                            <line
                                x1={endpoint.x}
                                y1={endpoint.y}
                                x2={reflectedEnd.x}
                                y2={reflectedEnd.y}
                                stroke="cyan"
                                strokeWidth="1.5"
                            />
                        )}

                        {/* Circle for speed */}
                        {particlePositions.map((position, index) => (
                            <circle
                                key={index}
                                cx={position.x}
                                cy={position.y}
                                r="3"
                                fill="red"
                            />
                        ))}
                        {/* axis labels */}
                        {Array.from({ length: label_num }, (_, i) => (
                            <text key={i} x="14" y={spacing(i)} fill="white" fontFamily="Courier" fontSize="10">
                                {Number((depth * i / (label_num - 1)).toFixed(1))}m
                            </text>
                        ))}
                    </svg>
                </Col>
            </Row>
        </div>
    );
}
