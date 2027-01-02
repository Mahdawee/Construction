export const MAX_LEASE_SECONDS = 24 * 60 * 60;
export const BOARDING_FORMAT = 'bonyaad-activation-v1';
export const MACHINE_RE = /^BNY1-[0-9A-F]{64}$/;

export interface ActivationFile {
  format: typeof BOARDING_FORMAT;
  lease: string;
  enrollment?: string;
}

export interface LicenseStatus {
  mode: 'demo' | 'licensed';
  active: boolean;
  reason: 'demo' | 'active' | 'trial' | 'missing' | 'expired' | 'revoked' | 'clock' | 'integrity';
  machineKey?: string;
  fingerprint?: string;
  licenseId?: string;
  label?: string;
  expiresAt?: number;
  remainingSeconds?: number;
  validThrough?: number;
  renewal: 'manual' | 'automatic';
  canImport: boolean;
  desktop?: boolean;
  trial?: TrialInfo;
}

export const TRIAL_SECONDS = 7 * 24 * 60 * 60;
export const TRIAL_WARN_SECONDS = 24 * 60 * 60;

export interface TrialInfo {
  /** True once the 7-day trial has been started on this machine. */
  used: boolean;
  active: boolean;
  startedAt?: number;
  endsAt?: number;
  remainingSeconds?: number;
}
