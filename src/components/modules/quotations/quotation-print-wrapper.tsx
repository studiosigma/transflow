"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { PrintButton } from "@/components/shared/print-button";

interface QuotationPrintWrapperProps {
  backHref: string;
  documentTitle?: string;
  defaultShowSignature?: boolean;
  children: ReactNode;
}

/**
 * Client wrapper for Quotation print preview with an instant digital-signature/QR visibility toggle.
 */
export function QuotationPrintWrapper({
  backHref,
  documentTitle,
  defaultShowSignature = true,
  children,
}: QuotationPrintWrapperProps) {
  const [showSignature, setShowSignature] = useState(defaultShowSignature);

  return (
    <div
      className="group space-y-4"
      data-show-sig={showSignature ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={backHref as "/quotations"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Quotation
        </Link>

        <div className="flex items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={showSignature}
              onChange={(e) => setShowSignature(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Tampilkan TTD Elektronik (QR)
          </label>
          <PrintButton documentTitle={documentTitle} />
        </div>
      </div>

      {children}
    </div>
  );
}
