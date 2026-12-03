import { Fragment } from 'react'
import type { Track } from '../../../shared/types'
import { useLibrary } from '../store/library'
import { useUi } from '../store/ui'

export function ArtistLinks({ track, names }: { track?: Track; names?: string[] }): React.JSX.Element {
  const byName = useLibrary((s) => s.artistByName)
  const list = names ?? track?.artists ?? []
  return (
    <span className="artist-links">
      {list.map((n, i) => {
        const a = byName[n.toLowerCase()]
        return (
          <Fragment key={n + i}>
            {i > 0 && ', '}
            {a ? (
              <button
                className="link"
                onClick={(e) => {
                  e.stopPropagation()
                  useUi.getState().navigate({ name: 'artist', id: a.id })
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                {n}
              </button>
            ) : (
              <span>{n}</span>
            )}
          </Fragment>
        )
      })}
    </span>
  )
}
