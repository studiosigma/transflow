import { ShieldAlert } from "lucide-react";
import { AuditLogsViewer } from "@/components/modules/audit/audit-logs-viewer";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listAuditLogs } from "@/services/audit.service";

export const dynamic = "force-dynamic";

export default async function AuditLogsPage() {
  const session = await requirePageSession();

  if (!getNavigationAccess(session).auditLogs) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Audit Logs Restricted</p>
          <p className="mt-1 text-xs">
            Immutable Audit Logs are available only to Admin and Finance
            accounts.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const entries = await listAuditLogs(supabase, session, { limit: 250 });

  return <AuditLogsViewer entries={entries} />;
}
