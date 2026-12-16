"use client";

import { lazy } from "react";

/*
 * The building layout renders the demo strip and the persona rows only in a
 * demo copy, but importing them directly put their code in the initial
 * JavaScript of every building page (docs/perf.md § M8). Through lazy
 * references the chunk loads only where they render; the server still
 * renders them into the HTML, so nothing moves while it loads.
 */
const load = () => import("./demo-chrome");

export const DemoStrip = lazy(() => load().then((m) => ({ default: m.DemoStrip })));
export const PersonaSwitcher = lazy(() => load().then((m) => ({ default: m.PersonaSwitcher })));
