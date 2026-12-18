"use client";

import { ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import { QUESTION_MAX } from "@/lib/ask";
import { handOffQuestion } from "@/features/ask/pending";

/**
 * The home's ask box (04-screens § 3): a question or one of three example
 * chips opens Ask with the question already streaming. The question
 * travels in this tab's sessionStorage, never in the URL. `/` focuses it.
 */
export function HomeAskBox({
  askHref,
  buildingId,
  labels,
  examples,
}: {
  askHref: string;
  buildingId: string;
  labels: { label: string; placeholder: string; send: string; examples: string };
  examples: string[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState("");
  const [leaving, setLeaving] = useState(false);
  usePageshowReset(() => setLeaving(false));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ask = (text: string) => {
    const trimmed = text.trim();
    if (trimmed === "" || leaving) return;
    setLeaving(true);
    handOffQuestion(buildingId, trimmed);
    router.push(askHref);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(question);
  };

  return (
    <section aria-label={labels.label} className="flex flex-col gap-3">
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor="home-ask" className="sr-only">
          {labels.label}
        </label>
        <input
          ref={input}
          id="home-ask"
          className="input flex-1"
          maxLength={QUESTION_MAX}
          placeholder={labels.placeholder}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          autoComplete="off"
        />
        <button
          type="submit"
          className="btn btn-primary btn-icon"
          aria-label={labels.send}
          aria-busy={leaving || undefined}
        >
          <ArrowUp aria-hidden strokeWidth={1.75} />
        </button>
      </form>
      <div
        role="group"
        aria-label={labels.examples}
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
      >
        {examples.map((example) => (
          <button key={example} type="button" className="chip" onClick={() => ask(example)}>
            {example}
          </button>
        ))}
      </div>
    </section>
  );
}
