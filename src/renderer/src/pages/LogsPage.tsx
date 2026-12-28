import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { LogEntry, LogLevel } from '../../../shared/types'
import { formatTime } from '../utils/format'

interface LogsPageProps {
  logs: LogEntry[]
  onClearLogs: () => Promise<void>
}

export function LogsPage({ logs, onClearLogs }: LogsPageProps) {
  const [filter, setFilter] = useState<'all' | LogLevel>('all')

  const visibleLogs = filter === 'all' ? logs : logs.filter((item) => item.level === filter)

  return (
    <div className="panel-card">
      <div className="row-between" style={{ marginBottom: 14 }}>
        <div className="row">
          {(['all', 'info', 'warn', 'error'] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={`btn ${filter === level ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setFilter(level)}
            >
              {level === 'all'
                ? '全部'
                : level === 'info'
                  ? '一般'
                  : level === 'warn'
                    ? '警告'
                    : '錯誤'}
            </button>
          ))}
        </div>

        <button className="btn btn-ghost" type="button" onClick={() => void onClearLogs()}>
          <Trash2 size={14} />
          清空日誌
        </button>
      </div>

      {visibleLogs.length === 0 ? (
        <div className="empty-state">目前沒有符合條件的日誌紀錄。</div>
      ) : (
        <div className="log-box">
          {visibleLogs.map((entry) => (
            <div key={entry.id} className="log-row">
              <span className="log-time">{formatTime(entry.timestamp)}</span>
              <span className="log-scope">[{entry.scope}]</span>
              <span className={`log-level-${entry.level}`}>{entry.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
