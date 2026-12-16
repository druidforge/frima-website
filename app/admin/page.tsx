import { adminConfigured, signedIn, usernameConfigured } from "@/lib/admin-auth";
import { leadStoreConfigured, listLeads, type StoredLead } from "@/lib/lead-store";
import { encryptionConfigured } from "@/lib/record-crypto";
import { turnstileConfigured } from "@/lib/turnstile";

import { AdminLogin } from "./login-form";
import { deleteLeadAction, signOutAction } from "./actions";

/** Never cached: it is a list of enquiries behind a password. */
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!adminConfigured()) {
    return (
      <Shell>
        <Notice>
          <strong className="font-medium">Nije podešeno.</strong> Postavite{" "}
          <Code>ADMIN_PASSWORD</Code> u postavkama Vercel projekta, pa osvježite
          stranicu.
        </Notice>
      </Shell>
    );
  }

  if (!(await signedIn())) {
    return (
      <Shell>
        <AdminLogin />
      </Shell>
    );
  }

  const stored = await listLeads();
  // Quarantined submissions are stored exactly like any other enquiry and are
  // separated only here, so a false positive is one click from being read
  // rather than something that quietly never happened.
  const leads = stored.filter((lead) => !lead.spam);
  const spam = stored.filter((lead) => lead.spam);

  return (
    <Shell wide>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-(length:--text-step-3) font-semibold tracking-tight">
          Upiti <span className="text-ink-faint">({leads.length})</span>
        </h1>
        <form action={signOutAction}>
          <button
            type="submit"
            className="rounded-sm border border-border px-3.5 py-1.5 text-sm text-ink-soft transition-colors hover:border-ink hover:text-ink"
          >
            Odjava
          </button>
        </form>
      </div>

      {/* Both of these are silent failures otherwise: one loses leads, the
          other leaves them readable to anyone holding a URL. */}
      {!leadStoreConfigured() ? (
        <Notice>
          <strong className="font-medium">Upiti se ne spremaju trajno.</strong> Spojite
          Blob store na ovaj projekt. Privatni store postavlja{" "}
          <Code>BLOB_STORE_ID</Code>, a stariji <Code>BLOB_READ_WRITE_TOKEN</Code> -
          dovoljan je bilo koji od njih. Nakon spajanja potreban je novi deploy. Do
          tada upiti postoje samo u zapisniku poslužitelja, koji Vercel čuva
          nekoliko dana.
        </Notice>
      ) : !encryptionConfigured() ? (
        <Notice>
          <strong className="font-medium">Upiti se spremaju nešifrirano.</strong>{" "}
          Postavite <Code>RECORD_ENCRYPTION_KEY</Code> pa napravite novi deploy.
          Upiti spremljeni do tada ostaju nešifrirani, ali se i dalje čitaju.
        </Notice>
      ) : null}

      {/* Without this the form falls back to content heuristics alone, which
          is a real level of protection but a quieter one - and its absence
          would otherwise be invisible until the spam came back. */}
      {!turnstileConfigured() ? (
        <Notice>
          <strong className="font-medium">Turnstile nije podešen.</strong> Obrazac
          je zaštićen samo filtrom sadržaja. Postavite{" "}
          <Code>NEXT_PUBLIC_TURNSTILE_SITE_KEY</Code> i{" "}
          <Code>TURNSTILE_SECRET_KEY</Code> u postavkama Vercel projekta.
        </Notice>
      ) : null}

      {/* The username is only a second credential once it exists, and an
          environment that is missing it looks exactly like one that has it. */}
      {!usernameConfigured() ? (
        <Notice>
          <strong className="font-medium">Prijava traži samo lozinku.</strong>{" "}
          Postavite <Code>ADMIN_USERNAME</Code> u postavkama Vercel projekta pa
          napravite novi deploy; do tada se korisničko ime ne provjerava.
        </Notice>
      ) : null}

      {leads.length === 0 ? (
        <p className="mt-10 text-ink-soft">Još nema spremljenih upita.</p>
      ) : (
        <ul className="mt-8 grid gap-3">
          {leads.map((lead) => (
            <LeadCard key={lead.id} lead={lead} />
          ))}
        </ul>
      )}

      {/* Collapsed, because the whole point is not to have to look at it -
          but present, because the filter is a heuristic and the one enquiry
          it gets wrong is the one worth having. */}
      {spam.length > 0 ? (
        <details className="mt-12">
          <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-ink">
            Spam ({spam.length}) &middot; nije poslan e-mailom
          </summary>
          <ul className="mt-4 grid gap-3">
            {spam.map((lead) => (
              <LeadCard key={lead.id} lead={lead} />
            ))}
          </ul>
        </details>
      ) : null}
    </Shell>
  );
}

function LeadCard({ lead }: { lead: StoredLead }) {
  return (
    <li className="rounded-md border border-border bg-paper p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {lead.name}
          {lead.company ? (
            <span className="ml-2 text-sm font-normal text-ink-soft">{lead.company}</span>
          ) : null}
        </p>
        <span className="font-mono text-xs text-ink-faint">
          {new Date(lead.receivedAt).toLocaleString("hr-HR")} · {lead.locale}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <a
          href={`mailto:${lead.email}`}
          className="underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
        >
          {lead.email}
        </a>
        {lead.service ? <span className="text-ink-soft">{lead.service}</span> : null}
        {lead.budget ? <span className="text-ink-soft">{lead.budget}</span> : null}
      </div>

      {lead.message ? (
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink-soft">
          {lead.message}
        </p>
      ) : null}

      {/* Why the filter flagged it, so a wrong call is arguable rather than
          mysterious - and so the weights in lib/spam-filter.ts can be tuned
          against real traffic instead of guesses. */}
      {lead.spam ? (
        <p className="mt-3 font-mono text-xs leading-relaxed text-ink-faint">
          {lead.spam.reasons.join(" · ")}
        </p>
      ) : null}

      <div className="mt-4 flex items-center gap-3">
        {/* The one that needs chasing: it is stored, but nobody was told.
            Spam is also unsent, deliberately, so it is not an alarm there. */}
        {!lead.emailed && !lead.spam ? (
          <span className="rounded-full bg-destructive/12 px-2.5 py-1 text-xs font-medium text-destructive">
            E-mail nije poslan
          </span>
        ) : null}
        {lead.spam ? (
          <span className="rounded-full bg-ink/8 px-2.5 py-1 text-xs font-medium text-ink-soft">
            Spam · {lead.spam.score}
          </span>
        ) : null}
        <span className="font-mono text-xs text-ink-faint">{lead.id}</span>
        <form action={deleteLeadAction} className="ml-auto">
          <input type="hidden" name="id" value={lead.id} />
          <button
            type="submit"
            className="rounded-sm border border-border px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-destructive hover:text-destructive"
          >
            Obriši
          </button>
        </form>
      </div>
    </li>
  );
}

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main className={`mx-auto w-full px-6 py-14 ${wide ? "max-w-3xl" : "max-w-sm"}`}>
      {children}
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-6 rounded-sm border border-destructive/35 bg-destructive/8 p-4 text-sm leading-relaxed">
      {children}
    </p>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="font-mono text-[0.85em]">{children}</code>;
}
