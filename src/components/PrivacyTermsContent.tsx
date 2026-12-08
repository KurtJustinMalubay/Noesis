export function PrivacyTermsContent() {
  return (
    <div className="space-y-5 text-sm leading-6 text-[var(--color-ink)]">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
        <p className="font-semibold">Draft notice — not final legal terms</p>
        <p className="mt-1 text-xs leading-5">
          This product disclosure is provided for early use and is not legal
          advice or a finalized Terms of Service or Privacy Policy. Before
          public release, the app owner must add verified contact details,
          jurisdiction, age/guardian rules, and retention/deletion terms, then
          obtain appropriate legal review.
        </p>
      </div>

      <section aria-labelledby="privacy-data-heading">
        <h3 id="privacy-data-heading" className="font-semibold">
          Data stored on this device
        </h3>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          Noesis stores workspaces, lessons, quizzes, study progress, imported
          document text and search chunks, boards, and preferences in local app
          storage. Imported source files are not retained as original files.
          AI request counts and diagnostics remain local to the app. A backup
          file is not encrypted and should be stored somewhere private.
        </p>
      </section>

      <section aria-labelledby="privacy-ai-heading">
        <h3 id="privacy-ai-heading" className="font-semibold">
          AI providers and your content
        </h3>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          When you use generation or tutoring, Noesis sends the relevant prompt
          and study context to the AI provider you selected. A local provider
          sends requests to that configured local endpoint; a hosted provider
          handles data under its own terms and privacy practices. Avoid sending
          sensitive personal information.
        </p>
      </section>

      <section aria-labelledby="privacy-credentials-heading">
        <h3 id="privacy-credentials-heading" className="font-semibold">
          AI credentials and backups
        </h3>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          On Windows, saved AI credentials are moved to Windows Credential
          Manager. If migration fails, Noesis reports the problem and keeps the
          existing settings so you can recover them. Local backups are designed
          to exclude AI credentials.
        </p>
      </section>

      <section aria-labelledby="terms-heading">
        <h3 id="terms-heading" className="font-semibold">
          Terms of use — draft
        </h3>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          Noesis is a study aid, not a substitute for instruction or expert
          advice. AI-generated explanations and assessments can be incomplete
          or incorrect; review important material against trusted sources.
          Account, support, warranty, liability, and dispute terms remain
          intentionally unresolved pending owner and legal review.
        </p>
      </section>
    </div>
  );
}
