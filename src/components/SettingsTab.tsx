import { useCallback, useEffect, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { api } from '../api'
import type { ToastType } from './Toast'

export default function SettingsTab({
  notify,
  onReplayTutorial,
}: {
  notify: (msg: string, type?: ToastType) => void
  onReplayTutorial: () => void
}) {
  const [botToken, setBotToken] = useState('')
  const [chatId, setChatId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const s = await api.getSettings()
      if (seq !== seqRef.current) return
      if (s) {
        setBotToken(s.telegram_bot_token ?? '')
        setChatId(s.telegram_chat_id ?? '')
      }
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load settings', 'error')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    load()
    return () => {
      seqRef.current += 1
    }
  }, [load])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.updateSettings({
        telegram_bot_token: botToken.trim() || null,
        telegram_chat_id: chatId.trim() || null,
      })
      notify('Settings saved')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings', 'error')
    } finally {
      setSaving(false)
    }
  }

  const testNotify = async () => {
    setTesting(true)
    try {
      const res = await api.notifyTest()
      notify(res.ok ? 'Test message sent' : res.error ?? 'Test failed', res.ok ? 'success' : 'error')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Test failed', 'error')
    } finally {
      setTesting(false)
    }
  }

  const exportData = async () => {
    setExporting(true)
    try {
      const data = await api.exportData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `schedule-export-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      notify('Export downloaded')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error')
    } finally {
      setExporting(false)
    }
  }

  const importData = async (file: File) => {
    setImporting(true)
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      if (typeof data !== 'object' || data === null) throw new Error('Invalid JSON')
      const res = await api.importData(data as Record<string, unknown[]>)
      const counts = res.results
        ? Object.entries(res.results)
            .map(([t, n]) => `${t}: ${n}`)
            .join(', ')
        : ''
      notify(`Import complete${counts ? ` (${counts})` : ''}`)
      await load()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed', 'error')
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <section>
      <h2 className="section-title">Settings</h2>

      <form className="card" data-tour="settings-telegram" onSubmit={save}>
        <h3 className="section-title">Telegram notifications</h3>
        <label className="field">
          Bot token
          <input
            type="password"
            value={botToken}
            onChange={(e) => setBotToken(e.target.value)}
            placeholder="123456:ABC-DEF…"
            autoComplete="off"
          />
        </label>
        <label className="field">
          Chat ID
          <input value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="e.g. 123456789" />
        </label>
        <p className="card-hint">
          Reminders run on a server-side cron (Supabase), so they fire even when this app is closed: class alerts 5
          minutes before, task reminders 1 hour before due, and an 8 AM daily summary. “Test notification” only checks
          that your token and chat ID are reachable.
        </p>
        <div className="row">
          <button type="submit" className="btn primary" disabled={saving || loading}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn ghost" onClick={testNotify} disabled={testing || loading}>
            {testing ? 'Sending…' : 'Test notification'}
          </button>
        </div>
      </form>

      <div className="card">
        <h3 className="section-title">Data</h3>
        <div className="row">
          <button type="button" className="btn ghost" onClick={exportData} disabled={exporting}>
            {exporting ? 'Exporting…' : 'Export all data'}
          </button>
          <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()} disabled={importing}>
            {importing ? 'Importing…' : 'Import JSON'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importData(f)
            }}
          />
        </div>
      </div>
      <div className="card">
        <h3 className="section-title">Help</h3>
        <div className="row">
          <button type="button" className="btn ghost" onClick={onReplayTutorial}>
            <HelpCircle size={16} aria-hidden="true" /> Replay tutorial
          </button>
        </div>
      </div>
    </section>
  )
}
