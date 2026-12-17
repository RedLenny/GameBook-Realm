import {
  Box,
  Button,
  Chip,
  Collapse,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronIcon } from '../components/icons.jsx';
import { paths } from '../uve/paths.js';
import { entityTypeLabel, formatAuditTime, operationLabel, resultInfo } from './labels.js';

const mono = { fontFamily: 'monospace', fontSize: '0.8rem', wordBreak: 'break-all' };
const detailValue = (value) => (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value));

function Field({ label, children }) {
  return (
    <>
      <Typography component="dt" variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, minWidth: 0 }}>
        {children}
      </Typography>
    </>
  );
}

// The expanded part of a row: everything the record holds, links to filter by the user or the story.
function RecordDetail({ record, onFilter }) {
  const detail = Object.entries(record.detail ?? {});
  return (
    <Box sx={{ p: 2, display: 'grid', gap: 2 }}>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'max-content minmax(0, 1fr)' },
          columnGap: 2,
          rowGap: 0.5,
          '& dt': { fontWeight: 600 },
        }}
      >
        <Field label="ID záznamu">
          <Box component="span" sx={mono}>
            {record.id}
          </Box>
        </Field>
        <Field label="Čas (UTC)">
          <Box component="span" sx={mono}>
            {record.at}
          </Box>
        </Field>
        <Field label="Uživatel">
          {record.actorName && <>{record.actorName} · </>}
          <Box component="span" sx={mono}>
            {record.actorId}
          </Box>
          {record.actorProfiles?.length > 0 && ` (${record.actorProfiles.join(', ')})`}
        </Field>
        <Field label="Příkaz">
          <Box component="span" sx={mono}>
            {record.operation}
          </Box>
        </Field>
        <Field label="Objekt">
          {entityTypeLabel(record.entityType)}
          {record.entityId && (
            <>
              {' '}
              ·{' '}
              <Box component="span" sx={mono}>
                {record.entityId}
              </Box>
            </>
          )}
        </Field>
        <Field label="Příběh">
          {record.storyId ? (
            <Link to={paths.story(record.storyId)}>
              <Box component="span" sx={mono}>
                {record.storyId}
              </Box>
            </Link>
          ) : (
            '–'
          )}
        </Field>
        {record.errorCode && (
          <Field label="Kód chyby">
            <Box component="span" sx={mono}>
              {record.errorCode}
            </Box>
          </Field>
        )}
        {detail.map(([key, value]) => (
          <Field key={key} label={key}>
            <Box component="span" sx={mono}>
              {detailValue(value)}
            </Box>
          </Field>
        ))}
        <Field label="Kód požadavku">
          <Box component="span" sx={mono}>
            {record.requestId ?? '–'}
          </Box>
        </Field>
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" onClick={() => onFilter({ actorId: record.actorId })}>
          Jen tento uživatel
        </Button>
        {record.storyId && (
          <Button size="small" variant="outlined" onClick={() => onFilter({ storyId: record.storyId })}>
            Jen tento příběh
          </Button>
        )}
      </Box>
    </Box>
  );
}

function AuditRow({ record, onFilter }) {
  const [open, setOpen] = useState(false);
  const result = resultInfo(record.result);
  const detailId = `audit-detail-${record.id}`;
  return (
    <Fragment>
      <TableRow
        hover
        sx={{
          '& > td': { borderBottom: open ? 'none' : undefined },
          '@media (max-width: 899px)': {
            display: 'grid',
            gridTemplateColumns: '36px minmax(0, 1fr) auto',
            gap: 0.75,
            py: 1.5,
            pr: 1.5,
            gridTemplateAreas: '"toggle time time" "toggle actor actor" "toggle action action" "toggle entity result"',
            borderBottom: open ? 0 : 1,
            borderColor: 'divider',
            '& > td': { borderBottom: 0, p: 0, minWidth: 0 },
            '& > td:first-of-type': { gridArea: 'toggle', textAlign: 'center' },
            '& > td:nth-of-type(2)': { gridArea: 'time', color: 'text.secondary' },
            '& > td:nth-of-type(3)': { gridArea: 'actor', fontWeight: 700 },
            '& > td:nth-of-type(4)': { gridArea: 'action' },
            '& > td:nth-of-type(5)': { gridArea: 'entity', alignSelf: 'center' },
            '& > td:last-of-type': { gridArea: 'result', textAlign: 'right', maxWidth: 200 }, // error codes fit on one line
          },
        }}
      >
        <TableCell padding="checkbox">
          <IconButton
            size="small"
            aria-expanded={open}
            aria-controls={detailId}
            aria-label={open ? 'Skrýt detail záznamu' : 'Zobrazit detail záznamu'}
            onClick={() => setOpen(!open)}
            // The checkbox cell resets the padding of its content, so the size is set directly (40 px to tap on a phone).
            sx={{ width: { xs: 40, md: 28 }, height: { xs: 40, md: 28 } }}
          >
            <ChevronIcon
              fontSize="small"
              sx={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}
            />
          </IconButton>
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }} title={record.at}>
          {formatAuditTime(record.at)}
        </TableCell>
        <TableCell>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
            {/* Jméno ze session; starší záznamy bez jména ukážou aspoň id uživatele. */}
            {record.actorName ? (
              <Box component="span" title={record.actorId}>
                {record.actorName}
              </Box>
            ) : (
              <Box component="span" sx={mono}>
                {record.actorId}
              </Box>
            )}
            {record.actorProfiles?.includes('Authorities') && (
              <Chip size="small" color="secondary" variant="outlined" label="Authorities" />
            )}
          </Box>
        </TableCell>
        <TableCell>
          {operationLabel(record.operation)}
          <Typography variant="caption" color="text.secondary" component="div" sx={mono}>
            {record.operation}
          </Typography>
        </TableCell>
        <TableCell>{entityTypeLabel(record.entityType)}</TableCell>
        <TableCell>
          <Chip size="small" color={result.color} label={result.label} />
          {record.errorCode && (
            <Typography variant="caption" color="text.secondary" component="div" sx={mono}>
              {record.errorCode}
            </Typography>
          )}
        </TableCell>
      </TableRow>
      <TableRow sx={{ display: { xs: 'block', md: 'table-row' } }}>
        <TableCell colSpan={6} sx={{ p: 0, display: { xs: 'block', md: 'table-cell' } }}>
          <Collapse in={open} timeout="auto" unmountOnExit id={detailId}>
            <RecordDetail record={record} onFilter={onFilter} />
          </Collapse>
        </TableCell>
      </TableRow>
    </Fragment>
  );
}

// Audit log records as a table (AuditTable in the Application book), newest first as audit/list returns them.
// A row opens its detail; onFilter({ actorId } | { storyId }) narrows the list to that user or story.
export default function AuditTable({ itemList, onFilter }) {
  return (
    <TableContainer component={Paper} variant="outlined">
      <Table size="small" aria-label="Záznamy audit logu" sx={{ display: { xs: 'block', md: 'table' } }}>
        <TableHead sx={{ display: { xs: 'none', md: 'table-header-group' } }}>
          <TableRow>
            <TableCell padding="checkbox" />
            <TableCell>Čas</TableCell>
            <TableCell>Uživatel</TableCell>
            <TableCell>Akce</TableCell>
            <TableCell>Objekt</TableCell>
            <TableCell>Výsledek</TableCell>
          </TableRow>
        </TableHead>
        <TableBody sx={{ display: { xs: 'block', md: 'table-row-group' } }}>
          {itemList.map((record) => (
            <AuditRow key={record.id} record={record} onFilter={onFilter} />
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
