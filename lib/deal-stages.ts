// Bulldog's sales pipeline stages, in board order. Pure: safe for client components.
import type { DealStage } from "@/generated/prisma/enums";

export const OPEN_DEAL_STAGES = ["cold", "warm", "estimate_requested", "estimate_scheduled", "in_draft", "proposal_sent", "on_hold", "rejected"] as const satisfies readonly DealStage[];
export type OpenDealStage = (typeof OPEN_DEAL_STAGES)[number];

export const DEAL_STAGE_LABEL: Record<DealStage, string> = {
  cold: "Cold Leads",
  warm: "Warm Leads",
  estimate_requested: "Estimate Requested",
  estimate_scheduled: "Estimate Scheduled",
  in_draft: "In Draft",
  proposal_sent: "Proposal Sent",
  on_hold: "On Hold",
  rejected: "Proposal Rejected",
  won: "Won",
};

/** Column header colors on the board. */
export const DEAL_STAGE_HEAD: Record<OpenDealStage, string> = {
  cold: "bg-blue-100/70 border-blue-100",
  warm: "bg-orange-100/70 border-orange-100",
  estimate_requested: "bg-lime-100/70 border-lime-100",
  estimate_scheduled: "bg-yellow-100/70 border-yellow-100",
  in_draft: "bg-slate-100 border-slate-200",
  proposal_sent: "bg-violet-100/70 border-violet-100",
  on_hold: "bg-gray-100 border-gray-200",
  rejected: "bg-rose-100/70 border-rose-100",
};

export const dealStageIndex = (s: DealStage) => (s === "won" ? 99 : OPEN_DEAL_STAGES.indexOf(s));
