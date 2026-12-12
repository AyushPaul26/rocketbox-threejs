// The avatar list, from the release manifest (index.json) next to the files.

/** Where the files are served from: ?base=<url>, else VITE_AVATAR_BASE, else ./avatars/. */
export const AVATAR_BASE = withSlash(
  new URLSearchParams(location.search).get('base') ?? import.meta.env.VITE_AVATAR_BASE ?? './avatars/',
);

function withSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

export type Gender = 'female' | 'male';

/** One row of the table. */
export interface AvatarRow {
  id: string;
  /** "Business_Female_01" → "Business Female 01". */
  name: string;
  gender: Gender | null;
  age: string;
  /** The profession, or "Everyday" for everyday clothes (the demo's "Everyday (none)" filter). */
  profession: string;
  /** Size of the mid-level .glb, in bytes. */
  midBytes: number;
  thumbnail: string;
}

interface ManifestAvatar {
  id: string;
  gender?: string | null;
  age?: string | null;
  profession?: string | null;
  thumbnail?: { file?: string } | null;
  levels?: { mid?: { bytes?: number } };
}

export const EVERYDAY = 'Everyday';

/** "female" → "Female": the demo gallery's Age · Gender · Profession labels. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function loadAvatarRows(signal?: AbortSignal): Promise<AvatarRow[]> {
  const response = await fetch(`${AVATAR_BASE}index.json`, signal ? { signal } : {});
  if (!response.ok) throw new Error(`${AVATAR_BASE}index.json: HTTP ${response.status}`);
  const { avatars } = (await response.json()) as { avatars: ManifestAvatar[] };
  return avatars
    .filter((a) => a.levels?.mid)
    .map((a) => ({
      id: a.id,
      name: a.id.replace(/_/g, ' '),
      gender: a.gender === 'female' || a.gender === 'male' ? a.gender : null,
      age: a.age ?? 'adult',
      profession: a.profession ?? EVERYDAY,
      midBytes: a.levels?.mid?.bytes ?? 0,
      thumbnail: AVATAR_BASE + (a.thumbnail?.file ?? `thumbs/${a.id}.webp`),
    }));
}

/** 1284072 → "1.3 MB". */
export function formatBytes(bytes: number): string {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}
