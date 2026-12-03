import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useUi, type MenuItem } from '../store/ui'

interface ListProps {
  items: MenuItem[]
  x: number
  y: number
  /** right edge to use when the menu does not fit on the right (submenus) */
  altX?: number
  onClose: () => void
  level?: number
}

function MenuList({ items, x, y, altX, onClose, level = 0 }: ListProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y, ready: false })
  const [sub, setSub] = useState<{ idx: number; x: number; y: number; altX: number } | null>(null)
  const timer = useRef<number | null>(null)

  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    let nx = x
    let ny = y
    if (nx + r.width > window.innerWidth - 8) nx = altX !== undefined ? altX - r.width : window.innerWidth - r.width - 8
    if (ny + r.height > window.innerHeight - 8) ny = level ? window.innerHeight - r.height - 8 : y - r.height
    setPos({ x: Math.max(8, nx), y: Math.max(8, ny), ready: true })
  }, [x, y, altX, level])

  const openSub = (idx: number, el: HTMLElement): void => {
    if (timer.current) clearTimeout(timer.current)
    const r = el.getBoundingClientRect()
    timer.current = window.setTimeout(() => setSub({ idx, x: r.right + 2, y: r.top - 6, altX: r.left - 2 }), 80)
  }

  return (
    <>
      <div
        ref={ref}
        className="ctx-menu"
        style={{ left: pos.x, top: pos.y, opacity: pos.ready ? 1 : 0 }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((it, i) =>
          it.separator ? (
            <div key={i} className="ctx-sep" />
          ) : (
            <button
              key={i}
              className={`ctx-item ${it.danger ? 'danger' : ''} ${it.disabled && !it.onClick && !it.submenu ? 'heading' : ''} ${sub?.idx === i ? 'open' : ''}`}
              disabled={it.disabled}
              onMouseEnter={(e) => (it.submenu ? openSub(i, e.currentTarget) : (timer.current && clearTimeout(timer.current), setSub(null)))}
              onClick={(e) => {
                if (it.submenu) {
                  openSub(i, e.currentTarget)
                  return
                }
                it.onClick?.()
                onClose()
              }}
            >
              <span className="ctx-icon">{it.icon}</span>
              <span className="ctx-label">{it.label}</span>
              {it.hint && <span className="ctx-hint">{it.hint}</span>}
              {it.submenu && <ChevronRight size={14} className="ctx-arrow" />}
            </button>
          )
        )}
      </div>
      {sub && items[sub.idx]?.submenu && (
        <MenuList key={sub.idx} items={items[sub.idx].submenu!} x={sub.x} y={sub.y} altX={sub.altX} onClose={onClose} level={level + 1} />
      )}
    </>
  )
}

export function ContextMenu(): React.JSX.Element | null {
  const menu = useUi((s) => s.menu)
  const close = useUi((s) => s.closeMenu)
  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest('.ctx-menu')) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    const onBlur = (): void => close()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', onBlur)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onBlur)
    }
  }, [menu, close])
  if (!menu) return null
  return (
    <div className="ctx-layer">
      <MenuList key={`${menu.x}:${menu.y}`} items={menu.items} x={menu.x} y={menu.y} onClose={close} />
    </div>
  )
}
