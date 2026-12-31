import { useEffect, useState, type ReactNode } from "react";

const PAGE_SIZE = 8;
export type QueueFilter = { value: string; label: string };

export function useAdminQueue<T extends { status: string }>(
  records: T[] = [],
  search: string,
  matchesSearch: (record: T) => boolean,
) {
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const filtered = records.filter(
    (record) =>
      (status === "all" ||
        (status === "attention"
          ? ["unpaid", "overdue", "new", "reviewing", "failed"].includes(
              record.status,
            )
          : record.status === status)) &&
      matchesSearch(record),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  // Clamp immediately after refresh/removal; never show an empty phantom page.
  const current = Math.min(page, pages);
  useEffect(() => {
    setPage(1);
  }, [search]);
  useEffect(() => {
    setPage((p) => Math.min(p, pages));
  }, [pages]);
  return {
    status,
    filter: (next: string) => {
      setStatus(next);
      setPage(1);
    },
    page: current,
    setPage,
    pages,
    count: filtered.length,
    total: records.length,
    visible: filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
  };
}

export function AdminQueueControls({
  name,
  filters,
  queue,
  children,
}: {
  name: string;
  filters: QueueFilter[];
  queue: Pick<
    ReturnType<typeof useAdminQueue>,
    "status" | "filter" | "count" | "total"
  >;
  children?: ReactNode;
}) {
  return (
    <div className="admin-queue-controls">
      {children}
      <label className="admin-queue-status">
        <span>Status</span>
        <select
          aria-label={`Status ${name}`}
          value={queue.status}
          onChange={(e) => queue.filter(e.target.value)}
        >
          <option value="all">Semua status</option>
          {filters.map(({ value, label }) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p role="status" className="admin-queue-count">
        {queue.count} dari {queue.total} {name}
      </p>
    </div>
  );
}

export function AdminQueuePages({
  name,
  queue,
}: {
  name: string;
  queue: Pick<
    ReturnType<typeof useAdminQueue>,
    "page" | "setPage" | "pages" | "count"
  >;
}) {
  if (queue.pages < 2) return null;
  return (
    <nav className="admin-queue-pagination" aria-label={`Halaman ${name}`}>
      <button
        type="button"
        disabled={queue.page === 1}
        aria-label={`Halaman sebelumnya: ${name}`}
        onClick={() => queue.setPage(queue.page - 1)}
      >
        Sebelumnya
      </button>
      <span aria-live="polite">
        {queue.page} / {queue.pages}
      </span>
      <button
        type="button"
        disabled={queue.page === queue.pages}
        aria-label={`Halaman berikutnya: ${name}`}
        onClick={() => queue.setPage(queue.page + 1)}
      >
        Berikutnya
      </button>
    </nav>
  );
}
