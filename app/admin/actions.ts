"use server";

import { headers } from "next/headers";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  adminConfigured,
  credentialsMatch,
  loginAllowed,
  newSessionValue,
  signedIn,
} from "@/lib/admin-auth";
import { deleteLead } from "@/lib/lead-store";

export type SignInState = { error?: "wrong" | "rateLimited" | "unconfigured" };

/**
 * Every failure reads the same, so the form never confirms which of the two
 * credentials was wrong - let alone whether either was close. The rate limit
 * is keyed on the caller's address rather than on what was submitted, so
 * guessing slowly does not reset it.
 */
export async function signInAction(
  _prev: SignInState,
  formData: FormData,
): Promise<SignInState> {
  if (!adminConfigured()) return { error: "unconfigured" };

  const headerList = await headers();
  const ip =
    headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headerList.get("x-real-ip") ??
    "unknown";

  if (!loginAllowed(ip)) return { error: "rateLimited" };

  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!credentialsMatch(username, password)) return { error: "wrong" };

  const value = newSessionValue();
  if (!value) return { error: "unconfigured" };

  (await cookies()).set(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: SESSION_MAX_AGE,
  });
  revalidatePath("/admin");
  return {};
}

export async function signOutAction() {
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/admin" });
  revalidatePath("/admin");
}

/**
 * Checks the session itself rather than trusting the page that rendered the
 * button: a server action is an endpoint of its own and can be called without
 * ever loading /admin.
 */
export async function deleteLeadAction(formData: FormData) {
  if (!(await signedIn())) return;
  await deleteLead(String(formData.get("id") ?? ""));
  revalidatePath("/admin");
}
