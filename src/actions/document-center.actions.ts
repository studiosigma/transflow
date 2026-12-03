"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  archiveDocumentFromCenter,
  uploadStandaloneDocument,
} from "@/services/document-center.service";
import { executeGlobalSearch } from "@/services/global-search.service";
import type { DocumentCategory, GlobalSearchResult } from "@/types/domain";

export async function globalSearchAction(
  query: string,
): Promise<ActionResult<GlobalSearchResult>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const data = await executeGlobalSearch(supabase, session, query);
    return {
      ok: true,
      message: "Search completed.",
      data,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadCenterDocumentAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a file to upload." };
    }

    const docType = String(
      formData.get("documentType") ?? "other",
    ) as DocumentCategory;
    const purchaseOrderId = formData.get("purchaseOrderId");
    const notes = formData.get("notes");

    const arrayBuffer = await fileEntry.arrayBuffer();
    const created = await uploadStandaloneDocument(
      supabase,
      adminClient,
      session,
      {
        documentType: docType,
        purchaseOrderId:
          typeof purchaseOrderId === "string" && purchaseOrderId.trim()
            ? purchaseOrderId.trim()
            : null,
        notes:
          typeof notes === "string" && notes.trim() ? notes.trim() : null,
      },
      {
        fileName: fileEntry.name,
        mimeType: fileEntry.type || "application/octet-stream",
        fileBytes: new Uint8Array(arrayBuffer),
      },
    );

    revalidatePath("/documents");
    return {
      ok: true,
      message: `Uploaded ${created.fileName} to Document Center.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function archiveCenterDocumentAction(
  documentId: string,
  reason?: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await archiveDocumentFromCenter(supabase, session, documentId, reason);
    revalidatePath("/documents");
    return { ok: true, message: "Document archived." };
  } catch (err) {
    return toActionError(err);
  }
}
