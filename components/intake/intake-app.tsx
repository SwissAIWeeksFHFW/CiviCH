// Co-authored-by: Claude Code <noreply@anthropic.com>
// Top-level intake flow: home (full width) → conversation + steps (50/50
// split, Figma v2 36:151). Wiring to /api/intake is #53; the steps panel
// content is #112.
"use client";

import { useState } from "react";
import { SiteFooter } from "@/app/(main)/_components/site-footer";
import { SiteHeader } from "@/app/(main)/_components/site-header";
import { messages } from "@/lib/i18n/messages";
import { HomeScreen, type IntakeStart } from "./home-screen";
import { PromptInput } from "./prompt-input";

type ChatMessage = { id: number; role: "user"; text: string };

function firstMessage(start: IntakeStart): string {
  return start.kind === "text"
    ? start.text
    : messages.home.procedures[start.procedure.id].title;
}

export function IntakeApp() {
  const [messagesList, setMessages] = useState<ChatMessage[]>([]);

  const add = (text: string) =>
    setMessages((prev) => [...prev, { id: prev.length, role: "user", text }]);

  // Nothing is stored yet, so starting over only resets this screen; the
  // full wipe with confirmation comes with #57.
  const startOver = () => setMessages([]);

  if (messagesList.length === 0) {
    return (
      <>
        <SiteHeader />
        <HomeScreen onStart={(start) => add(firstMessage(start))} />
        <SiteFooter />
      </>
    );
  }

  return (
    <>
      <SiteHeader onStartOver={startOver} />
      <div className="grid flex-1 grid-cols-1 md:grid-cols-2">
        <section
          aria-label={messages.chat.regionLabel}
          className="flex flex-col gap-6 border-r border-border bg-card px-12 pt-10 pb-8"
        >
          <ol aria-live="polite" className="flex flex-1 flex-col gap-6">
            {messagesList.map((m) => (
              <li key={m.id} className="flex justify-end">
                <p className="max-w-[80%] rounded-bubble bg-primary px-4.5 py-3.5 text-chat text-primary-foreground">
                  <span className="sr-only">{messages.chat.you}: </span>
                  {m.text}
                </p>
              </li>
            ))}
          </ol>
          <PromptInput
            label={messages.chat.inputLabel}
            placeholder={messages.chat.placeholder}
            onSubmit={add}
          />
        </section>
        <section
          aria-label={messages.steps.regionLabel}
          className="bg-background px-12 pt-10 pb-8"
        />
      </div>
    </>
  );
}
