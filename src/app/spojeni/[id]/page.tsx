import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScreenHeader } from "../../../components/screen-header";
import { messages } from "../../../i18n";
import { JourneyDetail } from "../../_planner/journey-showcase";
import { detailJourneys } from "../../_planner/preview-journeys";

export const metadata: Metadata = { title: messages.showcase.detail };
export const dynamicParams = false;
export function generateStaticParams() {
  return detailJourneys.map(({ id }) => ({ id }));
}

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const journey = detailJourneys.find((example) => example.id === id);
  if (!journey) notFound();

  return (
    <div className="detail-screen">
      <ScreenHeader
        backTo="/spojeni"
        title={messages.showcase.detail}
        subtitle={messages.operational.gallery}
      />
      <p className="live-gallery-note">{messages.operational.galleryNotice}</p>
      <JourneyDetail journey={journey} />
    </div>
  );
}
