import type { ReactNode } from 'react';
import { useAsync } from '../lib/hooks';
import { ErrorState, Loading, Shelf } from '../components/media';

export function Home(): ReactNode {
  const { data, error, loading, reload } = useAsync(() => window.ytp.music.home(), []);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="page">
      <h1 className="page-title">{greet}</h1>
      {data?.shelves.map((s, i) => <Shelf key={s.title + i} shelf={s} />)}
    </div>
  );
}
