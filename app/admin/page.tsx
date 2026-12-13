import type { Metadata } from 'next'
import QueueStatus from './QueueStatus'

export const metadata: Metadata = { title: 'Queue status', robots: { index: false, follow: false } }

export default function AdminPage() {
  return <QueueStatus />
}
