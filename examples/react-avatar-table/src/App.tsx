import { useCallback, useEffect, useState } from 'react';
import { type AvatarRow, cap, formatBytes, loadAvatarRows } from './avatars';
import { AvatarViewer, CLIPS, type ClipId } from './AvatarViewer';
import DataGridPattern from './DataGridPattern';

const params = new URLSearchParams(location.search);
const isClip = (value: string | null): value is ClipId => CLIPS.some((c) => c.id === value);

export function App() {
  const [rows, setRows] = useState<AvatarRow[]>([]);
  const [uiState, setUiState] = useState<'default' | 'error' | 'loading'>('loading');
  const [selected, setSelected] = useState<AvatarRow | null>(null);
  const [clipId, setClipId] = useState<ClipId>(() => {
    const asked = params.get('clip');
    return isClip(asked) ? asked : 'idle';
  });

  useEffect(() => {
    const abort = new AbortController();
    loadAvatarRows(abort.signal)
      .then((list) => {
        setRows(list);
        setUiState('default');
        // ?avatar=<id> picks the first one shown; else Female_Adult_01.
        const first = list.find((r) => r.id === (params.get('avatar') ?? 'Female_Adult_01')) ?? list[0] ?? null;
        setSelected(first);
      })
      .catch((err: unknown) => {
        if (abort.signal.aborted) return;
        console.error(err);
        setUiState('error');
      });
    return () => abort.abort();
  }, []);

  const onSelect = useCallback((row: AvatarRow) => setSelected(row), []);

  return (
    <>
      <header className="site-header">
        <h1>Rocketbox avatar table</h1>
        <p className="credit">
          Table built with{' '}
          <a href="https://frontfamily.com" target="_blank" rel="noreferrer">
            FrontFamily
          </a>
        </p>
      </header>
      <main className="layout">
        <section className="table-pane" aria-label="Avatars">
          <DataGridPattern data={rows} uiState={uiState} selectedId={selected?.id ?? null} onSelect={onSelect} />
        </section>
        <section className="viewer-pane" aria-label="Viewer">
          <AvatarViewer row={selected} clipId={clipId} />
          <div className="viewer-bar">
            <div className="viewer-title">
              <h2>{selected?.name ?? ' '}</h2>
              {selected && (
                <p className="tags">
                  <span className="tag">{cap(selected.age)}</span>
                  {selected.gender && <span className="tag">{cap(selected.gender)}</span>}
                  <span className="tag tag-accent">{selected.profession}</span>
                  <span className="size">mid · {formatBytes(selected.midBytes)}</span>
                </p>
              )}
            </div>
            <div className="clips" role="group" aria-label="Animation">
              {CLIPS.map((c) => (
                <button key={c.id} type="button" className="clip" aria-pressed={clipId === c.id} onClick={() => setClipId(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
