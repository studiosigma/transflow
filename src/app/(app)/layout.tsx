import { AppShell } from "@/components/layout/app-shell";
import { requirePageSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requirePageSession();
  return <AppShell session={session}>{children}</AppShell>;
}
