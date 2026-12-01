import { z } from "zod";

export const PROJECT_STATUSES = ["draft", "concepts_pending", "concepts_ready", "selected", "building", "demo_ready", "commercial_ready", "live", "suspended", "archived"] as const;
export const ProjectStatusSchema = z.enum(PROJECT_STATUSES);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const JOB_KINDS = ["concepts", "build", "deploy", "ai_edit", "translate", "cleanup", "domain_order"] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_STATUSES = ["queued", "running", "waiting", "succeeded", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const DEPLOYMENT_STATUSES = ["requested", "allocating", "uploading", "verifying", "ready", "failed"] as const;
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

export const DOMAIN_ORDER_STATUSES = [
  "quoted", "confirmed", "payment_pending", "paid_or_authorized", "registering", "registered", "dns_pending", "tls_pending", "active",
  "expired", "failed", "manual_review", "refund_pending", "refunded",
] as const;
export type DomainOrderStatus = (typeof DOMAIN_ORDER_STATUSES)[number];

type Transitions<S extends string> = Partial<Record<S, readonly S[]>>;

export const JOB_TRANSITIONS: Transitions<JobStatus> = {
  queued: ["running", "cancelled", "failed"],
  running: ["succeeded", "failed", "waiting", "cancelled", "running"],
  waiting: ["running", "cancelled", "failed"],
  failed: ["queued"], // explicit retry of safe steps only
};

export const DEPLOYMENT_TRANSITIONS: Transitions<DeploymentStatus> = {
  requested: ["allocating", "failed"],
  allocating: ["uploading", "failed"],
  uploading: ["verifying", "failed"],
  verifying: ["ready", "failed"],
};

export const DOMAIN_ORDER_TRANSITIONS: Transitions<DomainOrderStatus> = {
  quoted: ["confirmed", "expired"],
  confirmed: ["payment_pending", "paid_or_authorized", "expired", "failed"],
  payment_pending: ["paid_or_authorized", "failed", "expired"],
  paid_or_authorized: ["registering", "refund_pending", "manual_review"],
  registering: ["registered", "failed", "manual_review"],
  registered: ["dns_pending", "manual_review"],
  dns_pending: ["tls_pending", "manual_review"],
  tls_pending: ["active", "manual_review"],
  failed: ["refund_pending"],
  manual_review: ["registering", "registered", "refund_pending", "failed"],
  refund_pending: ["refunded", "manual_review"],
};

export function canTransition<S extends string>(table: Transitions<S>, from: S, to: S): boolean {
  return (table[from] ?? []).includes(to);
}
