"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ProductCatalogItem } from "@/types/domain";
import {
  createProduct,
  createProductCategory,
  deleteProductCategory,
  setProductArchiveStatus,
  updateProduct,
  updateProductCategory,
  updateProductPrice,
} from "@/services/product-price.service";

export async function createProductCategoryAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createProductCategory(supabase, session, payload);
    revalidatePath("/products");
    return { ok: true, message: `Category '${created.name}' created.` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateProductCategoryAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateProductCategory(supabase, session, payload);
    revalidatePath("/products");
    return { ok: true, message: `Category '${updated.name}' updated.` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteProductCategoryAction(
  categoryId: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await deleteProductCategory(supabase, session, categoryId);
    revalidatePath("/products");
    return { ok: true, message: "Category deleted." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createProductAction(
  payload: unknown,
): Promise<ActionResult<{ id: string; product: ProductCatalogItem }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createProduct(supabase, session, payload);
    revalidatePath("/products");
    revalidatePath("/quotations");
    return {
      ok: true,
      message: `Product '${created.name}' (${created.sku}) created.`,
      data: { id: created.id, product: created },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateProductAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateProduct(supabase, session, payload);
    revalidatePath("/products");
    revalidatePath(`/products/${updated.id}`);
    return { ok: true, message: `Product '${updated.name}' updated.` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateProductPriceAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const { price } = await updateProductPrice(supabase, session, payload);
    revalidatePath("/products");
    revalidatePath(`/products/${price.productId}`);
    return {
      ok: true,
      message: "Master price updated and recorded in Price History.",
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function setProductArchiveAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await setProductArchiveStatus(supabase, session, payload);
    revalidatePath("/products");
    revalidatePath(`/products/${updated.id}`);
    return {
      ok: true,
      message: updated.archivedAt
        ? "Product archived."
        : "Product restored to catalog.",
    };
  } catch (err) {
    return toActionError(err);
  }
}
