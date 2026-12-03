import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors/domain-errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createDocumentSignedDownloadUrl } from "@/services/storage.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ documentId: string }> },
) {
  try {
    const { documentId } = await context.params;
    const inlinePreview =
      new URL(request.url).searchParams.get("mode") === "preview";
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const { url } = await createDocumentSignedDownloadUrl(
      supabase,
      adminClient,
      session,
      documentId,
      300,
      { inlinePreview },
    );

    return NextResponse.redirect(url);
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.httpStatus },
      );
    }
    return NextResponse.json(
      { error: "Failed to generate signed document URL." },
      { status: 500 },
    );
  }
}
