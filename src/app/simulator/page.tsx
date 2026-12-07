import Link from "next/link";
import { Button, Card, Col, Container, Row } from 'react-bootstrap';
import SimulationMain from "../../components/SimulationMain";
import StationSimulation from "../../components/StationSimulation";
import Whale from "../../components/Whale";
import Image from 'next/image';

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
            <section className="absolute inset-0 z-10 p-8 text-white">
                <nav className="relative z-20">
                  <Link href="/">← Home</Link>
                  <p>
                    <Link href="/map">← Back to Map</Link>
                  </p>
                </nav>
                <h1 className="relative -top-6 text-center text-4xl font-bold">Sound Speed Simulation</h1>
                {/*<SimulationUI /> */} 
                <StationSimulation key={locationQuery} locationQuery={locationQuery} />
            </section>
            <Image
              src="/img/TransparentPlaceholderLogo.png"
              alt="Placeholders Logo"
              width={1120}
              height={485}
              className="pointer-events-none fixed right-6 top-4 z-50 h-auto w-[180px] brightness-0 invert"
              />
        </main>
  );
}
