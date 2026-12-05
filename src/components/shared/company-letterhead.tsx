import type { CompanyProfile } from "@/types/domain";

interface CompanyLetterheadProps {
  company: CompanyProfile;
  showCityLine?: boolean;
  showNpwp?: boolean;
  showContact?: boolean;
  compact?: boolean;
}

/**
 * Renders the company letterhead block (logo + legal identity) for printable documents.
 */
export function CompanyLetterhead({
  company,
  showCityLine = true,
  showNpwp = false,
  showContact = false,
  compact = false,
}: CompanyLetterheadProps) {
  const locationLine = [company.city, company.province, company.postalCode]
    .filter(Boolean)
    .join(", ");
  const contactLine = [company.phone, company.email].filter(Boolean).join(" · ");

  return (
    <div className="flex items-start gap-4">
      {company.logoDocumentId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/documents/${company.logoDocumentId}/download?mode=preview`}
          alt={`${company.name} logo`}
          className={
            compact
              ? "h-12 w-auto max-w-28 shrink-0 object-contain"
              : "h-14 w-auto max-w-36 shrink-0 object-contain"
          }
        />
      ) : null}
      <div>
        <h1
          className={
            compact
              ? "text-lg font-bold text-slate-900"
              : "text-xl font-bold text-slate-900"
          }
        >
          {company.legalName ?? company.name}
        </h1>
        {company.address ? (
          <p className="mt-1 text-xs text-slate-600">{company.address}</p>
        ) : null}
        {showCityLine && locationLine ? (
          <p className="text-xs text-slate-600">{locationLine}</p>
        ) : null}
        {showNpwp && company.npwp ? (
          <p className="mt-1 text-xs text-slate-600">NPWP: {company.npwp}</p>
        ) : null}
        {showContact && contactLine ? (
          <p className="mt-1 text-xs text-slate-600">{contactLine}</p>
        ) : null}
      </div>
    </div>
  );
}
