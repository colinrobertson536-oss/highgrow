
export function PageNumbers({
  current,
  total,
  onChange,
}: {
  current: number;
  total: number;
  onChange: (p: number) => void;
}) {
  // Show up to 7 pages centered on current, with ellipsis for gaps.
  const pages: (number | "…")[] = [];
  const window = 2;
  const push = (v: number | "…") => {
    if (pages[pages.length - 1] !== v) pages.push(v);
  };
  push(0);
  for (let i = Math.max(1, current - window); i <= Math.min(total - 2, current + window); i++) {
    if (i > 1 && pages[pages.length - 1] !== i - 1 && pages[pages.length - 1] !== "…") push("…");
    push(i);
  }
  if (total > 1) {
    if (pages[pages.length - 1] !== total - 1 && pages[pages.length - 1] !== total - 2) push("…");
    push(total - 1);
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-accent disabled:opacity-40"
        disabled={current === 0}
        onClick={() => onChange(Math.max(0, current - 1))}
      >
        ‹
      </button>
      {pages.map((p, i) =>
        p === "…" ? (
          <span key={`e${i}`} className="px-1">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={
              "min-w-[28px] rounded px-2 py-1 " +
              (p === current ? "bg-emerald/15 font-semibold text-emerald" : "hover:bg-accent")
            }
          >
            {p + 1}
          </button>
        ),
      )}
      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-accent disabled:opacity-40"
        disabled={current >= total - 1}
        onClick={() => onChange(Math.min(total - 1, current + 1))}
      >
        ›
      </button>
    </div>
  );
}
