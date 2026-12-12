// Ejected with `npx @frontfamily/cli eject dashboard-stats -f react-mui` (FrontFamily, https://frontfamily.com), then adapted for the avatar stats.
//
// Kept from the ejected pattern: the grid of KPI cards (uppercase label, a
// small badge beside it, the large value, a progressbar with aria-valuenow),
// the breakdown card of labelled bars below, the loading skeletons with their
// pulse, and inline styles throughout. Changed: the numbers (the loaded
// file's instead of employees), the trend badge became a plain sub-label (a
// file has no trend), a card may have no bar, the breakdown shows the
// download of every level with the one shown marked, the cards are sized for
// the viewer's side panel, the colours are the demo's dark theme, and the
// PatternProps/onMetrics plumbing of frontfamily-shared is gone.

import { useMemo } from 'react';
import { type Lod, fmtInt, fmtMB } from './avatars';
import type { LoadStats } from './viewer-engine';

interface StatCard {
  label: string;
  value: string;
  sub: string | null;
  /** 0–1 for the bar, null for no bar. */
  ratio: number | null;
  /** What the bar measures, for screen readers. */
  barLabel?: string;
  wide?: boolean;
}

export interface StatsProps {
  stats: LoadStats | null;
  /** Every level of the avatar, for the breakdown. */
  levels: { lod: Lod; bytes: number; triangles: number | null; morphTargets: number | null }[];
  lod: Lod;
  loading: boolean;
}

export default function StatsPattern({ stats, levels, lod, loading }: StatsProps) {
  const cards = useMemo<StatCard[]>(() => {
    if (!stats) return [];
    const maxBytes = Math.max(1, ...levels.map((l) => l.bytes));
    const maxTris = Math.max(1, ...levels.map((l) => l.triangles ?? 0), stats.triangles);
    const maxMorphs = Math.max(1, ...levels.map((l) => l.morphTargets ?? 0), stats.morphTargets);
    const textures =
      stats.textureWidth !== null
        ? `${stats.textureCount} × ${stats.textureWidth} px`
        : `${stats.textureCount}`;
    return [
      {
        label: 'Download',
        value: fmtMB(stats.bytes),
        sub: stats.gzipBytes !== null ? `${fmtMB(stats.gzipBytes)} gzipped` : null,
        ratio: stats.bytes / maxBytes,
        barLabel: 'Download, against the largest level',
      },
      {
        label: 'Triangles',
        value: fmtInt(stats.triangles),
        sub: null,
        ratio: stats.triangles / maxTris,
        barLabel: 'Triangles, against the most detailed level',
      },
      {
        label: 'Textures',
        value: textures,
        sub: [stats.textureType, fmtMB(stats.textureBytes)].filter(Boolean).join(', '),
        ratio: stats.bytes ? stats.textureBytes / stats.bytes : 0,
        barLabel: 'Texture share of the download',
      },
      {
        label: 'Geometry',
        value: fmtMB(stats.geometryBytes),
        sub: 'mesh, skin, face shapes',
        ratio: stats.bytes ? stats.geometryBytes / stats.bytes : 0,
        barLabel: 'Geometry share of the download',
      },
      { label: 'Bones', value: fmtInt(stats.bones), sub: null, ratio: null },
      {
        label: 'Face shapes',
        value: fmtInt(stats.morphTargets),
        sub: null,
        ratio: stats.morphTargets / maxMorphs,
        barLabel: 'Face shapes, against the level with the most',
      },
      { label: 'Load time', value: `${fmtInt(stats.ms)} ms`, sub: 'download, decode, clips', ratio: null, wide: true },
    ];
  }, [stats, levels]);

  // The rocketbox-threejs demo's dark theme (demo/style.css).
  const cardBg = '#171b21';
  const borderColor = '#323b46';
  const textPrimary = '#e8edf2';
  const textSecondary = '#a7b1bc';
  const textMuted = '#8c96a1';
  const accent = '#f3b04a';
  const barTrack = 'rgba(255,255,255,0.06)';
  const barColor = '#8fcbff';

  if (loading && !stats) {
    return (
      <div aria-busy="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} style={{ background: cardBg, borderRadius: '12px', border: `1px solid ${borderColor}`, padding: '14px' }}>
            <div style={{ height: '10px', width: '50%', background: barTrack, borderRadius: '6px', marginBottom: '12px', animation: 'ff-pulse 1.5s ease-in-out infinite' }} />
            <div style={{ height: '22px', width: '70%', background: barTrack, borderRadius: '8px', animation: 'ff-pulse 1.5s ease-in-out infinite' }} />
          </div>
        ))}
        <style>{`@keyframes ff-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`}</style>
      </div>
    );
  }

  if (!stats) return null;

  const maxLevel = Math.max(1, ...levels.map((l) => l.bytes));

  return (
    <div style={{ color: textPrimary, opacity: loading ? 0.6 : 1, transition: 'opacity 0.2s' }}>
      {/* The file */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline', marginBottom: '10px', fontSize: '13px' }}>
        <span style={{ color: textMuted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '11px' }}>File</span>
        <code style={{ color: textPrimary, overflowWrap: 'anywhere', textAlign: 'right' }}>{stats.file}</code>
      </div>

      {/* KPI Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', marginBottom: '12px' }}>
        {cards.map((stat) => (
          <div
            key={stat.label}
            style={{
              gridColumn: stat.wide ? '1 / -1' : undefined,
              background: cardBg,
              borderRadius: '12px',
              border: `1px solid ${borderColor}`,
              padding: '12px 14px',
            }}
          >
            {/* Label row */}
            <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: textMuted, marginBottom: '6px' }}>
              {stat.label}
            </div>

            {/* Value */}
            <div
              data-stat={stat.label}
              style={{ fontSize: '20px', fontWeight: 750, color: textPrimary, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}
            >
              {stat.value}
            </div>
            {stat.sub && <div style={{ fontSize: '12px', color: textSecondary, marginTop: '3px' }}>{stat.sub}</div>}

            {/* Bar */}
            {stat.ratio !== null && (
              <div
                role="progressbar"
                aria-label={stat.barLabel}
                aria-valuenow={Math.round(stat.ratio * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{ height: '4px', borderRadius: '2px', background: barTrack, overflow: 'hidden', marginTop: '10px' }}
              >
                <div style={{ height: '100%', width: `${Math.min(1, stat.ratio) * 100}%`, borderRadius: '2px', background: barColor, transition: 'width 0.6s ease' }} />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Breakdown by level */}
      {levels.length > 1 && (
        <div style={{ background: cardBg, borderRadius: '12px', border: `1px solid ${borderColor}`, padding: '14px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: textPrimary, margin: '0 0 12px 0' }}>Download by level</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {levels.map((l) => {
              const current = l.lod === lod;
              return (
                <div key={l.lod} style={{ display: 'flex', alignItems: 'center', gap: '10px' }} aria-current={current ? 'true' : undefined}>
                  <span style={{ width: '36px', fontSize: '12px', fontWeight: 650, color: current ? accent : textSecondary, flexShrink: 0 }}>{l.lod}</span>
                  <div style={{ flex: 1, height: '8px', borderRadius: '4px', background: barTrack, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${(l.bytes / maxLevel) * 100}%`, borderRadius: '4px', background: current ? accent : '#4a5563', transition: 'width 0.6s ease' }} />
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 650, color: current ? textPrimary : textSecondary, minWidth: '62px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {fmtMB(l.bytes)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
