import Link from "next/link";

/** Veritas wordmark with a small shield/check glyph. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`group flex items-center gap-2.5 ${className}`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-sm">
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" aria-hidden>
          <path
            d="M12 3l7 3v5c0 4.2-2.8 7.4-7 9-4.2-1.6-7-4.8-7-9V6l7-3z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M8.8 12l2.2 2.2 4-4.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-foreground">
        Veritas
      </span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/80 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-6">
        <Wordmark />
        <nav className="flex items-center gap-1 text-sm">
          <Link
            href="/"
            className="rounded-md px-3 py-1.5 font-medium text-muted hover:bg-background hover:text-foreground"
          >
            Verify
          </Link>
          <Link
            href="/anchor"
            className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-fg shadow-sm hover:opacity-90"
          >
            Anchor console
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface/60">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-6 py-5 text-xs text-muted">
        <p className="font-medium text-foreground/70">
          Veritas — zero-knowledge proof-of-reserves for Stellar anchors
        </p>
        <p>
          Reserve balances, account lists, and totals are never disclosed. Solvency is verified
          on-chain by a Soroban contract using BN254 zero-knowledge proofs.
        </p>
      </div>
    </footer>
  );
}
