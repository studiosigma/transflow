"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type AuthActionState,
  setupWorkspaceAction,
} from "@/actions/auth.actions";

const initialState: AuthActionState = {};

export function SetupForm({ disabled }: { disabled?: boolean }) {
  const [state, formAction, isPending] = useActionState(
    setupWorkspaceAction,
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? (
        <Alert variant="destructive">{state.error}</Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="companyCode">Company Code</Label>
          <Input
            id="companyCode"
            name="companyCode"
            placeholder="TRANSFLOW-ID"
            required
            disabled={disabled || isPending}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="defaultCurrency">Default Currency</Label>
          <Input
            id="defaultCurrency"
            name="defaultCurrency"
            defaultValue="IDR"
            maxLength={3}
            required
            disabled={disabled || isPending}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="companyName">Company Display Name</Label>
        <Input
          id="companyName"
          name="companyName"
          placeholder="PT Transflow Solusi Bisnis"
          required
          disabled={disabled || isPending}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="legalName">Legal Name (Optional)</Label>
          <Input
            id="legalName"
            name="legalName"
            placeholder="PT Transflow Solusi Bisnis"
            disabled={disabled || isPending}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="npwp">NPWP (Optional)</Label>
          <Input
            id="npwp"
            name="npwp"
            placeholder="01.234.567.8-901.000"
            disabled={disabled || isPending}
          />
        </div>
      </div>

      <div className="border-t border-slate-200 pt-4">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Initial Administrator Account
        </h3>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="adminFullName">Full Name</Label>
            <Input
              id="adminFullName"
              name="adminFullName"
              placeholder="System Administrator"
              required
              disabled={disabled || isPending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adminEmail">Admin Email</Label>
            <Input
              id="adminEmail"
              name="adminEmail"
              type="email"
              placeholder="admin@company.co.id"
              required
              disabled={disabled || isPending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adminPassword">Password (min 8 chars)</Label>
            <Input
              id="adminPassword"
              name="adminPassword"
              type="password"
              minLength={8}
              placeholder="••••••••"
              required
              disabled={disabled || isPending}
            />
          </div>
        </div>
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={disabled || isPending}
      >
        {isPending
          ? "Initializing Company & Admin..."
          : "Initialize Company Workspace"}
      </Button>
    </form>
  );
}
