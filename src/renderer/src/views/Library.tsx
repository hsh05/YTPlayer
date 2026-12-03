import type { ReactNode } from 'react';
import { useAsync } from '../lib/hooks';
import { Card, ErrorState, Loading } from '../components/media';

export function Library(): ReactNode {
  const { data, error, loading, reload } = useAsync(() => window.ytp.music.library(), []);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  return (
    <div className="page">
      <h1 className="page-title">Library</h1>
      <div className="card-grid">
        {data?.playlists.map((p, i) => <Card key={p.id + i} it={p} />)}
      </div>
    </div>
  );
}
