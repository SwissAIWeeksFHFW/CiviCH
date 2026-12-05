// Co-authored-by: Claude Code <noreply@anthropic.com>
// Chat thread rows from Figma v2: assistant message with avatar (36:154) and
// the user's bubble (36:160). Model text is rendered as plain text only.
import Image from "next/image";
import avatar from "@/public/brand/avatar.svg";
import type { ReactNode } from "react";
import { messages } from "@/lib/i18n/messages";

export function AssistantMessage({
  text,
  continued = false,
  info,
  children,
}: {
  text: string;
  /** Inline after the text, e.g. the "Why I need this" button of a question. */
  info?: ReactNode;
  /** Follows another assistant message: no second avatar, as in Figma. */
  continued?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      {continued ? (
        <span aria-hidden className="w-8 shrink-0" />
      ) : (
        <Image
          src={avatar}
          alt=""
          width={32}
          height={32}
          unoptimized
          className="shrink-0"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <p className="text-chat whitespace-pre-line">
          <span className="sr-only">{messages.chat.assistant}: </span>
          {text}
          {info}
        </p>
        {children}
      </div>
    </li>
  );
}

export function UserBubble({ text }: { text: string }) {
  return (
    <li className="flex justify-end">
      <p className="max-w-[80%] rounded-bubble bg-primary px-4.5 py-3.5 text-chat break-words text-primary-foreground">
        <span className="sr-only">{messages.chat.you}: </span>
        {text}
      </p>
    </li>
  );
}
