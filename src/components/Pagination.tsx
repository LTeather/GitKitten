/** Previous and next buttons under a page of GitHub results. */
export function Pagination({
  page,
  more,
  loading,
  onPage,
}: {
  page: number;
  more: boolean;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  // Everything fits on one page.
  if (page === 1 && !more) return null;
  return (
    <div className="pagination">
      <button disabled={page === 1 || loading} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      <button disabled={loading || !more} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
