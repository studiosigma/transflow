"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type AuthActionState, signInAction } from "@/actions/auth.actions";

const initialState: AuthActionState = {};

export function LoginForm({
  nextPath,
  disabled,
}: {
  nextPath?: string;
  disabled?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}

      {state.error ? (
        <Alert variant="destructive">{state.error}</Alert>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="email">Corporate Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="admin@company.co.id"
          required
          disabled={disabled || isPending}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          required
          disabled={disabled || isPending}
        />
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={disabled || isPending}
      >
        {isPending ? "Signing in..." : "Sign in to Transflow"}
      </Button>
    </form>
  );
}
