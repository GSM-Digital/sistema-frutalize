export function SkeletonLine({ className = "" }: { className?: string }) {
  return <div className={`skeleton-line ${className}`.trim()} />;
}

export function SkeletonStatus({
  label = "Carregando página",
  className = "",
  children,
}: {
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={className}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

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

export function ConversationSkeleton({
  rows = 3,
  label = "Carregando conversa",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="skeleton-conversation" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={`skeleton-bubble${index % 2 === 1 ? " is-reply" : ""}`}
        >
          <div className="skeleton-line skeleton-line-title" />
          <div className="skeleton-line skeleton-line-sub" />
        </div>
      ))}
    </div>
  );
}

export function ReminderListSkeleton({
  rows = 3,
  label = "Carregando rotinas",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="grid gap-2" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <article
          key={index}
          className="grid min-w-0 gap-2 rounded-lg border border-line p-3"
        >
          <div className="skeleton-line skeleton-line-title" />
          <div className="skeleton-line skeleton-line-sub" />
          <div className="skeleton-line skeleton-line-sub" />
        </article>
      ))}
    </div>
  );
}

/** Mantido para telas que ainda pedem um bloco genérico de lista. */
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
