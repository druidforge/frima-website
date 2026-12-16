"use client";

import { useActionState } from "react";

import { signInAction, type SignInState } from "./actions";

const MESSAGES: Record<NonNullable<SignInState["error"]>, string> = {
  // One message for both fields: which of the two was wrong is exactly what an
  // attacker wants told, and the person who set them does not need telling.
  wrong: "Netočno korisničko ime ili lozinka.",
  rateLimited: "Previše pokušaja. Pričekajte nekoliko minuta.",
  unconfigured: "ADMIN_PASSWORD nije postavljen.",
};

const INPUT_CLASS =
  "mt-2 w-full rounded-sm border border-border bg-background px-3.5 py-2.5 text-[0.95rem] outline-none transition-colors focus-visible:border-violet aria-[invalid=true]:border-destructive";

/**
 * The sign-in form.
 *
 * Deliberately says nothing about what is behind it: a page that announces
 * "17 leads" before you are in is a page that tells a stranger the site is
 * worth attacking. The username field is always shown, even where
 * `ADMIN_USERNAME` is unset - whether a second credential is in use is not
 * something the login page should disclose either.
 */
export function AdminLogin() {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, {});

  return (
    <form action={action} className="rounded-md border border-border bg-paper p-7">
      <h1 className="font-display text-(length:--text-step-1) font-semibold tracking-tight">
        Prijava
      </h1>

      <label htmlFor="admin-username" className="mt-6 block text-sm font-medium">
        Korisničko ime
      </label>
      <input
        id="admin-username"
        name="username"
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        autoFocus
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "admin-login-err" : undefined}
        className={INPUT_CLASS}
      />

      <label htmlFor="admin-password" className="mt-5 block text-sm font-medium">
        Lozinka
      </label>
      <input
        id="admin-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "admin-login-err" : undefined}
        className={INPUT_CLASS}
      />
      {state.error ? (
        <p id="admin-login-err" role="alert" className="mt-2 text-sm text-destructive">
          {MESSAGES[state.error]}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="mt-6 w-full rounded-sm bg-ink px-6 py-3 font-medium text-paper disabled:opacity-60"
      >
        {pending ? "Provjeravamo…" : "Prijavi se"}
      </button>
    </form>
  );
}
