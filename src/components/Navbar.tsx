import Link from "next/link";
import Image from "next/image";

const navLinks = [
  { href: "/", label: "Home" },
  { href: "/map", label: "Map" },
  { href: "/simulator", label: "Simulator" },
];

export default function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
      <nav className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 font-sans sm:px-8">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <Image
            src="/img/TransparentPlaceholderLogo.png"
            alt=""
            width={1120}
            height={485}
            className="h-auto w-[72px] brightness-0 dark:invert"
          />
          AquaSonics
        </Link>
        <ul className="flex items-center gap-1 text-sm font-medium">
          {navLinks.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="rounded-md px-3 py-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
