// Co-authored-by: Claude Code <noreply@anthropic.com>
// Pill input with send button from Figma v2 (home 36:122, chat 36:175).
// The mic icon is hidden until voice input exists (#98).
"use client";

import Image from "next/image";
import sendIcon from "@/public/icons/send.svg";
import { useEffect, useId, useRef, useState } from "react";
import { messages } from "@/lib/i18n/messages";

type PromptInputProps = {
  label: string;
  placeholder: string;
  onSubmit: (text: string) => void;
  /** Max characters; input is size-limited (AGENTS.md security). */
  maxLength?: number;
  /** Waiting for an answer: typing ahead is fine, sending is not. */
  busy?: boolean;
  /** No answer is possible, so nothing can be sent (#134). */
  disabled?: boolean;
  /**
   * Focus the input whenever this changes (and is set): a question answered
   * by typing takes focus when it appears, like the pills do (#126, #194).
   */
  focusKey?: string | number;
};

export function PromptInput({
  label,
  placeholder,
  onSubmit,
  maxLength = 1000,
  busy = false,
  disabled = false,
  focusKey,
}: PromptInputProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusKey !== undefined) input.current?.focus();
  }, [focusKey]);
  const [text, setText] = useState("");
  const trimmed = text.trim();

  return (
    <form
      className="flex w-full items-center gap-3 rounded-full border-[1.5px] border-border bg-card py-2 pr-2 pl-6 focus-within:border-foreground"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled || busy || !trimmed) return;
        onSubmit(trimmed);
        setText("");
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        ref={input}
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-chat outline-none placeholder:text-subtle-foreground disabled:cursor-not-allowed"
      />
      <button
        type="submit"
        aria-label={messages.home.send}
        disabled={disabled || busy || !trimmed}
        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Image src={sendIcon} alt="" width={20} height={20} unoptimized />
      </button>
    </form>
  );
}
