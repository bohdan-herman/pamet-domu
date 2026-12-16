"use client";

import { lazy, type ReactNode } from "react";
import { OnDemand } from "@/components/ui/on-demand";

export interface CreateInviteLabels {
  create: string;
  createTitle: string;
  unit: string;
  unitNone: string;
  unitChoose: string;
  role: string;
  roleOwner: string;
  roleBoard: string;
  days: string;
  daysHint: string;
  uses: string;
  usesHint: string;
  submit: string;
  close: string;
  cancel: string;
  done: string;
  another: string;
  code: string;
  link: string;
  copy: string;
  copied: string;
  share: string;
  print: string;
  codeOnce: ReactNode;
  qrAlt: string;
  printEyebrow: string;
  printUnit: string; // contains {unit}
  printValid: string; // contains {date}
  printSteps: [string, string, string];
}

export interface CreateInviteProps {
  locale: string;
  buildingId: string;
  units: { id: string; label: string }[];
  labels: CreateInviteLabels;
}

const load = () => import("./create-invite-sheet");
const CreateInviteSheet = lazy(() => load().then((m) => ({ default: m.CreateInviteSheet })));

/** "Vytvořit pozvánku" (04-screens § 14); the sheet loads on first use. */
export function CreateInvite(props: CreateInviteProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<CreateInviteSheet {...props} />}
      trigger={(trigger) => (
        <button type="button" className="btn btn-primary" aria-haspopup="dialog" {...trigger}>
          {props.labels.create}
        </button>
      )}
    />
  );
}
