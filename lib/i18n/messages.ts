// Co-authored-by: Claude Code <noreply@anthropic.com>
// English UI strings, keyed by screen. Components never inline user-facing
// text; DE/FR/IT and the language switch come with #100. Placeholders like
// {from} are filled with format() from ./format.

/** Locale for Intl date formatting, e.g. "1 March 2027". */
export const locale = "en-CH";

export const messages = {
  brand: {
    name: "CiviCH",
    homeLink: "CiviCH, back to the start",
  },
  header: {
    startOver: "Start over",
    language: "Language",
  },
  /** Start over = Forget me: the confirmation before the local wipe (#57). */
  startOver: {
    title: "Start over and delete your data?",
    description:
      "This deletes everything CiviCH keeps on this device: your answers, what was read from your documents and your progress. Nothing is stored on our server, so nothing else needs deleting.",
    cancel: "Keep my data",
    confirm: "Delete and start over",
    deleting: "Deleting…",
    blocked:
      "Your data could not be deleted because CiviCH is open in another tab. Close the other tabs and try again.",
    failed: "Your data could not be deleted. Please try again.",
  },
  languages: {
    en: "English",
    de: "Deutsch",
    fr: "Français",
    it: "Italiano",
  },
  footer: {
    free: "Free",
    languages: "English, Deutsch, Français, Italiano",
  },
  home: {
    title: "What do you need to do?",
    subtitle: "Pick one. I'll guide you, one step at a time.",
    choicesLabel: "Procedures",
    cta: "Let's start",
    orOwnWords: "or tell me in your own words",
    inputLabel: "Describe what you need to do",
    placeholder: 'e.g. "I\'m moving from Morges to Lausanne in March"',
    send: "Send",
    procedures: {
      moving: {
        title: "I'm moving",
        subtitle: "New flat or new town in Vaud",
      },
      marriage: {
        title: "I'm getting married",
        subtitle: "Papers, dates and the civil office",
      },
      citizenship: {
        title: "Become Swiss",
        subtitle: "Check if you can apply, then how",
      },
    },
  },
  chat: {
    regionLabel: "Conversation",
    inputLabel: "Your answer",
    placeholder: "Type your answer…",
    you: "You said",
    assistant: "CiviCH said",
    confirmed:
      "Got it. A few more questions, so I only show the steps that apply to you.",
    correct: "No problem. What should I change? Tell me in your own words.",
    demoNoUpdate:
      "Thanks. In this demo I can't update facts from your words yet, so here is what I understood again.",
    done: "That's all I need for now. Your steps will appear on the right.",
    /** After a fact was changed or removed on its chip (#56). */
    factsUpdated: "Got it, I've updated what I know about you.",
    thinking: "Thinking…",
    clarify:
      "I'm not sure which procedure you mean. Could you tell me a bit more?",
    begin:
      "Let's start. A few questions, so I only show the steps that apply to you.",
    typedOffline:
      "In demo mode I can only read short answers, like a commune name or a date such as \u201c1 March\u201d. Could you try again?",
    understood: "I understood: {answer}. Is that right?",
    couldNotRead:
      "Sorry, I couldn't read an answer to my question from that. Could you try again in other words?",
    answerAgain: "No problem. Let's try that question again.",
    /** A date typed in the composer that couldn't be read (#194). */
    couldNotReadDate:
      "Sorry, I couldn't read a date from that. Try for example \u201c20 May\u201d, \u201c1.3.2027\u201d or \u201cnext month\u201d.",
    /** Before "I understood: …" for a date far from today (#194). */
    dateUnusualPast:
      "Careful: that date is more than {months} months ago, so some steps may already be overdue.",
    dateUnusualFuture:
      "Careful: that date is more than {years} years away, so deadlines may change before then.",
    /** A commune that is not on the official list of Vaud communes (#194). */
    notVaudCommune:
      "I couldn't find that among the communes of Vaud. This version only covers moves within Vaud: which Vaud commune is it?",
    /** The user named a place outside Vaud for their origin (#194). */
    outsideVaud:
      "This version of CiviCH only covers moves within Vaud, and that sounds like canton {canton}. Should I show you only the steps on the Vaud side?",
    /** Destination outside Vaud: nothing to plan (#194). */
    destinationOutsideVaud:
      "This version of CiviCH only covers moves to a commune in Vaud, and that sounds like canton {canton}. Which Vaud commune are you moving to?",
    outsideVaudContinue:
      "OK, let's plan a move within Vaud. Which Vaud commune are you moving from?",
    vaudOnlyEnd:
      "Understood. CiviCH can't plan this move yet. Use \u201cStart over\u201d if you'd like to plan a move within Vaud.",
    unavailable:
      "I can't reach Apertus right now. You can try again, or try the demo with a sample move.",
    somethingWrong:
      "Something went wrong on my side. You can try again, or try the demo with a sample move.",
    tryAgain: "Try again",
    useDemo: "Try the demo",
    demoStarted:
      "This is the demo: I'll answer as if you were Giulia, who is moving from Morges to Lausanne.",
    doneDisabled:
      "Nothing left to ask. Use \u201cStart over\u201d to begin again.",
    noScript:
      "Sorry, I lost track of your situation. Use \u201cStart over\u201d to begin again.",
  },
  answers: {
    yes: "Yes",
    no: "No",
    notQuite: "Not quite",
    ok: "OK",
    /** Name of the ⓘ button next to a question, and its popover title. */
    why: "Why I need this",
    invalidDate: "Enter a full date.",
  },
  facts: {
    title: "What I know about you",
    hint: "Something wrong? Click a fact to change or remove it.",
    /** Screen-reader text after a chip's label: the chip opens a popover. */
    chipAction: "change or remove",
    /** Popover title for one chip, e.g. "Morges → Lausanne". */
    editTitle: "Change “{label}”",
    remove: "Remove",
    /** When no question is known for the fact, it can only be removed. */
    removeOnly: "Remove it and I'll ask you again.",
    /** Name of the list of Vaud communes in the chip editor (#194). */
    communeOptions: "Communes of Vaud",
    route: "{from} → {to}",
    fromDocument: "from your document",
    /** Chip text for yes/no facts, by fact id. */
    boolean: {
      has_car: { yes: "Car", no: "No car" },
      has_dog: { yes: "Dog", no: "No dog" },
      has_children: { yes: "Children", no: "No children" },
    },
    booleanFallback: "{fact}: {answer}",
  },
  /** Fixture text for demo mode, used when Apertus can't be reached. */
  demo: {
    restatement:
      "So you're moving from Morges to Lausanne on 1 March 2027, with your car and your dog. Did I get that right?",
  },
  steps: {
    regionLabel: "Your steps",
  },
  /**
   * English wording for pack questions, by fact id. Packs are written in
   * French like their sources; these translate the pack's question and
   * `why` (packs/vd-moving/pack.yaml) and add labels for choice options.
   * A fact missing here is shown in the pack's own wording.
   */
  questions: {
    from_municipality: {
      text: "Which commune are you moving from?",
      why: "You report your departure to the Contrôle des habitants of your old commune, and each commune has its own procedure.",
    },
    to_municipality: {
      text: "Which commune in Vaud are you moving to?",
      why: "You register with the Contrôle des habitants of your new commune. The deadline to register depends on the commune.",
    },
    move_date: {
      text: "When do you move in?",
      why: "All deadlines (registration, vehicle, dog) count from this date.",
    },
    nationality: {
      text: "What is your nationality?",
      why: "Lausanne has different registration pages for Swiss citizens, EU/EFTA nationals and other nationalities.",
    },
    permit: {
      text: "Which residence permit do you have?",
      why: "With a B or L permit, you may need to renew it at the counter of your new commune.",
      options: {
        none: "None, I'm Swiss",
        B: "B permit",
        C: "C permit",
        L: "L permit",
      },
    },
    permit_expires_soon: {
      text: "Does your residence permit expire within the next 3 months?",
      why: "If your permit has to be renewed within 3 months, you go to the counter of your new commune for a combined fee.",
    },
    has_car: {
      text: "Do you have a vehicle registered in your name?",
      why: "The Service des automobiles must know your new address within 14 days.",
    },
    has_dog: {
      text: "Do you have a dog?",
      why: "A dog is deregistered in the old commune and registered in the new one, within 15 days in Lausanne.",
    },
    has_children: {
      text: "Are school-age children moving with you?",
      why: "Children who go to school have steps to take with their school.",
    },
  },
  plan: {
    title: "Your move to {to}",
    titleFallback: "Your steps",
    subtitle: "In order, from first to last. Tap a step to see what to do.",
    progress: "{done} of {total} done",
    progressLabel: "Steps done",
    stepsLabel: "Steps, in order",
    stepNumber: "Step {n}",
    stepDone: "Step {n}, done",
    building:
      "More steps are on their way. Answer the question on the left and I'll add them here.",
    movingDay: "Moving day",
    movingDayDetail: "{date} · Welcome to {to}!",
    movingDayDetailFallback: "{date}",
    /** Phase date range, e.g. "Feb – Mar". */
    range: "{from} – {to}",
    due: "by {date}",
    fee: "CHF {chf}",
    done: "Done",
    nextUp: "Next up",
    nextUpIn: "Next up · {when}",
    overdue: "Overdue · due {date}",
    /** The engine could not check this step: never guess, name who to ask. */
    unverified: "⚠ Unverified · ask {office}",
    unverifiedFallback: "⚠ Unverified · ask the office",
    inDays: "in {n} days",
    inOneDay: "tomorrow",
    today: "today",
    inWeeks: "in {n} weeks",
    notNeeded: "Not needed for you ({n})",
    /** Phase names by pack phase id; the pack's own label (French) otherwise. */
    phases: {
      before_move: "Before you move",
      after_move: "After you arrive",
    } as Record<string, string>,
    /** Progress of the /api/plan stream, announced to screen readers. */
    stream: {
      loading: "Building your plan…",
      factsLocked: "{n} facts confirmed",
      factsLockedOne: "1 fact confirmed",
      stepsApply: "{n} steps apply",
      stepsApplyOne: "1 step applies",
      explaining: "writing the details…",
      error: "I couldn't build your plan.",
      unknownPack: "I don't have checked rules for this procedure.",
      retry: "Try again",
      /** AI-drafted tier (#78): what Apertus is reading. */
      researchKnown: "Looking through the official pages I know…",
      researchWeb: "Searching official websites (ch.ch, vd.ch, admin.ch)…",
      researchDrafting: "Writing your plan from {n} official pages…",
      researchDraftingOne: "Writing your plan from 1 official page…",
    },
    /** Expanded card (Figma 38:863). */
    whatToDo: "What to do",
    haveReady: "Have these ready",
    whyTitle: "Why you need to do this",
    checked: "Checked against the official rules",
    officialPage: "Official page",
    /** Screen-reader text after an external link. */
    newTab: "(opens in a new tab)",
    how: {
      online: "online",
      in_person: "in person",
      either: "online or in person",
      post: "by post",
      phone: "by phone",
    },
    /** "Official sources" card (Figma 57:664). */
    sourcesLabel: "Official sources",
    sourcesTitle: "Check it on the official pages",
    sourcesIntro:
      "Every step above comes from an official page. Open one to read the same information straight from the authority.",
    sourceLink: "{host} · {title}",
    /** Steps Apertus generated from a commune's own pages (#186). */
    commune: {
      fromTitle: "Leaving {commune}",
      toTitle: "Arriving in {commune}",
      tier: "✎ Generated from {commune}'s official pages · quotes verified",
      reading: "Reading {commune}'s official pages…",
      unreadable:
        "⚠ Couldn't read {commune}'s website. Ask its population office what you need to do.",
      failed:
        "⚠ I couldn't check {commune}'s pages just now. Ask its population office what you need to do.",
      nothingMore: "{commune}'s pages list nothing more for you.",
      onPage: "On the official page",
      quoteChecked: "Quote checked against the page",
      dropped: "{n} statements were left out because they weren't on the page.",
      droppedOne: "1 statement was left out because it wasn't on the page.",
      readPages: "Pages read",
      stepsLabel: "Steps from {commune}'s pages",
    },
    /** A plan Apertus drafted for a procedure without a pack (#78). */
    drafted: {
      tier: "✎ AI-drafted · not rule-checked",
      intro:
        "I have no checked rules for this procedure, so I wrote these steps from official pages. Quotes are checked against the pages, but the steps themselves are not: confirm each one with the office named on it.",
      reasoningLabel: "How I built this plan",
      confirmWith: "Confirm with: {office}",
      noQuote:
        "None of the official pages I read covers this step. Ask {office} whether you need to do it.",
      unmatched: "Check the source · confirm with {office}",
      notMatched:
        "I wrote this step from the page linked above, but couldn't match its exact wording, so I don't show a quote. Check the details there or ask {office}.",
      source: "Source:",
      sources: "Sources:",
      searchedWeb: "Includes pages I found on official websites for you.",
      readPages: "Pages these steps were written from",
      stepsLabel: "AI-drafted steps, in order",
      empty: "I couldn't draft any steps from the official pages I found.",
    },
  },
} as const;

export type Messages = typeof messages;
