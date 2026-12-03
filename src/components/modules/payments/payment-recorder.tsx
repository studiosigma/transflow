"use client";

import { Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { recordPaymentAction } from "@/actions/payment.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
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
import type { PaymentMethod } from "@/types/domain";

export interface PayableInvoiceOption {
  id: string;
  invoiceNumber: string;
  poNumber: string;
  customerName: string;
  currency: string;
  dueDate: string;
  netInvoiceTotal: string;
  paidTotal: string;
  outstandingAmount: string;
  effectiveStatus: string;
}

export function PaymentRecorder({
  payableInvoices,
  initialInvoiceId,
  canIssueReceipt,
  defaultIssuerName,
  onSuccess,
  onCancel,
}: {
  payableInvoices: PayableInvoiceOption[];
  initialInvoiceId?: string;
  canIssueReceipt: boolean;
  defaultIssuerName: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultInv =
    payableInvoices.find((i) => i.id === initialInvoiceId) ??
    payableInvoices[0];

  const [invoiceId, setInvoiceId] = useState(defaultInv?.id ?? "");
  const [paymentDate, setPaymentDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [amount, setAmount] = useState(() =>
    defaultInv ? String(Number(defaultInv.outstandingAmount)) : "0",
  );
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("bank_transfer");
  const [bankName, setBankName] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [initialStatus, setInitialStatus] = useState<"confirmed" | "pending">(
    "confirmed",
  );
  const [autoIssueKwitansi, setAutoIssueKwitansi] = useState(canIssueReceipt);
  const [notes, setNotes] = useState("");

  const selected = useMemo(
    () => payableInvoices.find((i) => i.id === invoiceId) ?? null,
    [payableInvoices, invoiceId],
  );

  const amountNum = Number(amount || "0");
  const outstandingNum = selected ? Number(selected.outstandingAmount) : 0;
  const isOverpay =
    Number.isFinite(amountNum) && amountNum > outstandingNum + 0.004;
  const isFull =
    Number.isFinite(amountNum) && Math.abs(amountNum - outstandingNum) < 0.005;

  function handleInvoiceChange(nextId: string) {
    setInvoiceId(nextId);
    setErrorMsg(null);
    const inv = payableInvoices.find((i) => i.id === nextId);
    if (inv) setAmount(String(Number(inv.outstandingAmount)));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!invoiceId) {
      setErrorMsg("Select an Invoice with outstanding balance.");
      return;
    }
    startTransition(async () => {
      const res = await recordPaymentAction({
        invoiceId,
        paymentDate,
        amount: amountNum,
        paymentMethod,
        bankName: bankName.trim() || null,
        bankAccount: bankAccount.trim() || null,
        referenceNumber: referenceNumber.trim() || null,
        initialStatus,
        autoIssueKwitansi:
          canIssueReceipt && initialStatus === "confirmed" && autoIssueKwitansi,
        issuerName: defaultIssuerName,
        notes: notes.trim() || null,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to record payment.");
        return;
      }
      setReferenceNumber("");
      setNotes("");
      onSuccess?.();
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="h-4 w-4 text-slate-700" />
          Record Customer Payment
        </CardTitle>
        <CardDescription>
          Supports full and partial settlement. Overpayment beyond remaining
          outstanding is blocked. Invoice status updates automatically.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {payableInvoices.length === 0 ? (
          <Alert variant="warning">
            No finalized Invoices with outstanding balance.
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="pay-inv">Invoice *</Label>
                <Select
                  id="pay-inv"
                  value={invoiceId}
                  onChange={(e) => handleInvoiceChange(e.target.value)}
                >
                  {payableInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.customerName} (
                      {inv.effectiveStatus})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-date">Payment Date *</Label>
                <Input
                  id="pay-date"
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pay-amount">Amount Received *</Label>
                <Input
                  id="pay-amount"
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`font-mono ${isOverpay ? "border-red-500" : ""}`}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-method">Method</Label>
                <Select
                  id="pay-method"
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PaymentMethod)
                  }
                >
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="virtual_account">Virtual Account</option>
                  <option value="giro">Giro</option>
                  <option value="cheque">Cheque</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-status">Status</Label>
                <Select
                  id="pay-status"
                  value={initialStatus}
                  onChange={(e) =>
                    setInitialStatus(e.target.value as "confirmed" | "pending")
                  }
                >
                  <option value="confirmed">Confirmed (Funds Received)</option>
                  <option value="pending">Pending Clearing (Giro/Cheque)</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pay-bank">Bank</Label>
                <Input
                  id="pay-bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. BCA / Mandiri"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-acct">Account</Label>
                <Input
                  id="pay-acct"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="Receiving account"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-ref">Reference Number</Label>
                <Input
                  id="pay-ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Transfer / Giro reference"
                />
              </div>

              <div className="space-y-1.5 md:col-span-3">
                <Label htmlFor="pay-notes">Notes</Label>
                <Input
                  id="pay-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            {selected ? (
              <div className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-3">
                <p>
                  Net Invoice:{" "}
                  <strong className="text-slate-900">
                    <MoneyDisplay
                      amount={selected.netInvoiceTotal}
                      currency={selected.currency}
                    />
                  </strong>
                </p>
                <p>
                  Paid:{" "}
                  <strong className="text-emerald-700">
                    <MoneyDisplay
                      amount={selected.paidTotal}
                      currency={selected.currency}
                    />
                  </strong>
                </p>
                <p>
                  Outstanding:{" "}
                  <strong className="text-blue-700">
                    <MoneyDisplay
                      amount={selected.outstandingAmount}
                      currency={selected.currency}
                    />
                  </strong>
                </p>
              </div>
            ) : null}

            {isOverpay ? (
              <Alert variant="destructive" className="text-xs">
                Payment exceeds remaining outstanding balance. Overpayment is
                not allowed.
              </Alert>
            ) : selected && amountNum > 0 ? (
              <p className="text-xs text-slate-500">
                This will be recorded as a{" "}
                <strong>{isFull ? "FULL" : "PARTIAL"}</strong> payment.
              </p>
            ) : null}

            {canIssueReceipt && initialStatus === "confirmed" ? (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoIssueKwitansi}
                  onChange={(e) => setAutoIssueKwitansi(e.target.checked)}
                />
                Issue Kwitansi (KW) automatically
              </label>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              {onCancel ? (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={isPending || isOverpay || !(amountNum > 0)}
              >
                {isPending ? "Saving..." : "Record Payment"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
