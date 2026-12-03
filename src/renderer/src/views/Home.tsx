import { useMemo } from 'react'
import { Clock3, Gem, Heart, Pause, Play, Sparkles, Shuffle } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useUser } from '../store/user'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { AlbumCard, ArtistCard, Shelf } from '../components/Cards'
import { Cover } from '../components/Cover'
import { greeting, nTracks, shuffleArray, fmtDuration } from '../lib/format'
import { EmptyLibrary, ShuffleAllButton } from './Lists'
import type { Album, PlayContext } from '../../../shared/types'

function QuickTile({ label, art, ids, ctx, onOpen }: { label: string; art: React.ReactNode; ids: string[]; ctx: PlayContext; onOpen: () => void }): React.JSX.Element {
  const cur = usePlayer((s) => s.context)
  const playing = usePlayer((s) => s.isPlaying)
  const active = cur?.type === ctx.type && cur?.id === ctx.id
  return (
    <div className={`quick-tile ${active ? 'active' : ''}`} onClick={onOpen}>
      <div className="qt-art">{art}</div>
      <span className="qt-label">{label}</span>
      <button
        className="card-play sm"
        disabled={!ids.length}
        onClick={(e) => {
          e.stopPropagation()
          if (active) usePlayer.getState().toggle()
          else usePlayer.getState().playTracks(ids, 0, ctx, { shuffle: ctx.type === 'mix' ? false : undefined })
        }}
      >
        {active && playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>
    </div>
  )
}

interface Mix {
  id: string
  title: string
  desc: string
  ids: string[]
  icon: React.ReactNode
  grad: string
}

function MixCard({ mix }: { mix: Mix }): React.JSX.Element {
  const cur = usePlayer((s) => s.context)
  const active = cur?.type === 'mix' && cur.id === mix.id
  return (
    <div
      className={`mix-card ${active ? 'active' : ''}`}
      style={{ background: mix.grad }}
      onClick={() => mix.ids.length && usePlayer.getState().playTracks(mix.ids, 0, { type: 'mix', id: mix.id, label: mix.title }, { shuffle: false })}
    >
      <div className="mix-icon">{mix.icon}</div>
      <div className="mix-title">{mix.title}</div>
      <div className="mix-desc">{mix.desc}</div>
      <div className="mix-count">{nTracks(mix.ids.length)}</div>
    </div>
  )
}

export function HomeView(): React.JSX.Element {
  const albums = useLibrary((s) => s.albums)
  const artists = useLibrary((s) => s.artists)
  const tracks = useLibrary((s) => s.tracks)
  const albumById = useLibrary((s) => s.albumById)
  const byId = useLibrary((s) => s.byId)
  const ready = useLibrary((s) => s.ready)
  const history = useUser((s) => s.history)
  const likes = useUser((s) => s.likes)
  const stats = useUser((s) => s.stats)
  const nav = useUi.getState().navigate

  const recentAlbums = useMemo(() => {
    const seen = new Set<string>()
    const out: Album[] = []
    for (const h of history) {
      const t = byId[h.id]
      if (!t || seen.has(t.albumId)) continue
      seen.add(t.albumId)
      const a = albumById[t.albumId]
      if (a) out.push(a)
      if (out.length >= 12) break
    }
    return out
  }, [history, byId, albumById])

  const newest = useMemo(() => [...albums].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.addedAt - a.addedAt).slice(0, 14), [albums])
  const topAlbums = useMemo(() => {
    const score = (a: Album): number => a.trackIds.reduce((s, id) => s + (stats[id]?.plays ?? 0), 0)
    return albums
      .map((a) => ({ a, s: score(a) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .slice(0, 12)
      .map((x) => x.a)
  }, [albums, stats])
  // stable random picks per library load
  const randomAlbums = useMemo(() => shuffleArray(albums.filter((a) => a.type === 'album')).slice(0, 12), [albums])

  const mixes = useMemo<Mix[]>(() => {
    const ids = tracks.map((t) => t.id)
    const weight = (id: string): number => 1 + (stats[id]?.plays ?? 0) * 0.6 + (id in likes ? 4 : 0) - (stats[id]?.skips ?? 0) * 0.5
    const daily = [...ids]
      .map((id) => ({ id, k: Math.pow(Math.random(), 1 / Math.max(0.2, weight(id))) }))
      .sort((a, b) => b.k - a.k)
      .slice(0, 50)
      .map((x) => x.id)
    const fresh = shuffleArray(ids.filter((id) => !stats[id]?.plays)).slice(0, 60)
    const lossless = shuffleArray(tracks.filter((t) => t.lossless).map((t) => t.id)).slice(0, 80)
    const favs = shuffleArray(Object.keys(likes).filter((id) => byId[id]))
    const out: Mix[] = [
      { id: 'daily', title: 'Микс дня', desc: 'Любимое и частое вперемешку с остальным', ids: daily, icon: <Sparkles size={22} />, grad: 'linear-gradient(135deg,#7c3aed,#db2777)' },
      { id: 'fresh', title: 'Ещё не слушали', desc: 'Треки, до которых вы не добрались', ids: fresh, icon: <Gem size={22} />, grad: 'linear-gradient(135deg,#0891b2,#4f46e5)' }
    ]
    if (favs.length) out.push({ id: 'favs', title: 'Любимое вперемешку', desc: 'Все лайкнутые треки', ids: favs, icon: <Heart size={22} />, grad: 'linear-gradient(135deg,#e11d48,#f97316)' })
    if (lossless.length) out.push({ id: 'lossless', title: 'Lossless', desc: 'Только FLAC и другие форматы без потерь', ids: lossless, icon: <Gem size={22} />, grad: 'linear-gradient(135deg,#059669,#0d9488)' })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks])

  if (ready && !tracks.length) return <div className="page padded"><EmptyLibrary /></div>

  const likedIds = Object.entries(likes)
    .filter(([id]) => byId[id])
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
  const quick = [...recentAlbums.slice(0, 5)]
  for (const a of randomAlbums) {
    if (quick.length >= 5) break
    if (!quick.includes(a)) quick.push(a)
  }
  const totalDur = tracks.reduce((s, t) => s + t.duration, 0)

  return (
    <div className="page padded home">
      <div className="home-head">
        <div>
          <h1>{greeting()}</h1>
          <p className="muted">
            В библиотеке {artists.length} исполнителей, {albums.length} релизов и {nTracks(tracks.length)} — {fmtDuration(totalDur)} музыки
          </p>
        </div>
        <ShuffleAllButton />
      </div>

      <div className="quick-grid">
        <QuickTile
          label="Любимые треки"
          art={
            <div className="liked-art sm">
              <Heart size={22} fill="currentColor" />
            </div>
          }
          ids={likedIds}
          ctx={{ type: 'liked', label: 'Любимые треки' }}
          onOpen={() => nav({ name: 'liked' })}
        />
        {quick.map((a) => (
          <QuickTile
            key={a.id}
            label={a.title}
            art={<Cover id={a.coverId} small />}
            ids={a.trackIds}
            ctx={{ type: 'album', id: a.id, label: a.title }}
            onOpen={() => nav({ name: 'album', id: a.id })}
          />
        ))}
      </div>

      <Shelf title={<><Sparkles size={20} /> Миксы для вас</>}>
        {mixes.map((m) => (
          <MixCard key={m.id} mix={m} />
        ))}
      </Shelf>

      {recentAlbums.length > 0 && (
        <Shelf title={<><Clock3 size={20} /> Недавно слушали</>} onMore={() => nav({ name: 'history' })} moreLabel="История">
          {recentAlbums.map((a) => (
            <AlbumCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}

      <Shelf title="Новые релизы в коллекции" onMore={() => nav({ name: 'albums' })}>
        {newest.map((a) => (
          <AlbumCard key={a.id} album={a} />
        ))}
      </Shelf>

      <Shelf title="Исполнители" onMore={() => nav({ name: 'artists' })}>
        {artists.map((a) => (
          <ArtistCard key={a.id} artist={a} />
        ))}
      </Shelf>

      {topAlbums.length > 0 && (
        <Shelf title="Чаще всего слушаете">
          {topAlbums.map((a) => (
            <AlbumCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}

      <Shelf title={<><Shuffle size={20} /> Случайные альбомы</>}>
        {randomAlbums.map((a) => (
          <AlbumCard key={a.id} album={a} />
        ))}
      </Shelf>
    </div>
  )
}
