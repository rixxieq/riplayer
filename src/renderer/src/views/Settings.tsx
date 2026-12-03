import { useEffect, useState } from 'react'
import { ArrowDownToLine, FolderOpen, Keyboard, RefreshCw } from 'lucide-react'
import { useUser } from '../store/user'
import { useLibrary } from '../store/library'
import { useUi } from '../store/ui'
import { engine } from '../audio/engine'
import { saveNow } from '../store/persist'
import { checkUpdates, useUpdate } from '../store/update'
import { fmtDuration, fmtSize, nTracks } from '../lib/format'
import type { Settings } from '../../../shared/types'

const ACCENTS = ['#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#a3a3a3']

function Toggle({ k, label, desc }: { k: keyof Settings; label: string; desc?: string }): React.JSX.Element {
  const v = useUser((s) => s.settings[k]) as boolean
  return (
    <label className="setting">
      <div className="setting-text">
        <span>{label}</span>
        {desc && <small>{desc}</small>}
      </div>
      <span className="switch">
        <input type="checkbox" checked={v} onChange={(e) => useUser.getState().setSettings({ [k]: e.target.checked } as Partial<Settings>)} />
        <span />
      </span>
    </label>
  )
}

/** GPU rendering only changes on restart: offer one when the switch differs from what's running */
function GpuSetting(): React.JSX.Element {
  const [active, setActive] = useState<boolean | null>(null)
  useEffect(() => {
    void window.rip.gpuActive().then(setActive)
  }, [])
  const wanted = useUser((s) => s.settings.gpu)
  return (
    <>
      <Toggle
        k="gpu"
        label="Аппаратное ускорение"
        desc="Выключите, если игры подтормаживают, когда мини-плеер открыт поверх них: плеер перестанет занимать видеокарту. Основное окно с визуализатором при этом сильнее нагружает процессор, визуализатор лучше тоже выключить."
      />
      {active !== null && active !== wanted && (
        <div className="setting">
          <div className="setting-text">
            <span>Нужен перезапуск</span>
            <small>Ускорение {wanted ? 'включится' : 'выключится'} после перезапуска плеера. Очередь и позиция в треке сохранятся.</small>
          </div>
          <button
            className="btn"
            onClick={() => {
              saveNow()
              window.setTimeout(() => window.rip.relaunch(), 300)
            }}
          >
            <RefreshCw size={15} /> Перезапустить
          </button>
        </div>
      )}
    </>
  )
}

function updateText(s: ReturnType<typeof useUpdate.getState>['status']): string {
  if (!s) return ''
  switch (s.state) {
    case 'unsupported':
      return 'Обновления работают только в установленной версии'
    case 'checking':
      return 'Проверка…'
    case 'none':
      return `Установлена последняя версия ${s.current}`
    case 'available':
      return `Вышла версия ${s.version}. Portable-версия не обновляется сама: скачайте новую со страницы релиза`
    case 'downloading':
      return `Скачивается версия ${s.version}… ${s.percent ?? 0}%`
    case 'ready':
      return `Версия ${s.version} скачана и установится при выходе из плеера, или сразу по кнопке`
    case 'error':
      return `Не удалось проверить: ${s.error ?? 'нет связи с GitHub'}`
    default:
      return `Версия ${s.current}`
  }
}

function UpdateSetting(): React.JSX.Element {
  const s = useUpdate((st) => st.status)
  const busy = s?.state === 'checking' || s?.state === 'downloading'
  return (
    <>
      <Toggle
        k="autoUpdate"
        label="Обновлять автоматически"
        desc="Плеер сам проверяет новые версии на GitHub, скачивает их в фоне и ставит при выходе. Ярлыки и настройки остаются на месте."
      />
      <div className="setting">
        <div className="setting-text">
          <span>riplayer {__APP_VERSION__}</span>
          <small>{updateText(s)}</small>
        </div>
        {s?.state === 'ready' ? (
          <button
            className="btn primary"
            onClick={() => {
              saveNow()
              window.setTimeout(() => window.rip.installUpdate(), 300)
            }}
          >
            <ArrowDownToLine size={15} /> Перезапустить и обновить
          </button>
        ) : s?.state === 'available' && s.url ? (
          <button className="btn" onClick={() => void window.rip.openExternal(s.url!)}>
            <ArrowDownToLine size={15} /> Открыть релиз
          </button>
        ) : (
          <button className="btn ghost" disabled={!s || s.state === 'unsupported' || busy} onClick={() => void checkUpdates()}>
            <RefreshCw size={15} /> Проверить
          </button>
        )}
      </div>
    </>
  )
}

export function SettingsView(): React.JSX.Element {
  const s = useUser((st) => st.settings)
  const set = useUser.getState().setSettings
  const lib = useLibrary()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    const load = (): void => {
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then((d) => setDevices(d.filter((x) => x.kind === 'audiooutput' && x.deviceId !== 'default' && x.deviceId !== 'communications')))
    }
    load()
    navigator.mediaDevices?.addEventListener('devicechange', load)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', load)
  }, [])

  const choose = async (): Promise<void> => {
    const p = await window.rip.chooseFolder()
    if (p) {
      set({ libraryPath: p })
      useUi.getState().toast('Папка библиотеки изменена — сканирую…')
    }
  }

  return (
    <div className="page padded settings">
      <div className="page-title">
        <h1>Настройки</h1>
      </div>

      <section className="settings-group">
        <h2>Библиотека</h2>
        <div className="setting">
          <div className="setting-text">
            <span>Папка с музыкой</span>
            <small className="path">{s.libraryPath}</small>
          </div>
          <div className="row-gap">
            <button className="btn ghost" onClick={() => void window.rip.openLibrary()}>
              <FolderOpen size={15} /> Открыть
            </button>
            <button className="btn ghost" onClick={() => void choose()}>
              Изменить…
            </button>
          </div>
        </div>
        <div className="setting">
          <div className="setting-text">
            <span>
              {lib.artists.length} исполнителей · {lib.albums.length} релизов · {nTracks(lib.tracks.length)}
            </span>
            <small>
              {fmtDuration(lib.totalDuration)} · {fmtSize(lib.totalSize)}
              {lib.duplicates > 0 && ` · скрыто дубликатов: ${lib.duplicates}`}. Плеер следит за папкой и подхватывает изменения сам.
            </small>
          </div>
          <div className="row-gap">
            <button className="btn ghost" disabled={lib.progress.phase !== 'idle'} onClick={() => void window.rip.rescan(false)}>
              <RefreshCw size={15} className={lib.progress.phase !== 'idle' ? 'spin' : ''} /> Обновить
            </button>
            <button
              className="btn ghost"
              disabled={lib.progress.phase !== 'idle'}
              onClick={() => void window.rip.rescan(true)}
              title="Перечитать теги всех файлов"
            >
              Пересканировать всё
            </button>
          </div>
        </div>
        <Toggle k="hideDuplicates" label="Скрывать дубликаты" desc="Если один и тот же трек лежит в разных форматах (например, MP3 и FLAC), показывать только версию лучшего качества" />
      </section>

      <section className="settings-group">
        <h2>Воспроизведение</h2>
        <div className="setting">
          <div className="setting-text">
            <span>Плавный переход между треками</span>
            <small>{s.crossfade ? `Кроссфейд ${s.crossfade} с` : 'Выключен'}</small>
          </div>
          <input
            type="range"
            className="range"
            min={0}
            max={12}
            step={1}
            value={s.crossfade}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10)
              set({ crossfade: v })
              engine.crossfade = v
            }}
          />
        </div>
        <Toggle k="gapless" label="Без пауз между треками" desc="Заранее подгружать следующий трек (gapless), когда кроссфейд выключен" />
        <Toggle k="normalize" label="Выравнивание громкости" desc="Мягкий компрессор, чтобы тихие и громкие треки звучали ровнее" />
        <Toggle k="resumePlayback" label="Продолжать с того же места" desc="При запуске восстанавливать очередь и позицию" />
        <div className="setting">
          <div className="setting-text">
            <span>Устройство вывода</span>
            <small>Куда выводить звук</small>
          </div>
          <select
            className="select"
            value={s.outputDevice}
            onChange={async (e) => {
              const ok = await engine.setOutputDevice(e.target.value)
              if (ok) set({ outputDevice: e.target.value })
              else useUi.getState().toast('Не удалось переключить устройство', 'error')
            }}
          >
            <option value="default">Системное по умолчанию</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || 'Устройство'}
              </option>
            ))}
          </select>
        </div>
        <div className="setting">
          <div className="setting-text">
            <span>Эквалайзер</span>
            <small>10 полос, пресеты, предусилитель</small>
          </div>
          <button className="btn ghost" onClick={() => useUi.getState().setEqOpen(true)}>
            Открыть
          </button>
        </div>
      </section>

      <section className="settings-group">
        <h2>Внешний вид</h2>
        <div className="setting">
          <div className="setting-text">
            <span>Цвет акцента</span>
            <small>{s.accentMode === 'auto' ? 'Подстраивается под обложку текущего трека' : 'Фиксированный'}</small>
          </div>
          <div className="swatches">
            <button className={`swatch auto ${s.accentMode === 'auto' ? 'on' : ''}`} title="Под обложку" onClick={() => set({ accentMode: 'auto' })}>
              A
            </button>
            {ACCENTS.map((c) => (
              <button
                key={c}
                className={`swatch ${s.accentMode === 'fixed' && s.accentColor === c ? 'on' : ''}`}
                style={{ background: c }}
                onClick={() => set({ accentMode: 'fixed', accentColor: c })}
              />
            ))}
          </div>
        </div>
        <Toggle k="visualizer" label="Визуализатор спектра" desc="Анимированный спектр в нижней панели и полноэкранном плеере" />
        <Toggle k="reduceMotion" label="Меньше анимаций" />
      </section>

      <section className="settings-group">
        <h2>Discord</h2>
        <Toggle
          k="discordRpc"
          label="Статус в Discord"
          desc="Показывать в профиле Discord, что вы слушаете: трек, исполнителя, альбом и прогресс. Работает с запущенным приложением Discord, подключается само. Также переключается кнопкой с логотипом Discord в нижней панели."
        />
        <Toggle
          k="discordCovers"
          label="Обложки в статусе Discord"
          desc="Discord показывает только картинки из интернета, поэтому обложка альбома ищется в Deezer и iTunes по исполнителю, альбому и названию трека (отправляются только они). Если не нашлась — статус без обложки."
        />
      </section>

      <section className="settings-group">
        <h2>Тексты песен</h2>
        <Toggle
          k="onlineLyrics"
          label="Искать тексты в интернете"
          desc="Если в файле нет текста и рядом нет .lrc — искать синхронизированный текст на lrclib.net (отправляются только исполнитель, название, альбом и длительность)"
        />
      </section>

      <section className="settings-group">
        <h2>Окно</h2>
        <Toggle k="closeToTray" label="Сворачивать в трей при закрытии" desc="Музыка продолжит играть, управление — из значка в трее" />
        <Toggle k="miniOnTop" label="Мини-плеер поверх всех окон" />
        <Toggle
          k="miniGameMode"
          label="Игровой режим мини-плеера"
          desc="Текст переключается без анимации, прогресс обновляется раз в 5 секунд, без счётчика времени: окно поверх игры перерисовывается как можно реже. Переключается и кнопкой с геймпадом в самом мини-плеере."
        />
        <GpuSetting />
        <div className="setting">
          <div className="setting-text">
            <span>Горячие клавиши</span>
            <small>Медиаклавиши клавиатуры и оверлей Windows тоже работают</small>
          </div>
          <button className="btn ghost" onClick={() => useUi.getState().setModal({ type: 'shortcuts' })}>
            <Keyboard size={15} /> Показать
          </button>
        </div>
      </section>

      <section className="settings-group">
        <h2>Обновления</h2>
        <UpdateSetting />
      </section>

      <div className="about">
        <b>riplayer {__APP_VERSION__}</b> · Electron + React · данные хранятся локально
      </div>
    </div>
  )
}
