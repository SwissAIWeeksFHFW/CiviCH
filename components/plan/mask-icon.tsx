// Co-authored-by: Claude Code <noreply@anthropic.com>
// A Figma icon (public/icons) drawn in the current text colour, so one SVG
// serves every phase accent. Decorative: the text next to it carries meaning.
import type { StaticImageData } from "next/image";
import { cn } from "@/lib/utils";

export function MaskIcon({
  src,
  className,
}: {
  src: StaticImageData;
  className?: string;
}) {
  const url = `url(${src.src})`;
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block shrink-0 bg-current", className)}
      style={{
        maskImage: url,
        WebkitMaskImage: url,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    />
  );
}
