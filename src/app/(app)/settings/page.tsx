import { ShieldAlert } from "lucide-react";
import { SettingsTabs } from "@/components/modules/settings/settings-tabs";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listDocumentSequences } from "@/services/numbering.service";
import {
  getCompanySettings,
  listCompanyRolePermissions,
  listCompanyUsers,
  listTaxRates,
} from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requirePageSession();
  const canConfigure =
    hasPermission(session, "system.manage_settings") &&
    hasPermission(session, "system.manage_users");

  if (!canConfigure) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Settings
        </h1>
        <Alert variant="warning" className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Administrator Access Required</p>
            <p className="mt-1 text-xs">
              Your current role ({session.user.role.toUpperCase()}) cannot
              modify company configuration, RBAC roles, document numbering, or
              tax settings.
            </p>
          </div>
        </Alert>
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [settings, taxRates, sequences, users, roleMatrix] = await Promise.all([
    getCompanySettings(supabase, session),
    listTaxRates(supabase, session),
    listDocumentSequences(supabase, session),
    listCompanyUsers(supabase, session),
    listCompanyRolePermissions(supabase, session),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Settings &amp; Administration
          </h1>
          <Badge variant="secondary">{session.company.code}</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Configure company identity, team access control, document numbering
          templates, configurable tax rates, and validation policies.
        </p>
      </div>

      <SettingsTabs
        currentUserId={session.user.id}
        company={session.company}
        settings={settings}
        taxRates={taxRates}
        sequences={sequences}
        users={users}
        roleMatrix={roleMatrix}
      />
    </div>
  );
}
