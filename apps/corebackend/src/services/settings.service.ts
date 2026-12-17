import { prisma } from "../lib/prisma.js";
import type { UpdateSettingsInput } from "../validators/settings.validators.js";

export interface PlatformSettings {
  organization: string;
  emailSessions: boolean;
  emailEnrollments: boolean;
  weeklyReport: boolean;
}

export const DEFAULT_SETTINGS: PlatformSettings = {
  organization: "IFAG Formation",
  emailSessions: true,
  emailEnrollments: true,
  weeklyReport: false,
};

// Liste blanche : seules ces cles de la table settings sont lues ou ecrites.
const KEYS = {
  organization: "organization.name",
  emailSessions: "notifications.emailSessions",
  emailEnrollments: "notifications.emailEnrollments",
  weeklyReport: "notifications.weeklyReport",
} as const satisfies Record<keyof PlatformSettings, string>;

type SettingName = keyof PlatformSettings;
const NAMES = Object.keys(KEYS) as SettingName[];

/** Valeurs enregistrees, completees par les valeurs par defaut ; une valeur de type inattendu est ignoree. */
export async function getSettings(): Promise<PlatformSettings> {
  const rows = await prisma.setting.findMany({ where: { key: { in: NAMES.map((n) => KEYS[n]) } } });
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const result: PlatformSettings = { ...DEFAULT_SETTINGS };
  const organization = stored.get(KEYS.organization);
  if (typeof organization === "string" && organization.trim().length >= 2) result.organization = organization;
  for (const name of ["emailSessions", "emailEnrollments", "weeklyReport"] as const) {
    const value = stored.get(KEYS[name]);
    if (typeof value === "boolean") result[name] = value;
  }
  return result;
}

/** Enregistre uniquement les champs fournis (un upsert par cle, dans une meme transaction). */
export async function updateSettings(input: UpdateSettingsInput): Promise<PlatformSettings> {
  const entries = NAMES.flatMap((name) => (input[name] === undefined ? [] : [[KEYS[name], input[name]] as const]));
  await prisma.$transaction(
    entries.map(([key, value]) => prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } })),
  );
  return getSettings();
}
