export function MarvozMark({
  className = "h-9 w-9",
  theme = "light",
}: {
  className?: string;
  theme?: "light" | "dark";
}) {
  const mColor = theme === "dark" ? "#F5F4F0" : "#181C1B";
  const vColor = "#6E9B87";

  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Marvoz"
      role="img"
    >
      {/* Prominent geometric 'M' */}
      <path
        d="M7 40V8H13.5L24 21.5L34.5 8H41V40H35.2V17.4L24 31.4L12.8 17.4V40H7Z"
        fill={mColor}
      />
      {/* Understated inner sage 'V' tucked inside the M's center notch */}
      <path
        d="M16.2 27.6L24 37.8L31.8 27.6L28.6 25.1L24 31.2L19.4 25.1L16.2 27.6Z"
        fill={vColor}
      />
    </svg>
  );
}

export function MarvozDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`} aria-hidden="true">
      <div className="h-px flex-1 bg-[#6E9B87]/35" />
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#5E8EB5]" />
      <div className="h-px flex-1 bg-[#6E9B87]/35" />
    </div>
  );
}
