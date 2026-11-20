import Link from "next/link";
import { messages } from "../i18n";

const { notFound } = messages;

export default function NotFound() {
  return (
    <div className="info-page">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        {notFound.title}
      </h1>
      <p className="page-lead">{notFound.description}</p>
      <Link className="text-link" href="/">
        {notFound.returnToPlanner}
      </Link>
    </div>
  );
}
