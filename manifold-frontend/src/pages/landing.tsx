import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"

const ENTRIES = [
  {
    title: "Import from file",
    body: "Add an EPUB, FB2, FB2.ZIP or PDF file. Title, authors and cover are read from the file.",
  },
  {
    title: "Organize with tags",
    body: "Filter and search your library by title, author and tags.",
  },
  {
    title: "Read online",
    body: "Open a book in the browser reader with table of contents and display settings.",
  },
  {
    title: "Keep your place",
    body: "Reading position and percentage are saved to your account and restored on any device.",
  },
  {
    title: "Continue reading",
    body: "Your library shows the books you are currently reading with progress.",
  },
]

const STEPS = [
  {
    title: "Upload",
    body: "Pick a book from disk. Nothing else to fill in.",
  },
  {
    title: "Check the entry",
    body: "Correct the fields the file got wrong and add tags.",
  },
  {
    title: "Read",
    body: "Open the in-browser reader and continue later from the saved position.",
  },
]

export function LandingPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <SiteHeader />
      <main className="flex-1">
        <HeroSection />
        <EntriesSection />
        <StepsSection />
        <StartSection />
      </main>
      <SiteFooter />
    </div>
  )
}

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-5 sm:px-8">
        <Link className="flex items-baseline gap-3" to="/">
          <span className="font-heading text-2xl leading-none">Manifold</span>
          <span className="hidden text-[0.6rem] tracking-[0.22em] text-muted-foreground uppercase sm:inline">
            personal library
          </span>
        </Link>

        <nav className="flex items-center gap-5 text-sm sm:gap-7">
          <a
            className="hidden text-muted-foreground transition-colors hover:text-foreground sm:inline"
            href="#entries"
          >
            Contents
          </a>
          <a
            className="hidden text-muted-foreground transition-colors hover:text-foreground sm:inline"
            href="#steps"
          >
            How it works
          </a>
          <Link
            className="text-muted-foreground transition-colors hover:text-foreground"
            to="/login"
          >
            Sign in
          </Link>
          <Button size="sm" render={<Link to="/register" />}>
            Create account
          </Button>
        </nav>
      </div>
    </header>
  )
}

function HeroSection() {
  return (
    <section className="landing-hero border-b border-border/70">
      <div className="mx-auto grid w-full max-w-6xl gap-14 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:items-center lg:gap-8 lg:py-24">
        <div className="lg:col-span-7">
          <h1 className="mt-6 font-heading text-6xl leading-[0.92] tracking-tight text-balance sm:text-7xl lg:text-9xl dark:text-amber-100">
            Read more.
            <br />
            <i>Remember</i>
            <br />
            better.
          </h1>

          <p className="mt-7 max-w-lg text-lg text-muted-foreground">
            Manifold is a quiet home for your reading life—collect what moves
            you, track what’s next, and never lose a good book again.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button size="lg" render={<Link to="/register" />}>
              Create account
            </Button>
            <Link
              className="text-sm underline underline-offset-4 transition-colors hover:text-primary"
              to="/login"
            >
              Sign in to an existing shelf
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <Shelf />
        </div>
      </div>
    </section>
  )
}

function Shelf() {
  return (
    <figure className="lg:pl-10">
      <div className="flex items-end justify-center gap-3 border-b border-foreground/20 pb-px sm:gap-4">
        <div
          aria-hidden
          className="flex h-44 w-28 -rotate-3 items-end rounded-sm bg-gradient-to-br from-amber-200 to-amber-500 p-2 shadow-xl shadow-foreground/20"
        >
          <span className="text-[0.55rem] tracking-[0.25em] text-amber-950 uppercase">
            Your books
          </span>
        </div>
        <div className="flex h-52 w-14 items-center justify-center rounded-sm bg-foreground text-background shadow-xl shadow-foreground/20">
          <span className="text-[0.55rem] tracking-[0.3em] uppercase [writing-mode:vertical-rl]">
            Manifold vol. 1
          </span>
        </div>
        <div
          aria-hidden
          className="flex h-40 w-24 rotate-2 items-end rounded-sm bg-gradient-to-br from-stone-300 to-stone-500 p-2 shadow-xl shadow-foreground/20"
        >
          <span className="text-[0.55rem] tracking-[0.25em] text-stone-900 uppercase">
            At hand
          </span>
        </div>
      </div>

      <figcaption className="mt-5 text-center text-xs text-muted-foreground">
        Books you prefer.
      </figcaption>
    </figure>
  )
}

function EntriesSection() {
  return (
    <section
      className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28"
      id="entries"
    >
      <div className="flex items-baseline justify-between border-b border-border pb-4">
        <h2 className="font-heading text-4xl tracking-tight sm:text-5xl">
          Contents
        </h2>
        <span className="text-[0.65rem] tracking-[0.2em] text-muted-foreground uppercase">
          five entries
        </span>
      </div>

      <ul>
        {ENTRIES.map((entry, index) => (
          <li
            className="grid grid-cols-[2.5rem_1fr] items-baseline gap-x-4 gap-y-2 border-b border-border/60 py-6 sm:grid-cols-[4rem_1fr_1.4fr] sm:gap-x-8 sm:py-7"
            key={entry.title}
          >
            <span className="font-heading text-sm text-muted-foreground tabular-nums">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 className="font-heading text-2xl leading-tight sm:text-3xl">
              {entry.title}
            </h3>
            <p className="col-start-2 text-sm text-muted-foreground sm:col-start-3 sm:text-base">
              {entry.body}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StepsSection() {
  return (
    <section
      className="scroll-mt-20 border-y border-border/70 bg-muted/40"
      id="steps"
    >
      <div className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
        <h2 className="font-heading text-4xl tracking-tight sm:text-5xl">
          How it works
        </h2>

        <ol className="mt-12 grid gap-10 sm:grid-cols-3 sm:gap-8">
          {STEPS.map((step, index) => (
            <li className="border-t border-border pt-5" key={step.title}>
              <span className="font-heading text-4xl text-primary tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-3 font-heading text-2xl">{step.title}</h3>
              <p className="mt-2 max-w-xs text-sm text-muted-foreground">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function StartSection() {
  return (
    <section className="landing-band">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-20 sm:px-8 md:flex-row md:items-center md:justify-between lg:py-24">
        <h2 className="max-w-xl font-heading text-4xl leading-[1.05] tracking-tight text-balance sm:text-5xl lg:text-6xl">
          Start with one book.
        </h2>

        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" render={<Link to="/register" />}>
            Create account
          </Button>
          <Button size="lg" variant="outline" render={<Link to="/login" />}>
            Sign in
          </Button>
        </div>
      </div>
    </section>
  )
}

function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-heading text-2xl leading-none">Manifold</p>
          <p className="mt-2 text-[0.6rem] tracking-[0.22em] text-muted-foreground uppercase">
            personal digital library
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <a
            className="transition-colors hover:text-foreground"
            href="#entries"
          >
            Contents
          </a>
          <a className="transition-colors hover:text-foreground" href="#steps">
            How it works
          </a>
          <Link className="transition-colors hover:text-foreground" to="/login">
            Sign in
          </Link>
          <Link
            className="transition-colors hover:text-foreground"
            to="/register"
          >
            Create account
          </Link>
        </nav>
      </div>
    </footer>
  )
}
