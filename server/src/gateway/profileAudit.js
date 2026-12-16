import { createHash } from 'node:crypto';
import { retryWork } from '../shared/retryWork.js';

// Profil správců se mění konfigurací gateway. Při startu porovná Audit
// pouze otisk uspořádaného seznamu. E-maily ani Google sub mu neposíláme.
export function reportAuthorities(audit, { emails, subjects }) {
  const values = [[...emails].sort(), [...subjects].sort()];
  const digest = createHash('sha256').update(JSON.stringify(values)).digest('hex');
  return audit.request('/internal/audit/authorities', {
    method: 'POST',
    body: { digest, count: emails.size + subjects.size },
  });
}

export function startProfileAudit(audit, authorities) {
  const job = retryWork('gateway/profileAudit', async () => {
    await reportAuthorities(audit, authorities);
  });
  job.schedule();
  return job.stop;
}
