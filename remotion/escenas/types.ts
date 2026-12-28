export type SceneMode = 'threat' | 'resolved';

export type SceneCtx = {
  logoSrc: string;
  brandName: string;
  cta: string;
  tagline: string;
  site: string;
  accent: string;
  accentAlt: string;
};

export type SceneProps = {
  p: number;
  mode: SceneMode;
  params?: Record<string, unknown>;
  ctx: SceneCtx;
};

export type EscenaId =
  | 'ransomware_lock'
  | 'phishing_email'
  | 'password_breach'
  | 'backup_restore'
  | 'network_map'
  | 'wifi_intruder'
  | 'cloud_move'
  | 'remote_access'
  | 'server_down'
  | 'monitoring_dashboard'
  | 'audit_checklist'
  | 'cta_card';
