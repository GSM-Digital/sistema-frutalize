export function ListSkeleton({
  rows = 3,
  label = "Carregando lista",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="skeleton-list" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton-row">
          <div className="skeleton-line skeleton-line-title" />
          <div className="skeleton-line skeleton-line-sub" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({
  variant = "list",
}: {
  variant?: "dashboard" | "list" | "table";
}) {
  return (
    <div
      className="layout-stack skeleton-page"
      role="status"
      aria-label="Carregando página"
    >
      <span className="sr-only">Carregando página</span>
      <div className="skeleton-heading">
        <div className="skeleton-line skeleton-line-heading" />
        <div className="skeleton-line skeleton-line-sub" />
      </div>
      {variant === "dashboard" && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="panel panel-inset skeleton-card">
              <div className="skeleton-line skeleton-line-sub" />
              <div className="skeleton-line skeleton-line-metric" />
            </div>
          ))}
        </div>
      )}
      <div className="panel panel-inset">
        <ListSkeleton rows={variant === "table" ? 5 : 4} />
      </div>
    </div>
  );
}
