"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  confirmOcrImportJob,
  createAndExtractOcrJob,
  rejectOcrImportJob,
} from "@/services/ocr-import.service";
import type { OcrImportJobRecord, OcrTargetEntityType } from "@/types/domain";

export async function createOcrJobAction(
  formData: FormData,
): Promise<ActionResult<OcrImportJobRecord>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const admin = createSupabaseAdminClient();

    const targetEntityType = String(
      formData.get("targetEntityType") ?? "customer_po",
    ) as OcrTargetEntityType;
    const rawText = String(formData.get("rawText") ?? "");
    const uploaded = formData.get("file");

    let fileArg:
      | { fileName: string; mimeType: string; fileBytes: Uint8Array }
      | undefined;

    if (uploaded instanceof File && uploaded.size > 0) {
      const arrayBuffer = await uploaded.arrayBuffer();
      fileArg = {
        fileName: uploaded.name,
        mimeType: uploaded.type || "application/octet-stream",
        fileBytes: new Uint8Array(arrayBuffer),
      };
    }

    const job = await createAndExtractOcrJob(
      supabase,
      admin,
      session,
      { targetEntityType, rawText },
      fileArg,
    );

    revalidatePath("/ocr-import");
    revalidatePath("/documents");
    return {
      ok: true,
      message: "Document staged and extracted for review.",
      data: job,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function confirmOcrImportAction(
  payload: unknown,
): Promise<ActionResult<{ job: OcrImportJobRecord; importedEntityId: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const result = await confirmOcrImportJob(supabase, session, payload);
    revalidatePath("/ocr-import");
    revalidatePath("/purchase-orders");
    revalidatePath("/tax-invoices");
    revalidatePath("/transactions");
    return {
      ok: true,
      message: "OCR staging confirmed and imported.",
      data: result,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function rejectOcrJobAction(
  payload: unknown,
): Promise<ActionResult<OcrImportJobRecord>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const job = await rejectOcrImportJob(supabase, session, payload);
    revalidatePath("/ocr-import");
    return {
      ok: true,
      message: "OCR staging job rejected.",
      data: job,
    };
  } catch (err) {
    return toActionError(err);
  }
}
