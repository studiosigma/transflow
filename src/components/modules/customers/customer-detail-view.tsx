"use client";

import {
  Archive,
  ArrowLeft,
  Download,
  FileText,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addCustomerContactAction,
  archiveCustomerDocumentAction,
  setCustomerArchiveAction,
  updateCustomerAction,
  updateCustomerContactAction,
  uploadCustomerDocumentAction,
} from "@/actions/customer.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  CustomerDetailData,
  CustomerTaxStatus,
} from "@/types/domain";

export function CustomerDetailView({
  detail,
  canManage,
  currency,
}: {
  detail: CustomerDetailData;
  canManage: boolean;
  currency: string;
}) {
  const router = useRouter();
  const { customer, contacts, documents, summary, recentPurchaseOrders, recentInvoices } =
    detail;
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const [form, setForm] = useState({
    id: customer.id,
    customerCode: customer.customerCode,
    companyType: customer.companyType,
    companyName: customer.companyName,
    taxStatus: customer.taxStatus,
    npwp: customer.npwp ?? "",
    nib: customer.nib ?? "",
    address: customer.address,
    billingAddress: customer.billingAddress ?? "",
    shippingAddress: customer.shippingAddress ?? "",
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    website: customer.website ?? "",
    defaultPaymentTermsDays: customer.defaultPaymentTermsDays,
    paymentTermsLabel: customer.paymentTermsLabel,
    notes: customer.notes ?? "",
  });

  const [newPic, setNewPic] = useState({
    name: "",
    position: "",
    email: "",
    phone: "",
    isPrimary: contacts.length === 0,
  });

  function runAction(fn: () => Promise<ActionResult>) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok) {
        router.refresh();
      }
    });
  }

  function handleDocUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const formData = new FormData(formEl);
    setFeedback(null);
    startTransition(async () => {
      const res = await uploadCustomerDocumentAction(customer.id, formData);
      setFeedback(res);
      if (res.ok) {
        formEl.reset();
        router.refresh();
      }
    });
  }

  const isArchived = Boolean(customer.archivedAt);
  const readOnly = !canManage || isArchived;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/customers"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Customers
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {customer.companyName}
            </h1>
            <Badge variant="secondary">{customer.customerCode}</Badge>
            <Badge variant="info">{customer.taxStatus.toUpperCase()}</Badge>
            {isArchived ? <Badge variant="warning">Archived</Badge> : null}
          </div>
          <p className="text-xs text-slate-500">
            {customer.companyType} &middot; Terms: {customer.paymentTermsLabel}{" "}
            {customer.npwp ? `· NPWP ${customer.npwp}` : ""}
          </p>
        </div>

        {canManage ? (
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() =>
              runAction(() =>
                setCustomerArchiveAction({
                  customerId: customer.id,
                  archive: !isArchived,
                }),
              )
            }
          >
            {isArchived ? (
              <>
                <RotateCcw className="h-4 w-4" />
                Restore Customer
              </>
            ) : (
              <>
                <Archive className="h-4 w-4" />
                Archive Customer
              </>
            )}
          </Button>
        ) : null}
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Sales (Active POs)</CardDescription>
            <CardTitle className="text-xl">
              <MoneyDisplay amount={summary.totalSales} currency={currency} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Invoiced: <MoneyDisplay amount={summary.totalInvoiced} currency={currency} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total PO</CardDescription>
            <CardTitle className="font-mono text-xl">
              {summary.totalPoCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Non-cancelled Customer POs
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Invoice</CardDescription>
            <CardTitle className="font-mono text-xl">
              {summary.totalInvoiceCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Paid: <MoneyDisplay amount={summary.totalPaid} currency={currency} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Outstanding</CardDescription>
            <CardTitle
              className={
                Number(summary.outstanding) > 0
                  ? "text-xl text-amber-700"
                  : "text-xl text-emerald-700"
              }
            >
              <MoneyDisplay amount={summary.outstanding} currency={currency} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Net Invoice Total minus Confirmed Payments
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Corporate Identity &amp; Billing Details</CardTitle>
            <CardDescription>
              {readOnly
                ? "Read-only customer profile."
                : "Changes apply to future Quotations and POs; historical transactions retain their snapshots."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Customer Code</Label>
                <Input
                  disabled={readOnly}
                  value={form.customerCode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      customerCode: e.target.value.toUpperCase(),
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Company Type</Label>
                <Input
                  disabled={readOnly}
                  value={form.companyType}
                  onChange={(e) =>
                    setForm({ ...form, companyType: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tax Status</Label>
                <Select
                  disabled={readOnly}
                  value={form.taxStatus}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      taxStatus: e.target.value as CustomerTaxStatus,
                    })
                  }
                >
                  <option value="pkp">PKP</option>
                  <option value="non_pkp">Non-PKP</option>
                  <option value="exempt">Exempt</option>
                  <option value="export">Export</option>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Company Name</Label>
                <Input
                  disabled={readOnly}
                  value={form.companyName}
                  onChange={(e) =>
                    setForm({ ...form, companyName: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>NPWP</Label>
                <Input
                  disabled={readOnly}
                  value={form.npwp}
                  onChange={(e) => setForm({ ...form, npwp: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>NIB</Label>
                <Input
                  disabled={readOnly}
                  value={form.nib}
                  onChange={(e) => setForm({ ...form, nib: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Terms (Days)</Label>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  disabled={readOnly}
                  value={form.defaultPaymentTermsDays}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultPaymentTermsDays: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Terms Label</Label>
                <Input
                  disabled={readOnly}
                  value={form.paymentTermsLabel}
                  onChange={(e) =>
                    setForm({ ...form, paymentTermsLabel: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Primary Address</Label>
              <Input
                disabled={readOnly}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Billing Address</Label>
                <Input
                  disabled={readOnly}
                  placeholder="Same as primary address if empty"
                  value={form.billingAddress}
                  onChange={(e) =>
                    setForm({ ...form, billingAddress: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Shipping Address</Label>
                <Input
                  disabled={readOnly}
                  placeholder="Same as primary address if empty"
                  value={form.shippingAddress}
                  onChange={(e) =>
                    setForm({ ...form, shippingAddress: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input
                  type="email"
                  disabled={readOnly}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input
                  disabled={readOnly}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Website</Label>
                <Input
                  disabled={readOnly}
                  value={form.website}
                  onChange={(e) =>
                    setForm({ ...form, website: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Input
                disabled={readOnly}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>

            {!readOnly ? (
              <Button
                type="button"
                disabled={isPending}
                onClick={() => runAction(() => updateCustomerAction(form))}
              >
                {isPending ? "Saving..." : "Save Changes"}
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>PIC Contacts ({contacts.length})</CardTitle>
              <CardDescription>
                Person-in-Charge contacts for quotations &amp; billing.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {contacts.map((pic) => (
                <div
                  key={pic.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {pic.name}
                      </p>
                      <p className="text-slate-500">
                        {pic.position ?? "No position specified"}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      {pic.isPrimary ? (
                        <Badge variant="info">Primary</Badge>
                      ) : null}
                      {!pic.isActive ? (
                        <Badge variant="secondary">Inactive</Badge>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-2 space-y-0.5 text-slate-600">
                    {pic.email ? <p>{pic.email}</p> : null}
                    {pic.phone ? <p>{pic.phone}</p> : null}
                  </div>
                  {!readOnly ? (
                    <div className="mt-2 flex gap-2 pt-1">
                      {!pic.isPrimary && pic.isActive ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() =>
                            runAction(() =>
                              updateCustomerContactAction({
                                id: pic.id,
                                customerId: customer.id,
                                name: pic.name,
                                position: pic.position,
                                email: pic.email,
                                phone: pic.phone,
                                isPrimary: true,
                                isActive: true,
                              }),
                            )
                          }
                        >
                          <Star className="h-3 w-3" />
                          Set Primary
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() =>
                          runAction(() =>
                            updateCustomerContactAction({
                              id: pic.id,
                              customerId: customer.id,
                              name: pic.name,
                              position: pic.position,
                              email: pic.email,
                              phone: pic.phone,
                              isPrimary: false,
                              isActive: !pic.isActive,
                            }),
                          )
                        }
                      >
                        {pic.isActive ? "Deactivate" : "Reactivate"}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}

              {!readOnly ? (
                <div className="space-y-2.5 border-t border-slate-200 pt-3">
                  <p className="text-xs font-semibold text-slate-700">
                    Add New PIC
                  </p>
                  <Input
                    placeholder="Full Name *"
                    value={newPic.name}
                    onChange={(e) =>
                      setNewPic({ ...newPic, name: e.target.value })
                    }
                  />
                  <Input
                    placeholder="Position"
                    value={newPic.position}
                    onChange={(e) =>
                      setNewPic({ ...newPic, position: e.target.value })
                    }
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="email"
                      placeholder="Email"
                      value={newPic.email}
                      onChange={(e) =>
                        setNewPic({ ...newPic, email: e.target.value })
                      }
                    />
                    <Input
                      placeholder="Phone"
                      value={newPic.phone}
                      onChange={(e) =>
                        setNewPic({ ...newPic, phone: e.target.value })
                      }
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={newPic.isPrimary}
                      onChange={(e) =>
                        setNewPic({ ...newPic, isPrimary: e.target.checked })
                      }
                    />
                    Set as primary PIC
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={isPending || !newPic.name.trim()}
                    onClick={() =>
                      runAction(async () => {
                        const res = await addCustomerContactAction(
                          customer.id,
                          newPic,
                        );
                        if (res.ok) {
                          setNewPic({
                            name: "",
                            position: "",
                            email: "",
                            phone: "",
                            isPrimary: false,
                          });
                        }
                        return res;
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add PIC
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Legal &amp; KYC Documents ({documents.length})</CardTitle>
              <CardDescription>
                NPWP, NIB, SKT, or customer onboarding files stored securely.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {documents.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No documents attached yet.
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">
                          {doc.fileName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB
                          {doc.notes ? ` · ${doc.notes}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <a
                        href={`/api/documents/${doc.id}/download`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 items-center rounded border border-slate-200 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="mr-1 h-3 w-3" />
                        Open
                      </a>
                      {!readOnly ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() =>
                            runAction(() =>
                              archiveCustomerDocumentAction(
                                customer.id,
                                doc.id,
                              ),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}

              {!readOnly ? (
                <form
                  onSubmit={handleDocUpload}
                  className="space-y-2 border-t border-slate-200 pt-3"
                >
                  <Input
                    type="file"
                    name="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.csv"
                    required
                  />
                  <Input name="notes" placeholder="Document note (e.g. NPWP PDF)" />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={isPending}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Document
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Customer POs</CardTitle>
            <CardDescription>
              Latest purchase orders linked to {customer.companyName}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {recentPurchaseOrders.length === 0 ? (
              <p className="text-xs text-slate-400">
                No Customer POs recorded yet (available in Phase 6).
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">PO Number</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPurchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td className="py-2 pr-3 font-mono font-medium">
                        {po.poNumber}
                        {po.externalPoNumber ? (
                          <span className="block text-[10px] text-slate-400">
                            Ext: {po.externalPoNumber}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{po.poDate}</td>
                      <td className="py-2 pr-3">
                        <Badge variant="secondary">{po.status}</Badge>
                      </td>
                      <td className="py-2 text-right font-medium">
                        <MoneyDisplay amount={po.grandTotal} currency={currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Invoices</CardTitle>
            <CardDescription>
              Issued billing &amp; outstanding collection status.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {recentInvoices.length === 0 ? (
              <p className="text-xs text-slate-400">
                No Invoices issued yet (available in Phase 10).
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Invoice</th>
                    <th className="py-2 pr-3">Due Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2 pr-3 font-mono font-medium">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{inv.dueDate}</td>
                      <td className="py-2 pr-3">
                        <Badge
                          variant={
                            inv.effectiveStatus === "paid"
                              ? "success"
                              : inv.effectiveStatus === "overdue"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {inv.effectiveStatus}
                        </Badge>
                      </td>
                      <td className="py-2 text-right font-medium">
                        <MoneyDisplay
                          amount={inv.outstandingAmount}
                          currency={currency}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
