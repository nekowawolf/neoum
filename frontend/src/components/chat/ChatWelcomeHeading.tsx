"use client";

import { Fragment, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Logo from "@/components/Logo";

const GREETINGS = [
  "Where would you like to begin?",
  "Hi. What can I do for you?",
  "Hi! What's on your mind today?",
  "Hi. How can I help?",
  "Hello, let's start chatting",
  "Whenever you're ready",
];

function shuffleGreetings(greetings: string[]) {
  const shuffled = [...greetings];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

export default function ChatWelcomeHeading() {
  const [greeting, setGreeting] = useState(GREETINGS[0]);
  const reduceMotion = useReducedMotion();
  const layoutTransition = { duration: reduceMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] as const };

  /* Show Every Greeting Before Reshuffling, Without Consecutive Repeats */
  useEffect(() => {
    let remaining = shuffleGreetings(GREETINGS);
    let previous = "";
    function showNextGreeting() {
      if (remaining.length === 0) {
        remaining = shuffleGreetings(GREETINGS);
        if (remaining[0] === previous) [remaining[0], remaining[1]] = [remaining[1], remaining[0]];
      }
      const next = remaining.shift();
      if (!next) return;
      previous = next;
      setGreeting(next);
    }
    /* Randomize After Hydration Without Flashing a Fixed First Greeting */
    const frame = window.requestAnimationFrame(showNextGreeting);
    const timer = window.setInterval(showNextGreeting, 7000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="welcome-heading mb-6 flex w-full justify-center sm:mb-7">
      <motion.div layout layoutDependency={greeting} transition={{ layout: layoutTransition }} className="flex max-w-full flex-col items-center justify-center gap-2.5 text-center sm:flex-row sm:gap-3">
        <motion.span layout="position" layoutDependency={greeting} transition={{ layout: layoutTransition }} className="inline-flex shrink-0"><Logo className="size-10 sm:size-9" /></motion.span>
        {/* Reserve the Padded Desktop Line Height Before the First Greeting Mounts */}
        <motion.h1 layout="position" layoutDependency={greeting} transition={{ layout: layoutTransition }} className="relative grid min-h-[2.6em] min-w-0 max-w-full items-center text-[19px] leading-snug font-semibold tracking-tight sm:min-h-[calc(1lh+0.5rem)] sm:text-[24px]">
          <span className="sr-only">{GREETINGS[0]}</span>
          {/* Center the Logo and Current Greeting as One Naturally Sized Group */}
          <span aria-hidden="true" className="relative grid overflow-hidden py-1">
            {/* Keep Layout Transitions Concurrent and Clip the Outgoing Greeting */}
            <AnimatePresence mode="popLayout">
              {greeting && <motion.span key={greeting} initial="hidden" animate="visible" exit="exit" variants={{ hidden: { opacity: 1 }, visible: { opacity: 1, transition: { delayChildren: reduceMotion ? 0 : 0.2, staggerChildren: reduceMotion ? 0 : 0.025 } }, exit: { opacity: 0, transition: { duration: reduceMotion ? 0 : 0.2, ease: "easeInOut", delayChildren: 0, staggerChildren: 0 } } }} className="col-start-1 row-start-1 self-center">
                {/* Reveal Letters From Left to Right Without Breaking Words */}
                {greeting.split(" ").map((word, wordIndex) => <Fragment key={wordIndex}>
                  {wordIndex > 0 && " "}
                  <span className="inline-block whitespace-nowrap">{Array.from(word).map((letter, letterIndex) => <motion.span key={letterIndex} variants={{ hidden: { opacity: 0, x: reduceMotion ? 0 : -4 }, visible: { opacity: 1, x: 0, transition: { duration: reduceMotion ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] } }, exit: { opacity: 0, x: 0, transition: { duration: reduceMotion ? 0 : 0.2, ease: "easeInOut" } } }} className="inline-block">{letter}</motion.span>)}</span>
                </Fragment>)}
              </motion.span>}
            </AnimatePresence>
          </span>
        </motion.h1>
      </motion.div>
    </div>
  );
}