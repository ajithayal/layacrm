import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, LockKeyhole } from 'lucide-react'
import './module-nav.css'
type Link = {
  name: string
  active: boolean
  unavailable?: boolean
  open: () => void
}
export function ModuleNav({ label, links }: { label: string; links: Link[] }) {
  const nav = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState(0)
  const current = links.findIndex((l) => l.active && !l.unavailable)
  const names = JSON.stringify(links.map((l) => l.name))
  useLayoutEffect(() => {
    const node = nav.current
    if (!node) return
    function measure() {
      if (!node) return
      const start = Math.abs(node.scrollLeft)
      setEdges(
        (start > 1 ? 1 : 0) +
          (start + node.clientWidth < node.scrollWidth - 1 ? 2 : 0),
      )
    }
    const active = node.querySelector<HTMLElement>('[aria-current]')
    if (active)
      node.scrollLeft +=
        active.getBoundingClientRect().left -
        node.getBoundingClientRect().left -
        (node.clientWidth - active.clientWidth) / 2
    else node.scrollLeft = 0
    const observer = new ResizeObserver(() => {
      if (active) {
        const tab = active.getBoundingClientRect(),
          bounds = node.getBoundingClientRect()
        if (tab.left < bounds.left || tab.right > bounds.right)
          node.scrollLeft +=
            tab.left - bounds.left - (bounds.width - tab.width) / 2
      }
      measure()
    })
    observer.observe(node)
    node.addEventListener('scroll', measure)
    measure()
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', measure)
    }
  }, [label, current, names])
  if (!links.length) return null
  function scroll(n: number) {
    const node = nav.current!
    node.scrollBy({
      left:
        n *
        (getComputedStyle(node).direction === 'rtl' ? -1 : 1) *
        node.clientWidth *
        0.8,
    })
  }
  return (
    <div className="moduleRail" data-overflow={edges > 0}>
      {edges > 0 && (
        <button
          type="button"
          aria-label={'Previous ' + label + ' links'}
          disabled={!(edges & 1)}
          onClick={() => scroll(-1)}
        >
          <ChevronLeft size={16} />
        </button>
      )}
      <div
        role="navigation"
        aria-label={label}
        ref={nav}
        className="moduleLinks"
        onKeyDown={(event) => {
          const choices = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              'button:enabled',
            ),
          )
          const i = choices.indexOf(event.target as HTMLButtonElement)
          if (i < 0) return
          const dir =
            getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
          const next = (
            {
              Home: 0,
              End: choices.length - 1,
              ArrowRight: i + dir,
              ArrowLeft: i - dir,
            } as Record<string, number>
          )[event.key]
          if (next === undefined) return
          event.preventDefault()
          choices[(next + choices.length) % choices.length].focus()
        }}
      >
        {links.map((link, i) => (
          <button
            type="button"
            key={link.name + i}
            disabled={link.unavailable}
            title={
              link.unavailable ? 'Unavailable for this account' : link.name
            }
            aria-current={i === current ? 'page' : undefined}
            onClick={link.open}
          >
            {link.unavailable && <LockKeyhole size={13} />}
            {link.name}
          </button>
        ))}
      </div>
      {edges > 0 && (
        <button
          type="button"
          aria-label={'More ' + label + ' links'}
          disabled={!(edges & 2)}
          onClick={() => scroll(1)}
        >
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  )
}
