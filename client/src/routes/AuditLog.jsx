import { Alert, Box, Button, Pagination, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AuditFilter from '../audit/AuditFilter.jsx';
import AuditTable from '../audit/AuditTable.jsx';
import { hasFilter, readFilter } from '../audit/labels.js';
import PageHeader from '../components/PageHeader.jsx';
import QueryState from '../components/QueryState.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { readPageIndex, usePageCount } from '../uve/pagination.js';

export const AUDIT_PAGE_SIZE = 20;
export const auditListKey = ['audit', 'list'];

// Audit log route (/audit, Authorities only; RequireAuth checks the profile, audit/list checks it again):
// records of significant actions via audit/list, newest first, with a filter by user, story, object type
// and result. Filter and page live in the URL (?result=denied&page=2), so Back and a shared link work.
// The list is read-only and always loaded fresh: records are written by other users all the time.
export default function AuditLog() {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const filter = readFilter(params);
  const pageIndex = readPageIndex(params);

  const list = useQuery({
    queryKey: [...auditListKey, filter, pageIndex],
    queryFn: ({ signal }) => api.auditList({ ...filter, pageIndex, pageSize: AUDIT_PAGE_SIZE }, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const pageCount = usePageCount(list, AUDIT_PAGE_SIZE);

  const show = (nextFilter, page = 1) => {
    const query = Object.fromEntries(Object.entries(nextFilter).filter(([, value]) => value));
    setParams({ ...query, ...(page > 1 && { page: String(page) }) });
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        meta="Záznamy významných akcí v aplikaci, od nejnovějších."
        actions={
          <Button onClick={() => list.refetch()} disabled={list.isFetching}>
            Obnovit
          </Button>
        }
      />
      <AuditFilter filter={filter} onChange={(next) => show(next)} />
      <QueryState query={list} loadingLabel="Načítám audit log…" errorTitle="Audit log se nepodařilo načíst">
        {({ itemList, pageInfo }) => {
          if (itemList.length === 0) {
            return hasFilter(filter) ? (
              <Alert
                severity="info"
                action={
                  <Button color="inherit" size="small" onClick={() => show({})}>
                    Zrušit filtr
                  </Button>
                }
              >
                Filtru neodpovídá žádný záznam.
              </Alert>
            ) : (
              <Alert severity="info">Audit log je zatím prázdný.</Alert>
            );
          }
          const total = pageInfo?.total ?? itemList.length;
          const from = pageIndex * AUDIT_PAGE_SIZE + 1;
          return (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }} aria-live="polite">
                Záznamy {from}–{from + itemList.length - 1} z {total}
              </Typography>
              <AuditTable itemList={itemList} onFilter={(next) => show({ ...filter, ...next })} />
              {pageCount > 1 && (
                <Box sx={{ mt: 3, display: 'flex', justifyContent: 'center' }}>
                  <Pagination count={pageCount} page={pageIndex + 1} onChange={(_, value) => show(filter, value)} />
                </Box>
              )}
            </>
          );
        }}
      </QueryState>
    </>
  );
}
