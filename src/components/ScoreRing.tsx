import type { Grade } from "@/lib/types";

export function getScoreColor(score: number): string {
  if (score >= 80) return "#143D32"; // Deep Forest Green
  if (score >= 65) return "#5E8EB5"; // Calm Steel Blue
  if (score >= 45) return "#b47b2b"; // Warm muted amber
  return "#b8453a"; // Muted terracotta red
}

export function getGradeBadgeClass(grade: Grade): string {
  if (grade.startsWith("A")) return "bg-[#143D32]/10 text-[#143D32] border-[#143D32]/25";
  if (grade.startsWith("B")) return "bg-[#5E8EB5]/10 text-[#3B6A91] border-[#5E8EB5]/30";
  if (grade.startsWith("C")) return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-red-50 text-red-700 border-red-200";
}

export function ScoreRing({
  score,
  grade,
  size = 128,
}: {
  score: number;
  grade: Grade;
  size?: number;
}) {
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const color = getScoreColor(clamped);

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E4E1D8"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="tabular-nums text-3xl font-bold tracking-tight text-[#181C1B]">{clamped}</span>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider" style={{ color }}>
          Grade {grade}
        </span>
      </div>
    </div>
  );
}

export function DeltaBadge({ delta }: { delta?: number }) {
  if (delta === undefined || delta === null) return null;
  if (delta === 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2 py-0.5 font-mono text-[11px] font-medium text-[#555E5B]">
        0 pts vs prev
      </span>
    );
  }
  const positive = delta > 0;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${
        positive
          ? "border-[#143D32]/25 bg-[#143D32]/10 text-[#143D32]"
          : "border-red-200 bg-red-50 text-red-700"
      }`}
    >
      {positive ? `+${delta}` : delta} pts vs prev
    </span>
  );
}
