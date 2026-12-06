import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "../../components/theme-toggle";

export const metadata: Metadata = { title: "Nastavení" };
export default function PersonalPage() {
  return (
    <div className="personal-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        Nastavení
      </h1>
      <section className="about-section">
        <h2>Vzhled</h2>
        <ThemeToggle settings />
      </section>
      <section className="about-section">
        <h2>O aplikaci</h2>
        <p>CEDIS používá fiktivní demonstrační jízdní řády.</p>
        <Link className="live-link" href="/o-cedis">
          Informace o CEDIS
        </Link>
      </section>
    </div>
  );
}
