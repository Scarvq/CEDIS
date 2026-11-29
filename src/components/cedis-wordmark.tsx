import Image from "next/image";
import { messages } from "../i18n";

export function CedisWordmark() {
  return (
    <Image
      className="cedis-header-wordmark"
      src="/icons/cedis-wordmark.webp"
      width={384}
      height={114}
      alt={messages.app.name}
      loading="eager"
      unoptimized
    />
  );
}
