import Link from "next/link";

/** Veritas wordmark — gold shield/check glyph, serif wordmark. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`group flex items-center gap-2.5 ${className}`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-[0_6px_20px_-6px_rgba(212,175,55,0.7)]">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden>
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
      <span className="font-display text-[17px] font-semibold tracking-tight text-gold-gradient">
        Veritas
      </span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-6">
        <Wordmark />
        <nav className="flex items-center gap-1 text-sm">
          <Link
            href="/"
            className="rounded-md px-3 py-1.5 font-medium text-muted transition hover:bg-surface hover:text-foreground"
          >
            Verify
          </Link>
          <Link
            href="/anchor"
            className="rounded-md bg-accent px-3 py-1.5 font-semibold text-accent-fg shadow-[0_6px_18px_-8px_rgba(212,175,55,0.8)] transition hover:brightness-110"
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
    <footer className="border-t border-line bg-surface/40">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-1.5 px-6 py-6 text-xs text-muted">
        <p className="font-display text-[13px] font-medium tracking-tight text-foreground/80">
          Veritas — zero-knowledge proof-of-reserves for Stellar anchors
        </p>
        <p className="max-w-2xl leading-relaxed">
          Reserve balances, account lists, and totals are never disclosed. Solvency is verified
          on-chain by a Soroban contract using BN254 zero-knowledge proofs.
        </p>
      </div>
    </footer>
  );
}
