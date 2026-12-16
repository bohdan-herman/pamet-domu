"use client";

import { Ellipsis } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";

export interface RevokeInviteLabels {
  /** "Zrušit pozvánku…" */
  revoke: string;
  /** "Akce pozvánky: Jednotka 40" (the phone row menu) */
  actions: string;
  /** The toast: "Pozvánka je zrušená." */
  revoked: string;
  title: string;
  body: string;
  confirm: string;
  keep: string;
}

export interface RevokeInviteProps {
  locale: string;
  buildingId: string;
  inviteId: string;
  variant: "button" | "menu";
  labels: RevokeInviteLabels;
}

const load = () => import("./revoke-invite-popup");
const RevokeInvitePopup = lazy(() => load().then((m) => ({ default: m.RevokeInvitePopup })));

/** "Zrušit pozvánku…" (04-screens § 14); the confirmation loads on first use. */
export function RevokeInvite(props: RevokeInviteProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<RevokeInvitePopup {...props} />}
      trigger={(trigger) => (
        <div className="flex flex-col items-end gap-1">
          {props.variant === "button" ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-haspopup="dialog"
              {...trigger}
            >
              {props.labels.revoke}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={props.labels.actions}
              aria-haspopup="menu"
              aria-expanded={false}
              {...trigger}
            >
              <Ellipsis aria-hidden strokeWidth={1.75} />
            </button>
          )}
        </div>
      )}
    />
  );
}
