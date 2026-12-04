// Co-authored-by: Claude Code <noreply@anthropic.com>
// Header from Figma v2 (36:46 home, 36:138 chat): logo, Start over, language.
import Image from "next/image";
import logoMark from "@/public/brand/logo-mark.svg";
import chevDown from "@/public/icons/chevdown.svg";
import Link from "next/link";
import { messages } from "@/lib/i18n/messages";

const t = messages;

type SiteHeaderProps = {
  /** Shown once a conversation exists. The wipe itself is #57. */
  onStartOver?: () => void;
};

export function SiteHeader({ onStartOver }: SiteHeaderProps) {
  return (
    <header className="flex h-18 shrink-0 items-center justify-between border-b border-border bg-card px-8">
      <Link
        href="/"
        aria-label={t.brand.homeLink}
        className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        <Image
          src={logoMark}
          alt=""
          width={30}
          height={30}
          unoptimized
          priority
        />
        <span className="text-xl leading-[1.4] font-bold">{t.brand.name}</span>
      </Link>
      <div className="flex items-center gap-5">
        {onStartOver ? (
          <button
            type="button"
            onClick={onStartOver}
            className="rounded-md text-[0.9375rem] leading-[1.4] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            {t.header.startOver}
          </button>
        ) : null}
        <LanguageSelect />
      </div>
    </header>
  );
}

/** UI only: English is the only language until #100 adds the catalogues. */
function LanguageSelect() {
  return (
    <div className="relative">
      <select
        aria-label={t.header.language}
        defaultValue="en"
        className="appearance-none rounded-full border border-border bg-card py-2 pr-8 pl-3.5 text-[0.9375rem] leading-[1.4] font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <option value="en">{t.languages.en}</option>
        <option value="de" disabled>
          {t.languages.de}
        </option>
        <option value="fr" disabled>
          {t.languages.fr}
        </option>
        <option value="it" disabled>
          {t.languages.it}
        </option>
      </select>
      <Image
        src={chevDown}
        alt=""
        width={16}
        height={16}
        unoptimized
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2"
      />
    </div>
  );
}
