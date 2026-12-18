import type { Guide } from "./model";

export const visitorGuides: Guide[] = [
  {
    id: "visitor-links",
    group: "client",
    title: "Pick the right client access code or private link",
    summary:
      "Match each code or link to the right task so prospects and clients land on the right page every time.",
    steps: [
      "Send an Audit Invite Code (starts with INV-) when a prospect or client needs to unlock the home audit workspace and run private B2B (business-to-business) company scans.",
      "Send a read-only Report Share link (created with a report's Share button) when someone only needs to view audit findings for 7 days without signing in.",
      "Send a private Client Onboarding link when a new client needs to complete the 8-step GTM (go-to-market) intake form and upload do-not-contact lists or past leads.",
      "Send a Private Buyer Room code (starts with RM-) or room link when a prospect's team needs access to a custom deal room, proposal, and Q&A (questions and answers) thread.",
    ],
    note: "Ongoing Managed and Assisted GTM clients use a separate Client Service Portal code (starts with PRT-) at the Client Portal, not an INV- audit code. Manager access codes are for staff only—never send them to clients.",
    keywords: [
      "invite code",
      "inv",
      "prt",
      "rm",
      "links",
      "onboarding link",
      "share link",
    ],
  },
  {
    id: "visitor-home",
    group: "client",
    publicPath: "/",
    title: "Run a company audit and view past scans",
    summary:
      "Walk invited visitors through unlocking the home audit workspace, running a B2B (business-to-business) company scan, and reopening past reports.",
    steps: [
      "On the home page, enter a staff-issued INV- code under Audit Invite Code Required and click Unlock Private Portal.",
      "Enter a B2B company name or official website. To compare rivals, expand Compare Competitors (Optional, up to 2) and add up to two competitor domains, or enable Find competitors (requires Gemini).",
      "Click Run Full B2B Analysis and watch Live Analysis Pipeline. The scan runs in the background and resumes automatically if the page reloads.",
      "Reopen earlier runs under Your workspace audits with View Report (or click Show older audits for more). Click Lock in the top bar to sign out.",
    ],
    note: "Each invite session only sees audits from its own workspace. Running a scan saves the report and a private company record for Marvoz sales review until deleted, and never signs the visitor up for outreach.",
    keywords: [
      "home",
      "login",
      "audit",
      "scan",
      "competitors",
      "history",
      "lock",
    ],
  },
  {
    id: "visitor-report-sections",
    group: "client",
    title: "See what clients view vs. what stays private on a report",
    summary:
      "Know which sections of an audit report clients see and which deeper diagnostics stay private to staff.",
    steps: [
      "Clients see a calm 5-section executive brief starting with the Executive Summary (plain-English readiness status badge and high-level takeaway, with no numeric scores), followed by the Top 3 Growth Barriers.",
      "Next, clients see a 4-Area Buyer Health Check (Getting Found, Converting Visitors, Buyer Trust, and Outbound Readiness) with simple status badges and one-sentence summaries.",
      "When competitors were scanned, clients see a plain-English Competitor Snapshot checklist (booking, offer and pricing clarity, customer proof, and fresh updates), followed by How Marvoz can help and the Next steps with Marvoz meeting section.",
      "When viewing a report as staff, click Client report & PDF at the top to preview the exact client view, or click Private intelligence to open the private prospect dossier.",
    ],
    note: "These internal sections stay in Admin view only and remain hidden from clients and shared links: numeric GTM readiness scores, 5 weighted category scorecards, Company & Industry Intelligence, auto-generated ICP (ideal customer profile), buying-committee and procurement readiness, full technical sections (1 to 5, including Social Footprint and Digital Age), the full numeric Competitor Benchmark, score evidence, the Interactive Pipeline Leak Model, and the 30 / 60 / 90-day Remediation Playbook.",
    keywords: [
      "report",
      "client view",
      "executive brief",
      "benchmark",
      "icp",
      "playbook",
    ],
  },
  {
    id: "visitor-report-tools",
    group: "client",
    title:
      "Use report controls, the Admin pipeline calculator, and analyst chat",
    summary:
      "Help clients re-scan a company, export a PDF, and ask plain-English questions while keeping numeric modeling inside the Admin report view.",
    steps: [
      "Use the top bar to return via Workspace (or Admin/Manager for staff), run a fresh check with Re-scan, open Share, save a copy with Export PDF, or jump down via Strategy call.",
      "In the Admin report view, staff can use the Interactive Pipeline Leak Model to replace sample traffic, enquiry, opportunity, and deal numbers during strategy call prep.",
      "Click Ask the analyst to open the chat drawer. Clients see prompt suggestions for growth barriers, competitor snapshot, strengths, and how Marvoz can help.",
      "When Admin staff use Ask the analyst on an internal report view, extra internal prompts appear and clickable [E#] references jump straight to supporting evidence.",
    ],
    note: "The Interactive Pipeline Leak Model is Admin-only call-prep software (not shown on client or shared views). Client chat reads only the client-safe findings so numeric scores, internal playbooks, and staff notes stay private.",
    keywords: [
      "calculator",
      "pipeline leak",
      "chat",
      "ask the analyst",
      "rescan",
      "pdf",
      "controls",
    ],
  },
  {
    id: "visitor-report-meeting",
    group: "client",
    title: "Guide clients through requesting a call or growth roadmap",
    summary:
      "Understand how clients request a strategy call or tailored growth plan from the bottom of their audit report.",
    steps: [
      "Scroll to Next steps with Marvoz—or click Strategy call in the report header or Discuss this service on a matched service card.",
      "Choose Strategy session or Growth roadmap, then fill in Full name, Work email, Your company, Job title, and main business challenge.",
      "Choose Email or Phone under Contact preference (a phone number is required if Phone is chosen), optionally add Preferred time and time zone for a strategy session, and check the consent box for data storage and follow-up.",
      "Click Request my GTM strategy session or Request my detailed growth roadmap (GTM means go-to-market) to save the request.",
    ],
    note: "Submitting saves the request (Your request has been saved) and shows Choose a meeting time if a booking link is set, but the call is not confirmed until scheduled. Submission is disabled in staff Client report & PDF preview so previewing never creates test leads.",
    keywords: [
      "meeting gate",
      "strategy session",
      "growth roadmap",
      "enquiry",
      "booking",
      "consent",
    ],
  },
  {
    id: "visitor-report-share",
    group: "client",
    title: "Share a read-only report link and check what stays hidden",
    summary:
      "Create or revoke a 7-day view-only report link while keeping private playbooks, screenshots, chat, and evidence hidden.",
    steps: [
      "Open a report and click Share in the top bar.",
      "Click Create link to make a read-only link valid for 7 days, then click Copy link to send it.",
      "Recipients do not need to sign in. They read the clean 5-section executive brief and can save a copy using Export PDF.",
      "Open Share and click Revoke link at any time to cut off access immediately.",
    ],
    note: "Shared links show the client-safe executive brief and automatically hide numeric scores, internal diagnostics, the pipeline calculator, score evidence, analyst chat, meeting request form, Re-scan button, and private 30/60/90-day playbook. Creating a new link replaces the old one, revoking the original INV- invite code also disables shared links for its reports, and shared pages block search engine indexing.",
    keywords: ["share", "read-only", "privacy", "revoke", "expiry", "7 days"],
  },
  {
    id: "visitor-onboarding",
    group: "client",
    title: "Walk clients through the 8-step onboarding form",
    summary:
      "Explain how clients fill out, save, and submit their private GTM (go-to-market) intake brief without needing an account login.",
    steps: [
      "In Step 1 (Company & Economics), have the client enter their website and click Auto-fill from website (check Replace fields I already edited only if they want to overwrite existing entries). Then pick a Primary industry playbook (plus up to 2 secondary industries), click Apply playbook defaults, and review deal size and pricing numbers.",
      "Move through Steps 2 to 5: ideal buyers in ICP & Buyers (ICP means ideal customer profile; click Pursue, Maybe, or Exclude on sample accounts if staff added them), Signals & Rivals, Proof & Voice, and Paid Ads & Tracking.",
      "Finish Steps 6 to 8: outreach channels, exclusions, and past leads in Outbound & Exclusions; handoff contact, booking link, and CRM (customer relationship management tool) details in Handoff & CRM; and fees, spending cap, full name, title, and sign-off checkbox in Commercial & Sign-off.",
      "Click Save draft at any time—or use Save & Continue or the step buttons—to save progress privately. Click Submit Onboarding to Marvoz on Step 8 when ready.",
    ],
    note: "Drafts stay private and do not go live until submitted. Submitting sends answers straight into a new campaign workspace—or queues them for advisor review if the campaign is already active. Clients can reopen the same link and click Update answers later.",
    keywords: [
      "onboarding",
      "intake",
      "wizard",
      "prefill",
      "playbook",
      "calibration",
      "draft",
    ],
  },
  {
    id: "visitor-onboarding-files",
    group: "client",
    title: "Upload do-not-contact lists and past leads during onboarding",
    summary:
      "Help clients upload or paste exclusion lists and old leads safely during Step 6 of onboarding.",
    steps: [
      "Open Step 6 (Outbound & Exclusions) in the client's onboarding form.",
      "Under Bulk Exclusions CSV / CRM Paste Importer, click Upload CSV / TSV (spreadsheet files ending in .csv, .tsv, or .txt) or paste columns from a spreadsheet or CRM (customer relationship management tool), then click Extract & merge exclusions.",
      "Under Dormant Leads & Trade Show Contacts Vault, click Upload CSV / TSV or paste rows (Company, Website, Contact Name, Contact Email, Source, Note), then click Import dormant leads.",
      "Review the imported table (up to 250 dormant leads), remove unwanted rows or click Clear all, and click Save draft or Save & Continue so the list is saved.",
    ],
    note: "The exclusions importer removes duplicate company domains and skips personal email domains (like Gmail or Yahoo). The dormant leads importer skips duplicates and flags personal emails. Uploaded lists stay in the draft until the client saves and submits on Step 8.",
    keywords: [
      "csv",
      "tsv",
      "exclusions",
      "do not contact",
      "dormant leads",
      "upload",
      "import",
    ],
  },
  {
    id: "visitor-room",
    group: "client",
    publicPath: "/room",
    title: "See how buyers open and browse a Private Buyer Room",
    summary:
      "Know how prospects enter an expiring deal room to view their audit, proof, ROI (return on investment) estimate, pilot plan, and proposal.",
    steps: [
      "Buyers open a staff-issued room link (which removes the private access code from the web address bar right away) or visit the Private Buyer Room page, enter their RM- access code, and click Open Private Room.",
      "Check the header for the guest label and expiry date. Buyers can use the top section tabs to jump between the assessment (and optional Approved Growth Audit), proof and case studies, ROI & Cost of Inaction, pilot scope, proposal, action plan, FAQs (frequently asked questions), and questions.",
      "When enabled, buyers can adjust deal value, opportunity counts, close rate, delay window, and monthly cost in the Interactive ROI & Cost-of-Inaction Estimator to test different numbers.",
      "Buyers can click the booking button under Ready to align on next steps?, click Refresh to load updates from the team, or click Sign out when finished.",
    ],
    note: "The ROI and delay calculator is labeled Illustrative Estimate Only—it shows rough estimates from buyer assumptions, not guaranteed revenue. Only staff-reviewed snapshots and consented proof items appear in the room.",
    keywords: [
      "room",
      "buyer room",
      "deal room",
      "rm code",
      "roi",
      "pilot",
      "proposal",
    ],
  },
  {
    id: "visitor-room-interaction",
    group: "client",
    publicPath: "/room",
    title:
      "Explain buyer questions, shared checklists, and privacy controls in rooms",
    summary:
      "Know how buyers post questions, check off joint steps, and choose whether to share reading activity with staff.",
    steps: [
      "Under Privacy & Engagement Preference, tracking is OFF by default. Buyers only share section views, calculator edits, FAQ (frequently asked questions) opens, and booking clicks if they click Opt in to share reading progress.",
      "Buyers can click Turn off & clear tracking at any time to stop tracking and erase past activity.",
      "In Mutual Action Checklist, buyers can check off steps assigned to the buyer or joint team, type a short note, and click Save note. Steps owned by our team are view-only for buyers.",
      "In Questions & Feedback, buyers type a question and click Send Question. Staff answers appear in the same thread marked Team reply once the buyer clicks Refresh.",
    ],
    note: "Buyer rooms have no public share link—only staff can grant or remove access using expiring RM- codes and links. Revoking a code ends active buyer sessions right away.",
    keywords: [
      "room replies",
      "questions",
      "checklist",
      "engagement",
      "opt in",
      "privacy",
      "sharing",
    ],
  },
];
