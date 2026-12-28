import { useEffect, useState } from 'react'
import { FolderOpen, HardDrive, Radio, ScrollText, Settings, Video } from 'lucide-react'
import type { AppSettings, LogEntry, RoomItem, SystemHealth } from '../../shared/types'
import { LogsPage } from './pages/LogsPage'
import { RoomsPage } from './pages/RoomsPage'
import { SettingsPage } from './pages/SettingsPage'

type TabKey = 'rooms' | 'logs' | 'settings'

export default function App() {
  const [tab, setTab] = useState<TabKey>('rooms')
  const [rooms, setRooms] = useState<RoomItem[]>([])
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [health, setHealth] = useState<SystemHealth>({
    ffmpegAvailable: false,
    freeDiskGb: 0,
    diskWarning: false
  })

  useEffect(() => {
    const api = window.langliveApi
    void Promise.all([
      api.listRooms(),
      api.getSettings(),
      api.getSystemHealth(),
      api.listLogs()
    ]).then(([r, s, h, l]) => {
      setRooms(r)
      setSettings(s)
      setHealth(h)
      setLogs(l)
    })

    const offRooms = api.onRoomsUpdated(setRooms)
    const offLogs = api.onLogAppended((entry) => {
      setLogs((prev) => [entry, ...prev].slice(0, 500))
    })
    const offHealth = api.onHealthUpdated(setHealth)

    return () => {
      offRooms()
      offLogs()
      offHealth()
    }
  }, [])

  const recordingCount = rooms.filter((r) => r.status === 'recording').length
  const errorLogCount = logs.filter((l) => l.level === 'error').length

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-dot" />
          <div>
            <div className="brand-title">LangLive VOD</div>
            <div className="brand-sub">浪Live 專屬錄製工具</div>
          </div>
        </div>

        <nav className="nav-list">
          <button
            type="button"
            className={`nav-btn ${tab === 'rooms' ? 'active' : ''}`}
            onClick={() => setTab('rooms')}
          >
            <span className="nav-left">
              <Radio size={16} />
              主播監控
            </span>
            {recordingCount > 0 && <span className="nav-badge">{recordingCount}</span>}
          </button>

          <button
            type="button"
            className={`nav-btn ${tab === 'logs' ? 'active' : ''}`}
            onClick={() => setTab('logs')}
          >
            <span className="nav-left">
              <ScrollText size={16} />
              即時日誌
            </span>
            {errorLogCount > 0 && <span className="nav-badge">{errorLogCount}</span>}
          </button>

          <button
            type="button"
            className={`nav-btn ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <span className="nav-left">
              <Settings size={16} />
              系統設定
            </span>
          </button>
        </nav>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="health-group">
            <span className={`health-pill ${health.ffmpegAvailable ? 'ok' : 'bad'}`}>
              <Video size={13} />
              {health.ffmpegAvailable ? 'FFmpeg 就緒' : '未偵測到 FFmpeg'}
            </span>
            <span className={`health-pill ${health.diskWarning ? 'bad' : 'ok'}`}>
              <HardDrive size={13} />
              磁碟剩餘：{health.freeDiskGb} GB
            </span>
            <span className="health-pill">錄製中：{recordingCount} 台</span>
          </div>

          {settings && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void window.langliveApi.openFolder(settings.outputDir)}
            >
              <FolderOpen size={14} />
              開啟總錄影目錄
            </button>
          )}
        </header>

        <main className="page-content">
          {tab === 'rooms' && (
            <RoomsPage
              rooms={rooms}
              defaultOutputDir={settings?.outputDir ?? ''}
              onAddRoom={async (input) => {
                await window.langliveApi.addRoom(input)
              }}
              onRemoveRoom={(id) => window.langliveApi.removeRoom(id)}
              onToggleMonitor={async (id, enabled) => {
                await window.langliveApi.toggleMonitor(id, enabled)
              }}
              onStartManual={async (id) => {
                await window.langliveApi.startManualRecord(id)
              }}
              onStopRecord={async (id) => {
                await window.langliveApi.stopRecord(id)
              }}
              onOpenFolder={(path) => window.langliveApi.openFolder(path)}
            />
          )}

          {tab === 'logs' && (
            <LogsPage
              logs={logs}
              onClearLogs={async () => {
                await window.langliveApi.clearLogs()
                setLogs([])
              }}
            />
          )}

          {tab === 'settings' && settings && (
            <SettingsPage
              settings={settings}
              health={health}
              onSave={async (patch) => {
                const updated = await window.langliveApi.updateSettings(patch)
                setSettings(updated)
              }}
              onPickOutputDir={() => window.langliveApi.pickOutputDir()}
              onTestWebhook={() => window.langliveApi.testWebhook()}
              onRefreshHealth={async () => {
                const h = await window.langliveApi.getSystemHealth()
                setHealth(h)
              }}
            />
          )}
        </main>
      </div>
    </div>
  )
}
