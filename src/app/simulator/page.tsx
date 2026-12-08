import { Button, Card, Col, Container, Row } from 'react-bootstrap';
import Navbar from "@/components/Navbar";
import SimulationMain from "../../components/SimulationMain";
import StationSimulation from "../../components/StationSimulation";
import Whale from "../../components/Whale";

export default async function SimulatorPage({
  searchParams,
}: {
  searchParams: Promise<{ lat?: string | string[]; lon?: string | string[] }>;
}) {
  const { lat, lon } = await searchParams;
  const query = new URLSearchParams();
  for (const [key, values] of [["lat", lat], ["lon", lon]] as const) {
    if (values !== undefined) {
      for (const value of Array.isArray(values) ? values : [values]) query.append(key, value);
    }
  }
  const locationQuery = query.toString();
  return (
    <main className="relative min-h-screen overflow-hidden">
            <SimulationMain /> 
            <Whale />
            <Navbar />
            <section className="absolute inset-x-0 bottom-0 top-16 z-10 p-8 text-white">
                <h1 className="relative -top-6 text-center text-4xl font-bold">Sound Speed Simulation</h1>
                {/*<SimulationUI /> */} 
                <StationSimulation key={locationQuery} locationQuery={locationQuery} />
            </section>
        </main>
  );
}
