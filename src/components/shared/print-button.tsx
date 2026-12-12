"use client";

import { Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export function PrintButton({
  label = "Print / Save PDF",
  documentTitle,
}: {
  label?: string;
  documentTitle?: string;
}) {
  useEffect(() => {
    if (!documentTitle) return;
    const prevTitle = document.title;
    document.title = documentTitle;
    return () => {
      document.title = prevTitle;
    };
  }, [documentTitle]);

  return (
    <Button
      type="button"
      onClick={() => {
        if (documentTitle) {
          document.title = documentTitle;
        }
        window.print();
      }}
      className="print:hidden"
    >
      <Printer className="h-4 w-4" />
      {label}
    </Button>
  );
}
