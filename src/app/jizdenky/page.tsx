import type { Metadata } from "next";
import { Icon } from "../../components/icon";

export const metadata: Metadata = { title: "Jízdenky" };
export default function TicketsPage() {
  return (
    <div className="tickets-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        Jízdenky
      </h1>
      <section className="tickets-empty" aria-labelledby="tickets-title">
        <Icon name="ticket" />
        <div>
          <h2 id="tickets-title">Moje jízdenky</h2>
          <p>V této demonstrační verzi nejsou žádné jízdenky.</p>
          <p>Nákup jízdenek zatím není v demonstrační verzi CEDIS dostupný.</p>
        </div>
      </section>
    </div>
  );
}
