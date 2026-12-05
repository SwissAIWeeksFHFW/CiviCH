// Co-authored-by: Claude Code <noreply@anthropic.com>
// "Start over" = Forget me (#57, US-4): the header button asks first, then
// deletes everything this device keeps (the IndexedDB profile) before the
// caller resets the screen. Not in Figma v2 beyond the header text (38:600);
// the dialog is a shadcn AlertDialog in the v2 card and pill style.
"use client";

import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { messages } from "@/lib/i18n/messages";
import { forgetMe, ForgetMeBlockedError } from "@/lib/profile-store";

const t = messages.startOver;

type StartOverDialogProps = {
  /** Runs after the wipe succeeded: reset the in-memory state, go home. */
  onWiped: () => void;
  /** Deletes the stored data; the app's profile store by default. */
  wipe?: () => Promise<unknown>;
};

export function StartOverDialog({
  onWiped,
  wipe = forgetMe,
}: StartOverDialogProps) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wiped = useRef(false);

  const confirm = async () => {
    setDeleting(true);
    setError(null);
    try {
      await wipe();
    } catch (e) {
      setError(e instanceof ForgetMeBlockedError ? t.blocked : t.failed);
      setDeleting(false);
      return;
    }
    wiped.current = true;
    setDeleting(false);
    setOpen(false);
    onWiped();
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (deleting) return;
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <AlertDialogTrigger className="rounded-md text-label leading-[1.4] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4">
        {messages.header.startOver}
      </AlertDialogTrigger>
      <AlertDialogContent
        // The trigger is gone after the wipe (home has no Start over): the
        // home screen takes focus instead of Radix returning it.
        onCloseAutoFocus={(e) => {
          if (wiped.current) e.preventDefault();
        }}
        className="gap-5 rounded-panel border border-border p-6 shadow-card ring-0 data-[size=default]:max-w-[calc(100vw-2rem)] data-[size=default]:sm:max-w-md"
      >
        <AlertDialogHeader className="place-items-start gap-2 text-left">
          <AlertDialogTitle className="text-xl leading-[1.3] font-bold">
            {t.title}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-label leading-[1.45] text-pretty text-muted-foreground">
            {t.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0 sm:justify-end">
          <AlertDialogCancel
            disabled={deleting}
            className="h-auto rounded-full border-[1.5px] border-foreground bg-card px-5 py-2.5 text-label font-semibold hover:bg-muted"
          >
            {t.cancel}
          </AlertDialogCancel>
          {/* Dark primary pill, as v2's main buttons; the title and text say
              that it deletes. */}
          <AlertDialogAction
            disabled={deleting}
            onClick={(e) => {
              // Keep the dialog open until the data is really gone.
              e.preventDefault();
              void confirm();
            }}
            className="h-auto rounded-full px-5 py-2.5 text-label font-semibold"
          >
            {deleting ? t.deleting : t.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
