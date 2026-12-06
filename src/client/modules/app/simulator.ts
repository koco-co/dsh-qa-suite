/**
 * dsh-testpilot APP 环境与模拟器管理（Android 工具链探测与安装、系统镜像、AVD 与会话控制）。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import {
  DEVICE_STATE_CLASS,
  DEVICE_STATUS_LABEL,
  type AndroidAvdView,
  type AndroidAvdsCatalogView,
  type AndroidDeviceProfileView,
  type AndroidImageJobView,
  type AndroidImagesCatalogView,
  type AndroidJavaCandidate,
  type AndroidJobView,
  type AndroidSessionJobView,
  type AndroidSessionView,
  type AndroidSystemImageView,
  type AndroidToolchainView,
  type DeviceItem,
  type EnvironmentItem,
} from './types.js'

export function createAppSimulatorSection(kit: ClientKit) {
  const {
    h,
    useState,
    useEffect,
    useCallback,
    call,
    useLoad,
    usePageAction,
    requestPageAction,
    navigateWorkbench,
    startTestModeAiTask,
    qaConfirm,
    nowText,
    formatMs,
    Badge,
    QaButton,
    QaSeg,
    QaSelect,
    QaModal,
    QaInfoTip,
    QaNavButton,
    QuickStartGrid,
    PageHead,
    ErrorBanner,
    Drawer,
    DrawerSection,
    Empty,
    Field,
    StatCard,
    RunCancelButton,
  } = kit

  /**
   * 环境与模拟：汇总测试环境、已登记设备与 Android 运行环境；
   * #108 提供 JDK / cmdline-tools / platform-tools / emulator 探测与 SDK 一键引导安装。
   */
  function AppEnvSimulatorPage(): JSX.Element {
    const envs = useLoad<{ items: EnvironmentItem[] }>(() => call('/qa/api/environments'), [])
    const devices = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const toolchain = useLoad<{ toolchain: AndroidToolchainView }>(() => call('/qa/api/android/toolchain'), [])
    const envItems = envs.data?.items ?? []
    const deviceItems = devices.data?.items ?? []
    const onlineDevices = deviceItems.filter((item) => item.status === 'online').length
    const info = toolchain.data?.toolchain ?? null
    const [licenseOpen, setLicenseOpen] = useState(false)
    const [licenseChecked, setLicenseChecked] = useState(false)
    const [installing, setInstalling] = useState(false)
    const [installError, setInstallError] = useState('')
    const [job, setJob] = useState<AndroidJobView | null>(null)
    const [jobOpen, setJobOpen] = useState(false)
    const [guideOpen, setGuideOpen] = useState(false)
    const [prefBusy, setPrefBusy] = useState('')
    const ready = info !== null && Boolean(info.sdk.sdkmanager && info.sdk.platformTools && info.sdk.emulator)
    const javaReady = info !== null && info.java.available && info.java.compatible
    const jobTerminal = job !== null && (job.status === 'succeeded' || job.status === 'failed' || job.status === 'canceled')

    // #109：Android 系统镜像目录（稳定渠道），下载任务沿用 #108 的 job 模型。
    const images = useLoad<{ images: AndroidImagesCatalogView }>(() => call('/qa/api/android/images'), [])
    const catalog = images.data?.images ?? null
    const imageItems = catalog === null ? [] : catalog.installed.concat(catalog.available)
    const [imageTab, setImageTab] = useState<'available' | 'installed' | 'all'>('available')
    const [imageQuery, setImageQuery] = useState('')
    const [imageInstallTarget, setImageInstallTarget] = useState<AndroidSystemImageView | null>(null)
    const [imageLicenseChecked, setImageLicenseChecked] = useState(false)
    const [imageStartError, setImageStartError] = useState('')
    const [imageStarting, setImageStarting] = useState(false)
    const [imageJob, setImageJob] = useState<AndroidImageJobView | null>(null)
    const [imageJobOpen, setImageJobOpen] = useState(false)
    const [imageDetail, setImageDetail] = useState<AndroidSystemImageView | null>(null)
    const [imageBusy, setImageBusy] = useState('')
    const [imageError, setImageError] = useState('')
    const [imageNotice, setImageNotice] = useState('')

    useEffect(() => {
      if (!imageJob) return
      const jobId = imageJob.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidImageJobView }
          if (cancelled) return
          setImageJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            images.reload()
            setImageTab('installed')
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免镜像状态卡在「下载中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [imageJob?.id])

    useEffect(() => {
      if (!job) return
      const jobId = job.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidJobView }
          if (cancelled) return
          setJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            toolchain.reload()
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免任务状态卡在「安装中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [job?.id])

    const jobStatusLabel = (status: string): string => status === 'succeeded' ? '已完成' : status === 'failed' ? '安装失败' : status === 'canceled' ? '已取消' : status === 'running' ? '安装中' : '等待开始'
    const stageLabel = (status: string): string => status === 'done' ? '完成' : status === 'active' ? '进行中' : status === 'failed' ? '失败' : '等待'
    const stageTone = (status: string): string => status === 'done' ? 'qa-badge-confirmed' : status === 'active' ? 'qa-badge-running' : status === 'failed' ? 'qa-badge-failed' : 'qa-badge-draft'
    const capabilityLabel = info === null ? (toolchain.loading ? '检测中' : '未接入') : ready ? '已就绪' : javaReady ? '待安装组件' : '待配置 JDK'
    const capabilityHint = ready ? 'cmdline-tools、platform-tools 与 emulator 均已可用' : javaReady ? 'JDK 已就绪，待安装 Android 命令行工具与模拟器' : '需要 JDK 17 及以上版本才能安装 Android 工具链'

    const copyText = (text: string): void => {
      void navigator.clipboard?.writeText(text)
    }

    const openInstall = (): void => {
      setInstallError('')
      setLicenseChecked(false)
      setLicenseOpen(true)
    }

    const startInstall = async (): Promise<void> => {
      setInstalling(true)
      setInstallError('')
      try {
        const created = (await call('/qa/api/android/sdk/bootstrap', { method: 'POST', body: JSON.stringify({ acceptLicense: true }) })) as { job: AndroidJobView }
        setJob(created.job)
        setLicenseOpen(false)
        setLicenseChecked(false)
        setJobOpen(true)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
        setLicenseOpen(false)
      } finally {
        setInstalling(false)
      }
    }

    const cancelInstall = async (): Promise<void> => {
      if (!job) return
      try {
        const next = (await call('/qa/api/android/jobs/' + job.id + '/cancel', { method: 'POST' })) as { job: AndroidJobView }
        setJob(next.job)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    const useJava = async (candidate: AndroidJavaCandidate): Promise<void> => {
      setPrefBusy(candidate.path)
      setInstallError('')
      try {
        await call('/qa/api/android/toolchain/preferences', { method: 'POST', body: JSON.stringify({ javaPath: candidate.path }) })
        toolchain.reload()
        setGuideOpen(false)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setPrefBusy('')
      }
    }

    // #109：系统镜像交互（下载任务、删除保护、磁盘余量提示）。
    const imageJobActive = imageJob !== null && (imageJob.status === 'pending' || imageJob.status === 'running')
    const formatBytes = (bytes: number | null): string => {
      if (bytes === null || !Number.isFinite(bytes)) return '未知'
      if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB'
      return Math.max(1, Math.round(bytes / 1024 / 1024)) + ' MB'
    }
    const freeDiskText = catalog !== null && catalog.disk.freeBytes !== null ? formatBytes(catalog.disk.freeBytes) : '未知'
    const imageTagLabel = (tag: string): string => tag === 'google_apis' ? 'Google APIs' : tag === 'google_apis_playstore' ? 'Google Play' : tag === 'default' ? '默认镜像' : tag
    const visibleImages = imageItems.filter((image) => {
      if (imageTab === 'available' && image.installed) return false
      if (imageTab === 'installed' && !image.installed) return false
      const keyword = imageQuery.trim().toLowerCase()
      if (keyword === '') return true
      return image.displayName.toLowerCase().includes(keyword)
        || String(image.apiLevel) === keyword
        || ('android-' + image.apiLevel).includes(keyword)
        || image.tag.includes(keyword)
    })
    const openImageInstall = (image: AndroidSystemImageView): void => {
      setImageStartError('')
      setImageLicenseChecked(false)
      setImageInstallTarget(image)
    }
    const startImageInstall = async (): Promise<void> => {
      if (!imageInstallTarget) return
      setImageStarting(true)
      setImageStartError('')
      try {
        const created = (await call('/qa/api/android/images/' + encodeURIComponent(imageInstallTarget.id) + '/install', { method: 'POST' })) as { job: AndroidImageJobView }
        setImageJob(created.job)
        setImageJobOpen(true)
        setImageInstallTarget(null)
        setImageLicenseChecked(false)
        setImageError('')
        setImageNotice('已开始下载 ' + created.job.imageId + '，可在行内查看进度或打开日志。')
      } catch (cause) {
        setImageStartError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageStarting(false)
      }
    }
    const cancelImageJob = async (): Promise<void> => {
      if (!imageJob) return
      setImageBusy(imageJob.id)
      try {
        const next = (await call('/qa/api/android/jobs/' + imageJob.id + '/cancel', { method: 'POST' })) as { job: AndroidImageJobView }
        setImageJob(next.job)
      } catch (cause) {
        setImageError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageBusy('')
      }
    }
    const removeImage = async (image: AndroidSystemImageView): Promise<void> => {
      const confirmed = await qaConfirm(
        '删除系统镜像「' + image.displayName + '」' + (image.sizeBytes === null ? '' : '将释放约 ' + formatBytes(image.sizeBytes)) + '，删除后需重新下载，且不可恢复。',
        { title: '删除系统镜像', confirmLabel: '删除', danger: true },
      )
      if (!confirmed) return
      setImageBusy(image.id)
      setImageError('')
      setImageNotice('')
      try {
        const result = (await call('/qa/api/android/images/' + encodeURIComponent(image.id), { method: 'DELETE' })) as { result: { freedBytes: number } }
        setImageNotice('已删除 ' + image.displayName + '，释放 ' + formatBytes(result.result.freedBytes) + '。')
        setImageDetail(null)
        images.reload()
      } catch (cause) {
        setImageError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageBusy('')
      }
    }

    // #110：Android 虚拟设备（AVD）创建、改名、删除与默认设备选择。
    const avds = useLoad<{ avds: AndroidAvdsCatalogView }>(() => call('/qa/api/android/avds'), [])
    const avdCatalog = avds.data?.avds ?? null
    const avdItems = avdCatalog === null ? [] : avdCatalog.avds
    const installedImageItems = catalog === null ? [] : catalog.installed
    const [avdTab, setAvdTab] = useState<'all' | 'running' | 'studio'>('all')
    const [avdQuery, setAvdQuery] = useState('')
    const [avdCreateOpen, setAvdCreateOpen] = useState(false)
    const [avdCreateStep, setAvdCreateStep] = useState(0)
    const [avdName, setAvdName] = useState('')
    const [avdImageId, setAvdImageId] = useState('')
    const [avdProfile, setAvdProfile] = useState('')
    const [avdRam, setAvdRam] = useState(4096)
    const [avdDisk, setAvdDisk] = useState(4)
    const [avdProfiles, setAvdProfiles] = useState<AndroidDeviceProfileView[]>([])
    const [avdFormError, setAvdFormError] = useState('')
    const [avdBusy, setAvdBusy] = useState('')
    const [avdError, setAvdError] = useState('')
    const [avdNotice, setAvdNotice] = useState('')
    const [avdRenameTarget, setAvdRenameTarget] = useState<AndroidAvdView | null>(null)
    const [avdRenameName, setAvdRenameName] = useState('')

    // #111：AVD 启动/停止会话（任务进度、adb 连接状态、启动日志）。
    const sessions = useLoad<{ sessions: AndroidSessionView[] }>(() => call('/qa/api/android/sessions'), [])
    const sessionItems = sessions.data?.sessions ?? []
    const [avdJob, setAvdJob] = useState<AndroidSessionJobView | null>(null)
    const [avdJobOpen, setAvdJobOpen] = useState(false)
    const [avdLogTarget, setAvdLogTarget] = useState<{ name: string; path: string; tail: string } | null>(null)
    const [avdLogBusy, setAvdLogBusy] = useState('')

    useEffect(() => {
      if (!avdJob) return
      const jobId = avdJob.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidSessionJobView }
          if (cancelled) return
          setAvdJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            reloadAvdSources()
            sessions.reload()
            const serial = next.job.result === null ? '' : next.job.result.serial
            setAvdNotice('虚拟设备「' + next.job.avdName + '」已启动' + (serial === '' ? '' : '：' + serial) + '，可在「模拟器与设备」中查看连接状态。')
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            reloadAvdSources()
            sessions.reload()
            if (next.job.status === 'failed') setAvdError(next.job.error === null || next.job.error === '' ? (next.job.message || '启动失败，请查看日志。') : next.job.error)
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免启动状态卡在「启动中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [avdJob?.id])

    const avdNamePattern = /^[A-Za-z0-9._-]{1,48}$/
    const avdSourceLabel = (source: string): string => source === 'android-studio' ? 'Android Studio' : '本插件'
    const avdImageLabel = (avd: AndroidAvdView): string => {
      if (avd.imageId === null) return '未配置镜像'
      const parts = avd.imageId.split(';')
      const tag = parts[2] ?? ''
      const abi = parts[3] ?? avd.abi ?? ''
      const target = avd.target === null ? '' : avd.target.replace('android-', 'API ') + ' · '
      return target + imageTagLabel(tag) + (abi === '' ? '' : ' · ' + abi)
    }
    const sessionFor = (name: string): AndroidSessionView | null => sessionItems.find((item) => item.name === name) ?? null
    const avdJobActive = avdJob !== null && (avdJob.status === 'pending' || avdJob.status === 'running')
    const sessionStateLabel = (session: AndroidSessionView): string => session.state === 'online' ? '已连接' : session.state === 'orphan' ? '孤儿进程' : session.state === 'offline' ? '已离线' : '等待开机'
    const sessionStateTone = (session: AndroidSessionView): string => session.state === 'online' ? 'qa-badge-confirmed' : session.state === 'orphan' ? 'qa-badge-failed' : session.state === 'offline' ? 'qa-badge-draft' : 'qa-badge-running'
    const elapsedText = (ms: number | null): string => {
      if (ms === null) return '—'
      if (ms < 60_000) return Math.max(1, Math.round(ms / 1000)) + ' 秒'
      return Math.floor(ms / 60_000) + ' 分 ' + Math.round((ms % 60_000) / 1000) + ' 秒'
    }
    const avdRuntimeLabel = (avd: AndroidAvdView): string => {
      const session = sessionFor(avd.name)
      if (avdJobActive && avdJob !== null && avdJob.avdName === avd.name) return avdJob.stage === 'booting' ? '等待开机' : '启动中'
      if (session !== null) return sessionStateLabel(session)
      return avd.running ? '运行中' : '已停止'
    }
    const avdRuntimeTone = (avd: AndroidAvdView): string => {
      const session = sessionFor(avd.name)
      if (avdJobActive && avdJob !== null && avdJob.avdName === avd.name) return 'qa-badge-running'
      if (session !== null) return sessionStateTone(session)
      return avd.running ? 'qa-badge-running' : 'qa-badge-draft'
    }
    const avdRunning = (avd: AndroidAvdView): boolean => avd.running || sessionFor(avd.name) !== null
    const avdSessionHint = (name: string): string | null => {
      const session = sessionFor(name)
      return session === null ? null : (session.serial ?? '—') + ' · ' + sessionStateLabel(session)
    }
    const visibleAvds = avdItems.filter((avd) => {
      if (avdTab === 'running' && !avd.running) return false
      if (avdTab === 'studio' && avd.source !== 'android-studio') return false
      const keyword = avdQuery.trim().toLowerCase()
      if (keyword === '') return true
      return avd.name.toLowerCase().includes(keyword)
        || (avd.imageId ?? '').toLowerCase().includes(keyword)
        || (avd.deviceProfile ?? '').toLowerCase().includes(keyword)
    })
    const avdNameError = (() => {
      const value = avdName.trim()
      if (value === '') return '请输入虚拟设备名称。'
      if (!avdNamePattern.test(value)) return '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'
      if (avdItems.some((item) => item.name.toLowerCase() === value.toLowerCase())) return '已存在同名虚拟设备「' + value + '」，请更换名称。'
      return ''
    })()
    const avdRenameError = (() => {
      if (avdRenameTarget === null) return ''
      const value = avdRenameName.trim()
      if (value === '') return '请输入新名称。'
      if (!avdNamePattern.test(value)) return '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'
      if (value !== avdRenameTarget.name && avdItems.some((item) => item.name.toLowerCase() === value.toLowerCase())) return '已存在同名虚拟设备「' + value + '」，请更换名称。'
      return ''
    })()
    const reloadAvdSources = (): void => {
      avds.reload()
      images.reload()
    }
    const openAvdCreate = (): void => {
      setAvdCreateOpen(true)
      setAvdCreateStep(0)
      setAvdName('')
      setAvdFormError('')
      setAvdImageId(installedImageItems.length > 0 ? installedImageItems[0].id : '')
      setAvdProfile('')
      setAvdRam(4096)
      setAvdDisk(4)
      void (async () => {
        try {
          const result = (await call('/qa/api/android/device-profiles')) as { profiles: AndroidDeviceProfileView[] }
          setAvdProfiles(result.profiles)
          const preferredProfile = result.profiles.find((profile) => profile.id === 'medium_phone') ?? result.profiles[0]
          setAvdProfile(preferredProfile === undefined ? '' : preferredProfile.id)
        } catch (cause) {
          setAvdFormError(cause instanceof Error ? cause.message : String(cause))
        }
      })()
    }
    const createAvd = async (): Promise<void> => {
      if (avdNameError !== '') {
        setAvdFormError(avdNameError)
        setAvdCreateStep(0)
        return
      }
      if (avdImageId === '') {
        setAvdFormError('请先安装至少一个 Android 系统镜像。')
        return
      }
      if (avdProfile === '') {
        setAvdFormError('请选择机型档案。')
        return
      }
      setAvdBusy('create')
      setAvdFormError('')
      try {
        const created = (await call('/qa/api/android/avds', { method: 'POST', body: JSON.stringify({ name: avdName.trim(), imageId: avdImageId, deviceProfile: avdProfile, ramMb: avdRam, diskGb: avdDisk }) })) as { avd: AndroidAvdView }
        setAvdCreateOpen(false)
        setAvdError('')
        setAvdNotice('已创建虚拟设备「' + created.avd.name + '」，可在列表中查看参数或设为当前工作区的默认设备。')
        reloadAvdSources()
      } catch (cause) {
        setAvdFormError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const submitAvdRename = async (): Promise<void> => {
      if (avdRenameTarget === null) return
      if (avdRenameError !== '') {
        setAvdError(avdRenameError)
        return
      }
      setAvdBusy('rename')
      setAvdError('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avdRenameTarget.name), { method: 'PATCH', body: JSON.stringify({ name: avdRenameName.trim() }) })
        setAvdNotice('已将虚拟设备「' + avdRenameTarget.name + '」改名为「' + avdRenameName.trim() + '」。')
        setAvdRenameTarget(null)
        reloadAvdSources()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const removeAvd = async (avd: AndroidAvdView): Promise<void> => {
      const confirmed = await qaConfirm(
        '删除虚拟设备「' + avd.name + '」会一并删除其数据分区（' + (avd.diskGb === null ? '未知大小' : avd.diskGb + ' GB') + '），删除后不可恢复' + (avd.source === 'android-studio' ? '，且会同时从 Android Studio 的设备列表中移除' : '') + '。',
        { title: '删除虚拟设备', confirmLabel: '删除', danger: true },
      )
      if (!confirmed) return
      setAvdBusy('remove')
      setAvdError('')
      setAvdNotice('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avd.name), { method: 'DELETE' })
        setAvdNotice('已删除虚拟设备「' + avd.name + '」，列表与磁盘目录已同步清理。')
        reloadAvdSources()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const setAvdDefault = async (avd: AndroidAvdView): Promise<void> => {
      setAvdBusy('default')
      setAvdError('')
      setAvdNotice('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avd.name) + '/default', { method: 'POST' })
        setAvdNotice('已将「' + avd.name + '」设为当前工作区的默认虚拟设备。')
        avds.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    // #111：启动 / 停止 AVD，轮询启动任务并通过 adb 确认开机完成。
    const startAvd = async (avd: AndroidAvdView): Promise<void> => {
      if (!ready) {
        setAvdError('启动虚拟设备需要 cmdline-tools、platform-tools 与 emulator，请先安装 Android 运行环境。')
        return
      }
      setAvdBusy('start:' + avd.name)
      setAvdError('')
      setAvdNotice('')
      try {
        const created = (await call('/qa/api/android/avds/' + encodeURIComponent(avd.name) + '/start', { method: 'POST' })) as { job: AndroidSessionJobView }
        setAvdJob(created.job)
        setAvdJobOpen(true)
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
        sessions.reload()
      } finally {
        setAvdBusy('')
      }
    }
    const stopAvd = async (name: string): Promise<void> => {
      const confirmed = await qaConfirm(
        '停止虚拟设备「' + name + '」会结束模拟器进程并清理 adb 会话，设备数据分区与已安装应用会保留。',
        { title: '停止虚拟设备', confirmLabel: '停止', danger: true },
      )
      if (!confirmed) return
      setAvdBusy('stop:' + name)
      setAvdError('')
      setAvdNotice('')
      try {
        const result = (await call('/qa/api/android/avds/' + encodeURIComponent(name) + '/stop', { method: 'POST' })) as { result: { stopped: boolean; forced: boolean; serial: string | null } }
        setAvdNotice(result.result.forced
          ? '已强制结束虚拟设备「' + name + '」的模拟器进程，adb 会话已清理。'
          : '已停止虚拟设备「' + name + '」，模拟器进程与 adb 会话已清理。')
        reloadAvdSources()
        sessions.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
        reloadAvdSources()
        sessions.reload()
      } finally {
        setAvdBusy('')
      }
    }
    const openAvdLog = async (name: string): Promise<void> => {
      setAvdLogBusy(name)
      try {
        const result = (await call('/qa/api/android/sessions/' + encodeURIComponent(name) + '/log')) as { path: string; tail: string }
        setAvdLogTarget({ name, path: result.path, tail: result.tail })
      } catch (cause) {
        if (avdJob !== null && avdJob.logPath !== null) {
          setAvdLogTarget({ name, path: avdJob.logPath, tail: avdJob.logs.join('\n') })
        } else {
          setAvdError(cause instanceof Error ? cause.message : String(cause))
        }
      } finally {
        setAvdLogBusy('')
      }
    }
    const cancelAvdJob = async (): Promise<void> => {
      if (!avdJob) return
      try {
        const next = (await call('/qa/api/android/jobs/' + avdJob.id + '/cancel', { method: 'POST' })) as { job: AndroidSessionJobView }
        setAvdJob(next.job)
        sessions.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    const rows: Array<{ key: string; label: string; value: string; status: string; tone: string; copy: string | null }> = info === null ? [] : [
      { key: 'java', label: 'Java 运行环境', value: info.java.available ? info.java.version + ' · ' + info.java.path : '未检测到 Java', status: info.java.available ? (info.java.compatible ? '可用' : '版本过低') : '缺失', tone: info.java.available && info.java.compatible ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: info.java.available ? info.java.path : null },
      { key: 'sdk', label: 'SDK 根目录', value: info.sdk.root, status: info.sdk.exists ? (info.sdk.managed ? '插件自管' : '复用已有') : '待创建', tone: info.sdk.exists ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: info.sdk.root },
      { key: 'cmdline-tools', label: 'cmdline-tools', value: info.sdk.sdkmanager ?? '未安装', status: info.sdk.sdkmanager ? '可用' : '缺失', tone: info.sdk.sdkmanager ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'platform-tools', label: 'platform-tools · adb', value: info.sdk.adb ?? '未安装', status: info.sdk.platformTools ? '可用' : '缺失', tone: info.sdk.platformTools ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'emulator', label: 'emulator', value: info.sdk.emulator ?? '未安装', status: info.sdk.emulator ? '可用' : '缺失', tone: info.sdk.emulator ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'scrcpy', label: 'scrcpy（投屏，供 #43 使用）', value: info.scrcpy.path ?? '未检测到', status: info.scrcpy.available ? '可用' : '缺失', tone: info.scrcpy.available ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
    ]

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: envs.error ?? devices.error ?? toolchain.error ?? (installError || null) }),
      h(PageHead, {
        title: '环境与模拟',
        subtitle: '汇总当前测试环境、已登记设备与 Android 运行环境；可在这里检测 JDK、Android SDK 与模拟器依赖，并一键引导安装官方命令行工具。',
        actions: h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { onClick: () => { toolchain.reload(); envs.reload(); devices.reload() } }, '刷新'),
          h(QaNavButton, { moduleId: 'api', pageId: 'environments' }, '去环境管理'),
          h(QaNavButton, { moduleId: 'app', pageId: 'devices', variant: 'primary' }, '去设备管理'),
        ),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '测试环境', value: String(envItems.length), hint: '来自接口自动化的环境配置' }),
        h(StatCard, { label: '已登记设备', value: String(deviceItems.length), hint: 'APP 设备清单' }),
        h(StatCard, { label: '在线设备', value: String(onlineDevices), hint: '状态为在线的设备' }),
        h(StatCard, { label: '运行环境能力', value: capabilityLabel, hint: capabilityHint }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '运行环境能力'),
          h('span', { className: 'qa-hint' }, info === null ? '正在探测本机 Android 工具链…' : 'SDK 位于 ' + info.sdk.root + ' · 平台 ' + info.platform + '/' + info.arch),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaButton, { size: 'sm', onClick: () => toolchain.reload() }, '刷新'),
            h(QaButton, { size: 'sm', variant: 'primary', disabled: ready || installing || (info !== null && !javaReady), title: ready ? 'Android 运行环境已就绪' : info !== null && !javaReady ? '需要先配置 JDK 17 及以上版本，请点「安装指引」' : '下载并安装 cmdline-tools、platform-tools 与 emulator', onClick: openInstall }, installing ? '安装中…' : '安装运行环境'),
            h(QaButton, { size: 'sm', onClick: () => setGuideOpen(true) }, '安装指引'),
          ),
          info !== null && !javaReady
            ? h('div', { className: 'qa-hint' }, '当前 Java 版本不满足 JDK 17 及以上要求，无法安装 Android 工具链；请点「安装指引」选择一个本机可用的 JDK，或安装 openjdk@21。')
            : null,
          info !== null && info.hints.length > 0 ? h('div', { className: 'qa-hint' }, '待处理：' + info.hints.join('；')) : null,
          installError && !licenseOpen && !jobOpen ? h('div', { className: 'qa-field-err' }, installError) : null,
          info === null
            ? h(Empty, { text: toolchain.loading ? '正在探测运行环境…' : '未能获取运行环境信息', hint: '点「刷新」重新探测。' })
            : h(
                'div',
                { className: 'qa-table-frame' },
                h(
                  'div',
                  { className: 'qa-table-scroll' },
                  h(
                    'table',
                    { className: 'qa-table' },
                    h('thead', null, h('tr', null, h('th', null, '能力项'), h('th', null, '检测结果'), h('th', null, '状态'))),
                    h(
                      'tbody',
                      null,
                      rows.map((row) =>
                        h(
                          'tr',
                          { key: row.key },
                          h('td', null, row.label),
                          h('td', { className: 'qa-mono', title: row.copy ? '点击复制路径' : undefined, style: { wordBreak: 'break-all', cursor: row.copy ? 'pointer' : undefined }, onClick: row.copy ? () => copyText(row.copy as string) : undefined }, row.value),
                          h('td', null, h('span', { className: 'qa-badge ' + row.tone }, row.status)),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel', id: 'qa-android-images' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, 'Android 系统镜像'),
          h('span', { className: 'qa-hint' }, catalog === null
            ? '正在读取镜像目录…'
            : '稳定渠道 · ' + catalog.abi + ' · 磁盘剩余 ' + freeDiskText + ' · 已安装 ' + catalog.installed.length + ' 个'),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaSeg, {
              value: imageTab,
              items: [
                { value: 'available', label: '可下载' },
                { value: 'installed', label: '已安装' },
                { value: 'all', label: '全部' },
              ],
              onChange: (value: 'available' | 'installed' | 'all') => setImageTab(value),
            }),
            h('input', {
              value: imageQuery,
              placeholder: '搜索 API 级别或镜像类型',
              style: { maxWidth: '240px' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setImageQuery(event.target.value),
            }),
            h(QaButton, { size: 'sm', onClick: () => images.reload() }, '刷新'),
          ),
          catalog !== null && catalog.hints.length > 0 ? h('div', { className: 'qa-hint' }, catalog.hints.join('；')) : null,
          imageNotice !== '' ? h('div', { className: 'qa-hint' }, imageNotice) : null,
          imageError !== '' ? h('div', { className: 'qa-field-err' }, imageError) : null,
          images.loading && catalog === null
            ? h(Empty, { text: '正在读取系统镜像目录…' })
            : catalog === null
              ? h(Empty, { text: '未能读取系统镜像目录', hint: '点「刷新」重试。' })
              : !catalog.sdkReady
                ? h(Empty, {
                    text: '尚未安装 Android 运行环境',
                    hint: '先安装 cmdline-tools、platform-tools 与 emulator，安装完成后回到本页下载系统镜像。',
                    action: h(QaButton, { size: 'sm', variant: 'primary', onClick: openInstall }, '先安装运行环境'),
                  })
                : visibleImages.length === 0
                  ? h(Empty, {
                      text: imageQuery.trim() !== '' ? '没有匹配的系统镜像' : '暂无可显示的系统镜像',
                      hint: imageQuery.trim() !== '' ? '尝试清空搜索关键词或切换筛选。' : '可点「刷新」重新拉取稳定渠道目录。',
                    })
                  : h(
                      'div',
                      { className: 'qa-table-frame' },
                      h(
                        'div',
                        { className: 'qa-table-scroll' },
                        h(
                          'table',
                          { className: 'qa-table' },
                          h('thead', null, h('tr', null, h('th', null, 'API'), h('th', null, '镜像类型'), h('th', null, 'ABI'), h('th', null, '占用'), h('th', null, '状态'), h('th', null, '操作'))),
                          h(
                            'tbody',
                            null,
                            visibleImages.map((image) => {
                              const rowBusy = imageJobActive && imageJob !== null && imageJob.imageId === image.id
                              const rowFailed = imageJob !== null && imageJob.imageId === image.id && imageJob.status === 'failed'
                              const usedBy = image.usedByAvds.length
                              return h(
                                'tr',
                                { key: image.id },
                                h('td', { className: 'qa-mono' }, 'API ' + image.apiLevel),
                                h('td', null, imageTagLabel(image.tag)),
                                h('td', { className: 'qa-mono' }, image.abi),
                                h('td', null, image.installed ? formatBytes(image.sizeBytes) : '按下载包计'),
                                h(
                                  'td',
                                  null,
                                  rowBusy && imageJob !== null
                                    ? h(
                                        'div',
                                        { style: { minWidth: '180px' } },
                                        h('div', { className: 'qa-progress-label' }, h('span', null, imageJob.message || '安装中'), h('span', { className: 'qa-mono' }, imageJob.percent + '%')),
                                        h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, imageJob.percent)) + '%' } })),
                                      )
                                    : rowFailed
                                      ? h('span', { className: 'qa-field-err' }, '安装失败')
                                      : h('span', { className: 'qa-badge ' + (image.installed ? 'qa-badge-confirmed' : 'qa-badge-draft') }, image.installed ? '已安装' : '可下载'),
                                ),
                                h(
                                  'td',
                                  null,
                                  h(
                                    'div',
                                    { className: 'qa-table-actions' },
                                    rowBusy && imageJob !== null
                                      ? h(QaButton, { size: 'sm', disabled: imageBusy === imageJob.id, onClick: () => { void cancelImageJob() } }, '取消')
                                      : image.installed
                                        ? h(
                                            'div',
                                            { className: 'qa-table-actions' },
                                            h(QaButton, { size: 'sm', onClick: () => setImageDetail(image) }, '详情'),
                                            h(QaButton, { size: 'sm', variant: 'danger', disabled: imageBusy === image.id || usedBy > 0, title: usedBy > 0 ? '该镜像正被虚拟设备使用，请先删除或改配这些设备：' + image.usedByAvds.join('、') : '删除该镜像并释放磁盘空间', onClick: () => { void removeImage(image) } }, '删除'),
                                          )
                                        : h(QaButton, { size: 'sm', variant: 'primary', onClick: () => openImageInstall(image) }, '下载'),
                                  ),
                                ),
                              )
                            }),
                          ),
                        ),
                      ),
                    ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '虚拟设备'),
          h('span', { className: 'qa-hint' }, avdCatalog === null
            ? '正在读取本机虚拟设备…'
            : '本机目录 ' + avdCatalog.avdHome + ' · 共 ' + avdItems.length + ' 个' + (avdCatalog.defaultAvd === null ? '' : ' · 默认 ' + avdCatalog.defaultAvd)),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaSeg, {
              value: avdTab,
              items: [
                { value: 'all', label: '全部' },
                { value: 'running', label: '运行中' },
                { value: 'studio', label: '来自 Android Studio' },
              ],
              onChange: (value: 'all' | 'running' | 'studio') => setAvdTab(value),
            }),
            h('input', {
              value: avdQuery,
              placeholder: '搜索名称、镜像或机型',
              style: { maxWidth: '240px' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdQuery(event.target.value),
            }),
            h(QaButton, { size: 'sm', onClick: reloadAvdSources }, '刷新'),
            h(QaButton, {
              size: 'sm',
              variant: 'primary',
              disabled: avdCatalog === null || !avdCatalog.sdkReady || installedImageItems.length === 0,
              title: avdCatalog !== null && !avdCatalog.sdkReady ? '请先安装 Android 运行环境' : installedImageItems.length === 0 ? '请先下载并安装系统镜像' : '创建虚拟设备',
              onClick: openAvdCreate,
            }, '创建虚拟设备'),
          ),
          avdCatalog !== null && avdCatalog.hints.length > 0 ? h('div', { className: 'qa-hint' }, avdCatalog.hints.join('；')) : null,
          avdNotice !== '' ? h('div', { className: 'qa-hint' }, avdNotice) : null,
          avdError !== '' ? h('div', { className: 'qa-field-err' }, avdError) : null,
          avds.loading && avdCatalog === null
            ? h(Empty, { text: '正在读取本机虚拟设备…' })
            : avdCatalog === null
              ? h(Empty, { text: '未能读取虚拟设备列表', hint: '点「刷新」重试。' })
              : !avdCatalog.sdkReady
                ? h(Empty, {
                    text: '尚未安装 Android 运行环境',
                    hint: '创建虚拟设备需要 avdmanager 与 emulator，请先安装运行环境。',
                    action: h(QaButton, { size: 'sm', variant: 'primary', onClick: openInstall }, '先安装运行环境'),
                  })
                : installedImageItems.length === 0
                  ? h(Empty, {
                      text: '还没有已安装的系统镜像',
                      hint: '虚拟设备必须基于已下载的系统镜像创建；请先在「Android 系统镜像」面板下载并安装镜像。',
                      action: h(QaButton, {
                        size: 'sm',
                        variant: 'primary',
                        onClick: () => document.getElementById('qa-android-images')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                      }, '去下载系统镜像'),
                    })
                  : visibleAvds.length === 0
                    ? h(Empty, {
                        text: avdQuery.trim() !== '' ? '没有匹配的虚拟设备' : avdTab === 'running' ? '当前没有运行中的虚拟设备' : avdTab === 'studio' ? '没有来自 Android Studio 的虚拟设备' : '还没有虚拟设备',
                        hint: avdQuery.trim() !== '' ? '尝试清空搜索关键词或切换筛选。' : '点「创建虚拟设备」按向导创建第一个虚拟设备。',
                      })
                    : h(
                        'div',
                        { className: 'qa-table-frame' },
                        h(
                          'div',
                          { className: 'qa-table-scroll' },
                          h(
                            'table',
                            { className: 'qa-table' },
                            h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '镜像'), h('th', null, '机型'), h('th', null, '内存 / 磁盘'), h('th', null, '来源'), h('th', null, '状态'), h('th', null, '操作'))),
                            h(
                              'tbody',
                              null,
                              visibleAvds.map((avd) =>
                                h(
                                  'tr',
                                  { key: avd.name },
                                  h(
                                    'td',
                                    null,
                                    h('div', { className: 'qa-row', style: { flexWrap: 'wrap' } },
                                      h('span', { className: 'qa-mono' }, avd.name),
                                      avd.isDefault ? h('span', { className: 'qa-badge qa-badge-confirmed' }, '默认') : null,
                                    ),
                                    h('div', { className: 'qa-hint qa-ellipsis', title: avd.path }, avd.path),
                                    avdSessionHint(avd.name) === null ? null : h('div', { className: 'qa-hint qa-mono' }, avdSessionHint(avd.name)),
                                  ),
                                  h('td', { title: avd.imageId ?? undefined }, avdImageLabel(avd)),
                                  h('td', { className: 'qa-mono' }, avd.deviceProfile ?? '—'),
                                  h('td', { className: 'qa-mono' }, (avd.ramMb === null ? '—' : avd.ramMb + ' MB') + ' / ' + (avd.diskGb === null ? '—' : avd.diskGb + ' GB')),
                                  h('td', null, h('span', { className: 'qa-badge ' + (avd.source === 'plugin' ? 'qa-badge-draft' : 'qa-badge-confirmed') }, avdSourceLabel(avd.source))),
                                  h('td', null,
                                    h('span', { className: 'qa-badge ' + avdRuntimeTone(avd) }, avdRuntimeLabel(avd)),
                                    avdJobActive && avdJob !== null && avdJob.avdName === avd.name && avdJob.stage === 'booting'
                                      ? h('div', { className: 'qa-hint qa-mono' }, avdJob.percent + '%')
                                      : null,
                                  ),
                                  h(
                                    'td',
                                    null,
                                    h(
                                      'div',
                                      { className: 'qa-table-actions' },
                                      avdRunning(avd)
                                        ? h(QaButton, {
                                            size: 'sm',
                                            variant: 'danger',
                                            disabled: avdBusy !== '' || (avdJobActive && avdJob !== null && avdJob.avdName === avd.name),
                                            title: '停止该虚拟设备并清理 adb 会话',
                                            onClick: () => { void stopAvd(avd.name) },
                                          }, '停止')
                                        : h(QaButton, {
                                            size: 'sm',
                                            variant: 'primary',
                                            disabled: avdBusy !== '' || !ready,
                                            title: ready ? '启动该虚拟设备并等待开机完成' : '请先安装 Android 运行环境',
                                            onClick: () => { void startAvd(avd) },
                                          }, avdJobActive && avdJob !== null && avdJob.avdName === avd.name ? '启动中…' : '启动'),
                                      h(QaButton, {
                                        size: 'sm',
                                        disabled: avdLogBusy === avd.name,
                                        title: '查看该虚拟设备最近一次启动日志',
                                        onClick: () => { void openAvdLog(avd.name) },
                                      }, avdLogBusy === avd.name ? '日志…' : '日志'),
                                      avd.isDefault
                                        ? null
                                        : h(QaButton, { size: 'sm', disabled: avdBusy !== '', onClick: () => { void setAvdDefault(avd) } }, '设为默认'),
                                      h(QaButton, {
                                        size: 'sm',
                                        disabled: avdRunning(avd) || avdBusy !== '',
                                        title: avdRunning(avd) ? '虚拟设备运行中，请先停止后再改名' : '重命名该虚拟设备',
                                        onClick: () => { setAvdError(''); setAvdRenameName(avd.name); setAvdRenameTarget(avd) },
                                      }, '改名'),
                                      h(QaButton, {
                                        size: 'sm',
                                        variant: 'danger',
                                        disabled: avdRunning(avd) || avdBusy !== '',
                                        title: avdRunning(avd) ? '虚拟设备运行中，请先停止后再删除' : '删除该虚拟设备及其数据分区',
                                        onClick: () => { void removeAvd(avd) },
                                      }, '删除'),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '测试环境'), h('span', { className: 'qa-hint' }, `${envItems.length} 个环境`)),
        envs.loading
          ? h(Empty, { text: '加载中…' })
          : envItems.length === 0
            ? h(Empty, {
                text: '还没有配置测试环境',
                hint: '测试环境由接口自动化模块统一维护；配置 Base URL 与变量后，APP 用例可在该环境上执行。',
                action: h(QaNavButton, { moduleId: 'api', pageId: 'environments', variant: 'primary' }, '去环境管理'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, 'Base URL'), h('th', null, '变量'), h('th', null, '更新时间'))),
                h(
                  'tbody',
                  null,
                  envItems.map((env) =>
                    h(
                      'tr',
                      { key: env.id },
                      h('td', { className: 'qa-mono' }, env.id),
                      h('td', { className: 'qa-ellipsis', title: env.name }, env.name),
                      h('td', { className: 'qa-mono qa-ellipsis', title: env.baseUrl }, env.baseUrl || '—'),
                      h('td', { className: 'qa-mono' }, `${env.variables.length} 项`),
                      h('td', { className: 'qa-hint' }, nowText(env.updatedAt)),
                    ),
                  ),
                ),
              ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模拟器与设备'), h('span', { className: 'qa-hint' }, deviceItems.length + ' 台已登记 · ' + sessionItems.length + ' 台模拟器运行中')),
        devices.loading && sessionItems.length === 0
          ? h(Empty, { text: '加载中…' })
          : deviceItems.length === 0 && sessionItems.length === 0
            ? h(Empty, {
                text: '还没有登记移动设备，也没有运行中的模拟器',
                hint: '先到设备管理检测 adb 环境或手动登记设备；也可以在虚拟设备列表中点「启动」，开机后会自动出现在这里。',
                action: h(QaNavButton, { moduleId: 'app', pageId: 'devices', variant: 'primary' }, '去设备管理'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '平台'), h('th', null, '序列号'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  deviceItems.map((device) =>
                    h(
                      'tr',
                      { key: device.id },
                      h('td', { className: 'qa-ellipsis', title: device.name }, device.name),
                      h('td', null, device.platform === 'ios' ? 'iOS' : 'Android'),
                      h('td', { className: 'qa-mono' }, device.serial || '—'),
                      h('td', null, h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[device.status] ?? 'qa-badge-draft') }, DEVICE_STATUS_LABEL[device.status] ?? device.status)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(
                            QaButton,
                            { size: 'sm', onClick: () => requestPageAction('app', 'device-workbench', 'select-device', { deviceId: device.id }) },
                            '在工作台使用',
                          ),
                        ),
                      ),
                    ),
                  ),
                  sessionItems.map((session) =>
                    h(
                      'tr',
                      { key: 'session:' + session.name },
                      h('td', null,
                        h('div', { className: 'qa-row', style: { flexWrap: 'wrap' } },
                          h('span', null, session.name),
                          h('span', { className: 'qa-badge qa-badge-draft' }, '模拟器'),
                        ),
                        h('div', { className: 'qa-hint' }, '临时设备 · 未登记'),
                      ),
                      h('td', null, 'Android'),
                      h('td', { className: 'qa-mono' }, session.serial ?? '—'),
                      h('td', null,
                        h('span', { className: 'qa-badge ' + sessionStateTone(session) }, '模拟器 · ' + sessionStateLabel(session)),
                        session.warning === null ? null : h('div', { className: 'qa-hint' }, session.warning),
                      ),
                      h('td', null,
                        h('div', { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', disabled: session.serial === null, onClick: () => requestPageAction('app', 'device-workbench', 'select-device', { emulatorSerial: session.serial ?? '' }) }, '在工作台使用'),
                          h(QaButton, { size: 'sm', variant: 'danger', disabled: avdBusy !== '', onClick: () => { void stopAvd(session.name) } }, '停止'),
                          h(QaButton, { size: 'sm', disabled: avdLogBusy === session.name, onClick: () => { void openAvdLog(session.name) } }, '日志'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模拟器运行会话'), h('span', { className: 'qa-hint' }, sessionItems.length === 0 ? '暂无运行中的模拟器' : sessionItems.length + ' 台模拟器进程')),
        sessions.loading && sessionItems.length === 0
          ? h(Empty, { text: '加载中…' })
          : sessionItems.length === 0
            ? h(Empty, {
                text: '当前没有运行中的模拟器',
                hint: '在上方虚拟设备列表中点「启动」，开机完成后会在这里显示 adb 连接状态、启动耗时与日志入口。',
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '序列号'), h('th', null, '状态'), h('th', null, '启动耗时'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  sessionItems.map((session) =>
                    h(
                      'tr',
                      { key: 'live:' + session.name },
                      h('td', null,
                        h('span', { className: 'qa-mono' }, session.name),
                        session.warning === null ? null : h('div', { className: 'qa-hint' }, session.warning),
                      ),
                      h('td', { className: 'qa-mono' }, session.serial ?? '—'),
                      h('td', null, h('span', { className: 'qa-badge ' + sessionStateTone(session) }, sessionStateLabel(session))),
                      h('td', { className: 'qa-mono' }, elapsedText(session.elapsedMs)),
                      h('td', null,
                        h('div', { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', disabled: avdLogBusy === session.name, onClick: () => { void openAvdLog(session.name) } }, '日志'),
                          h(QaButton, { size: 'sm', variant: 'danger', disabled: avdBusy !== '', onClick: () => { void stopAvd(session.name) } }, session.state === 'orphan' ? '强制结束' : '停止'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      licenseOpen
        ? h(
            QaModal,
            {
              title: '安装 Android 运行环境',
              description: '将下载官方 Android 命令行工具、platform-tools 与模拟器（约 1.2 GB），安装到插件自管目录；安装需要 JDK 17 及以上版本，并会代表你接受 Android SDK 许可协议。',
              onClose: () => { if (!installing) { setLicenseOpen(false); setLicenseChecked(false) } },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: installing, onClick: () => { setLicenseOpen(false); setLicenseChecked(false) } }, '取消'),
                h(QaButton, { variant: 'primary', disabled: !licenseChecked || installing, onClick: () => { void startInstall() } }, installing ? '正在启动…' : '开始安装'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, 'SDK 目录'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, info?.sdk.root ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, 'Java'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, info?.java.path ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, '下载来源'), h('span', { className: 'qa-mono' }, 'dl.google.com/android/repository')),
              installError ? h('div', { className: 'qa-field-err' }, installError) : null,
              h(
                'label',
                { className: 'qa-check' },
                h('input', { type: 'checkbox', checked: licenseChecked, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setLicenseChecked(event.target.checked) }),
                h('span', null, '我已阅读并同意 Android SDK 许可协议，并确认安装会占用约 1.2 GB 磁盘空间'),
              ),
            ),
          )
        : null,
      jobOpen && job
        ? h(
            Drawer,
            {
              title: '安装 Android 运行环境',
              subtitle: job.id + ' · ' + jobStatusLabel(job.status),
              wide: true,
              onClose: () => setJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: jobTerminal, onClick: () => { void cancelInstall() } }, jobTerminal ? '已结束' : '取消安装'),
                h(QaButton, { variant: 'primary', onClick: () => setJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, job.message || '准备中…'), h('span', { className: 'qa-mono' }, job.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, job.percent)) + '%' } })),
              ),
              h(
                'div',
                { className: 'qa-stack', style: { gap: 6 } },
                job.stages.map((stage) =>
                  h(
                    'div',
                    { key: stage.key, className: 'qa-row', style: { justifyContent: 'space-between' } },
                    h('span', null, stage.label),
                    h('span', { className: 'qa-badge ' + stageTone(stage.status) }, stageLabel(stage.status)),
                  ),
                ),
              ),
              job.error ? h('div', { className: 'qa-field-err' }, job.error) : null,
              h(DrawerSection, { title: '安装日志' }, h('pre', { className: 'qa-code' }, job.logs.length > 0 ? job.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      imageInstallTarget
        ? h(
            QaModal,
            {
              title: '下载 Android 系统镜像',
              description: '将从 dl.google.com 下载系统镜像并安装到插件自管 SDK 目录；下载期间可在列表行内查看进度或取消。',
              onClose: () => { if (!imageStarting) { setImageInstallTarget(null); setImageLicenseChecked(false); setImageStartError('') } },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: imageStarting, onClick: () => { setImageInstallTarget(null); setImageLicenseChecked(false); setImageStartError('') } }, '取消'),
                h(QaButton, { variant: 'primary', disabled: !imageLicenseChecked || imageStarting, onClick: () => { void startImageInstall() } }, imageStarting ? '正在启动…' : '开始下载'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '镜像'), h('span', null, imageInstallTarget.displayName)),
              h('div', { className: 'qa-kv' }, h('span', null, '镜像标识'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageInstallTarget.id)),
              h('div', { className: 'qa-kv' }, h('span', null, 'ABI'), h('span', { className: 'qa-mono' }, imageInstallTarget.abi)),
              h('div', { className: 'qa-kv' }, h('span', null, '预计占用'), h('span', null, imageInstallTarget.sizeBytes === null ? '约 1–2 GB（以下载包为准）' : formatBytes(imageInstallTarget.sizeBytes))),
              h('div', { className: 'qa-kv' }, h('span', null, '磁盘剩余'), h('span', null, freeDiskText)),
              h('div', { className: 'qa-kv' }, h('span', null, '安装路径'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, catalog === null ? '—' : catalog.sdkRoot + '/' + imageInstallTarget.id.split(';').join('/'))),
              imageStartError ? h('div', { className: 'qa-field-err' }, imageStartError) : null,
              h(
                'label',
                { className: 'qa-check' },
                h('input', { type: 'checkbox', checked: imageLicenseChecked, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setImageLicenseChecked(event.target.checked) }),
                h('span', null, '我已阅读并同意 Android SDK 许可协议，并确认下载会占用磁盘空间'),
              ),
            ),
          )
        : null,
      imageDetail
        ? h(
            Drawer,
            {
              title: '系统镜像详情',
              subtitle: imageDetail.displayName + ' · API ' + imageDetail.apiLevel,
              onClose: () => setImageDetail(null),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: imageDetail.usedByAvds.length > 0 || imageBusy === imageDetail.id, title: imageDetail.usedByAvds.length > 0 ? '该镜像正被虚拟设备使用' : undefined, variant: 'danger', onClick: () => { void removeImage(imageDetail) } }, imageBusy === imageDetail.id ? '删除中…' : '删除镜像'),
                h(QaButton, { variant: 'primary', onClick: () => setImageDetail(null) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '镜像标识'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageDetail.id)),
              h('div', { className: 'qa-kv' }, h('span', null, '镜像类型'), h('span', null, imageTagLabel(imageDetail.tag) + ' · ' + imageDetail.abi)),
              h('div', { className: 'qa-kv' }, h('span', null, '安装路径'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageDetail.installPath ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, '磁盘占用'), h('span', null, formatBytes(imageDetail.sizeBytes))),
              h('div', { className: 'qa-kv' }, h('span', null, '安装时间'), h('span', null, imageDetail.installedAt === null ? '—' : nowText(imageDetail.installedAt))),
              h(
                DrawerSection,
                { title: '使用该镜像的虚拟设备' },
                imageDetail.usedByAvds.length === 0
                  ? h('p', { className: 'qa-hint' }, '当前没有虚拟设备引用该镜像，可安全删除。')
                  : h('ul', null, imageDetail.usedByAvds.map((name) => h('li', { key: name, className: 'qa-mono' }, name))),
              ),
            ),
          )
        : null,
      imageJobOpen && imageJob
        ? h(
            Drawer,
            {
              title: '下载 Android 系统镜像',
              subtitle: imageJob.id + ' · ' + imageJob.imageId,
              wide: true,
              onClose: () => setImageJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: !imageJobActive || imageBusy === imageJob.id, onClick: () => { void cancelImageJob() } }, imageJobActive ? '取消下载' : '已结束'),
                h(QaButton, { variant: 'primary', onClick: () => setImageJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, imageJob.message || '准备中…'), h('span', { className: 'qa-mono' }, imageJob.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, imageJob.percent)) + '%' } })),
              ),
              imageJob.error ? h('div', { className: 'qa-field-err' }, imageJob.error) : null,
              h(DrawerSection, { title: '下载日志' }, h('pre', { className: 'qa-code' }, imageJob.logs.length > 0 ? imageJob.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      avdCreateOpen
        ? h(
            QaModal,
            {
              title: '创建虚拟设备',
              description: '按向导填写名称、选择系统镜像与机型资源；创建过程调用官方 avdmanager，完成后立即出现在列表中。',
              onClose: () => { if (avdBusy !== 'create') setAvdCreateOpen(false) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
                h('span', { className: 'qa-hint' }, '第 ' + (avdCreateStep + 1) + ' / 3 步'),
                h(
                  'div',
                  { className: 'qa-row', style: { flexWrap: 'wrap' } },
                  h(QaButton, { disabled: avdBusy === 'create' || avdCreateStep === 0, onClick: () => setAvdCreateStep(avdCreateStep - 1) }, '上一步'),
                  avdCreateStep < 2
                    ? h(QaButton, {
                        variant: 'primary',
                        disabled: avdBusy === 'create' || (avdCreateStep === 0 && (avdName === '' || avdNameError !== '')) || (avdCreateStep === 1 && (avdImageId === '' || avdProfile === '')),
                        onClick: () => { setAvdFormError(''); setAvdCreateStep(avdCreateStep + 1) },
                      }, '下一步')
                    : h(QaButton, { variant: 'primary', disabled: avdBusy === 'create', onClick: () => { void createAvd() } }, avdBusy === 'create' ? '创建中…' : '创建虚拟设备'),
                  h(QaButton, { disabled: avdBusy === 'create', onClick: () => setAvdCreateOpen(false) }, '取消'),
                ),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              avdCreateStep === 0
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h(Field, { label: '虚拟设备名称' }, h('input', {
                      value: avdName,
                      placeholder: '例如 E2E_AVD_110',
                      className: avdName !== '' && avdNameError !== '' ? 'qa-input-err' : undefined,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdName(event.target.value),
                    })),
                    avdName !== '' && avdNameError !== ''
                      ? h('div', { className: 'qa-field-err' }, avdNameError)
                      : h('p', { className: 'qa-hint' }, '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符；会作为 AVD 的 AvdId 与 ~/.android/avd 下的文件名。'),
                  )
                : null,
              avdCreateStep === 1
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h(Field, { label: '系统镜像（仅已安装）' }, h(QaSelect, {
                      value: avdImageId,
                      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdImageId(event.target.value),
                    }, installedImageItems.map((image) => h('option', { key: image.id, value: image.id }, 'API ' + image.apiLevel + ' · ' + imageTagLabel(image.tag) + ' · ' + image.abi)))),
                    h(Field, { label: '机型档案' }, avdProfiles.length === 0
                      ? h('div', { className: 'qa-hint' }, '正在读取机型档案…')
                      : h(QaSelect, {
                          value: avdProfile,
                          onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdProfile(event.target.value),
                        }, avdProfiles.map((profile) => h('option', { key: profile.id, value: profile.id }, profile.label)))),
                    h('div', { className: 'qa-row', style: { flexWrap: 'wrap', gap: 12 } },
                      h(Field, { label: '内存' }, h(QaSelect, {
                        value: String(avdRam),
                        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdRam(Number(event.target.value)),
                      }, [2048, 4096, 6144, 8192].map((value) => h('option', { key: value, value: String(value) }, value + ' MB')))),
                      h(Field, { label: '数据分区' }, h(QaSelect, {
                        value: String(avdDisk),
                        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdDisk(Number(event.target.value)),
                      }, [2, 4, 8].map((value) => h('option', { key: value, value: String(value) }, value + ' GB')))),
                    ),
                    h('p', { className: 'qa-hint' }, '机型档案来自 avdmanager list device；内存与数据分区会写入 AVD 的 config.ini，并可在列表中核对。'),
                  )
                : null,
              avdCreateStep === 2
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h('div', { className: 'qa-kv' }, h('span', null, '名称'), h('span', { className: 'qa-mono' }, avdName.trim())),
                    h('div', { className: 'qa-kv' }, h('span', null, '系统镜像'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdImageId)),
                    h('div', { className: 'qa-kv' }, h('span', null, '机型档案'), h('span', { className: 'qa-mono' }, avdProfile)),
                    h('div', { className: 'qa-kv' }, h('span', null, '内存 / 数据分区'), h('span', null, avdRam + ' MB / ' + avdDisk + ' GB')),
                    h('div', { className: 'qa-kv' }, h('span', null, '创建位置'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdCatalog === null ? '—' : avdCatalog.avdHome + '/' + avdName.trim() + '.avd')),
                    h('p', { className: 'qa-hint' }, '确认后将调用 avdmanager 创建虚拟设备并写入资源参数；失败会自动清理半成品目录。'),
                  )
                : null,
              avdFormError !== '' ? h('div', { className: 'qa-field-err' }, avdFormError) : null,
            ),
          )
        : null,
      avdRenameTarget
        ? h(
            QaModal,
            {
              title: '重命名虚拟设备',
              description: '改名会同步重命名 AVD 的 .ini 与数据目录，并更新 AvdId；运行中的设备需先停止。',
              onClose: () => { if (avdBusy !== 'rename') setAvdRenameTarget(null) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: avdBusy === 'rename', onClick: () => setAvdRenameTarget(null) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: avdBusy === 'rename' || avdRenameName.trim() === '' || avdRenameError !== '', onClick: () => { void submitAvdRename() } }, avdBusy === 'rename' ? '保存中…' : '保存'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '当前名称'), h('span', { className: 'qa-mono' }, avdRenameTarget.name)),
              h(Field, { label: '新名称' }, h('input', {
                value: avdRenameName,
                className: avdRenameName.trim() !== '' && avdRenameError !== '' ? 'qa-input-err' : undefined,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdRenameName(event.target.value),
              })),
              avdRenameName.trim() !== '' && avdRenameError !== ''
                ? h('div', { className: 'qa-field-err' }, avdRenameError)
                : h('p', { className: 'qa-hint' }, '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'),
            ),
          )
        : null,
      avdJobOpen && avdJob
        ? h(
            Drawer,
            {
              title: avdJob.kind === 'avd-start' ? '启动虚拟设备' : '停止虚拟设备',
              subtitle: avdJob.id + ' · ' + avdJob.avdName,
              wide: true,
              onClose: () => setAvdJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: !avdJobActive, onClick: () => { void cancelAvdJob() } }, avdJobActive ? '取消启动' : '已结束'),
                h(QaButton, { variant: 'primary', onClick: () => setAvdJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, avdJob.message || '准备中…'), h('span', { className: 'qa-mono' }, avdJob.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, avdJob.percent)) + '%' } })),
              ),
              avdJob.serial === null ? null : h('div', { className: 'qa-kv' }, h('span', null, 'adb 序列号'), h('span', { className: 'qa-mono' }, avdJob.serial)),
              avdJob.logPath === null ? null : h('div', { className: 'qa-kv' }, h('span', null, '启动日志'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdJob.logPath)),
              avdJob.error ? h('div', { className: 'qa-field-err' }, avdJob.error) : null,
              h(DrawerSection, { title: '任务日志' }, h('pre', { className: 'qa-code' }, avdJob.logs.length > 0 ? avdJob.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      avdLogTarget
        ? h(
            Drawer,
            {
              title: '启动日志 · ' + avdLogTarget.name,
              subtitle: avdLogTarget.path,
              wide: true,
              onClose: () => setAvdLogTarget(null),
              footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } }, h(QaButton, { variant: 'primary', onClick: () => setAvdLogTarget(null) }, '关闭')),
            },
            h('pre', { className: 'qa-code' }, avdLogTarget.tail.trim() === '' ? '（日志为空）' : avdLogTarget.tail),
          )
        : null,
      guideOpen && info
        ? h(
            Drawer,
            {
              title: '安装指引',
              subtitle: '准备 JDK 17+，或复用本机已有的 Android SDK',
              wide: true,
              onClose: () => setGuideOpen(false),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                DrawerSection,
                { title: '第 1 步：准备 JDK 17 及以上版本' },
                h('p', { className: 'qa-hint' }, 'Android 命令行工具需要 JDK 17 及以上版本。若本机默认 java 版本过低，可安装 Homebrew openjdk@21，或在下方「检测到的 JDK」中直接选择一个使用。'),
                h('pre', { className: 'qa-code' }, 'brew install openjdk@21\nexport JAVA_HOME="$(brew --prefix openjdk@21)"'),
                info.javaCandidates.length === 0
                  ? h('div', { className: 'qa-hint' }, '未检测到任何 JDK；安装 openjdk@21 后点「刷新」重新探测。')
                  : h(
                      'div',
                      { className: 'qa-stack', style: { gap: 8 } },
                      info.javaCandidates.map((candidate) =>
                        h(
                          'div',
                          { key: candidate.path, className: 'qa-row', style: { justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' } },
                          h('span', { className: 'qa-mono', style: { wordBreak: 'break-all', flex: '1 1 320px' } }, (candidate.compatible ? '可用' : '版本过低') + ' · ' + candidate.version + ' · ' + candidate.path),
                          h(QaButton, { size: 'sm', disabled: !candidate.compatible || prefBusy === candidate.path, onClick: () => { void useJava(candidate) } }, prefBusy === candidate.path ? '保存中…' : candidate.compatible ? '使用该 JDK' : '版本过低'),
                        ),
                      ),
                    ),
              ),
              h(
                DrawerSection,
                { title: '第 2 步：复用已有 Android SDK（可选）' },
                h('p', { className: 'qa-hint' }, '若本机已通过 Android Studio 安装 SDK，插件会自动复用（优先检测 ~/Library/Android/sdk）；也可通过环境变量 QA_ANDROID_SDK_ROOT、ANDROID_HOME 或 ANDROID_SDK_ROOT 指定 SDK 根目录后重启宿主。插件自管目录为 ~/.cache/dsh-testpilot/android-sdk。'),
              ),
              h(
                DrawerSection,
                { title: '第 3 步：开始安装' },
                h('p', { className: 'qa-hint' }, '回到「运行环境能力」面板点「安装运行环境」，确认许可后自动下载 cmdline-tools、platform-tools 与 emulator，并实时展示进度；可在任务抽屉中取消，取消后会清理未完成的半成品。'),
              ),
            ),
          )
        : null,
    )
  }

  return { AppEnvSimulatorPage }
}
