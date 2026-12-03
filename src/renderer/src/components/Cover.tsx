import { useState } from 'react'
import { Disc3, User } from 'lucide-react'
import { coverUrl } from '../lib/format'

interface Props {
  id: string | null | undefined
  small?: boolean
  size?: number
  round?: boolean
  className?: string
  artist?: boolean
  /** load immediately (for covers in overlays / heroes that start off-screen) */
  eager?: boolean
}

export function Cover({ id, small, size, round, className = '', artist, eager }: Props): React.JSX.Element {
  const url = coverUrl(id, small)
  // state is keyed by url so a cached image that fires onLoad during mount is not reset afterwards
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [errUrl, setErrUrl] = useState<string | null>(null)
  const loaded = loadedUrl === url
  const err = errUrl === url
  return (
    <div
      className={`cover ${round ? 'round' : ''} ${className}`}
      style={size ? { width: size, height: size, minWidth: size } : undefined}
    >
      {url && !err ? (
        <img
          src={url}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          className={loaded ? 'loaded' : ''}
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && loadedUrl !== url) setLoadedUrl(url)
          }}
          onLoad={() => setLoadedUrl(url)}
          onError={() => setErrUrl(url)}
          alt=""
        />
      ) : (
        <div className="cover-ph">{artist ? <User /> : <Disc3 />}</div>
      )}
    </div>
  )
}

/** 2x2 mosaic of covers for playlists */
export function Mosaic({ ids, size, className = '' }: { ids: (string | null)[]; size?: number; className?: string }): React.JSX.Element {
  const uniq = [...new Set(ids.filter(Boolean))] as string[]
  if (uniq.length < 4) return <Cover id={uniq[0]} size={size} className={className} />
  return (
    <div className={`cover mosaic ${className}`} style={size ? { width: size, height: size, minWidth: size } : undefined}>
      {uniq.slice(0, 4).map((id) => (
        <img key={id} src={coverUrl(id, true)!} draggable={false} alt="" className="loaded" />
      ))}
    </div>
  )
}
