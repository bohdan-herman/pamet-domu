"use client";

import { lazy, type ComponentProps } from "react";
import type * as Chrome from "./demo-chrome";

/*
 * The building layout renders the demo strip and the persona rows only in a
 * demo copy, but importing them directly put their code in the initial
 * JavaScript of every building page (docs/perf.md § M8). Behind these
 * wrappers the chunk loads only where they render; the server still renders
 * them into the HTML, so nothing moves while it loads. (A lazy component
 * cannot be the client reference itself: React refuses a lazy type that
 * resolves to another lazy one.)
 */
const load = () => import("./demo-chrome");
const Strip = lazy(() => load().then((m) => ({ default: m.DemoStrip })));
const Switcher = lazy(() => load().then((m) => ({ default: m.PersonaSwitcher })));

export function DemoStrip(props: ComponentProps<typeof Chrome.DemoStrip>) {
  return <Strip {...props} />;
}

export function PersonaSwitcher(props: ComponentProps<typeof Chrome.PersonaSwitcher>) {
  return <Switcher {...props} />;
}
