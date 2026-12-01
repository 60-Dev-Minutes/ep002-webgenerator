-- Security review M6: pending (unproven) claims must not block a hostname. Uniqueness applies only once ownership
-- is proven; unproven claims expire (cron) after 72 hours.
DROP INDEX IF EXISTS domains_active_hostname;
CREATE UNIQUE INDEX domains_proven_hostname ON domains(hostname) WHERE status IN ('verified','dns_pending','tls_pending','active');
-- One pending claim per tenant + hostname.
CREATE UNIQUE INDEX domains_pending_per_tenant ON domains(tenant_id, hostname) WHERE status = 'pending_verification';
