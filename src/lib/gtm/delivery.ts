import { z } from "zod";
import { saveSetting } from "../db";
import { getManagerCodeById } from "../managers";
import type { Campaign } from "../sales/campaign";
import { isGrowthLab } from "./lab";
import {
  modeSchema,
  type Context,
  type Item,
  type Service,
} from "./model";
import {
  PORTAL_PATH,
  appendFeedback,
  applyApprovalWorkflowEffects,
  computeApprovalSnapshot,
  createPortalInvite,
  evaluateApprovalFreshness,
  extractFeedback,
  isClientFacingApproval,
  listDeliveryAudit,
  listPortalInvites,
  listSafeManagersForAdmin,
  recordDeliveryAudit,
  resolveAssignedManagerSummaries,
  revokePortalInvite,
  type DeliveryAuditRecord,
  type PortalInviteSummary,
} from "./portal";
import { Problem, items, put, readCampaign, remove, service } from "./store";

const dueSchema = z.union([
  z.literal(""),
  z.iso.date(),
  z.iso.datetime(),
]);

const setServiceSchema = z
  .strictObject({
    mode: modeSchema.optional(),
    managerIds: z.array(z.string().trim().min(1).max(128)).max(200).optional(),
  })
  .refine(
    (v) => v.mode !== undefined || v.managerIds !== undefined,
    { message: "Specify a service mode or manager assignment list." },
  );

const createInviteSchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  contactEmail: z
    .union([z.literal(""), z.string().trim().max(200).pipe(z.email())])
    .optional()
    .default(""),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  expiresAt: z.iso.datetime().optional(),
  maxUses: z.number().int().min(1).max(100).nullable().optional(),
});

const revokeInviteSchema = z.strictObject({
  inviteId: z.string().trim().min(1).max(128),
});

const approvalCategorySchema = z.enum([
  "target",
  "copy",
  "campaign_copy",
  "message",
  "proposal",
  "audience",
  "terms",
  "general",
]);

const assetKindSchema = z.enum([
  "message",
  "proposal",
  "campaign_template",
  "target_copy",
]);

const createApprovalSchema = z.strictObject({
  title: z.string().trim().min(2).max(240),
  category: approvalCategorySchema.optional().default("general"),
  targetId: z.string().trim().max(128).optional().default(""),
  assetKind: assetKindSchema.optional(),
  assetId: z.string().trim().max(128).optional().default(""),
  copy: z.string().trim().max(4000).optional().default(""),
  note: z.string().trim().min(2).max(2400),
  due: dueSchema.optional().default(""),
});

const resolveApprovalSchema = z
  .strictObject({
    id: z.string().trim().min(1).max(128),
    status: z.enum(["pending", "approved", "rejected"]).optional(),
    staffResolution: z.string().trim().max(2400).optional(),
    note: z.string().trim().max(2400).optional(),
    copy: z.string().trim().max(4000).optional(),
    feedback: z.string().trim().max(1200).optional(),
    reason: z.string().trim().max(1200).optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.staffResolution !== undefined ||
      v.note !== undefined ||
      v.copy !== undefined ||
      v.feedback !== undefined ||
      v.reason !== undefined,
    { message: "Provide at least one field to update on the approval request." },
  );

const createTaskSchema = z.strictObject({
  title: z.string().trim().min(2).max(240),
  owner: z.enum(["client", "staff"]),
  targetId: z.string().trim().max(128).optional().default(""),
  note: z.string().trim().min(1).max(2400),
  copy: z.string().trim().max(4000).optional().default(""),
  due: dueSchema.optional().default(""),
});

const resolveTaskSchema = z
  .strictObject({
    id: z.string().trim().min(1).max(128),
    status: z.enum(["open", "done"]).optional(),
    owner: z.enum(["client", "staff"]).optional(),
    note: z.string().trim().max(2400).optional(),
    outcome: z.string().trim().max(2400).optional(),
    feedback: z.string().trim().max(1200).optional(),
    due: dueSchema.optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.owner !== undefined ||
      v.note !== undefined ||
      v.outcome !== undefined ||
      v.feedback !== undefined ||
      v.due !== undefined,
    { message: "Provide at least one field to update on the task." },
  );

const publishReportSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(2).max(240),
  text: z.string().trim().min(5).max(20000),
  status: z.enum(["draft", "published"]).optional().default("published"),
  targetId: z.string().trim().max(128).optional().default(""),
});

const deleteItemSchema = z.strictObject({
  kind: z.enum(["task", "approval", "report"]),
  id: z.string().trim().min(1).max(128),
});

export interface StaffApprovedWorkSummary {
  campaignGates: {
    audienceApproved: boolean;
    termsApproved: boolean;
    copyApproved: boolean;
  };
  approvedTargets: Array<{
    id: string;
    company: string;
    review: string;
    next: string;
  }>;
  approvedApprovals: Array<{
    id: string;
    title: string;
    category: string;
    targetId: string;
    decidedAt: string;
    decidedBy: string;
    reason: string;
  }>;
  approvedMessages: Array<{
    id: string;
    title: string;
    targetId: string;
    approvedAt: string;
  }>;
  approvedProposals: Array<{
    id: string;
    title: string;
    targetId: string;
    updatedAt: string;
  }>;
}

export interface DeliveryStatePayload {
  isGrowthLab: boolean;
  service: Service;
  portalPath: string;
  invites: PortalInviteSummary[];
  audit: DeliveryAuditRecord[];
  assignedManagers: Array<{ id: string; label: string; revoked: boolean }>;
  managers: Array<{
    id: string;
    label: string;
    codePreview: string;
    revoked: boolean;
    expiresAt: string | null;
  }>;
  approvedWork: StaffApprovedWorkSummary;
  staleApprovals: Record<string, string>;
}

function buildStaffApprovedWork(
  campaign: Campaign,
  allItems: Item[],
): StaffApprovedWorkSummary {
  const approvedTargets = campaign.targets
    .filter((t) => t.review === "Approved" || t.review === "Contacted")
    .map((t) => ({
      id: t.id,
      company: t.company,
      review: t.review,
      next: t.next,
    }));

  const approvedApprovals = allItems
    .filter((i) => isClientFacingApproval(i) && i.status === "approved")
    .map((i) => ({
      id: i.id,
      title: i.title,
      category:
        typeof i.data.category === "string" ? i.data.category : "general",
      targetId: i.targetId,
      decidedAt:
        typeof i.data.decidedAt === "string" ? i.data.decidedAt : i.updatedAt,
      decidedBy:
        typeof i.data.decidedBy === "string" ? i.data.decidedBy : "",
      reason: typeof i.data.reason === "string" ? i.data.reason : "",
    }));

  const approvedMessages = allItems
    .filter((i) => i.kind === "message" && i.data.clientApproved === true)
    .map((i) => ({
      id: i.id,
      title: i.title,
      targetId: i.targetId,
      approvedAt:
        typeof i.data.approvedAt === "string" ? i.data.approvedAt : i.updatedAt,
    }));

  const approvedProposals = allItems
    .filter((i) => i.kind === "proposal" && i.status === "approved")
    .map((i) => ({
      id: i.id,
      title: i.title,
      targetId: i.targetId,
      updatedAt: i.updatedAt,
    }));

  return {
    campaignGates: {
      audienceApproved: campaign.audienceApproved,
      termsApproved: campaign.termsApproved,
      copyApproved: campaign.copyApproved,
    },
    approvedTargets,
    approvedApprovals,
    approvedMessages,
    approvedProposals,
  };
}

function buildDeliveryState(ctx: Context): DeliveryStatePayload {
  const clientId = ctx.campaign.id;
  const allItems = items(clientId);
  const fullCampaign = readCampaign(clientId) ?? ctx.campaign;
  const staleApprovals: Record<string, string> = {};
  for (const item of allItems) {
    if (isClientFacingApproval(item) && item.status === "pending") {
      const freshness = evaluateApprovalFreshness(fullCampaign, allItems, item);
      if (freshness.stale) {
        staleApprovals[item.id] = freshness.reason;
      }
    }
  }
  const lab = isGrowthLab(clientId);
  const liveSvc = service(clientId);
  return {
    isGrowthLab: lab,
    service: lab ? { ...liveSvc, mode: "managed" } : liveSvc,
    portalPath: PORTAL_PATH,
    invites: lab ? [] : listPortalInvites(clientId),
    audit: listDeliveryAudit(clientId, 60),
    assignedManagers: resolveAssignedManagerSummaries(clientId),
    managers: ctx.role === "admin" ? listSafeManagersForAdmin() : [],
    approvedWork: buildStaffApprovedWork(ctx.campaign, allItems),
    staleApprovals,
  };
}

function parseStrict<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new Problem(
      parsed.error.issues[0]?.message || "Invalid delivery action payload.",
      400,
    );
  }
  return parsed.data;
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;
  const now = new Date().toISOString();

  switch (action) {
    case "state": {
      return buildDeliveryState(ctx);
    }

    case "set_service": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator access required to update service mode or manager assignments.",
          403,
        );
      }
      const input = parseStrict(setServiceSchema, payload);
      const lab = isGrowthLab(clientId);
      if (lab && input.mode === "assisted") {
        throw new Problem(
          "Marvoz Growth Lab is an internal agency workspace and stays in Managed mode. Only manager team assignments can be updated for Growth Lab.",
          400,
        );
      }
      const current = service(clientId);

      let nextManagerIds = current.managerIds;
      if (input.managerIds !== undefined) {
        const deduped = Array.from(new Set(input.managerIds));
        for (const managerId of deduped) {
          const record = getManagerCodeById(managerId);
          if (!record) {
            throw new Problem(
              `Unknown manager ID in assignment: ${managerId}.`,
              400,
            );
          }
          if (record.revoked) {
            throw new Problem(
              `Cannot assign revoked manager "${record.label}".`,
              400,
            );
          }
        }
        nextManagerIds = deduped;
      }

      const nextService: Service = {
        mode: lab ? "managed" : (input.mode ?? current.mode),
        managerIds: nextManagerIds,
      };


      saveSetting("gtm:service:" + clientId, nextService);

      const changes: string[] = [];
      if (nextService.mode !== current.mode) {
        changes.push(`mode ${current.mode} -> ${nextService.mode}`);
      }
      if (input.managerIds !== undefined) {
        changes.push(
          nextManagerIds.length === 0
            ? isGrowthLab(clientId)
              ? "managers: admin-only (explicit assignment required)"
              : "managers: all active managers"
            : `managers: ${nextManagerIds.length} assigned`,
        );
      }

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: "admin",
        action: "service.update",
        summary:
          changes.length > 0
            ? `Updated service settings (${changes.join("; ")}).`
            : `Confirmed service settings (${nextService.mode}).`,
      });

      return {
        service: nextService,
        state: buildDeliveryState(ctx),
      };
    }

    case "create_invite": {
      if (isGrowthLab(clientId)) {
        throw new Problem(
          "Client portal invitations are disabled for Marvoz Growth Lab (private internal agency workspace).",
          403,
        );
      }
      const input = parseStrict(createInviteSchema, payload);
      const { invite, code } = createPortalInvite({
        clientId,
        label: input.label,
        contactEmail: input.contactEmail,
        expiresInDays: input.expiresInDays,
        expiresAt: input.expiresAt,
        maxUses: input.maxUses,
        createdBy: ctx.actor,
        actorType: ctx.role,
      });

      return {
        invite,
        code,
        portalPath: PORTAL_PATH,
        state: buildDeliveryState(ctx),
      };
    }

    case "revoke_invite": {
      if (isGrowthLab(clientId)) {
        throw new Problem(
          "Client portal invitations are disabled for Marvoz Growth Lab (private internal agency workspace).",
          403,
        );
      }
      const input = parseStrict(revokeInviteSchema, payload);
      const invite = revokePortalInvite({
        clientId,
        inviteId: input.inviteId,
        actor: ctx.actor,
        actorType: ctx.role,
      });

      return {
        invite,
        state: buildDeliveryState(ctx),
      };
    }

    case "create_approval": {
      const input = parseStrict(createApprovalSchema, payload);

      if (
        input.category === "target" &&
        !input.targetId
      ) {
        throw new Problem(
          "Select a client target when requesting target approval.",
          400,
        );
      }

      const fullCampaign = readCampaign(clientId) ?? ctx.campaign;
      const allClientItems = items(clientId);
      let resolvedTargetId = input.targetId;
      let resolvedCopy = input.copy;
      let linkedProposal: Item | undefined;

      if (input.assetKind === "message" || input.assetKind === "proposal") {
        if (!input.assetId) {
          throw new Problem(
            `Select the ${input.assetKind} item to link for approval.`,
            400,
          );
        }
        const linked = allClientItems.find(
          (i) => i.kind === input.assetKind && i.id === input.assetId,
        );
        if (!linked) {
          throw new Problem(
            `Linked ${input.assetKind} item not found for this client.`,
            404,
          );
        }
        if (input.assetKind === "proposal") {
          linkedProposal = linked;
        }
        if (!resolvedTargetId && linked.targetId) {
          resolvedTargetId = linked.targetId;
        }
        if (!resolvedCopy) {
          const candidateText =
            typeof linked.data.markdown === "string" && linked.data.markdown.trim()
              ? linked.data.markdown
              : typeof linked.data.body === "string" && linked.data.body.trim()
                ? linked.data.body
                : typeof linked.data.text === "string"
                  ? linked.data.text
                  : "";
          resolvedCopy = candidateText.trim().slice(0, 4000);
        }
      } else if (input.assetKind === "campaign_template" && !resolvedCopy) {
        resolvedCopy = fullCampaign.template.trim().slice(0, 4000);
      } else if (input.assetKind === "target_copy" && resolvedTargetId) {
        const target = fullCampaign.targets.find(
          (t) => t.id === resolvedTargetId,
        );
        if (!target) {
          throw new Problem("Selected target does not belong to this client.", 400);
        }
        if (!resolvedCopy) {
          resolvedCopy = target.message.trim().slice(0, 4000);
        }
      }

      const snapshot = computeApprovalSnapshot({
        campaign: fullCampaign,
        allItems: allClientItems,
        category: input.category,
        targetId: resolvedTargetId,
        assetKind: input.assetKind || "",
        assetId: input.assetId || "",
        copy: resolvedCopy,
      });

      const item = put(clientId, {
        kind: "approval",
        title: input.title,
        status: "pending",
        targetId: resolvedTargetId,
        due: input.due,
        data: {
          audience: "client",
          clientVisible: true,
          internal: false,
          note: input.note,
          reason: "",
          category: input.category,
          copy: resolvedCopy,
          assetKind: input.assetKind || "",
          assetId: input.assetId || "",
          ...(linkedProposal ? { proposalId: linkedProposal.id } : {}),
          ...snapshot,
          requestedBy: ctx.actor,
          requestedAt: now,
          feedback: [],
        },
      });

      if (linkedProposal) {
        put(
          clientId,
          {
            kind: "proposal",
            title: linkedProposal.title,
            status: "draft",
            targetId: linkedProposal.targetId,
            due: linkedProposal.due,
            data: {
              ...linkedProposal.data,
              approvalId: item.id,
              approvalStatus: "pending",
              approvalAudience: "client",
              approvalRequestedBy: ctx.actor,
              approvalRequestedAt: now,
            },
          },
          linkedProposal.id,
        );
      }

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "approval.create",
        summary: `Requested client approval "${item.title}" (${input.category}).`,
      });

      return { item, state: buildDeliveryState(ctx) };
    }

    case "resolve_approval": {
      const input = parseStrict(resolveApprovalSchema, payload);
      const allClientItems = items(clientId);
      const existing = allClientItems.find(
        (i) => i.kind === "approval" && i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Approval request not found.", 404);
      }
      if (!isClientFacingApproval(existing)) {
        throw new Problem(
          "Only client-facing delivery approvals can be managed here. Manage internal or command approvals in their owning section.",
          403,
        );
      }

      const fullCampaign = readCampaign(clientId) ?? ctx.campaign;
      const nextStatus = input.status ?? existing.status;
      const statusChanged =
        input.status !== undefined && input.status !== existing.status;

      if (
        existing.status === "approved" &&
        nextStatus === "approved" &&
        input.copy !== undefined
      ) {
        throw new Problem(
          "Cannot alter copy on an already-approved request. Reopen or create a new approval request instead.",
          409,
        );
      }

      if (nextStatus === "approved" && statusChanged) {
        const freshness = evaluateApprovalFreshness(
          fullCampaign,
          allClientItems,
          existing,
        );
        if (freshness.stale) {
          recordDeliveryAudit({
            clientId,
            actor: ctx.actor,
            actorType: ctx.role,
            action: "approval.stale_blocked",
            summary: `Blocked staff approval of stale request "${existing.title}": ${freshness.reason}`,
          });
          throw new Problem(
            `Cannot approve outdated request: ${freshness.reason} Reopen or issue a fresh approval request first.`,
            409,
          );
        }
      }

      const nextReason =
        input.reason !== undefined
          ? input.reason
          : typeof existing.data.reason === "string"
            ? existing.data.reason
            : "";

      let nextFeedback = extractFeedback(existing.data);
      if (input.feedback && input.feedback.length > 0) {
        nextFeedback = appendFeedback(existing.data, {
          at: now,
          by: ctx.actor,
          role: "staff",
          text: input.feedback,
        });
      }

      // When reopening or explicitly refreshing a pending approval, recapture latest copy & snapshot
      const shouldRefreshSnapshot =
        nextStatus === "pending" &&
        (input.status === "pending" || input.copy !== undefined);

      let nextCopy =
        input.copy !== undefined
          ? input.copy
          : typeof existing.data.copy === "string"
            ? existing.data.copy
            : "";

      if (shouldRefreshSnapshot && input.copy === undefined) {
        const existingAssetKind =
          typeof existing.data.assetKind === "string"
            ? existing.data.assetKind
            : "";
        const existingAssetId =
          typeof existing.data.assetId === "string"
            ? existing.data.assetId
            : "";
        if (
          (existingAssetKind === "proposal" || existingAssetKind === "message") &&
          existingAssetId
        ) {
          const linked = allClientItems.find(
            (i) => i.kind === existingAssetKind && i.id === existingAssetId,
          );
          if (linked) {
            const freshText =
              typeof linked.data.markdown === "string" && linked.data.markdown.trim()
                ? linked.data.markdown
                : typeof linked.data.body === "string" && linked.data.body.trim()
                  ? linked.data.body
                  : typeof linked.data.text === "string"
                    ? linked.data.text
                    : "";
            if (freshText.trim()) {
              nextCopy = freshText.trim().slice(0, 4000);
            }
          }
        } else if (existingAssetKind === "campaign_template") {
          nextCopy = fullCampaign.template.trim().slice(0, 4000);
        } else if (existingAssetKind === "target_copy" && existing.targetId) {
          const target = fullCampaign.targets.find(
            (t) => t.id === existing.targetId,
          );
          if (target) {
            nextCopy = target.message.trim().slice(0, 4000);
          }
        }
      }
      const refreshedSnapshot = shouldRefreshSnapshot
        ? computeApprovalSnapshot({
            campaign: fullCampaign,
            allItems: allClientItems,
            category:
              typeof existing.data.category === "string"
                ? existing.data.category
                : "general",
            targetId: existing.targetId,
            assetKind:
              typeof existing.data.assetKind === "string"
                ? existing.data.assetKind
                : "",
            assetId:
              typeof existing.data.assetId === "string"
                ? existing.data.assetId
                : "",
            copy: nextCopy,
          })
        : {};

      const updated = put(
        clientId,
        {
          kind: "approval",
          title: existing.title,
          status: nextStatus,
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            ...refreshedSnapshot,
            audience: "client",
            clientVisible: true,
            internal: false,
            note: input.note !== undefined ? input.note : existing.data.note,
            copy: nextCopy,
            reason: nextReason,
            staffResolution:
              input.staffResolution !== undefined
                ? input.staffResolution
                : existing.data.staffResolution ?? "",
            resolvedBy:
              input.staffResolution !== undefined
                ? ctx.actor
                : existing.data.resolvedBy ?? "",
            resolvedAt:
              input.staffResolution !== undefined
                ? now
                : existing.data.resolvedAt ?? "",
            decidedBy: statusChanged ? ctx.actor : existing.data.decidedBy ?? "",
            decidedAt: statusChanged ? now : existing.data.decidedAt ?? "",
            feedback: nextFeedback,
          },
        },
        existing.id,
      );

      // If reopening a linked proposal approval, align proposal approvalId & status to pending
      if (
        shouldRefreshSnapshot &&
        existing.data.assetKind === "proposal" &&
        typeof existing.data.assetId === "string" &&
        existing.data.assetId
      ) {
        const linkedProposal = allClientItems.find(
          (i) => i.kind === "proposal" && i.id === existing.data.assetId,
        );
        if (linkedProposal) {
          put(
            clientId,
            {
              kind: "proposal",
              title: linkedProposal.title,
              status: "draft",
              targetId: linkedProposal.targetId,
              due: linkedProposal.due,
              data: {
                ...linkedProposal.data,
                approvalId: updated.id,
                approvalStatus: "pending",
                approvalAudience: "client",
                approvalRequestedBy: ctx.actor,
                approvalRequestedAt: now,
              },
            },
            linkedProposal.id,
          );
        }
      }

      if (
        statusChanged &&
        (nextStatus === "approved" || nextStatus === "rejected")
      ) {
        applyApprovalWorkflowEffects({
          clientId,
          approval: updated,
          decision: nextStatus,
          reason:
            nextReason ||
            input.staffResolution ||
            input.feedback ||
            (nextStatus === "rejected" ? "Revision requested" : ""),
          actor: ctx.actor,
        });
      }

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "approval.resolve",
        summary: `Updated approval "${updated.title}" (status: ${updated.status}).`,
      });

      return { item: updated, state: buildDeliveryState(ctx) };
    }

    case "create_task": {
      const input = parseStrict(createTaskSchema, payload);
      if (isGrowthLab(clientId) && input.owner === "client") {
        throw new Problem(
          "Marvoz Growth Lab is an internal agency workspace and does not have an external client owner. Assign tasks to staff.",
          400,
        );
      }
      const item = put(clientId, {
        kind: "task",
        title: input.title,
        status: "open",
        targetId: input.targetId,
        due: input.due,
        data: {
          owner: input.owner,
          note: input.note,
          copy: input.copy,
          outcome: "",
          createdBy: ctx.actor,
          needsStaffReview: false,
          feedback: [],
        },
      });

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "task.create",
        summary: `Created ${input.owner} task "${item.title}".`,
      });

      return { item, state: buildDeliveryState(ctx) };
    }

    case "resolve_task": {
      const input = parseStrict(resolveTaskSchema, payload);
      const existing = items(clientId, "task").find((i) => i.id === input.id);
      if (!existing) {
        throw new Problem("Task not found.", 404);
      }

      if (isGrowthLab(clientId) && input.owner === "client") {
        throw new Problem(
          "Marvoz Growth Lab is an internal agency workspace and does not have an external client owner.",
          400,
        );
      }
      const nextStatus = input.status ?? existing.status;
      const nextOwner =
        input.owner ??
        (existing.data.owner === "client" ? "client" : "staff");

      let nextFeedback = extractFeedback(existing.data);
      if (input.feedback && input.feedback.length > 0) {
        nextFeedback = appendFeedback(existing.data, {
          at: now,
          by: ctx.actor,
          role: "staff",
          text: input.feedback,
        });
      }

      const updated = put(
        clientId,
        {
          kind: "task",
          title: existing.title,
          status: nextStatus,
          targetId: existing.targetId,
          due: input.due !== undefined ? input.due : existing.due,
          data: {
            ...existing.data,
            owner: nextOwner,
            note: input.note !== undefined ? input.note : existing.data.note,
            outcome:
              input.outcome !== undefined
                ? input.outcome
                : existing.data.outcome ?? "",
            needsStaffReview:
              nextStatus === "done"
                ? false
                : existing.data.needsStaffReview ?? false,
            resolvedBy:
              nextStatus === "done"
                ? ctx.actor
                : existing.data.resolvedBy ?? "",
            resolvedAt:
              nextStatus === "done" ? now : existing.data.resolvedAt ?? "",
            feedback: nextFeedback,
          },
        },
        existing.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: nextStatus === "done" ? "task.resolve" : "task.update",
        summary: `Updated task "${updated.title}" (${nextStatus}, owner: ${nextOwner}).`,
      });

      return { item: updated, state: buildDeliveryState(ctx) };
    }

    case "publish_report": {
      const input = parseStrict(publishReportSchema, payload);
      const existing = input.id
        ? items(clientId, "report").find((r) => r.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Report not found.", 404);
      }

      const item = put(
        clientId,
        {
          kind: "report",
          title: input.title,
          status: input.status,
          targetId: input.targetId || existing?.targetId || "",
          due: existing?.due || "",
          data: {
            ...(existing?.data ?? {}),
            text: input.text,
            publishedAt:
              input.status === "published"
                ? typeof existing?.data.publishedAt === "string" &&
                  existing.data.publishedAt
                  ? existing.data.publishedAt
                  : now
                : "",
            publishedBy:
              input.status === "published" ? ctx.actor : existing?.data.publishedBy ?? "",
            feedback: existing ? extractFeedback(existing.data) : [],
          },
        },
        existing?.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action:
          input.status === "published" ? "report.publish" : "report.draft",
        summary: `${input.status === "published" ? "Published" : "Saved draft"} client report "${item.title}".`,
      });

      return { item, state: buildDeliveryState(ctx) };
    }

    case "delete_item": {
      const input = parseStrict(deleteItemSchema, payload);
      if (input.kind === "approval") {
        const existing = items(clientId, "approval").find(
          (i) => i.id === input.id,
        );
        if (!existing) {
          throw new Problem("Approval request not found.", 404);
        }
        if (!isClientFacingApproval(existing)) {
          throw new Problem(
            "Cannot delete internal or command approvals from Delivery.",
            403,
          );
        }
      }
      remove(clientId, input.kind, input.id);
      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: `${input.kind}.delete`,
        summary: `Removed ${input.kind} item (${input.id}).`,
      });
      return { ok: true, state: buildDeliveryState(ctx) };
    }

    default:
      throw new Problem(`Unknown delivery action: ${action}`, 400);
  }
}
