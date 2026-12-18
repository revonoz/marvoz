"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Check as CheckIcon,
  CheckCircle2,
  Circle,
  Copy,
  Link2,
  Plus,
  Save,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import { BRAND } from "@/lib/brand";
import {
  campaignDisplayName,
  campaignFinancials,
  feeStatuses,
  firstReleaseLimit,
  founderLimit,
  introductionDraft,
  matchesExclusion,
  newTarget,
  portfolioCampaigns,
  portfolioSummary,
  qualified,
  readiness,
  sharedClients,
  sourceDomain,
  targetFromDormantLead,
  updateSchema,
  type FeeStatus,
  type Launch,
  type Campaign,
  type ScopedPortfolio,
  type Target,
  type ScopedCampaignData,
  type Section,
} from "@/lib/sales/campaign";
import type { DormantLead } from "@/lib/sales/onboarding";
import type { OnboardingLinkSummary } from "@/lib/sales/onboardingStore";

const inr = (amount: number) => "₹" + amount.toLocaleString("en-IN");
const endpoint = "/api/admin/campaigns";
function Text({
  label,
  value,
  onChange,
  long = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  long?: boolean;
  placeholder?: string;
}) {
  const props = {
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(e.target.value),
    maxLength: 2400,
    placeholder,
  };
  return (
    <label>
      {label}
      {long ? <textarea rows={3} {...props} /> : <input {...props} />}
    </label>
  );
}
function Money({
  label,
  value,
  onChange,
  placeholder = "Unconfirmed",
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
}) {
  return (
    <label>
      {label} (₹)
      <input
        type="number"
        min="0"
        max="1000000000"
        step="1"
        placeholder={placeholder}
        value={value ?? ""}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : Number(e.target.value))
        }
      />
    </label>
  );
}
function Check({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={disabled ? "py-1 opacity-60" : "py-1"}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
function LaunchSetup({
  value: l,
  change,
}: {
  value: Launch;
  change: (v: Launch) => void;
}) {
  return (
    <section className="sheet space-y-4">
      <div>
        <h3>Marvoz.ai launch checklist</h3>
        <p>
          Record checks completed outside the app. Saving here does not connect
          DNS, change the report footer or send email.
        </p>
      </div>
      <Text
        label="Service positioning"
        long
        value={l.positioning}
        onChange={(positioning) => change({ ...l, positioning })}
      />
      <div className="fields">
        <Text
          label="Proposed sender email"
          value={l.email}
          onChange={(email) => change({ ...l, email, inboxTested: false })}
        />
        <Text
          label="Booking link (HTTPS)"
          value={l.booking}
          onChange={(booking) =>
            change({ ...l, booking, bookingTested: false })
          }
        />
      </div>
      <div>
        <Check
          label={"Ownership and DNS verified for " + BRAND.DOMAIN}
          checked={l.domainVerified}
          onChange={(domainVerified) => change({ ...l, domainVerified })}
        />
        <Check
          label="Mailbox, replies, SPF, DKIM and DMARC tested"
          checked={l.inboxTested}
          onChange={(inboxTested) => change({ ...l, inboxTested })}
        />
        <Check
          label="Booking link and calendar tested"
          checked={l.bookingTested}
          disabled={!l.booking.trim()}
          onChange={(bookingTested) => change({ ...l, bookingTested })}
        />
        <Check
          label="Agreement, invoice and payment method ready"
          checked={l.invoicingReady}
          onChange={(invoicingReady) => change({ ...l, invoicingReady })}
        />
      </div>
      <div className="fields">
        <Money
          label="Founder spend to date, across all pilots"
          value={l.founderSpent}
          placeholder="0"
          onChange={(n) => change({ ...l, founderSpent: n ?? 0 })}
        />
        <div>
          <small>
            Personal budget · {inr(founderLimit)} · First release cap:{" "}
            {inr(firstReleaseLimit)}
          </small>
          <strong
            className={
              l.founderSpent > founderLimit
                ? "text-red-700"
                : "text-emerald-900"
            }
          >
            {inr(Math.abs(founderLimit - l.founderSpent))}{" "}
            {l.founderSpent > founderLimit ? "over budget" : "remaining"}
          </strong>
          {l.founderSpent > firstReleaseLimit &&
            l.founderSpent <= founderLimit && (
              <small className="text-amber-800">
                Exceeds the {inr(firstReleaseLimit)} Phase 1 first release cap
                by {inr(l.founderSpent - firstReleaseLimit)}.
              </small>
            )}
          <small>
            Enter your actual outlay, excluding client-funded expenses.
          </small>
        </div>
      </div>
    </section>
  );
}
function Profile({
  value: c,
  change,
}: {
  value: Campaign;
  change: (v: Campaign) => void;
}) {
  const clientName = campaignDisplayName(c);
  const fields = (
    key:
      | "offer"
      | "market"
      | "roles"
      | "proof"
      | "scope"
      | "exclusions"
      | "owner"
      | "terms"
      | "template",
    label: string,
    long = false,
  ) => (
    <Text
      label={label}
      long={long}
      value={c[key]}
      onChange={(v) =>
        change({
          ...c,
          [key]: v,
          ...(key === "template"
            ? { copyApproved: false }
            : key === "terms"
              ? { termsApproved: false }
              : { audienceApproved: false }),
        })
      }
    />
  );
  return (
    <>
      <section className="sheet space-y-4">
        <div>
          <h3>Campaign brief</h3>
          <p>
            Confirm this starting offer with {clientName}. The proposed market
            and buyer roles are editable.
          </p>
        </div>
        <div className="fields">
          {fields("offer", "Service")}
          {fields("market", "Target market")}
          {fields("roles", "Buyer roles")}
        </div>
        <div className="fields">
          {fields("proof", "Capabilities and source", true)}
          {fields("scope", "Delivery limits and minimum project", true)}
        </div>
        <div className="fields">
          {fields("owner", "Technical handoff contact")}
          {fields("exclusions", "Existing accounts and exclusions (or None)")}
        </div>
        <Check
          label="Client approved this audience and scope"
          checked={c.audienceApproved}
          onChange={(audienceApproved) => change({ ...c, audienceApproved })}
        />
      </section>
      <section className="sheet space-y-4">
        <div>
          <h3>Commercial terms</h3>
          <p>
            One fee per confirmed project with permission to introduce the
            buyer. Leave unagreed amounts blank. Record operational costs
            separately from fees.
          </p>
        </div>
        <div className="fields">
          <Money
            label="Fee per qualified project"
            value={c.fee}
            onChange={(fee) => change({ ...c, fee, termsApproved: false })}
          />
          <Money
            label="Agreed operating cost limit"
            value={c.cap}
            onChange={(cap) => change({ ...c, cap, termsApproved: false })}
          />
          <Money
            label="Client advance received"
            value={c.advance}
            placeholder="0"
            onChange={(n) => change({ ...c, advance: n ?? 0 })}
          />
          <Money
            label="Operating costs incurred"
            value={c.expenses}
            placeholder="0"
            onChange={(n) => change({ ...c, expenses: n ?? 0 })}
          />
        </div>
        {c.cap !== null && c.expenses > c.cap && (
          <div role="alert" className="text-amber-800">
            Costs exceed the agreed limit by {inr(c.expenses - c.cap)}.
          </div>
        )}
        {fields(
          "terms",
          "Payment schedule, duplicate projects, withdrawals and expense approvals",
          true,
        )}
        <Check
          label="Client agreed to the fee, expense limit and terms"
          checked={c.termsApproved}
          onChange={(termsApproved) => change({ ...c, termsApproved })}
        />
      </section>
      <section className="sheet space-y-3">
        <h3>Outreach</h3>
        {fields(
          "template",
          "Opening message · replace bracketed text before use",
          true,
        )}
        <Check
          label="Client approved this message"
          checked={c.copyApproved}
          onChange={(copyApproved) => change({ ...c, copyApproved })}
        />
        <p>
          For consent, ask “May I introduce you to {clientName} for this project
          and share your business contact details and the summary we agreed?”
        </p>
      </section>
    </>
  );
}

function BuyerRecord({
  target: t,
  change,
  client,
  owner,
  exclusions,
  sharedWith,
  template,
}: {
  target: Target;
  change: (target: Target) => void;
  client: string;
  owner: string;
  exclusions: string;
  sharedWith: string[];
  template: string;
}) {
  const [copied, setCopied] = useState(false);
  const patch = (v: Partial<Target>) => change({ ...t, ...v });
  const exclusionHit = matchesExclusion(exclusions, t.company, t.source);
  const handoffText = qualified(t) ? introductionDraft(client, owner, t) : "";
  return (
    <div className="space-y-3 pt-3">
      {(exclusionHit || sharedWith.length > 0) && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
        >
          {exclusionHit && (
            <p className="font-medium text-amber-950">
              Exclusion match: this company or domain matches {client}&rsquo;s
              recorded exclusions. Verify before contacting.
            </p>
          )}
          {sharedWith.length > 0 && (
            <p className="font-medium text-amber-950">
              Shared domain with {sharedWith.join(", ")}: coordinate outreach to
              avoid competing approaches and obtain separate buyer permission
              for each introduction.
            </p>
          )}
        </div>
      )}
      <div className="fields">
        <Text
          label="Company"
          value={t.company}
          onChange={(company) => patch({ company })}
        />
        <Text
          label="Source URL (HTTPS)"
          value={t.source}
          onChange={(source) => patch({ source })}
        />
        <label>
          Account review
          <select
            value={t.review}
            onChange={(e) =>
              patch({ review: e.target.value as Target["review"] })
            }
          >
            {["Research", "Approved", "Contacted", "Excluded"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <Text
        label="Fit and questions to investigate"
        value={t.angle}
        onChange={(angle) => patch({ angle })}
      />
      <div className="fields">
        <Text
          label="Buyer, role and contact"
          value={t.buyer}
          onChange={(buyer) => patch({ buyer })}
        />
        <Text
          label="Next action"
          value={t.next}
          onChange={(next) => patch({ next })}
        />
        <label>
          Follow-up date
          <input
            type="date"
            value={t.followUp}
            onChange={(e) => patch({ followUp: e.target.value })}
          />
        </label>
      </div>
      <Text
        label="Personalized draft"
        long
        value={t.message}
        placeholder={template}
        onChange={(message) => patch({ message })}
      />
      {!t.message && (
        <button
          type="button"
          className="gtm-btn"
          onClick={() => patch({ message: template })}
        >
          Use campaign message
        </button>
      )}
      <div className="border-t border-stone-200 pt-4">
        <h3>Buyer evidence</h3>
        <p>
          Use a dated message reference or agreed call summary. Public signals
          alone never qualify.
        </p>
      </div>
      <Text
        label="What project did the buyer describe?"
        long
        value={t.project}
        onChange={(project) => patch({ project })}
      />
      <div className="fields">
        <div>
          <Check
            label="Buyer confirmed the project"
            checked={t.projectConfirmed}
            onChange={(projectConfirmed) => patch({ projectConfirmed })}
          />
          <Text
            label="Project evidence and date"
            value={t.projectEvidence}
            onChange={(projectEvidence) => patch({ projectEvidence })}
          />
        </div>
        <div>
          <label>
            Permission to introduce to {client}
            <select
              value={t.permission}
              onChange={(e) =>
                patch({ permission: e.target.value as Target["permission"] })
              }
            >
              {["Pending", "Agreed", "Declined", "Withdrawn"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <Text
            label="Permission evidence, date and sharing scope"
            value={t.permissionEvidence}
            onChange={(permissionEvidence) => patch({ permissionEvidence })}
          />
        </div>
      </div>
      <div className="fields items-center">
        <label>
          Introduction sent on
          <input
            type="date"
            value={t.introduced}
            disabled={!qualified(t) && !t.introduced}
            onChange={(e) => patch({ introduced: e.target.value })}
          />
        </label>
        <strong>
          {qualified(t)
            ? "Qualified for " + client
            : t.permission === "Declined" ||
                t.permission === "Withdrawn" ||
                t.review === "Excluded"
              ? "Do not introduce"
              : "Unqualified"}
        </strong>
      </div>
      {handoffText && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <div className="row justify-between">
            <strong className="text-xs text-emerald-950">
              Introduction handoff draft
            </strong>
            <button
              type="button"
              className="gtm-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(handoffText);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? <CheckIcon size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy introduction"}
            </button>
          </div>
          <p className="text-xs text-emerald-950">{handoffText}</p>
        </div>
      )}
      <div className="fields border-t border-stone-200 pt-4">
        <label>
          Fee status
          <select
            value={t.feeStatus}
            onChange={(e) => patch({ feeStatus: e.target.value as FeeStatus })}
          >
            {feeStatuses.map((s) => (
              <option
                key={s}
                value={s}
                disabled={
                  !t.introduced &&
                  t.feeStatus === "Unearned" &&
                  (s === "Earned" || s === "Invoiced" || s === "Paid")
                }
              >
                {s}
              </option>
            ))}
          </select>
        </label>
        <Text
          label="Invoice & payment reference"
          value={t.paymentNote}
          placeholder="Invoice #, date, amount or terms note"
          onChange={(paymentNote) => patch({ paymentNote })}
        />
      </div>
    </div>
  );
}

type StatusFilter =
  | "All"
  | "Research"
  | "Approved"
  | "Contacted"
  | "Qualified"
  | "Introduced"
  | "Excluded";

function TargetList({
  value: c,
  portfolio,
  change,
}: {
  value: Campaign;
  portfolio: ScopedPortfolio;
  change: (v: Campaign) => void;
}) {
  const [open, select] = useState("");
  const [filter, search] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  function add() {
    const t = newTarget(crypto.randomUUID(), "", "", "");
    change({ ...c, targets: [t, ...c.targets] });
    select(t.id);
    search("");
    setStatusFilter("All");
  }
  const matchesStatus = (t: Target) => {
    if (statusFilter === "All") return true;
    if (statusFilter === "Qualified") return qualified(t);
    if (statusFilter === "Introduced") return !!t.introduced;
    return t.review === statusFilter;
  };
  return (
    <section className="sheet space-y-4">
      <div className="row justify-between">
        <h3>Buyer projects</h3>
        <button type="button" className="gtm-btn" onClick={add}>
          <Plus size={15} /> Add project
        </button>
      </div>
      <p>
        Use one record per project. Check for existing accounts and exclusions
        before contact. Nothing is sent automatically.
      </p>
      <div className="fields">
        <label>
          Find a company or buyer
          <input
            type="search"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          Filter by status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          >
            {[
              "All",
              "Research",
              "Approved",
              "Contacted",
              "Qualified",
              "Introduced",
              "Excluded",
            ].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        {c.targets
          .filter(
            (t) =>
              matchesStatus(t) &&
              (t.company + " " + t.buyer)
                .toLowerCase()
                .includes(filter.trim().toLowerCase()),
          )
          .map((t) => {
            const excludedMatch = matchesExclusion(
              c.exclusions,
              t.company,
              t.source,
            );
            const shared = sharedClients(portfolio, c.id, t.source).map(
              (id) => {
                const other = Object.prototype.hasOwnProperty.call(
                  portfolio,
                  id,
                )
                  ? portfolio[id]
                  : undefined;
                return other && "id" in other ? campaignDisplayName(other) : id;
              },
            );
            return (
              <article key={t.id}>
                <div className="row">
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer text-left"
                    aria-expanded={open === t.id}
                    onClick={() => select(open === t.id ? "" : t.id)}
                  >
                    <span className="font-semibold">
                      {t.company || "New project"}
                    </span>
                    <small>
                      {t.angle || "Add a source and project details"}
                    </small>
                  </button>
                  {t.source.startsWith("https://") && (
                    <a
                      href={t.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gtm-btn"
                    >
                      Source <ArrowUpRight size={13} />
                    </a>
                  )}
                  {excludedMatch && (
                    <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
                      Exclusion match
                    </span>
                  )}
                  {shared.length > 0 && (
                    <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-medium text-sky-900">
                      Also in {shared.join(", ")}
                    </span>
                  )}
                  {t.feeStatus !== "Unearned" && (
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900">
                      Fee: {t.feeStatus}
                    </span>
                  )}
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs">
                    {qualified(t) ? "Qualified" : t.review}
                  </span>
                  <button
                    type="button"
                    className="gtm-btn"
                    onClick={() => select(open === t.id ? "" : t.id)}
                  >
                    {open === t.id ? "Close" : "Review"}
                  </button>
                </div>
                {open === t.id && (
                  <>
                    <BuyerRecord
                      target={t}
                      client={campaignDisplayName(c)}
                      owner={c.owner}
                      exclusions={c.exclusions}
                      sharedWith={shared}
                      template={c.template}
                      change={(target) =>
                        change({
                          ...c,
                          targets: c.targets.map((item) =>
                            item.id === target.id ? target : item,
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="mt-3 text-xs text-red-800 underline"
                      onClick={() => {
                        if (
                          confirm(
                            "Remove this project and its evidence from the campaign on save?",
                          )
                        )
                          change({
                            ...c,
                            targets: c.targets.filter(
                              (item) => item.id !== t.id,
                            ),
                          });
                      }}
                    >
                      Remove project
                    </button>
                  </>
                )}
              </article>
            );
          })}
      </div>
    </section>
  );
}

function IntakeDossier({
  c,
  onPromoteDormantLead,
}: {
  c: Campaign;
  onPromoteDormantLead?: (lead: DormantLead) => void;
}) {
  const intake = c.intake;
  if (!intake) return null;
  const { answers: a } = intake;
  const existingTargetDomains = new Set(
    c.targets.map((t) => sourceDomain(t.source)).filter(Boolean),
  );
  const calibration = a.calibration ?? [];
  const dormantLeads = a.outbound.dormantLeads ?? [];
  const items: [string, string, [string, string][]][] = [
    [
      "1. Company & Unit Economics",
      a.company.industry || a.company.engagementModel,
      [
        ["Company", a.company.companyName],
        ["Website", a.company.website],
        ["HQ / Delivery", a.company.hqLocation],
        ["Team size", a.company.teamSize],
        ["Priority offer", a.company.primaryOffer],
        ["Problem solved", a.company.problemSolved],
        [
          "Avg deal / Min project",
          [a.company.averageDealSize, a.company.minimumProjectSize]
            .filter(Boolean)
            .join(" / "),
        ],
        [
          "Margin / Sales cycle",
          [a.company.grossMarginPct, a.company.salesCycleLength]
            .filter(Boolean)
            .join(" · "),
        ],
        ["Monthly capacity", a.company.monthlyCapacity],
      ],
    ],
    [
      "2. ICP & Buying Committee",
      a.icp.targetGeographies,
      [
        ["Industries", a.icp.targetIndustries],
        ["Geographies", a.icp.targetGeographies],
        ["Company size", a.icp.companySizeBands],
        ["Decision-makers", a.icp.decisionMakers],
        ["Economic buyer", a.icp.economicBuyer],
        ["Technical qualifiers", a.icp.technicalQualifiers],
        ["Procurement blockers", a.icp.procurementBlockers],
      ],
    ],
    [
      "3. Signals & Competitors",
      a.signals.topCompetitors,
      [
        ["Buying triggers", a.signals.buyingTriggers],
        ["Status quo", a.signals.statusQuoAlternatives],
        ["Competitors", a.signals.topCompetitors],
        ["Unfair advantage", a.signals.unfairAdvantage],
        ["Hard disqualifiers", a.signals.hardDisqualifiers],
      ],
    ],
    [
      "4. Proof, Assets & Voice",
      a.proof.shareableReferences,
      [
        ["Case studies", a.proof.caseStudies],
        ["Assets / Links", a.proof.assetsLinks],
        ["Certifications", a.proof.certifications],
        ["Executive LinkedIn", a.proof.execLinkedInUrls],
        ["Brand voice", a.proof.brandVoice],
        ["Messaging taboos", a.proof.messagingTaboos],
      ],
    ],
    [
      "5. Paid Ads & Tracking",
      a.ads.adsScope.replace(/_/g, " "),
      [
        ["Scope", a.ads.adsScope],
        ["Channels", a.ads.channels.join(", ")],
        ["Monthly media budget", a.ads.monthlyAdBudget],
        ["Target CPL / ROAS", a.ads.targetCplOrRoas],
        ["High-intent keywords", a.ads.highIntentKeywords],
        ["Negative keywords", a.ads.negativeKeywords],
        ["Landing pages", a.ads.landingPagesAndMagnets],
        ["Installed pixels", a.ads.installedPixels.join(", ")],
        [
          "Ad account / Creative",
          [a.ads.adAccountAccess, a.ads.creativeAssets]
            .filter(Boolean)
            .join(" · "),
        ],
      ],
    ],
    [
      "6. Outbound & Exclusions",
      a.outbound.senderPreference.replace(/_/g, " "),
      [
        ["Approved channels", a.outbound.approvedChannels.join(", ")],
        ["Sender preference", a.outbound.senderPreference],
        ["Exclusions", a.outbound.exclusions],
        ["Dormant lead policy", a.outbound.dormantLeadsPolicy],
      ],
    ],
    [
      "7. Handoff & CRM",
      a.handoff.crmUsed,
      [
        [
          "Handoff owner",
          [
            a.handoff.handoffOwnerName,
            a.handoff.handoffOwnerEmail,
            a.handoff.handoffOwnerPhone,
          ]
            .filter(Boolean)
            .join(" · "),
        ],
        ["Booking link", a.handoff.bookingUrl],
        [
          "CRM & SLA",
          [a.handoff.crmUsed, a.handoff.responseSla]
            .filter(Boolean)
            .join(" · "),
        ],
        ["Qualification rule", a.handoff.qualificationRule],
      ],
    ],
    [
      "8. Commercial & Sign-off",
      a.commercial.submitterName,
      [
        ["Preferred model", a.commercial.preferredModel],
        ["Proposed fee / retainer", a.commercial.proposedFeeOrRetainer],
        ["Operating cap", a.commercial.monthlyOperatingCap],
        ["Billing contact", a.commercial.billingContact],
        ["Kickoff notes", a.commercial.kickoffNotes],
        ["Authorized by", a.commercial.submitterName],
      ],
    ],
  ];
  return (
    <details className="sheet space-y-3">
      <summary>
        Submitted GTM &amp; Paid Ads Intake Dossier · Submitted{" "}
        {new Date(intake.submittedAt).toLocaleString()}
      </summary>
      <div className="space-y-4 pt-2">
        {items.map(([heading, tag, pairs]) => (
          <div
            key={heading}
            className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3.5"
          >
            <div className="row justify-between pb-2">
              <strong className="text-xs text-[#143D32]">{heading}</strong>
              {tag && <small className="font-mono">{tag}</small>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {pairs
                .filter(([, val]) => Boolean(val && val.trim()))
                .map(([label, val]) => (
                  <div key={label} className="text-xs">
                    <span className="font-semibold text-[#555E5B]">
                      {label}:{" "}
                    </span>
                    <span className="whitespace-pre-line text-[#181C1B]">
                      {val}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        ))}

        {calibration.length > 0 && (
          <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3.5">
            <div className="row justify-between pb-2">
              <strong className="text-xs text-[#143D32]">
                Sample Buyer Calibration Verdicts
              </strong>
              <small className="font-mono">
                {calibration.filter((s) => s.verdict !== "unrated").length}/
                {calibration.length} rated
              </small>
            </div>
            <div className="space-y-2">
              {calibration.map((sample) => (
                <div
                  key={sample.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[#DCD9CF] bg-white px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#181C1B]">
                      {sample.company}
                    </span>
                    {sample.website && (
                      <span className="ml-2 font-mono text-[11px] text-[#555E5B]">
                        {sample.website.replace(/^https:\/\//, "")}
                      </span>
                    )}
                    {sample.reason && (
                      <div className="mt-0.5 text-[#555E5B]">
                        Client note: {sample.reason}
                      </div>
                    )}
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      sample.verdict === "pursue"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : sample.verdict === "exclude"
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : sample.verdict === "maybe"
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-slate-200 bg-slate-100 text-slate-600"
                    }`}
                  >
                    {sample.verdict}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {dormantLeads.length > 0 && (
          <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3.5">
            <div className="row justify-between pb-2">
              <strong className="text-xs text-[#143D32]">
                Imported Dormant Leads &amp; Exhibition Contacts
              </strong>
              <small className="font-mono">{dormantLeads.length} rows</small>
            </div>
            <div className="max-h-64 overflow-auto rounded-lg border border-[#DCD9CF] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCD9CF] bg-[#F5F4F0]/70 text-[11px] text-[#555E5B]">
                  <tr>
                    <th className="px-2.5 py-1.5">Company</th>
                    <th className="px-2.5 py-1.5">Contact</th>
                    <th className="px-2.5 py-1.5">Source / Note</th>
                    <th className="px-2.5 py-1.5 text-right">Target list</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD9CF]/60">
                  {dormantLeads.map((lead) => {
                    const emailDomain = lead.contactEmail.includes("@")
                      ? (lead.contactEmail
                          .split("@")
                          .pop()
                          ?.trim()
                          .toLowerCase() ?? "")
                      : "";
                    const dom =
                      sourceDomain(lead.website) ||
                      (emailDomain &&
                      !/^(gmail|googlemail|yahoo|outlook|hotmail|live|msn|icloud|proton|protonmail|zoho)\./i.test(
                        emailDomain,
                      )
                        ? emailDomain
                        : "");
                    const alreadyInTargets = Boolean(
                      dom && existingTargetDomains.has(dom),
                    );
                    const canPromote =
                      Boolean(onPromoteDormantLead) &&
                      !alreadyInTargets &&
                      Boolean(dom);
                    return (
                      <tr key={lead.id}>
                        <td className="px-2.5 py-1.5">
                          <div className="font-semibold text-[#181C1B]">
                            {lead.company}
                          </div>
                          {lead.website && (
                            <div className="font-mono text-[10px] text-[#555E5B]">
                              {lead.website.replace(/^https:\/\//, "")}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <div>{lead.contactName || "—"}</div>
                          {lead.contactEmail && (
                            <div className="font-mono text-[10px] text-[#555E5B]">
                              {lead.contactEmail}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-[#555E5B]">
                          {[lead.source, lead.note]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right">
                          {alreadyInTargets ? (
                            <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              In targets
                            </span>
                          ) : canPromote ? (
                            <button
                              type="button"
                              onClick={() => onPromoteDormantLead?.(lead)}
                              className="gtm-btn text-[11px]"
                            >
                              + Add to targets
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#555E5B]">
                              Needs domain
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

export function CampaignWorkspace() {
  const { expireSession, role, basePath } = useAdminSession();
  const isAdmin = role === "admin";
  const searchParams = useSearchParams();
  const requestedClient = searchParams.get("client") || "";
  const [data, setData] = useState<ScopedCampaignData>();
  const [section, setSection] = useState<Section>("");
  const [targets, showTargets] = useState(false);
  const [dirty, markDirty] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [saved, setSaved] = useState(false);
  const [addingClient, setAddingClient] = useState(false);
  const [newName, setNewName] = useState("");
  const [newWebsite, setNewWebsite] = useState("");
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [intakeMsg, setIntakeMsg] = useState("");
  useEffect(() => {
    let active = true;
    adminFetch(endpoint)
      .then(async (r) => {
        if (!r.ok)
          throw Error("Could not load campaigns. Check your admin session.");
        const payload = await r.json();
        if (active) setData(payload);
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof AdminUnauthorizedError) {
          expireSession();
          return;
        }
        setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [attempt, expireSession]);
  useEffect(() => {
    if (!data || dirty) return;
    const p = data.portfolio;
    const isOwnCampaign = (key: string) => {
      if (
        !key ||
        key === "launch" ||
        !Object.prototype.hasOwnProperty.call(p, key)
      )
        return false;
      const entry = p[key];
      return Boolean(entry && typeof entry === "object" && "id" in entry);
    };
    if (requestedClient && isOwnCampaign(requestedClient)) {
      if (section !== requestedClient) {
        setSection(requestedClient);
        showTargets(false);
      }
      return;
    }
    const currentValid =
      (section === "launch" && isAdmin) || isOwnCampaign(section);
    if (!currentValid) {
      const firstId = portfolioCampaigns(p)[0]?.id ?? "";
      setSection(firstId || (isAdmin ? "launch" : ""));
      showTargets(false);
    }
  }, [data, requestedClient, section, dirty, isAdmin]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (!data)
    return error ? (
      <div role="alert">
        {error}{" "}
        <button
          type="button"
          className="gtm-btn"
          onClick={() => {
            setError("");
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </div>
    ) : (
      <p>Loading campaigns…</p>
    );
  const { portfolio: p, revisions } = data;
  const campaigns = portfolioCampaigns(p);
  const ownCampaign = (key: string): Campaign | undefined => {
    if (
      !key ||
      key === "launch" ||
      !Object.prototype.hasOwnProperty.call(p, key)
    )
      return undefined;
    const entry = p[key];
    return entry && typeof entry === "object" && "id" in entry
      ? entry
      : undefined;
  };
  const activeSection: Section =
    section === "launch" && isAdmin
      ? "launch"
      : ownCampaign(section)
        ? section
        : (campaigns[0]?.id ?? (isAdmin ? "launch" : ""));
  const value: Launch | Campaign | undefined =
    activeSection === "launch"
      ? isAdmin
        ? p.launch
        : undefined
      : ownCampaign(activeSection);
  const summary = portfolioSummary(p);
  const checks = [
    p.launch.domainVerified,
    p.launch.inboxTested,
    p.launch.bookingTested && !!p.launch.booking,
    p.launch.invoicingReady,
  ];
  const count = checks.filter(Boolean).length;
  function change(v: Launch | Campaign) {
    if (!activeSection) return;
    setData({ ...data!, portfolio: { ...p, [activeSection]: v }, revisions });
    markDirty(true);
    setError("");
    setSaved(false);
  }
  function promoteDormantLead(campaign: Campaign, lead: DormantLead) {
    const promoted = targetFromDormantLead(lead, campaign.id, campaign.targets);
    if (!promoted) {
      setIntakeMsg(
        `${lead.company} is already in Target accounts or needs a valid corporate domain.`,
      );
      return;
    }
    change({ ...campaign, targets: [...campaign.targets, promoted] });
    setIntakeMsg(
      `Added ${promoted.company} to Target accounts — click Save changes to persist.`,
    );
  }
  function go(key: Section) {
    if (key === "launch" && !isAdmin) return;
    if (activeSection === key) return;
    if (dirty) {
      setError("Save your changes or discard them before switching clients.");
      return;
    }
    setSection(key);
    showTargets(false);
    setError("");
    setSaved(false);
    setCopiedToken(null);
    setIntakeMsg("");
  }
  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    if (dirty) {
      setError("Save or discard your changes before adding a new client.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await adminFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_client",
          name: newName.trim(),
          website: newWebsite.trim(),
        }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Could not create client.");
      setData({
        portfolio: result.portfolio,
        revisions: result.revisions,
        clients: result.clients,
      });
      setSection(result.client.id);
      showTargets(false);
      setAddingClient(false);
      setNewName("");
      setNewWebsite("");
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        expireSession();
        return;
      }
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  async function copyOnboardingLink(clientId: string) {
    setError("");
    setIntakeMsg("");
    try {
      const res = await adminFetch("/api/admin/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId }),
      });
      const result = (await res.json()) as {
        link?: OnboardingLinkSummary;
        error?: string;
      };
      if (!res.ok || !result.link)
        throw Error(result.error || "Could not generate link.");
      const url = `${window.location.origin}/onboard/${result.link.token}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        // clipboard may be blocked in headless contexts
      }
      setCopiedToken(result.link.token);
      setIntakeMsg(`Copied client onboarding link: ${url}`);
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        expireSession();
        return;
      }
      setError(String(err));
    }
  }
  async function resolveIntake(
    clientId: string,
    decision: "apply" | "dismiss",
  ) {
    if (dirty) {
      setError("Save or discard your edits before applying client updates.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await adminFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve_intake", clientId, decision }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Could not update intake.");
      setData({
        ...data!,
        portfolio: { ...p, [clientId]: result.value },
        revisions: { ...revisions, [clientId]: result.revision },
      });
      setIntakeMsg(
        decision === "apply"
          ? "Client onboarding answers applied to the campaign brief."
          : "Kept your current campaign brief and marked the submission reviewed.",
      );
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        expireSession();
        return;
      }
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!activeSection || !value) return;
    const currentRevision = Object.prototype.hasOwnProperty.call(
      revisions,
      activeSection,
    )
      ? revisions[activeSection]
      : 0;
    const body = { revision: currentRevision, value };
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(
        issue.code === "custom"
          ? issue.message
          : "Check names, HTTPS links, dates and whole rupee amounts. Complete or remove any blank project.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await adminFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setData({
        ...data!,
        portfolio: { ...p, [activeSection]: result.value },
        revisions: { ...revisions, [activeSection]: result.revision },
      });
      markDirty(false);
      setSaved(true);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) {
        expireSession();
        return;
      }
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid min-w-0 gap-4">
      <div className="row justify-between">
        <div>
          <div className="kicker">Phase 1 · Private</div>
          <h2>Client campaigns</h2>
        </div>
        <div className="row">
          <button
            type="button"
            disabled={busy}
            className="gtm-btn"
            aria-pressed={addingClient}
            onClick={() => setAddingClient((v) => !v)}
          >
            <Plus size={14} /> Add client
          </button>
          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              className="gtm-btn"
              aria-pressed={activeSection === "launch"}
              onClick={() => go("launch")}
            >
              Marvoz.ai setup · {count}/4
            </button>
          )}
        </div>
      </div>
      {addingClient && (
        <form onSubmit={handleCreateClient} className="sheet fields items-end">
          <label>
            Client company name *
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Acme Industrial"
            />
          </label>
          <label>
            Website (HTTPS, optional)
            <input
              value={newWebsite}
              onChange={(e) => setNewWebsite(e.target.value)}
              placeholder="https://acme.example"
            />
          </label>
          <div className="row">
            <button type="submit" disabled={busy} className="gtm-btn primary">
              Create workspace
            </button>
            <button
              type="button"
              className="gtm-btn"
              onClick={() => setAddingClient(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="fields">
        <div className="sheet">
          <small>Qualified &amp; introduced</small>
          <strong className="mt-1 block text-lg text-[#143D32]">
            {summary.qualifiedTotal} qualified · {summary.introducedTotal}{" "}
            introduced
          </strong>
          <small>Across {campaigns.length} active client campaigns</small>
        </div>
        <div className="sheet">
          <small>Marvoz lead fees</small>
          <strong className="mt-1 block text-lg text-[#143D32]">
            {inr(summary.paidInrTotal)} collected
          </strong>
          <small>
            {inr(summary.invoicedInrTotal)} invoiced ·{" "}
            {inr(summary.earnedInrTotal)} earned
            {summary.unpricedEarnedCount > 0
              ? ` · ${summary.unpricedEarnedCount} unpriced`
              : ""}
          </small>
        </div>
        <div className="sheet">
          <small>Client operating funds</small>
          <strong className="mt-1 block text-lg text-[#143D32]">
            {inr(summary.advancesTotal)} advanced
          </strong>
          <small>
            {inr(summary.clientExpensesTotal)} client costs incurred
          </small>
        </div>
        {isAdmin && (
          <div className="sheet">
            <small>Founder {inr(founderLimit)} ceiling</small>
            <strong
              className={
                summary.founderRemaining < 0
                  ? "mt-1 block text-lg text-red-700"
                  : "mt-1 block text-lg text-[#143D32]"
              }
            >
              {inr(Math.abs(summary.founderRemaining))}{" "}
              {summary.founderRemaining < 0 ? "over" : "left"}
            </strong>
            <small>
              {inr(summary.founderSpent)} spent · {inr(firstReleaseLimit)} Phase
              1 release cap
            </small>
          </div>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {campaigns.map((c) => {
          const fin = campaignFinancials(c);
          const readyCount = readiness(c).filter((s) => s.done).length;
          const isSelected = activeSection === c.id;
          return (
            <button
              key={c.id}
              type="button"
              disabled={busy}
              aria-pressed={isSelected}
              onClick={() => go(c.id)}
              className={
                isSelected
                  ? "cursor-pointer rounded-2xl border border-[#143D32] bg-[#143D32] p-4 text-left text-white shadow-sm"
                  : "cursor-pointer rounded-2xl border border-[#143D32]/15 bg-white p-4 text-left text-[#181C1B] hover:border-[#6E9B87]"
              }
            >
              <span className="block text-base font-bold">
                {campaignDisplayName(c)}
              </span>
              <span className="my-1 block text-xs">
                {c.offer || "Awaiting onboarding brief"}
              </span>
              <span className="block text-xs opacity-85">
                {c.targets.length} projects · {fin.qualifiedCount} qualified ·{" "}
                {fin.introducedCount} introduced
              </span>
              <span className="mt-1 block text-xs opacity-85">
                {readyCount}/5 ready ·{" "}
                {c.fee !== null ? inr(c.fee) + "/lead" : "Fee open"}
              </span>
            </button>
          );
        })}
      </div>
      {!value ? (
        <section className="sheet space-y-2 py-8 text-center">
          <h3>No assigned client campaigns yet</h3>
          <p>
            Ask an administrator to assign you to an existing client workspace,
            or click &ldquo;Add client&rdquo; above to start a new one.
          </p>
          {error && (
            <div role="alert" className="pt-2 text-red-800">
              {error}
            </div>
          )}
        </section>
      ) : (
        <>
          <div className="sticky top-16 z-10 rounded-xl border border-[#143D32]/15 bg-white p-3 shadow-sm">
            <div className="row justify-between">
              <strong>
                {activeSection === "launch"
                  ? "Marvoz.ai"
                  : "id" in value
                    ? campaignDisplayName(value)
                    : activeSection}{" "}
                {dirty ? "· Unsaved changes" : saved ? "· Saved" : ""}
              </strong>
              <div className="row">
                {dirty && (
                  <button
                    type="button"
                    className="gtm-btn"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Discard unsaved changes and reload?")) {
                        setData(undefined);
                        setError("");
                        markDirty(false);
                        retry(attempt + 1);
                      }
                    }}
                  >
                    Discard
                  </button>
                )}
                <button
                  type="button"
                  className="gtm-btn primary"
                  disabled={!dirty || busy}
                  onClick={save}
                >
                  <Save size={14} /> {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
            {error && (
              <div role="alert" className="pt-2 text-red-800">
                {error}
              </div>
            )}
          </div>
          <fieldset disabled={busy} className="grid min-w-0 gap-4">
            {"id" in value ? (
              <>
                <div className="row justify-between">
                  <div className="row">
                    <button
                      type="button"
                      className="gtm-btn"
                      aria-pressed={!targets}
                      onClick={() => showTargets(false)}
                    >
                      Onboarding
                    </button>
                    <button
                      type="button"
                      className="gtm-btn"
                      aria-pressed={targets}
                      onClick={() => showTargets(true)}
                    >
                      Target accounts ({value.targets.length})
                    </button>
                  </div>
                  <div className="row">
                    <Link
                      href={`${basePath}/gtm?clientId=${encodeURIComponent(value.id)}`}
                      className="gtm-btn"
                    >
                      GTM workspace <ArrowUpRight size={14} />
                    </Link>
                    <button
                      type="button"
                      className="gtm-btn"
                      onClick={() => void copyOnboardingLink(value.id)}
                    >
                      <Link2 size={14} /> Copy client onboarding link
                    </button>
                  </div>
                </div>
                {intakeMsg && (
                  <div
                    role="status"
                    className="row justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950"
                  >
                    <span>{intakeMsg}</span>
                    {copiedToken && (
                      <a
                        href={`/onboard/${copiedToken}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gtm-btn"
                      >
                        Open form <ArrowUpRight size={13} />
                      </a>
                    )}
                  </div>
                )}
                {value.intake?.status === "pending_review" && (
                  <div
                    role="alert"
                    className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
                  >
                    <div className="font-semibold">
                      Client submitted updated onboarding answers on{" "}
                      {new Date(value.intake.submittedAt).toLocaleString()}.
                    </div>
                    <p>
                      Because this campaign already has active fees or
                      approvals, your brief was kept safe. Apply the submitted
                      fields or dismiss the notification.
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="gtm-btn primary"
                        onClick={() => void resolveIntake(value.id, "apply")}
                      >
                        Apply client answers to brief
                      </button>
                      <button
                        type="button"
                        className="gtm-btn"
                        onClick={() => void resolveIntake(value.id, "dismiss")}
                      >
                        Keep current brief
                      </button>
                    </div>
                  </div>
                )}
                {targets ? (
                  <TargetList value={value} portfolio={p} change={change} />
                ) : (
                  <>
                    <IntakeDossier
                      c={value}
                      onPromoteDormantLead={(lead) =>
                        promoteDormantLead(value, lead)
                      }
                    />
                    <section className="sheet space-y-3">
                      <h3>
                        Launch readiness ·{" "}
                        {readiness(value).filter((s) => s.done).length}/5
                      </h3>
                      {readiness(value).map((s) => (
                        <div key={s.label} className="flex items-center gap-2">
                          {s.done ? (
                            <CheckCircle2
                              aria-label="Complete"
                              className="shrink-0 text-emerald-700"
                              size={16}
                            />
                          ) : (
                            <Circle
                              aria-label="Pending"
                              className="shrink-0 text-stone-400"
                              size={16}
                            />
                          )}
                          {s.label}
                        </div>
                      ))}
                    </section>
                    <Profile value={value} change={change} />
                  </>
                )}
              </>
            ) : (
              <LaunchSetup value={value} change={change} />
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}
