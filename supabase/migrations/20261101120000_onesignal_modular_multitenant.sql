-- ============================================================================
-- Refinamento do registro de dispositivos OneSignal para suporte multitenant
-- e segmentação granular por módulos / permissões.
-- ============================================================================

alter table public.onesignal_dispositivos
  add column if not exists dispositivo_nome text,
  add column if not exists ultimo_ping_em timestamptz not null default now();

create index if not exists onesignal_dispositivos_usuario_ativo_idx
  on public.onesignal_dispositivos (usuario_id, ativo);
