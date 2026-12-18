import { useEffect, useState } from 'react'
import { usePageRead } from './main'

type ReviewNotice = {
  id: number
  title: string
  status: string
  current: boolean
  can: boolean
  own: boolean
}

export function ReviewNotifications({ open }: { open: () => void }) {
  const [items, setItems] = useState<ReviewNotice[]>([])
  const [error, setError] = useState('')
  const read = usePageRead()
  useEffect(() => {
    read('reviews')
      .then(({ rows }) => {
        setItems(
          rows
            .filter(
              (review: ReviewNotice) =>
                (review.current && review.can && review.status === 'Pending') ||
                (review.own && review.status !== 'Pending'),
            )
            .slice(0, 5),
        )
      })
      .catch((cause: Error) => {
        if (cause.name !== 'AbortError') setError(cause.message)
      })
  }, [])
  return (
    <section aria-label="Approval notifications">
      <h3>Approval notifications</h3>
      {error && <p role="alert">{error}</p>}
      {items.map((review) => (
        <button className="line" key={review.id} onClick={open}>
          {review.title} ·{' '}
          {review.status === 'Pending'
            ? 'Awaiting your decision'
            : review.status}
        </button>
      ))}
      <button className="line" onClick={open}>
        Open approvals
      </button>
    </section>
  )
}
