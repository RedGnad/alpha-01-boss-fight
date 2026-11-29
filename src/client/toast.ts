import { room } from '../shared/messages'

// Short on-screen messages: local feedback and server announcements.

type Toast = { text: string; until: number }

let current: Toast | null = null

export function showToast(text: string, seconds = 3): void {
  current = { text, until: Date.now() + seconds * 1000 }
}

export function getToast(): string {
  if (!current) return ''
  if (Date.now() > current.until) {
    current = null
    return ''
  }
  return current.text
}

export function listenToAnnouncements(): void {
  room.onMessage('announce', (data) => showToast(data.text, data.seconds))
}
