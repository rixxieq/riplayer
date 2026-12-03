import { useMemo } from 'react'
import { Clock3, Headphones, Trash, TrendingUp, User } from 'lucide-react'
import { useLibrary, resolveTracks } from '../store/library'
import { useUser } from '../store/user'
import { useUi } from '../store/ui'
import { TrackList } from '../components/TrackList'
import { Cover } from '../components/Cover'
import { fmtDuration, nPlays } from '../lib/format'

export function HistoryView(): React.JSX.Element {
  const history = useUser((s) => s.history)
  const stats = useUser((s) => s.stats)
  const byId = useLibrary((s) => s.byId)
  const artistById = useLibrary((s) => s.artistById)

  const data = useMemo(() => {
    let plays = 0
    let seconds = 0
    const perArtist = new Map<string, number>()
    const ranked: { id: string; plays: number }[] = []
    for (const [id, st] of Object.entries(stats)) {
      const t = byId[id]
      if (!t || !st.plays) continue
      plays += st.plays
      seconds += st.plays * t.duration
      perArtist.set(t.artistId, (perArtist.get(t.artistId) ?? 0) + st.plays)
      ranked.push({ id, plays: st.plays })
    }
    ranked.sort((a, b) => b.plays - a.plays)
    const topArtists = [...perArtist.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([id, n]) => ({ a: artistById[id], n }))
      .filter((x) => x.a)
    const weekAgo = Date.now() - 7 * 86400000
    const week = history.filter((h) => h.at > weekAgo).length
    return { plays, seconds, unique: ranked.length, topTracks: resolveTracks(ranked.slice(0, 10).map((r) => r.id)), topArtists, week }
  }, [stats, byId, artistById, history])

  const recent = useMemo(() => history.slice(0, 150).filter((h) => byId[h.id]), [history, byId])
  const recentTracks = useMemo(() => resolveTracks(recent.map((h) => h.id)), [recent])
  const max = data.topArtists[0]?.n ?? 1

  return (
    <div className="page padded">
      <div className="page-title">
        <h1>История и статистика</h1>
        <div className="grow" />
        {history.length > 0 && (
          <button
            className="btn ghost"
            onClick={() =>
              useUi.getState().setModal({
                type: 'confirm',
                title: 'Очистить историю?',
                text: 'Список недавно прослушанного будет очищен. Счётчики прослушиваний сохранятся.',
                confirm: 'Очистить',
                danger: true,
                onConfirm: () => useUser.getState().clearHistory()
              })
            }
          >
            <Trash size={15} /> Очистить историю
          </button>
        )}
      </div>

      <div className="stat-cards">
        <div className="stat-card">
          <Headphones size={20} />
          <b>{data.plays}</b>
          <span>{nPlays(data.plays).replace(/^\d+ /, '')} всего</span>
        </div>
        <div className="stat-card">
          <Clock3 size={20} />
          <b>{data.seconds > 3600 ? fmtDuration(data.seconds) : `${Math.round(data.seconds / 60)} мин`}</b>
          <span>времени с музыкой</span>
        </div>
        <div className="stat-card">
          <TrendingUp size={20} />
          <b>{data.week}</b>
          <span>за последние 7 дней</span>
        </div>
        <div className="stat-card">
          <User size={20} />
          <b className="ellipsis">{data.topArtists[0]?.a.name ?? '—'}</b>
          <span>любимый исполнитель</span>
        </div>
      </div>

      {data.topArtists.length > 0 && (
        <section className="section two-col">
          <div>
            <h2>Топ исполнителей</h2>
            <div className="bars">
              {data.topArtists.map(({ a, n }) => (
                <button key={a.id} className="bar-row" onClick={() => useUi.getState().navigate({ name: 'artist', id: a.id })}>
                  <Cover id={a.coverId} round size={36} small artist />
                  <div className="bar-meta">
                    <span>{a.name}</span>
                    <div className="bar">
                      <div style={{ width: `${(n / max) * 100}%` }} />
                    </div>
                  </div>
                  <em>{n}</em>
                </button>
              ))}
            </div>
          </div>
          <div>
            <h2>Топ треков</h2>
            <TrackList tracks={data.topTracks} context={{ type: 'history', id: 'top', label: 'Топ треков' }} header={false} showAlbum={false} extra="plays" />
          </div>
        </section>
      )}

      <section className="section">
        <h2>Недавно прослушанные</h2>
        <TrackList
          tracks={recentTracks}
          context={{ type: 'history', id: 'recent', label: 'История' }}
          extra="played"
          stamps={recent.map((h) => h.at)}
          emptyText="История пуста — трек засчитывается после 30 секунд прослушивания."
        />
      </section>
    </div>
  )
}
