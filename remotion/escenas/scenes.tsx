import type { FC } from 'react';
import type { SceneProps } from './types';
import { BackupRestore, NetworkMap, PasswordBreach, PhishingEmail, RansomwareLock, WifiIntruder } from './scenes_a';
import { AuditChecklist, CloudMove, CtaCard, MonitoringDashboard, RemoteAccess, ServerDown } from './scenes_b';

export const SCENES: Record<string, FC<SceneProps>> = {
  ransomware_lock: RansomwareLock,
  phishing_email: PhishingEmail,
  password_breach: PasswordBreach,
  backup_restore: BackupRestore,
  network_map: NetworkMap,
  wifi_intruder: WifiIntruder,
  cloud_move: CloudMove,
  remote_access: RemoteAccess,
  server_down: ServerDown,
  monitoring_dashboard: MonitoringDashboard,
  audit_checklist: AuditChecklist,
  cta_card: CtaCard,
};

export function SceneById(id: string): FC<SceneProps> {
  return SCENES[id] ?? RansomwareLock;
}
