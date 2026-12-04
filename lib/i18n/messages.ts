// Co-authored-by: Claude Code <noreply@anthropic.com>
// English UI strings, keyed by screen. Components never inline user-facing
// text; DE/FR/IT and the language switch come with #100.
export const messages = {
  brand: {
    name: "CiviCH",
    homeLink: "CiviCH, back to the start",
  },
  header: {
    startOver: "Start over",
    language: "Language",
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
  },
  steps: {
    regionLabel: "Your steps",
  },
} as const;

export type Messages = typeof messages;
