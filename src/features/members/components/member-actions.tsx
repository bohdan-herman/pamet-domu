"use client";

import { Ellipsis } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";

export interface MemberActionLabels {
  actions: string;
  makeBoard: string;
  makeOwner: string;
  /** "Odebrat z domu…", or "Opustit dům…" on the viewer's own row. */
  revoke: string;
  revokeTitle: string;
  revokeBody: string;
  revokeConfirm: string;
  cancel: string;
  lastBoard: string;
  /** Toasts, already naming the person (C§9; design review M1, m-6). */
  nowBoard: string;
  nowOwner: string;
  removed: string;
}

export interface MemberActionsProps {
  locale: string;
  buildingId: string;
  membershipId: string;
  role: "board" | "owner";
  canLeaveBoard: boolean;
  labels: MemberActionLabels;
}

const load = () => import("./member-actions-popup");
const MemberActionsPopup = lazy(() => load().then((m) => ({ default: m.MemberActionsPopup })));

/** A member row's "⋯" (04-screens § 14); the menu loads on first use. */
export function MemberActions(props: MemberActionsProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<MemberActionsPopup {...props} />}
      trigger={(trigger) => (
        <div className="flex flex-col items-end gap-1">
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
        </div>
      )}
    />
  );
}
