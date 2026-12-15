import { useEffect, useRef, useState } from "react";

const STATIC_QUIPS = [
  "404: sleep not found.",
  "Pizza at 3 AM is a valid food group.",
  'git commit -m "final final FINAL"',
  "I check five sites so you don't have to.",
  "Your next big idea is one weekend away.",
  "Beep boop. Scanning for prizes.",
  "Teammates wanted. Snacks provided. Probably.",
  "I woke up at 4:47 AM for you.",
  "Ship it. Fix it. Ship it again.",
  "Is it a bug or a feature? Yes.",
  "Coffee status: dangerously low.",
  "Psst. Save the ones you like!",
  "Dates come from the source. I never guess.",
  "Have you had water today, builder?",
  "Mentors are friends you haven't met yet.",
  "Ctrl+S your code. And your weekend.",
  "Tip: give your team a silly name.",
  "One more feature, they said. 6 hours ago.",
  "Pikachu or Charmander? Think fast.",
  "Would you pet a Snorlax? Be honest.",
  "Is Bulbasaur underrated? (Yes.)",
  "Tabs or spaces? Choose wisely.",
  "Dark mode or light mode? I know mine.",
  "3 AM snack: pizza or biryani?",
  "Solo or team hackathons?",
  "Coffee or chai, builder?",
];

export function useQuip() {
  const [quipText, setQuipText] = useState("");
  const [quipOn, setQuipOn] = useState(false);
  const lastQuipRef = useRef("");
  const timerRef = useRef(null);
  const hideTimerRef = useRef(null);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const showRandomQuip = () => {
    clearTimers();
    if (typeof document !== "undefined" && document.hidden) {
      timerRef.current = window.setTimeout(showRandomQuip, 10000);
      return;
    }

    const pool = STATIC_QUIPS.filter((q) => q !== lastQuipRef.current);
    const next = pool[Math.floor(Math.random() * pool.length)] ?? STATIC_QUIPS[0];
    lastQuipRef.current = next;
    setQuipText(next);
    setQuipOn(true);

    hideTimerRef.current = window.setTimeout(() => {
      setQuipOn(false);
    }, 4500);

    const nextGapMs = 30000 + Math.random() * 60000;
    timerRef.current = window.setTimeout(showRandomQuip, nextGapMs);
  };

  useEffect(() => {
    timerRef.current = window.setTimeout(showRandomQuip, 4000);
    return () => {
      clearTimers();
    };
  }, []);

  return {
    quipText,
    quipOn,
    sayNow: showRandomQuip,
  };
}

export default function Quip({ text, show, className = "" }) {
  if (!show) return null;

  return (
    <div className={`quip show ${className}`} aria-hidden="true">
      {text}
    </div>
  );
}
