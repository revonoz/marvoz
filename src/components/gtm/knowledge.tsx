"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  FileText,
  FileUp,
  GitBranch,
  Link2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type {
  Confidentiality,
  GraphEdge,
  GraphNode,
  GraphNodeType,
  GraphRelation,
  GraphSnapshot,
  KnowledgeCategory,
  SearchHit,
  StructuredMatchResult,
  TraversalResult,
} from "@/lib/gtm/knowledge";

type TabKey = "sources" | "passport" | "search" | "match" | "graph";

const CATEGORY_OPTIONS: Array<{ value: KnowledgeCategory; label: string }> = [
  { value: "technical_doc", label: "Technical Doc" },
  { value: "case_study", label: "Case Study" },
  { value: "product_spec", label: "Product Spec" },
  { value: "compliance", label: "Compliance & QA" },
  { value: "pricing_commercial", label: "Commercial / Pricing" },
  { value: "faq_objection", label: "FAQ / Objection" },
  { value: "internal_note", label: "Internal Note" },
];

const CONFIDENTIALITY_OPTIONS: Array<{ value: Confidentiality; label: string }> = [
  { value: "buyer_safe", label: "Buyer-safe proof" },
  { value: "internal", label: "Internal context only" },
  { value: "public", label: "Public reference" },
];

const RELATION_OPTIONS: Array<{ value: GraphRelation; label: string }> = [
  { value: "uses_technology", label: "uses technology" },
  { value: "offers_product", label: "offers product" },
  { value: "has_project", label: "has project" },
  { value: "evidenced_by", label: "evidenced by" },
  { value: "applies_to", label: "applies to" },
  { value: "has_contact", label: "has contact" },
  { value: "has_deal", label: "has deal" },
  { value: "has_signal", label: "has signal" },
  { value: "mentions_technology", label: "mentions technology" },
  { value: "mentions_product", label: "mentions product" },
  { value: "mentions_project", label: "mentions project" },
  { value: "related_to", label: "related to" },
];

const NODE_TYPE_META: Record<
  GraphNodeType,
  { label: string; fill: string; stroke: string; text: string }
> = {
  client: { label: "Client", fill: "#143D32", stroke: "#0F2E26", text: "#FFFFFF" },
  target: { label: "Targets", fill: "#E7F0EC", stroke: "#143D32", text: "#143D32" },
  contact: { label: "Contacts", fill: "#EBF2F7", stroke: "#5E8EB5", text: "#1E3A5F" },
  technology: { label: "Technologies", fill: "#EEF4F0", stroke: "#6E9B87", text: "#143D32" },
  deal: { label: "Deals", fill: "#FDF6E7", stroke: "#B7791F", text: "#744210" },
  product: { label: "Products", fill: "#F1EEF7", stroke: "#6B5B95", text: "#3E2F6B" },
  project: { label: "Projects", fill: "#F5EFE8", stroke: "#9C6644", text: "#5C3820" },
  signal: { label: "Signals", fill: "#FCEEEB", stroke: "#B85C4F", text: "#7A2E24" },
  knowledge: { label: "Knowledge", fill: "#ECEAE3", stroke: "#555E5B", text: "#181C1B" },
};

const MAX_CLIENT_TEXT_CHARS = 24_000;
const MAX_CLIENT_FILE_BYTES = 1_000_000;
const MAX_CLIENT_TEXT_FILE_BYTES = 512_000;

function splitCsv(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function joinCsv(list: unknown): string {
  if (!Array.isArray(list)) return "";
  return list.filter((x): x is string => typeof x === "string").join(", ");
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function arr(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
}

function formatDateShort(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return "bg-[#E3F1EA] text-[#143D32] border-[#6E9B87]";
    case "pending":
      return "bg-[#FEF5E7] text-[#8A5300] border-[#E0B973]";
    case "rejected":
      return "bg-[#FDECEA] text-[#8C2D19] border-[#E2A59B]";
    default:
      return "bg-[#ECEAE3] text-[#555E5B] border-[#DCD9CF]";
  }
}

function constraintBadgeClass(status: "clear" | "warning" | "blocked"): string {
  if (status === "blocked") return "bg-[#FDECEA] text-[#8C2D19] border-[#E2A59B]";
  if (status === "warning") return "bg-[#FEF5E7] text-[#8A5300] border-[#E0B973]";
  return "bg-[#E3F1EA] text-[#143D32] border-[#6E9B87]";
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

type PassportFormState = {
  title: string;
  summary: string;
  capabilities: string;
  products: string;
  technologies: string;
  industries: string;
  geographies: string;
  certifications: string;
  deliveryModels: string;
  excludedIndustries: string;
  excludedGeographies: string;
  excludedClients: string;
  minDealValueInr: string;
  maxCapacityNote: string;
  complianceRules: string;
  prohibitedClaims: string;
  approvalRequiredFor: string;
};

function passportFormFromItem(item: Item | undefined): PassportFormState {
  const d = item?.data ?? {};
  const c =
    d.constraints && typeof d.constraints === "object"
      ? (d.constraints as Record<string, unknown>)
      : {};
  return {
    title: item?.title || "Capability Passport",
    summary: str(d.summary),
    capabilities: joinCsv(d.capabilities),
    products: joinCsv(d.products),
    technologies: joinCsv(d.technologies),
    industries: joinCsv(d.industries),
    geographies: joinCsv(d.geographies),
    certifications: joinCsv(d.certifications),
    deliveryModels: joinCsv(d.deliveryModels),
    excludedIndustries: joinCsv(c.excludedIndustries),
    excludedGeographies: joinCsv(c.excludedGeographies),
    excludedClients: joinCsv(c.excludedClients),
    minDealValueInr:
      typeof c.minDealValueInr === "number" ? String(c.minDealValueInr) : "",
    maxCapacityNote: str(c.maxCapacityNote),
    complianceRules: joinCsv(c.complianceRules),
    prohibitedClaims: joinCsv(c.prohibitedClaims),
    approvalRequiredFor: joinCsv(c.approvalRequiredFor),
  };
}

export default function KnowledgePanel({
  campaign,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const [tab, setTab] = useState<TabKey>("sources");
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(
    null,
  );

  // Derived collections from shared store items
  const knowledgeItems = useMemo(
    () =>
      items
        .filter((i) => i.kind === "knowledge")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [items],
  );
  const passportItem = useMemo(
    () =>
      items
        .filter((i) => i.kind === "passport")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
    [items],
  );
  const opportunityItems = useMemo(
    () => items.filter((i) => i.kind === "opportunity"),
    [items],
  );
  const targetById = useMemo(
    () => new Map(campaign.targets.map((t) => [t.id, t])),
    [campaign.targets],
  );

  const approvedCount = useMemo(
    () => knowledgeItems.filter((i) => i.status === "approved").length,
    [knowledgeItems],
  );
  const pendingCount = useMemo(
    () =>
      knowledgeItems.filter(
        (i) => i.status === "pending" || i.status === "draft",
      ).length,
    [knowledgeItems],
  );

  const exec = useCallback(
    async <T = unknown,>(
      action: string,
      payload?: unknown,
      successText?: string,
    ): Promise<T | null> => {
      setNotice(null);
      try {
        const res = (await run(action, payload)) as T;
        if (successText) setNotice({ tone: "ok", text: successText });
        return res;
      } catch (err) {
        setNotice({
          tone: "err",
          text: err instanceof Error ? err.message : "Action failed.",
        });
        return null;
      }
    },
    [run],
  );

  // ---------- Tab 1: Ingestion & Sources State ----------
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [listFilter, setListFilter] = useState("");

  const [ingTitle, setIngTitle] = useState("");
  const [ingCategory, setIngCategory] =
    useState<KnowledgeCategory>("technical_doc");
  const [ingConf, setIngConf] = useState<Confidentiality>("buyer_safe");
  const [ingTargetId, setIngTargetId] = useState("");
  const [ingSourceRef, setIngSourceRef] = useState("");
  const [ingProvenance, setIngProvenance] = useState("");
  const [ingSummary, setIngSummary] = useState("");
  const [ingText, setIngText] = useState("");
  const [ingTech, setIngTech] = useState("");
  const [ingProducts, setIngProducts] = useState("");
  const [ingProjects, setIngProjects] = useState("");
  const [ingIndustries, setIngIndustries] = useState("");
  const [ingCerts, setIngCerts] = useState("");
  const [ingGeos, setIngGeos] = useState("");
  const [ingStatus, setIngStatus] = useState<"pending" | "draft" | "approved">(
    "pending",
  );
  const [uploadMeta, setUploadMeta] = useState<{
    filename: string;
    mimeType: string;
    encoding: "utf8" | "base64";
    fileContent: string;
    sizeBytes: number;
  } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    category: KnowledgeCategory;
    confidentiality: Confidentiality;
    targetId: string;
    sourceRef: string;
    provenance: string;
    summary: string;
    text: string;
    technologies: string;
    products: string;
    projects: string;
    industries: string;
    certifications: string;
    geographies: string;
    resetApproval: boolean;
  } | null>(null);

  const [rejecting, setRejecting] = useState<{
    id: string;
    kind: "knowledge" | "passport";
    reason: string;
  } | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    const limit = isPdf ? MAX_CLIENT_FILE_BYTES : MAX_CLIENT_TEXT_FILE_BYTES;
    if (file.size > limit) {
      setNotice({
        tone: "err",
        text: `File "${file.name}" exceeds ${isPdf ? "1 MB" : "512 KB"} limit.`,
      });
      e.target.value = "";
      return;
    }

    try {
      if (isPdf) {
        const buf = await file.arrayBuffer();
        const b64 = arrayBufferToBase64(buf);
        setUploadMeta({
          filename: file.name,
          mimeType: file.type || "application/pdf",
          encoding: "base64",
          fileContent: b64,
          sizeBytes: file.size,
        });
        if (!ingTitle.trim()) {
          setIngTitle(file.name.replace(/\.[^.]+$/, ""));
        }
      } else {
        const text = await file.text();
        setUploadMeta({
          filename: file.name,
          mimeType: file.type || "text/plain",
          encoding: "utf8",
          fileContent: text,
          sizeBytes: file.size,
        });
        setIngText(text.slice(0, MAX_CLIENT_TEXT_CHARS));
        if (!ingTitle.trim()) {
          setIngTitle(file.name.replace(/\.[^.]+$/, ""));
        }
      }
    } catch {
      setNotice({ tone: "err", text: "Could not read selected file." });
    }
  };

  const handleIngestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const isUpload = uploadMeta !== null;
    const payload = {
      title: ingTitle.trim(),
      category: ingCategory,
      sourceType: isUpload ? "file_upload" : ingSourceRef.trim() ? "url_note" : "manual",
      confidentiality: ingConf,
      text: isUpload ? undefined : ingText,
      fileContent: isUpload
        ? uploadMeta.encoding === "utf8"
          ? ingText || uploadMeta.fileContent
          : uploadMeta.fileContent
        : undefined,
      filename: uploadMeta?.filename ?? "",
      mimeType: uploadMeta?.mimeType ?? "",
      encoding: uploadMeta?.encoding ?? "utf8",
      summary: ingSummary.trim(),
      sourceRef: ingSourceRef.trim(),
      provenance: ingProvenance.trim(),
      targetId: ingTargetId,
      technologies: splitCsv(ingTech),
      products: splitCsv(ingProducts),
      projects: splitCsv(ingProjects),
      industries: splitCsv(ingIndustries),
      certifications: splitCsv(ingCerts),
      geographies: splitCsv(ingGeos),
      status: ingStatus,
    };
    const res = await exec<{ item: Item; truncated?: boolean; originalChars?: number }>(
      "ingest",
      payload,
      "Knowledge source ingested.",
    );
    if (res) {
      if (res.truncated) {
        setNotice({
          tone: "ok",
          text: `Ingested "${res.item.title}" (bounded from ${res.originalChars?.toLocaleString()} to ${MAX_CLIENT_TEXT_CHARS.toLocaleString()} chars).`,
        });
      }
      setIngTitle("");
      setIngText("");
      setIngSummary("");
      setIngSourceRef("");
      setIngProvenance("");
      setIngTargetId("");
      setIngTech("");
      setIngProducts("");
      setIngProjects("");
      setIngIndustries("");
      setIngCerts("");
      setIngGeos("");
      setUploadMeta(null);
    }
  };

  const startEdit = (item: Item) => {
    const d = item.data ?? {};
    setEditingId(item.id);
    setEditDraft({
      title: item.title,
      category: (str(d.category) as KnowledgeCategory) || "technical_doc",
      confidentiality: (str(d.confidentiality) as Confidentiality) || "internal",
      targetId: item.targetId,
      sourceRef: str(d.sourceRef),
      provenance: str(d.provenance),
      summary: str(d.summary),
      text: str(d.text),
      technologies: joinCsv(d.technologies),
      products: joinCsv(d.products),
      projects: joinCsv(d.projects),
      industries: joinCsv(d.industries),
      certifications: joinCsv(d.certifications),
      geographies: joinCsv(d.geographies),
      resetApproval: false,
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editDraft) return;
    const res = await exec(
      "update",
      {
        id: editingId,
        title: editDraft.title.trim(),
        category: editDraft.category,
        confidentiality: editDraft.confidentiality,
        targetId: editDraft.targetId,
        sourceRef: editDraft.sourceRef.trim(),
        provenance: editDraft.provenance.trim(),
        summary: editDraft.summary.trim(),
        text: editDraft.text,
        technologies: splitCsv(editDraft.technologies),
        products: splitCsv(editDraft.products),
        projects: splitCsv(editDraft.projects),
        industries: splitCsv(editDraft.industries),
        certifications: splitCsv(editDraft.certifications),
        geographies: splitCsv(editDraft.geographies),
        resetApproval: editDraft.resetApproval,
      },
      "Knowledge source updated.",
    );
    if (res) {
      setEditingId(null);
      setEditDraft(null);
    }
  };

  const filteredSources = useMemo(() => {
    const q = listFilter.trim().toLowerCase();
    return knowledgeItems.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (categoryFilter !== "all" && str(item.data?.category) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const blob = [
        item.title,
        str(item.data?.summary),
        str(item.data?.provenance),
        joinCsv(item.data?.technologies),
        joinCsv(item.data?.products),
        joinCsv(item.data?.projects),
      ]
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [knowledgeItems, statusFilter, categoryFilter, listFilter]);

  // ---------- Tab 2: Capability Passport State ----------
  const [passportForm, setPassportForm] = useState<PassportFormState>(() =>
    passportFormFromItem(passportItem),
  );
  useEffect(() => {
    setPassportForm(passportFormFromItem(passportItem));
  }, [passportItem?.id, passportItem?.updatedAt, campaign.id]);

  const handleSavePassport = async (approveNow: boolean) => {
    const minValRaw = passportForm.minDealValueInr.trim();
    const minDealValueInr =
      minValRaw === ""
        ? null
        : Number.isFinite(Number(minValRaw)) && Number(minValRaw) >= 0
          ? Math.round(Number(minValRaw))
          : null;

    await exec(
      "save_passport",
      {
        id: passportItem?.id,
        title: passportForm.title.trim() || "Capability Passport",
        summary: passportForm.summary.trim(),
        capabilities: splitCsv(passportForm.capabilities),
        products: splitCsv(passportForm.products),
        technologies: splitCsv(passportForm.technologies),
        industries: splitCsv(passportForm.industries),
        geographies: splitCsv(passportForm.geographies),
        certifications: splitCsv(passportForm.certifications),
        deliveryModels: splitCsv(passportForm.deliveryModels),
        constraints: {
          excludedIndustries: splitCsv(passportForm.excludedIndustries),
          excludedGeographies: splitCsv(passportForm.excludedGeographies),
          excludedClients: splitCsv(passportForm.excludedClients),
          minDealValueInr,
          maxCapacityNote: passportForm.maxCapacityNote.trim(),
          complianceRules: splitCsv(passportForm.complianceRules),
          prohibitedClaims: splitCsv(passportForm.prohibitedClaims),
          approvalRequiredFor: splitCsv(passportForm.approvalRequiredFor),
        },
        approve: approveNow,
      },
      approveNow
        ? "Capability passport saved and approved for AI use."
        : "Capability passport saved.",
    );
  };

  // ---------- Tab 3: Search & AI Context State ----------
  const [searchQuery, setSearchQuery] = useState("");
  const [searchApprovedOnly, setSearchApprovedOnly] = useState(false);
  const [searchIncludeGraph, setSearchIncludeGraph] = useState(true);
  const [searchCategory, setSearchCategory] = useState<string>("");
  const [searchTargetId, setSearchTargetId] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);

  const [aiQuery, setAiQuery] = useState("");
  const [aiPreview, setAiPreview] = useState<{
    context: string;
    charCount: number;
    maxChars: number;
  } | null>(null);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const res = await exec<{ hits: SearchHit[]; total: number }>("search", {
      query: searchQuery.trim(),
      approvedOnly: searchApprovedOnly,
      categories: searchCategory ? [searchCategory] : [],
      includeGraph: searchIncludeGraph,
      targetId: searchTargetId,
      limit: 30,
    });
    if (res) setSearchHits(res.hits);
  };

  const handlePreviewAiContext = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const res = await exec<{
      context: string;
      charCount: number;
      maxChars: number;
    }>("preview_context", { query: aiQuery.trim() });
    if (res) setAiPreview(res);
  };

  // ---------- Tab 4: Structured Matching State ----------
  const [matchMode, setMatchMode] = useState<"all" | "target" | "opportunity" | "brief">(
    "all",
  );
  const [matchTargetId, setMatchTargetId] = useState("");
  const [matchOppId, setMatchOppId] = useState("");
  const [briefCompany, setBriefCompany] = useState("");
  const [briefDomain, setBriefDomain] = useState("");
  const [briefReq, setBriefReq] = useState("");
  const [briefTech, setBriefTech] = useState("");
  const [briefProducts, setBriefProducts] = useState("");
  const [briefIndustries, setBriefIndustries] = useState("");
  const [briefGeos, setBriefGeos] = useState("");
  const [briefCerts, setBriefCerts] = useState("");
  const [briefDealValue, setBriefDealValue] = useState("");
  const [matchResults, setMatchResults] = useState<StructuredMatchResult[] | null>(
    null,
  );

  const handleRunMatch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    let payload: Record<string, unknown> = {};
    if (matchMode === "target") {
      if (!matchTargetId) {
        setNotice({ tone: "err", text: "Select a target to match." });
        return;
      }
      payload = { targetId: matchTargetId };
    } else if (matchMode === "opportunity") {
      if (!matchOppId) {
        setNotice({ tone: "err", text: "Select an opportunity to match." });
        return;
      }
      payload = { opportunityId: matchOppId };
    } else if (matchMode === "brief") {
      if (!briefCompany.trim()) {
        setNotice({ tone: "err", text: "Enter a company or brief name." });
        return;
      }
      const dv = briefDealValue.trim();
      payload = {
        brief: {
          company: briefCompany.trim(),
          domain: briefDomain.trim(),
          requirements: briefReq.trim(),
          technologies: splitCsv(briefTech),
          products: splitCsv(briefProducts),
          industries: splitCsv(briefIndustries),
          geographies: splitCsv(briefGeos),
          certifications: splitCsv(briefCerts),
          dealValueInr:
            dv !== "" && Number.isFinite(Number(dv)) && Number(dv) >= 0
              ? Math.round(Number(dv))
              : null,
        },
      };
    }
    const res = await exec<{ matches: StructuredMatchResult[] }>("match", payload);
    if (res) setMatchResults(res.matches);
  };

  // ---------- Tab 5: Connected Intelligence Graph State ----------
  const [graphData, setGraphData] = useState<GraphSnapshot | null>(null);
  const [graphApprovedOnly, setGraphApprovedOnly] = useState(false);
  const [graphTypeFilter, setGraphTypeFilter] = useState<GraphNodeType | "all">(
    "all",
  );
  const [focusNodeId, setFocusNodeId] = useState<string>(`client:${campaign.id}`);
  const [pathToNodeId, setPathToNodeId] = useState<string>("");
  const [hopDepth, setHopDepth] = useState<number>(2);
  const [traversal, setTraversal] = useState<TraversalResult | null>(null);

  // Curated link creation state
  const [linkFromMode, setLinkFromMode] = useState<"existing" | "new">("existing");
  const [linkFromNodeId, setLinkFromNodeId] = useState("");
  const [linkFromNewType, setLinkFromNewType] =
    useState<GraphNodeType>("technology");
  const [linkFromNewLabel, setLinkFromNewLabel] = useState("");

  const [linkRelation, setLinkRelation] =
    useState<GraphRelation>("uses_technology");

  const [linkToMode, setLinkToMode] = useState<"existing" | "new">("new");
  const [linkToNodeId, setLinkToNodeId] = useState("");
  const [linkToNewType, setLinkToNewType] =
    useState<GraphNodeType>("technology");
  const [linkToNewLabel, setLinkToNewLabel] = useState("");
  const [linkEvidence, setLinkEvidence] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  const loadGraphAndTraverse = useCallback(
    async (
      targetFocusId?: string,
      opts?: { depth?: number; approvedOnly?: boolean; toNodeId?: string },
    ) => {
      const appr = opts?.approvedOnly ?? graphApprovedOnly;
      const d = opts?.depth ?? hopDepth;
      const toId = opts?.toNodeId !== undefined ? opts.toNodeId : pathToNodeId;

      const snap = await exec<GraphSnapshot>("graph", { approvedOnly: appr });
      if (!snap) return;
      setGraphData(snap);

      const desiredFocus = targetFocusId ?? focusNodeId;
      const validFocus = snap.nodes.some((n) => n.id === desiredFocus)
        ? desiredFocus
        : snap.nodes[0]?.id;
      if (!validFocus) {
        setTraversal(null);
        return;
      }
      setFocusNodeId(validFocus);
      const validTo =
        toId && toId !== validFocus && snap.nodes.some((n) => n.id === toId)
          ? toId
          : undefined;

      const trav = await exec<TraversalResult>("traverse", {
        nodeId: validFocus,
        depth: d,
        approvedOnly: appr,
        ...(validTo ? { toNodeId: validTo } : {}),
      });
      if (trav) setTraversal(trav);
    },
    [exec, focusNodeId, graphApprovedOnly, hopDepth, pathToNodeId],
  );

  // Reset per-client transient panels on client switch
  useEffect(() => {
    setSearchHits(null);
    setAiPreview(null);
    setMatchResults(null);
    setGraphData(null);
    setTraversal(null);
    setFocusNodeId(`client:${campaign.id}`);
    setPathToNodeId("");
  }, [campaign.id]);

  const itemsRevision = useMemo(
    () => items.map((i) => `${i.id}:${i.status}:${i.updatedAt}`).join("|"),
    [items],
  );

  // Auto-load and keep graph fresh when Graph tab is active
  useEffect(() => {
    if (tab === "graph") {
      void loadGraphAndTraverse();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, campaign.id, itemsRevision]);

  const openNodeInGraph = (nodeId: string) => {
    setFocusNodeId(nodeId);
    if (tab === "graph") {
      void loadGraphAndTraverse(nodeId);
    } else {
      setTab("graph");
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const nodeById = new Map((graphData?.nodes ?? []).map((n) => [n.id, n]));

    let fromType: GraphNodeType;
    let fromId: string;
    let fromLabel: string;
    if (linkFromMode === "existing") {
      const n = nodeById.get(linkFromNodeId);
      if (!n) {
        setNotice({ tone: "err", text: "Choose a source node." });
        return;
      }
      fromType = n.type;
      fromId = n.id;
      fromLabel = n.label;
    } else {
      if (!linkFromNewLabel.trim()) {
        setNotice({ tone: "err", text: "Enter a source entity name." });
        return;
      }
      fromType = linkFromNewType;
      fromId = linkFromNewLabel.trim();
      fromLabel = linkFromNewLabel.trim();
    }

    let toType: GraphNodeType;
    let toId: string;
    let toLabel: string;
    if (linkToMode === "existing") {
      const n = nodeById.get(linkToNodeId);
      if (!n) {
        setNotice({ tone: "err", text: "Choose a destination node." });
        return;
      }
      toType = n.type;
      toId = n.id;
      toLabel = n.label;
    } else {
      if (!linkToNewLabel.trim()) {
        setNotice({ tone: "err", text: "Enter a destination entity name." });
        return;
      }
      toType = linkToNewType;
      toId = linkToNewLabel.trim();
      toLabel = linkToNewLabel.trim();
    }

    const res = await exec(
      "link",
      {
        fromType,
        fromId,
        fromLabel,
        toType,
        toId,
        toLabel,
        relation: linkRelation,
        evidence: linkEvidence.trim(),
        url: linkUrl.trim(),
      },
      "Graph connection added with provenance.",
    );
    if (res) {
      setLinkFromNewLabel("");
      setLinkToNewLabel("");
      setLinkEvidence("");
      setLinkUrl("");
    }
  };

  const handleUnlink = async (linkItemId: string) => {
    await exec(
      "unlink",
      { id: linkItemId },
      "Curated graph connection removed.",
    );
  };

  // Compute radial SVG layout for traversed graph
  const graphLayout = useMemo(() => {
    if (!traversal) return null;
    const width = 760;
    const height = 460;
    const cx = width / 2;
    const cy = height / 2;

    const visibleNodes = traversal.nodes
      .filter(
        (n) =>
          n.id === traversal.focus.id ||
          graphTypeFilter === "all" ||
          n.type === graphTypeFilter,
      )
      .slice(0, 48);

    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const rings = new Map<number, typeof visibleNodes>();
    for (const n of visibleNodes) {
      const r = rings.get(n.distance) ?? [];
      r.push(n);
      rings.set(n.distance, r);
    }

    const positions = new Map<string, { x: number; y: number }>();
    positions.set(traversal.focus.id, { x: cx, y: cy });

    const maxRing = Math.max(1, ...Array.from(rings.keys()));
    for (const [dist, ringNodes] of rings.entries()) {
      if (dist === 0) continue;
      const rx = (dist / maxRing) * 290;
      const ry = (dist / maxRing) * 182;
      const angleOffset = (dist - 1) * 0.45;
      ringNodes.forEach((node, idx) => {
        const angle = (2 * Math.PI * idx) / ringNodes.length - Math.PI / 2 + angleOffset;
        positions.set(node.id, {
          x: Math.round(cx + Math.cos(angle) * rx),
          y: Math.round(cy + Math.sin(angle) * ry),
        });
      });
    }

    const visibleEdges = traversal.edges.filter(
      (e) => visibleIds.has(e.from) && visibleIds.has(e.to),
    );

    const pathEdgeKeys = new Set<string>();
    const pathNodeSet = new Set<string>(traversal.shortestPath?.nodeIds ?? []);
    if (traversal.shortestPath?.found) {
      for (const step of traversal.shortestPath.steps) {
        pathEdgeKeys.add(`${step.from}|${step.to}`);
        pathEdgeKeys.add(`${step.to}|${step.from}`);
      }
    }

    return {
      width,
      height,
      visibleNodes,
      visibleEdges,
      positions,
      pathEdgeKeys,
      pathNodeSet,
    };
  }, [traversal, graphTypeFilter]);

  const focusConnectedEdges = useMemo<GraphEdge[]>(() => {
    if (!traversal) return [];
    return traversal.edges.filter(
      (e) => e.from === traversal.focus.id || e.to === traversal.focus.id,
    );
  }, [traversal]);

  const nodeLabelById = useMemo(() => {
    const m = new Map<string, GraphNode>();
    for (const n of graphData?.nodes ?? []) m.set(n.id, n);
    for (const n of traversal?.nodes ?? []) m.set(n.id, n);
    return m;
  }, [graphData, traversal]);

  return (
    <div className="space-y-4">
      {/* Top workspace summary & tab switcher */}
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="row">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
              {approvedCount} Approved
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium">
              <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              {pendingCount} Pending / Draft
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium">
              Passport:{" "}
              <strong className="capitalize">
                {passportItem ? passportItem.status : "Not configured"}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium">
              {campaign.targets.length} Targets ·{" "}
              {items.filter((i) => i.kind === "contact").length} Contacts ·{" "}
              {items.filter((i) => i.kind === "deal").length} Deals ·{" "}
              {items.filter((i) => i.kind === "signal" || i.kind === "opportunity").length}{" "}
              Signals
            </span>
          </div>

          <div className="row" role="tablist" aria-label="Knowledge views">
            {(
              [
                ["sources", "Sources & Ingestion"],
                ["passport", "Capability Passport"],
                ["search", "Search & AI Context"],
                ["match", "Structured Matching"],
                ["graph", "Intelligence Graph"],
              ] as Array<[TabKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? "primary" : undefined}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              notice.tone === "err"
                ? "border-[#E2A59B] bg-[#FDECEA] text-[#8C2D19]"
                : "border-[#6E9B87] bg-[#E3F1EA] text-[#143D32]"
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="!border-0 !bg-transparent !p-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* ==================== TAB 1: SOURCES & INGESTION ==================== */}
      {tab === "sources" && (
        <>
          <section className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3>Ingest Private Source</h3>
                <p className="muted text-xs">
                  Upload technical docs, case studies, compliance specs, or paste private notes.
                  Secrets/credentials are blocked automatically; only approved sources enter AI prompts.
                </p>
              </div>
              <span className="muted text-xs">
                {knowledgeItems.length} / 120 sources stored
              </span>
            </div>

            <form onSubmit={handleIngestSubmit} className="space-y-3">
              <div className="fields">
                <label>
                  Title *
                  <input
                    required
                    maxLength={240}
                    value={ingTitle}
                    onChange={(e) => setIngTitle(e.target.value)}
                    placeholder="e.g. Automotive CNC Tolerance Case Study — Tier-1 EU OEM"
                  />
                </label>

                <label>
                  Category
                  <select
                    value={ingCategory}
                    onChange={(e) =>
                      setIngCategory(e.target.value as KnowledgeCategory)
                    }
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Confidentiality
                  <select
                    value={ingConf}
                    onChange={(e) =>
                      setIngConf(e.target.value as Confidentiality)
                    }
                  >
                    {CONFIDENTIALITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Initial Review Status
                  <select
                    value={ingStatus}
                    onChange={(e) =>
                      setIngStatus(
                        e.target.value as "pending" | "draft" | "approved",
                      )
                    }
                  >
                    <option value="pending">Pending approval (recommended)</option>
                    <option value="draft">Draft</option>
                    <option value="approved">Approved for AI use immediately</option>
                  </select>
                </label>

                <label>
                  Linked Target (optional)
                  <select
                    value={ingTargetId}
                    onChange={(e) => setIngTargetId(e.target.value)}
                  >
                    <option value="">Client-wide (all targets)</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Source Reference / URL
                  <input
                    maxLength={500}
                    value={ingSourceRef}
                    onChange={(e) => setIngSourceRef(e.target.value)}
                    placeholder="https://... or internal doc ID"
                  />
                </label>
              </div>

              <div className="fields">
                <label>
                  <span className="inline-flex items-center gap-1">
                    <FileUp className="h-3.5 w-3.5" />
                    Upload Document (.txt, .md, .csv, .json, .html, .xml, .yaml, .pdf)
                  </span>
                  <input
                    type="file"
                    accept=".txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.html,.htm,.xml,.pdf"
                    onChange={handleFileSelect}
                  />
                </label>

                <label>
                  Provenance / Origin Note
                  <input
                    maxLength={500}
                    value={ingProvenance}
                    onChange={(e) => setIngProvenance(e.target.value)}
                    placeholder="e.g. Shared by VP Engineering on 2026-11-12"
                  />
                </label>
              </div>

              {uploadMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                  <span>
                    Attached: <strong>{uploadMeta.filename}</strong> (
                    {(uploadMeta.sizeBytes / 1024).toFixed(1)} KB ·{" "}
                    {uploadMeta.encoding === "base64"
                      ? "PDF text will be extracted server-side"
                      : "Loaded into editor below"}
                    )
                  </span>
                  <button
                    type="button"
                    onClick={() => setUploadMeta(null)}
                    className="text-xs"
                  >
                    Clear file
                  </button>
                </div>
              )}

              {(!uploadMeta || uploadMeta.encoding === "utf8") && (
                <label>
                  Document Content * ({ingText.length.toLocaleString()} /{" "}
                  {MAX_CLIENT_TEXT_CHARS.toLocaleString()} chars)
                  <textarea
                    rows={5}
                    maxLength={MAX_CLIENT_TEXT_CHARS}
                    required={!uploadMeta}
                    value={ingText}
                    onChange={(e) => setIngText(e.target.value)}
                    placeholder="Paste technical documentation, approved case study results, engineering specifications, or objection handling notes..."
                  />
                </label>
              )}

              <details>
                <summary className="text-xs">
                  Structured Entities &amp; Graph Tags (Technologies, Products, Projects, Certifications)
                </summary>
                <div className="fields mt-3">
                  <label>
                    Summary (optional — auto-derived if blank)
                    <input
                      maxLength={600}
                      value={ingSummary}
                      onChange={(e) => setIngSummary(e.target.value)}
                      placeholder="One-line takeaway"
                    />
                  </label>
                  <label>
                    Technologies (comma-separated)
                    <input
                      value={ingTech}
                      onChange={(e) => setIngTech(e.target.value)}
                      placeholder="ROS2, 5-axis CNC, OPC-UA"
                    />
                  </label>
                  <label>
                    Products (comma-separated)
                    <input
                      value={ingProducts}
                      onChange={(e) => setIngProducts(e.target.value)}
                      placeholder="Vision QA Module, Precision Manifold"
                    />
                  </label>
                  <label>
                    Projects (comma-separated)
                    <input
                      value={ingProjects}
                      onChange={(e) => setIngProjects(e.target.value)}
                      placeholder="Stuttgart Assembly Cell Retrofit"
                    />
                  </label>
                  <label>
                    Industries (comma-separated)
                    <input
                      value={ingIndustries}
                      onChange={(e) => setIngIndustries(e.target.value)}
                      placeholder="Automotive, Aerospace, Robotics"
                    />
                  </label>
                  <label>
                    Certifications (comma-separated)
                    <input
                      value={ingCerts}
                      onChange={(e) => setIngCerts(e.target.value)}
                      placeholder="ISO 9001, IATF 16949, CE"
                    />
                  </label>
                  <label>
                    Geographies (comma-separated)
                    <input
                      value={ingGeos}
                      onChange={(e) => setIngGeos(e.target.value)}
                      placeholder="Germany, DACH, North America"
                    />
                  </label>
                </div>
              </details>

              <div className="row">
                <button type="submit" className="primary" disabled={busy}>
                  <span className="inline-flex items-center gap-1.5">
                    <Plus className="h-3.5 w-3.5" />
                    Ingest Source
                  </span>
                </button>
              </div>
            </form>
          </section>

          <section className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>Knowledge Library ({filteredSources.length})</h3>
              <div className="row">
                <input
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value)}
                  placeholder="Filter by title, tag, provenance..."
                  className="!w-56"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="!w-auto"
                >
                  <option value="all">All statuses</option>
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="draft">Draft</option>
                  <option value="rejected">Rejected</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="!w-auto"
                >
                  <option value="all">All categories</option>
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredSources.length === 0 ? (
              <p className="muted text-sm">
                No knowledge sources match the current filter. Ingest technical documentation or
                case studies above.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredSources.map((item) => {
                  const d = item.data ?? {};
                  const cat = str(d.category) || "technical_doc";
                  const conf = str(d.confidentiality) || "internal";
                  const target = item.targetId ? targetById.get(item.targetId) : undefined;
                  const tags = [
                    ...arr(d.technologies),
                    ...arr(d.products),
                    ...arr(d.projects),
                    ...arr(d.certifications),
                  ];
                  const isEditing = editingId === item.id && editDraft !== null;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2.5"
                    >
                      {isEditing ? (
                        <form onSubmit={saveEdit} className="space-y-3">
                          <div className="fields">
                            <label>
                              Title
                              <input
                                required
                                maxLength={240}
                                value={editDraft.title}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, title: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Category
                              <select
                                value={editDraft.category}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    category: e.target.value as KnowledgeCategory,
                                  })
                                }
                              >
                                {CATEGORY_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Confidentiality
                              <select
                                value={editDraft.confidentiality}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    confidentiality: e.target.value as Confidentiality,
                                  })
                                }
                              >
                                {CONFIDENTIALITY_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Linked Target
                              <select
                                value={editDraft.targetId}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, targetId: e.target.value })
                                }
                              >
                                <option value="">Client-wide</option>
                                {campaign.targets.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.company}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Source Ref
                              <input
                                value={editDraft.sourceRef}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, sourceRef: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Provenance
                              <input
                                value={editDraft.provenance}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, provenance: e.target.value })
                                }
                              />
                            </label>
                          </div>

                          <label>
                            Summary
                            <input
                              maxLength={600}
                              value={editDraft.summary}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, summary: e.target.value })
                              }
                            />
                          </label>

                          <label>
                            Content ({editDraft.text.length.toLocaleString()} /{" "}
                            {MAX_CLIENT_TEXT_CHARS.toLocaleString()} chars)
                            <textarea
                              rows={5}
                              required
                              maxLength={MAX_CLIENT_TEXT_CHARS}
                              value={editDraft.text}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, text: e.target.value })
                              }
                            />
                          </label>

                          <div className="fields">
                            <label>
                              Technologies
                              <input
                                value={editDraft.technologies}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    technologies: e.target.value,
                                  })
                                }
                              />
                            </label>
                            <label>
                              Products
                              <input
                                value={editDraft.products}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, products: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Projects
                              <input
                                value={editDraft.projects}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, projects: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Industries
                              <input
                                value={editDraft.industries}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    industries: e.target.value,
                                  })
                                }
                              />
                            </label>
                            <label>
                              Certifications
                              <input
                                value={editDraft.certifications}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    certifications: e.target.value,
                                  })
                                }
                              />
                            </label>
                            <label>
                              Geographies
                              <input
                                value={editDraft.geographies}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    geographies: e.target.value,
                                  })
                                }
                              />
                            </label>
                          </div>

                          {item.status === "approved" && (
                            <label className="inline-flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={editDraft.resetApproval}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    resetApproval: e.target.checked,
                                  })
                                }
                              />
                              Move back to Pending approval after saving
                            </label>
                          )}

                          <div className="row">
                            <button type="submit" className="primary" disabled={busy}>
                              Save Changes
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <strong className="text-sm">{item.title}</strong>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${statusBadgeClass(
                                    item.status,
                                  )}`}
                                >
                                  {item.status}
                                </span>
                                <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                                  {cat.replace(/_/g, " ")}
                                </span>
                                <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                                  {conf.replace(/_/g, " ")}
                                </span>
                                {Boolean(d.editedAfterApproval) && (
                                  <span className="rounded-full border border-[#E0B973] bg-[#FEF5E7] px-2 py-0.5 text-[11px] text-[#8A5300]">
                                    Edited after approval
                                  </span>
                                )}
                              </div>
                              <p className="muted text-xs">{str(d.summary)}</p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                                <span>Provenance: {str(d.provenance) || "—"}</span>
                                {str(d.filename) && <span>File: {str(d.filename)}</span>}
                                {target && <span>Target: {target.company}</span>}
                                <span>
                                  {str(d.text).length.toLocaleString()} chars · Updated{" "}
                                  {formatDateShort(item.updatedAt)}
                                </span>
                              </div>
                              {tags.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {tags.slice(0, 12).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px]"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {item.status === "rejected" && str(d.rejectionReason) && (
                                <p className="text-xs text-[#8C2D19]">
                                  Rejection reason: {str(d.rejectionReason)}
                                </p>
                              )}
                            </div>

                            <div className="row">
                              {item.status !== "approved" && (
                                <button
                                  type="button"
                                  className="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "approve",
                                      { id: item.id, kind: "knowledge" },
                                      `Approved "${item.title}" for AI use.`,
                                    )
                                  }
                                >
                                  <span className="inline-flex items-center gap-1">
                                    <Check className="h-3.5 w-3.5" />
                                    Approve
                                  </span>
                                </button>
                              )}
                              {item.status !== "rejected" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setRejecting({
                                      id: item.id,
                                      kind: "knowledge",
                                      reason: "",
                                    })
                                  }
                                >
                                  {item.status === "approved" ? "Revoke" : "Reject"}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => startEdit(item)}
                              >
                                <span className="inline-flex items-center gap-1">
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openNodeInGraph(`knowledge:${item.id}`)}
                              >
                                <span className="inline-flex items-center gap-1">
                                  <GitBranch className="h-3.5 w-3.5" />
                                  Graph
                                </span>
                              </button>
                              {confirmRemoveId === item.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                      await exec(
                                        "remove",
                                        { id: item.id, kind: "knowledge" },
                                        `Removed "${item.title}".`,
                                      );
                                      setConfirmRemoveId(null);
                                    }}
                                    className="!border-[#B85C4F] !text-[#8C2D19]"
                                  >
                                    Confirm Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmRemoveId(item.id)}
                                >
                                  <span className="inline-flex items-center gap-1">
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Remove
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {rejecting?.id === item.id &&
                            rejecting.kind === "knowledge" && (
                              <div className="row rounded-lg border border-[#E2A59B] bg-[#FDECEA] p-2.5">
                                <input
                                  className="flex-1 min-w-[220px]"
                                  placeholder="Reason for rejection or revocation..."
                                  value={rejecting.reason}
                                  onChange={(e) =>
                                    setRejecting({
                                      ...rejecting,
                                      reason: e.target.value,
                                    })
                                  }
                                />
                                <button
                                  type="button"
                                  disabled={busy || !rejecting.reason.trim()}
                                  onClick={async () => {
                                    const res = await exec(
                                      "reject",
                                      {
                                        id: rejecting.id,
                                        kind: "knowledge",
                                        reason: rejecting.reason.trim(),
                                      },
                                      `Marked "${item.title}" rejected.`,
                                    );
                                    if (res) setRejecting(null);
                                  }}
                                >
                                  Confirm Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejecting(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            )}

                          <details>
                            <summary className="text-xs">
                              Inspect stored document &amp; provenance metadata
                            </summary>
                            <div className="mt-2 space-y-2">
                              <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-muted)]">
                                <span>SHA-256: {str(d.contentHash).slice(0, 16)}…</span>
                                <span>Rev: {typeof d.revision === "number" ? d.revision : 1}</span>
                                {str(d.approvedBy) && (
                                  <span>
                                    Approved by {str(d.approvedBy)} on{" "}
                                    {formatDateShort(str(d.approvedAt))}
                                  </span>
                                )}
                                {str(d.sourceRef) && <span>Ref: {str(d.sourceRef)}</span>}
                              </div>
                              <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs leading-relaxed">
                                {str(d.text)}
                              </pre>
                            </div>
                          </details>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== TAB 2: CAPABILITY PASSPORT ==================== */}
      {tab === "passport" && (
        <>
          <section className="panel space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3>Capability Passport &amp; Constraints</h3>
                <p className="muted text-xs">
                  Defines verified delivery capabilities and hard guardrails (exclusions, minimum
                  deal size, compliance, prohibited claims). Once approved, constraints are always
                  injected into AI context and enforced during structured matching.
                </p>
              </div>
              <div className="row">
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${statusBadgeClass(
                    passportItem?.status ?? "draft",
                  )}`}
                >
                  {passportItem
                    ? `${passportItem.status} · v${
                        typeof passportItem.data?.version === "number"
                          ? passportItem.data.version
                          : 1
                      }`
                    : "Not saved yet"}
                </span>
                {passportItem && passportItem.status !== "approved" && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void exec(
                        "approve",
                        { id: passportItem.id, kind: "passport" },
                        "Capability passport approved for AI use.",
                      )
                    }
                  >
                    Approve Passport
                  </button>
                )}
                {passportItem && passportItem.status === "approved" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setRejecting({
                        id: passportItem.id,
                        kind: "passport",
                        reason: "",
                      })
                    }
                  >
                    Revoke Approval
                  </button>
                )}
              </div>
            </div>

            {rejecting?.kind === "passport" && passportItem && (
              <div className="row rounded-lg border border-[#E2A59B] bg-[#FDECEA] p-2.5">
                <input
                  className="flex-1 min-w-[220px]"
                  placeholder="Reason for revoking passport approval..."
                  value={rejecting.reason}
                  onChange={(e) =>
                    setRejecting({ ...rejecting, reason: e.target.value })
                  }
                />
                <button
                  type="button"
                  disabled={busy || !rejecting.reason.trim()}
                  onClick={async () => {
                    const res = await exec(
                      "reject",
                      {
                        id: passportItem.id,
                        kind: "passport",
                        reason: rejecting.reason.trim(),
                      },
                      "Passport approval revoked.",
                    );
                    if (res) setRejecting(null);
                  }}
                >
                  Confirm Revoke
                </button>
                <button type="button" onClick={() => setRejecting(null)}>
                  Cancel
                </button>
              </div>
            )}

            <div className="fields">
              <label>
                Passport Title
                <input
                  maxLength={200}
                  value={passportForm.title}
                  onChange={(e) =>
                    setPassportForm({ ...passportForm, title: e.target.value })
                  }
                />
              </label>
              <label>
                Delivery Models (comma-separated)
                <input
                  value={passportForm.deliveryModels}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      deliveryModels: e.target.value,
                    })
                  }
                  placeholder="Turnkey, Build-to-Print, Embedded Engineering"
                />
              </label>
            </div>

            <label>
              Core Capability Summary
              <textarea
                rows={3}
                maxLength={2400}
                value={passportForm.summary}
                onChange={(e) =>
                  setPassportForm({ ...passportForm, summary: e.target.value })
                }
                placeholder="Verified engineering scope, manufacturing tolerances, SLA strengths..."
              />
            </label>

            <div className="fields">
              <label>
                Core Capabilities
                <input
                  value={passportForm.capabilities}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      capabilities: e.target.value,
                    })
                  }
                  placeholder="5-axis machining, Robotic bin-picking, QA automation"
                />
              </label>
              <label>
                Products / Offers
                <input
                  value={passportForm.products}
                  onChange={(e) =>
                    setPassportForm({ ...passportForm, products: e.target.value })
                  }
                  placeholder="VisionCell Pro, Custom Manifolds"
                />
              </label>
              <label>
                Technologies &amp; Stack
                <input
                  value={passportForm.technologies}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      technologies: e.target.value,
                    })
                  }
                  placeholder="ROS2, PLC, Siemens NX, Python, Fanuc"
                />
              </label>
              <label>
                Target Industries
                <input
                  value={passportForm.industries}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      industries: e.target.value,
                    })
                  }
                  placeholder="Automotive Tier-1, Industrial Robotics, Aerospace"
                />
              </label>
              <label>
                Supported Geographies
                <input
                  value={passportForm.geographies}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      geographies: e.target.value,
                    })
                  }
                  placeholder="Germany, EU, UK, USA, Japan"
                />
              </label>
              <label>
                Certifications &amp; Standards
                <input
                  value={passportForm.certifications}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      certifications: e.target.value,
                    })
                  }
                  placeholder="ISO 9001:2015, AS9100D, IATF 16949, CE"
                />
              </label>
            </div>

            <div className="border-t border-[var(--border)] pt-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#8C2D19]" />
                <h3>Hard Constraints &amp; Guardrails</h3>
              </div>

              <div className="fields">
                <label>
                  Excluded Industries (blocked)
                  <input
                    value={passportForm.excludedIndustries}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        excludedIndustries: e.target.value,
                      })
                    }
                    placeholder="Defense weapons, Tobacco, Gambling"
                  />
                </label>
                <label>
                  Excluded Geographies (blocked)
                  <input
                    value={passportForm.excludedGeographies}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        excludedGeographies: e.target.value,
                      })
                    }
                    placeholder="Sanctioned regions"
                  />
                </label>
                <label>
                  Excluded Clients / Competitors (blocked)
                  <input
                    value={passportForm.excludedClients}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        excludedClients: e.target.value,
                      })
                    }
                    placeholder="Competitor Corp, Restricted OEM"
                  />
                </label>
                <label>
                  Minimum Deal Value (INR)
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={passportForm.minDealValueInr}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        minDealValueInr: e.target.value,
                      })
                    }
                    placeholder="e.g. 1500000"
                  />
                </label>
                <label>
                  Capacity / Lead Time Constraint
                  <input
                    maxLength={600}
                    value={passportForm.maxCapacityNote}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        maxCapacityNote: e.target.value,
                      })
                    }
                    placeholder="Max 2 turnkey cells/quarter; 8-week lead time"
                  />
                </label>
                <label>
                  Compliance &amp; NDA Rules
                  <input
                    value={passportForm.complianceRules}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        complianceRules: e.target.value,
                      })
                    }
                    placeholder="No OEM logo without NDA waiver, EU GDPR compliant"
                  />
                </label>
                <label>
                  Prohibited Claims (AI must never make)
                  <input
                    value={passportForm.prohibitedClaims}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        prohibitedClaims: e.target.value,
                      })
                    }
                    placeholder="Guaranteed zero defects, Fixed pricing before RFQ"
                  />
                </label>
                <label>
                  Human Approval Required For
                  <input
                    value={passportForm.approvalRequiredFor}
                    onChange={(e) =>
                      setPassportForm({
                        ...passportForm,
                        approvalRequiredFor: e.target.value,
                      })
                    }
                    placeholder="Custom SLA, Multi-year pricing, Reference calls"
                  />
                </label>
              </div>
            </div>

            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void handleSavePassport(true)}
              >
                Save &amp; Approve for AI
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSavePassport(false)}
              >
                Save Draft
              </button>
            </div>

            {passportItem && str(passportItem.data?.text) && (
              <details>
                <summary className="text-xs">
                  Compiled Canonical Passport Text (`data.text`)
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs leading-relaxed">
                  {str(passportItem.data?.text)}
                </pre>
              </details>
            )}
          </section>
        </>
      )}

      {/* ==================== TAB 3: SEARCH & AI CONTEXT ==================== */}
      {tab === "search" && (
        <>
          <section className="panel space-y-3">
            <h3>Relevance Search</h3>
            <p className="muted text-xs">
              Ranked BM25/TF-IDF lexical + structured tag search across knowledge sources,
              capability passport, and connected intelligence graph entities.
            </p>
            <form onSubmit={handleSearch} className="space-y-3">
              <div className="fields">
                <label>
                  Search Query
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="e.g. ROS2 vision automotive ISO 9001 Germany"
                  />
                </label>
                <label>
                  Category
                  <select
                    value={searchCategory}
                    onChange={(e) => setSearchCategory(e.target.value)}
                  >
                    <option value="">All categories</option>
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Scope to Target (optional)
                  <select
                    value={searchTargetId}
                    onChange={(e) => setSearchTargetId(e.target.value)}
                  >
                    <option value="">All targets</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={searchApprovedOnly}
                    onChange={(e) => setSearchApprovedOnly(e.target.checked)}
                  />
                  Approved sources only
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={searchIncludeGraph}
                    onChange={(e) => setSearchIncludeGraph(e.target.checked)}
                  />
                  Include connected graph entities
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  <span className="inline-flex items-center gap-1.5">
                    <Search className="h-3.5 w-3.5" />
                    Search
                  </span>
                </button>
              </div>
            </form>

            {searchHits !== null && (
              <div className="space-y-2 pt-2">
                <p className="muted text-xs">{searchHits.length} ranked result(s)</p>
                {searchHits.length === 0 ? (
                  <p className="muted text-sm">No matching approved/indexed entries found.</p>
                ) : (
                  searchHits.map((hit) => (
                    <div
                      key={`${hit.entityType}:${hit.id}`}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm">{hit.title}</strong>
                          <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px]">
                            {hit.entityType}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] capitalize ${statusBadgeClass(
                              hit.status,
                            )}`}
                          >
                            {hit.status}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--accent)]">
                            score {hit.score.toFixed(2)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openNodeInGraph(hit.nodeId)}
                        >
                          <span className="inline-flex items-center gap-1 text-xs">
                            <GitBranch className="h-3 w-3" />
                            Inspect in Graph
                          </span>
                        </button>
                      </div>
                      <p className="text-xs text-[var(--text)] leading-relaxed">
                        {hit.excerpt}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span>Provenance: {hit.provenance || "—"}</span>
                        {hit.matchedTerms.length > 0 && (
                          <span>Matched: {hit.matchedTerms.join(", ")}</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          <section className="panel space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h3>AI Context Preview (`knowledgeFor`)</h3>
            </div>
            <p className="muted text-xs">
              Inspect the exact synchronous, strictly client-scoped, approved-only, bounded context
              string passed into AI prompts for a given query.
            </p>
            <form onSubmit={handlePreviewAiContext} className="row">
              <input
                className="flex-1 min-w-[260px]"
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                placeholder="Enter a prompt topic, target angle, or technical query..."
              />
              <button type="submit" className="primary" disabled={busy}>
                Preview `knowledgeFor`
              </button>
            </form>

            {aiPreview !== null && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="muted">
                    Budget used: {aiPreview.charCount.toLocaleString()} /{" "}
                    {aiPreview.maxChars.toLocaleString()} chars
                  </span>
                  <span className="font-mono text-[var(--accent)]">
                    {Math.round((aiPreview.charCount / aiPreview.maxChars) * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full bg-[var(--accent)] transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((aiPreview.charCount / aiPreview.maxChars) * 100),
                      )}%`,
                    }}
                  />
                </div>
                {aiPreview.context ? (
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs leading-relaxed">
                    {aiPreview.context}
                  </pre>
                ) : (
                  <p className="muted text-xs">
                    Empty output — approve the Capability Passport or at least one relevant
                    knowledge source to provide AI context.
                  </p>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== TAB 4: STRUCTURED MATCHING ==================== */}
      {tab === "match" && (
        <section className="panel space-y-4">
          <div>
            <h3>Structured Capability &amp; Constraint Matching</h3>
            <p className="muted text-xs">
              Evaluates client targets, opportunities, or an ad-hoc buyer brief against the
              Capability Passport, hard constraints, and approved proof library.
            </p>
          </div>

          <form onSubmit={handleRunMatch} className="space-y-3">
            <div className="row">
              {(
                [
                  ["all", "All Targets & Opportunities"],
                  ["target", "Single Target"],
                  ["opportunity", "Single Opportunity"],
                  ["brief", "Custom Buyer Brief"],
                ] as Array<[typeof matchMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={matchMode === mode ? "primary" : undefined}
                  onClick={() => setMatchMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>

            {matchMode === "target" && (
              <label>
                Target Account
                <select
                  value={matchTargetId}
                  onChange={(e) => setMatchTargetId(e.target.value)}
                >
                  <option value="">Select target...</option>
                  {campaign.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {matchMode === "opportunity" && (
              <label>
                Opportunity
                <select
                  value={matchOppId}
                  onChange={(e) => setMatchOppId(e.target.value)}
                >
                  <option value="">Select opportunity...</option>
                  {opportunityItems.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {matchMode === "brief" && (
              <div className="space-y-3">
                <div className="fields">
                  <label>
                    Company / Account *
                    <input
                      required
                      value={briefCompany}
                      onChange={(e) => setBriefCompany(e.target.value)}
                      placeholder="e.g. Bosch Rexroth"
                    />
                  </label>
                  <label>
                    Website / Domain
                    <input
                      value={briefDomain}
                      onChange={(e) => setBriefDomain(e.target.value)}
                      placeholder="https://example.com"
                    />
                  </label>
                  <label>
                    Estimated Deal Value (INR)
                    <input
                      type="number"
                      min={0}
                      value={briefDealValue}
                      onChange={(e) => setBriefDealValue(e.target.value)}
                      placeholder="2500000"
                    />
                  </label>
                  <label>
                    Required Technologies
                    <input
                      value={briefTech}
                      onChange={(e) => setBriefTech(e.target.value)}
                      placeholder="ROS2, Siemens PLC"
                    />
                  </label>
                  <label>
                    Requested Products
                    <input
                      value={briefProducts}
                      onChange={(e) => setBriefProducts(e.target.value)}
                      placeholder="Vision QA Module"
                    />
                  </label>
                  <label>
                    Industries
                    <input
                      value={briefIndustries}
                      onChange={(e) => setBriefIndustries(e.target.value)}
                      placeholder="Automotive"
                    />
                  </label>
                  <label>
                    Geographies
                    <input
                      value={briefGeos}
                      onChange={(e) => setBriefGeos(e.target.value)}
                      placeholder="Germany"
                    />
                  </label>
                  <label>
                    Required Certifications
                    <input
                      value={briefCerts}
                      onChange={(e) => setBriefCerts(e.target.value)}
                      placeholder="ISO 9001, IATF 16949"
                    />
                  </label>
                </div>
                <label>
                  Project Requirements / Brief
                  <textarea
                    rows={3}
                    value={briefReq}
                    onChange={(e) => setBriefReq(e.target.value)}
                    placeholder="Describe buyer technical requirements, volumes, timelines..."
                  />
                </label>
              </div>
            )}

            <button type="submit" className="primary" disabled={busy}>
              Run Structured Match
            </button>
          </form>

          {matchResults !== null && (
            <div className="space-y-3 pt-2">
              {matchResults.length === 0 ? (
                <p className="muted text-sm">No targets or opportunities to evaluate.</p>
              ) : (
                matchResults.map((res) => (
                  <div
                    key={`${res.subjectType}:${res.subjectId}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm">{res.subjectName}</strong>
                        <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px]">
                          {res.subjectType}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${constraintBadgeClass(
                            res.constraintStatus,
                          )}`}
                        >
                          {res.constraintStatus}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold text-[var(--accent)]">
                          Fit {res.fitScore}/100
                        </span>
                        {res.subjectType === "target" && (
                          <button
                            type="button"
                            onClick={() => openNodeInGraph(`target:${res.subjectId}`)}
                          >
                            Graph
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="muted text-xs">{res.summary}</p>

                    {res.violations.length > 0 && (
                      <div className="space-y-1">
                        {res.violations.map((v, idx) => (
                          <div
                            key={`${v.rule}-${idx}`}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                              v.severity === "block"
                                ? "border-[#E2A59B] bg-[#FDECEA] text-[#8C2D19]"
                                : "border-[#E0B973] bg-[#FEF5E7] text-[#8A5300]"
                            }`}
                          >
                            <strong className="uppercase">{v.severity}</strong> ({v.rule}):{" "}
                            {v.detail}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {res.dimensions.map((dim) => (
                        <div
                          key={dim.dimension}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold capitalize">
                              {dim.dimension}
                            </span>
                            <span className="font-mono text-[var(--accent)]">
                              {dim.score}%
                            </span>
                          </div>
                          {dim.matched.length > 0 ? (
                            <p className="text-[11px] text-[#143D32]">
                              Matched: {dim.matched.join(", ")}
                            </p>
                          ) : (
                            <p className="muted text-[11px]">No direct matches</p>
                          )}
                          {dim.missing.length > 0 && (
                            <p className="text-[11px] text-[#8C2D19]">
                              Missing: {dim.missing.join(", ")}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {res.recommendedProof.length > 0 && (
                      <details>
                        <summary className="text-xs">
                          Recommended Approved Proof ({res.recommendedProof.length})
                        </summary>
                        <div className="mt-2 space-y-1.5">
                          {res.recommendedProof.map((p) => (
                            <div
                              key={p.id}
                              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <strong>{p.title}</strong>
                                <span className="muted text-[11px]">
                                  {p.category.replace(/_/g, " ")} ·{" "}
                                  {p.confidentiality.replace(/_/g, " ")}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                                {p.excerpt}
                              </p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 5: CONNECTED INTELLIGENCE GRAPH ==================== */}
      {tab === "graph" && (
        <>
          <section className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3>Connected Intelligence Graph</h3>
                <p className="muted text-xs">
                  Click any node to traverse across targets, contacts, technologies, deals,
                  products, projects, signals, and knowledge with full provenance.
                </p>
              </div>
              <div className="row">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={graphApprovedOnly}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setGraphApprovedOnly(next);
                      void loadGraphAndTraverse(focusNodeId, {
                        approvedOnly: next,
                      });
                    }}
                  />
                  Approved knowledge only
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void loadGraphAndTraverse()}
                >
                  Refresh Graph
                </button>
              </div>
            </div>

            {graphData && (
              <>
                <div className="row">
                  <button
                    type="button"
                    className={graphTypeFilter === "all" ? "primary" : undefined}
                    onClick={() => setGraphTypeFilter("all")}
                  >
                    All ({graphData.totalNodes})
                  </button>
                  {(Object.keys(NODE_TYPE_META) as GraphNodeType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={graphTypeFilter === t ? "primary" : undefined}
                      onClick={() => setGraphTypeFilter(t)}
                    >
                      {NODE_TYPE_META[t].label} ({graphData.counts[t] ?? 0})
                    </button>
                  ))}
                </div>

                <div className="fields">
                  <label>
                    Focus Node (click SVG node or pick here)
                    <select
                      value={focusNodeId}
                      onChange={(e) => {
                        const next = e.target.value;
                        setFocusNodeId(next);
                        void loadGraphAndTraverse(next);
                      }}
                    >
                      {graphData.nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          [{n.type}] {n.label} ({n.degree})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Traversal Depth (hops)
                    <select
                      value={String(hopDepth)}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setHopDepth(next);
                        void loadGraphAndTraverse(focusNodeId, { depth: next });
                      }}
                    >
                      <option value="1">1 hop (direct neighbors)</option>
                      <option value="2">2 hops</option>
                      <option value="3">3 hops</option>
                      <option value="4">4 hops</option>
                    </select>
                  </label>

                  <label>
                    Find Shortest Path To (optional)
                    <select
                      value={pathToNodeId}
                      onChange={(e) => {
                        const next = e.target.value;
                        setPathToNodeId(next);
                        void loadGraphAndTraverse(focusNodeId, { toNodeId: next });
                      }}
                    >
                      <option value="">None</option>
                      {graphData.nodes
                        .filter((n) => n.id !== focusNodeId)
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            [{n.type}] {n.label}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
              </>
            )}

            {traversal && graphLayout && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(290px,1fr)]">
                {/* Interactive Radial SVG Explorer */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 overflow-hidden">
                  <svg
                    viewBox={`0 0 ${graphLayout.width} ${graphLayout.height}`}
                    className="w-full h-auto block"
                    role="img"
                    aria-label="Traversable connected intelligence graph"
                  >
                    {graphLayout.visibleEdges.map((edge) => {
                      const p1 = graphLayout.positions.get(edge.from);
                      const p2 = graphLayout.positions.get(edge.to);
                      if (!p1 || !p2) return null;
                      const isPath = graphLayout.pathEdgeKeys.has(
                        `${edge.from}|${edge.to}`,
                      );
                      const isDirect =
                        edge.from === traversal.focus.id ||
                        edge.to === traversal.focus.id;
                      return (
                        <g key={edge.id}>
                          <line
                            x1={p1.x}
                            y1={p1.y}
                            x2={p2.x}
                            y2={p2.y}
                            stroke={
                              isPath
                                ? "#143D32"
                                : edge.confidence === "curated"
                                  ? "#5E8EB5"
                                  : isDirect
                                    ? "#6E9B87"
                                    : "#C9C5B9"
                            }
                            strokeWidth={isPath ? 2.8 : isDirect ? 1.6 : 1}
                            strokeDasharray={
                              edge.confidence === "inferred"
                                ? "4 3"
                                : edge.confidence === "curated"
                                  ? "6 2"
                                  : undefined
                            }
                            opacity={isPath || isDirect ? 0.95 : 0.6}
                          />
                        </g>
                      );
                    })}

                    {graphLayout.visibleNodes.map((node) => {
                      const pos = graphLayout.positions.get(node.id);
                      if (!pos) return null;
                      const palette = NODE_TYPE_META[node.type];
                      const isFocus = node.id === traversal.focus.id;
                      const isOnPath = graphLayout.pathNodeSet.has(node.id);
                      const r = isFocus ? 22 : node.distance === 1 ? 15 : 11;
                      const shortLabel =
                        node.label.length > 20
                          ? node.label.slice(0, 19) + "…"
                          : node.label;

                      return (
                        <g
                          key={node.id}
                          transform={`translate(${pos.x}, ${pos.y})`}
                          className="cursor-pointer"
                          onClick={() => {
                            setFocusNodeId(node.id);
                            void loadGraphAndTraverse(node.id);
                          }}
                        >
                          <title>
                            [{node.type}] {node.label} — {node.subtitle} (click to traverse)
                          </title>
                          {(isFocus || isOnPath) && (
                            <circle
                              r={r + 5}
                              fill="none"
                              stroke="#143D32"
                              strokeWidth={isFocus ? 2 : 1.5}
                              strokeDasharray={isFocus ? undefined : "3 2"}
                              opacity={0.55}
                            />
                          )}
                          <circle
                            r={r}
                            fill={palette.fill}
                            stroke={palette.stroke}
                            strokeWidth={isFocus ? 2.5 : 1.5}
                          />
                          <text
                            y={3.5}
                            textAnchor="middle"
                            fontSize={isFocus ? 9.5 : 8}
                            fontWeight={700}
                            fill={palette.text}
                          >
                            {node.type.slice(0, 3).toUpperCase()}
                          </text>
                          <text
                            y={r + 12}
                            textAnchor="middle"
                            fontSize={10}
                            fontWeight={isFocus ? 700 : 500}
                            fill="#181C1B"
                          >
                            {shortLabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1 text-[11px] text-[var(--text-muted)]">
                    <span>
                      Showing {graphLayout.visibleNodes.length} node(s) ·{" "}
                      {graphLayout.visibleEdges.length} edge(s) within {traversal.depth} hop(s)
                    </span>
                    <span>Solid = verified · Dashed = curated · Dotted = inferred</span>
                  </div>
                </div>

                {/* Focus Node & Provenance Inspector */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-3 max-h-[500px] overflow-auto">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase"
                        style={{
                          background: NODE_TYPE_META[traversal.focus.type].fill,
                          borderColor: NODE_TYPE_META[traversal.focus.type].stroke,
                          color: NODE_TYPE_META[traversal.focus.type].text,
                        }}
                      >
                        {traversal.focus.type}
                      </span>
                      <span className="muted text-[11px]">
                        {traversal.focus.degree} total connection(s)
                      </span>
                    </div>
                    <strong className="block text-sm">{traversal.focus.label}</strong>
                    {traversal.focus.subtitle && (
                      <p className="muted text-xs">{traversal.focus.subtitle}</p>
                    )}

                    <div className="row pt-1">
                      {traversal.focus.type === "target" && (
                        <button type="button" onClick={() => go("discover")}>
                          Open Discovery
                        </button>
                      )}
                      {traversal.focus.type === "deal" && (
                        <button type="button" onClick={() => go("sales")}>
                          Open Sales
                        </button>
                      )}
                      {traversal.focus.type === "contact" && (
                        <button type="button" onClick={() => go("engage")}>
                          Open Engagement
                        </button>
                      )}
                      {traversal.focus.type === "signal" && (
                        <button type="button" onClick={() => go("radar")}>
                          Open Radar
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Shortest Path Provenance Chain */}
                  {traversal.shortestPath && (
                    <div className="rounded-lg border border-[#6E9B87] bg-[#E3F1EA] p-2.5 space-y-1.5 text-xs">
                      <strong className="block text-[#143D32]">
                        Shortest Path to{" "}
                        {nodeLabelById.get(traversal.shortestPath.targetNodeId)?.label ??
                          traversal.shortestPath.targetNodeId}
                      </strong>
                      {!traversal.shortestPath.found ? (
                        <p className="text-[11px]">No path found within 6 hops.</p>
                      ) : (
                        <ol className="space-y-1 list-decimal pl-4 text-[11px]">
                          {traversal.shortestPath.steps.map((step, i) => (
                            <li key={i}>
                              <strong>
                                {nodeLabelById.get(step.from)?.label ?? step.from}
                              </strong>{" "}
                              → <em>{step.relation.replace(/_/g, " ")}</em> →{" "}
                              <strong>
                                {nodeLabelById.get(step.to)?.label ?? step.to}
                              </strong>{" "}
                              ({step.confidence})
                              {step.provenance.evidence && (
                                <span className="block text-[var(--text-muted)]">
                                  Evidence: {step.provenance.evidence}
                                </span>
                              )}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}

                  {/* Node Provenance Records */}
                  <div className="space-y-1.5">
                    <strong className="text-xs">
                      Node Provenance ({traversal.focus.provenance.length})
                    </strong>
                    {traversal.focus.provenance.map((p, idx) => (
                      <div
                        key={`${p.sourceKind}-${p.sourceId}-${idx}`}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-[11px] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {p.sourceKind}: {p.sourceTitle}
                          </span>
                          <span className="muted">
                            {formatDateShort(p.observedAt)}
                          </span>
                        </div>
                        {p.evidence && (
                          <p className="text-[var(--text-muted)]">{p.evidence}</p>
                        )}
                        {p.url && /^https?:\/\//i.test(p.url) && (
                          <a
                            href={p.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="underline text-[var(--accent)] break-all"
                          >
                            {p.url}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Direct Connections with Traversal & Provenance */}
                  <div className="space-y-1.5">
                    <strong className="text-xs">
                      Direct Connections ({focusConnectedEdges.length})
                    </strong>
                    {focusConnectedEdges.length === 0 ? (
                      <p className="muted text-xs">No direct edges under current filter.</p>
                    ) : (
                      focusConnectedEdges.map((edge) => {
                        const isOutgoing = edge.from === traversal.focus.id;
                        const otherId = isOutgoing ? edge.to : edge.from;
                        const otherNode = nodeLabelById.get(otherId);
                        return (
                          <div
                            key={edge.id}
                            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <button
                                type="button"
                                className="!border-0 !bg-transparent !p-0 text-left font-medium underline text-[var(--accent)]"
                                onClick={() => {
                                  setFocusNodeId(otherId);
                                  void loadGraphAndTraverse(otherId);
                                }}
                              >
                                {isOutgoing ? "→" : "←"}{" "}
                                {edge.relation.replace(/_/g, " ")}:{" "}
                                {otherNode?.label ?? otherId}
                              </button>
                              <div className="flex items-center gap-1.5">
                                <span className="rounded border border-[var(--border)] bg-white px-1.5 py-0.5 text-[10px]">
                                  {edge.confidence}
                                </span>
                                {edge.removable && edge.linkItemId && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleUnlink(edge.linkItemId!)
                                    }
                                    className="!px-1.5 !py-0.5 text-[10px] !text-[#8C2D19]"
                                  >
                                    Unlink
                                  </button>
                                )}
                              </div>
                            </div>
                            {edge.provenance.evidence && (
                              <p className="muted text-[11px]">
                                {edge.provenance.evidence}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Add Curated Graph Connection */}
          <section className="panel space-y-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[var(--accent)]" />
              <h3>Add Provenanced Graph Connection</h3>
            </div>
            <p className="muted text-xs">
              Connect any existing entities or introduce a technology, product, or project node
              with explicit provenance evidence.
            </p>
            <form onSubmit={handleCreateLink} className="space-y-3">
              <div className="fields">
                <label>
                  Source Mode
                  <select
                    value={linkFromMode}
                    onChange={(e) =>
                      setLinkFromMode(e.target.value as "existing" | "new")
                    }
                  >
                    <option value="existing">Existing graph node</option>
                    <option value="new">New entity node</option>
                  </select>
                </label>

                {linkFromMode === "existing" ? (
                  <label>
                    From Node
                    <select
                      value={linkFromNodeId}
                      onChange={(e) => setLinkFromNodeId(e.target.value)}
                    >
                      <option value="">Select node...</option>
                      {(graphData?.nodes ?? []).map((n) => (
                        <option key={n.id} value={n.id}>
                          [{n.type}] {n.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label>
                      From Entity Type
                      <select
                        value={linkFromNewType}
                        onChange={(e) =>
                          setLinkFromNewType(e.target.value as GraphNodeType)
                        }
                      >
                        <option value="technology">Technology</option>
                        <option value="product">Product</option>
                        <option value="project">Project</option>
                      </select>
                    </label>
                    <label>
                      From Entity Name
                      <input
                        maxLength={140}
                        value={linkFromNewLabel}
                        onChange={(e) => setLinkFromNewLabel(e.target.value)}
                        placeholder="e.g. Fanuc M-20iD"
                      />
                    </label>
                  </>
                )}

                <label>
                  Relation
                  <select
                    value={linkRelation}
                    onChange={(e) =>
                      setLinkRelation(e.target.value as GraphRelation)
                    }
                  >
                    {RELATION_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Target Mode
                  <select
                    value={linkToMode}
                    onChange={(e) =>
                      setLinkToMode(e.target.value as "existing" | "new")
                    }
                  >
                    <option value="new">New entity node</option>
                    <option value="existing">Existing graph node</option>
                  </select>
                </label>

                {linkToMode === "existing" ? (
                  <label>
                    To Node
                    <select
                      value={linkToNodeId}
                      onChange={(e) => setLinkToNodeId(e.target.value)}
                    >
                      <option value="">Select node...</option>
                      {(graphData?.nodes ?? []).map((n) => (
                        <option key={n.id} value={n.id}>
                          [{n.type}] {n.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label>
                      To Entity Type
                      <select
                        value={linkToNewType}
                        onChange={(e) =>
                          setLinkToNewType(e.target.value as GraphNodeType)
                        }
                      >
                        <option value="technology">Technology</option>
                        <option value="product">Product</option>
                        <option value="project">Project</option>
                      </select>
                    </label>
                    <label>
                      To Entity Name
                      <input
                        maxLength={140}
                        value={linkToNewLabel}
                        onChange={(e) => setLinkToNewLabel(e.target.value)}
                        placeholder="e.g. OPC-UA Telemetry"
                      />
                    </label>
                  </>
                )}
              </div>

              <div className="fields">
                <label>
                  Provenance Evidence *
                  <input
                    required
                    maxLength={500}
                    value={linkEvidence}
                    onChange={(e) => setLinkEvidence(e.target.value)}
                    placeholder="e.g. Confirmed in Q3 technical discovery call"
                  />
                </label>
                <label>
                  Evidence URL (optional)
                  <input
                    maxLength={500}
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </label>
              </div>

              <button type="submit" className="primary" disabled={busy}>
                Add Connection
              </button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
