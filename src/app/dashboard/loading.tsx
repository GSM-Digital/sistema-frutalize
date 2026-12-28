export default function Loading() {
  return (
    <div className="space-y-3" role="status">
      <p className="muted">Carregando dados da operação…</p>
      <div className="h-2 animate-pulse rounded-full bg-surface border border-line" />
    </div>
  );
}
