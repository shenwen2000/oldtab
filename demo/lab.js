const get = id => document.getElementById(id)
const editor = get('editor')
const controls = [...document.querySelectorAll('[data-mode]')]
const query = new URLSearchParams(location.search)
let zh = query.get('lang') === 'zh' || (!query.has('lang') && navigator.language.startsWith('zh'))
let mode = controls.some(b => b.dataset.mode === query.get('mode')) ? query.get('mode') : 'reload'
let session
let stage = 'starting'
const t = (en, cn) => zh ? cn : en

function localize() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  const labels = {
    language: t('中文', 'English'),
    tag: t('Deployment lab', '跨版本测试'),
    title: t('Will your draft survive a deploy?', '发版后，旧页面里的草稿还在吗？'),
    subtitle: t('Edit the draft in A. Deploy B without closing the tab, then preview your text.',
      '在 A 版写下草稿，保持页面打开。发布 B 版，再点击预览。'),
    policyLabel: t('Recovery strategy', '恢复策略'),
    resetLabel: t('Restart', '重新测试'),
    tabLabel: t('Open tab', '已打开的标签页'),
    traceLabel: t('Request log', '请求记录'),
    draftLabel: t('Draft', '草稿'),
    previewLabel: t('Preview', '预览'),
    scope: t('Local demo · The log shows documents and lazy modules. Changing strategy starts a fresh tab.',
      '本地演示 · 仅显示页面和懒加载模块。切换策略会重新打开示例页面。')
  }
  for (const [id, label] of Object.entries(labels)) get(id).textContent = label
  get('language').lang = zh ? 'en' : 'zh-CN'
  editor.title = t('Draft editor', '草稿编辑器')
  const names = [t('Reload only', '只刷新页面'), t('Save draft', '保留草稿'),
    t('Resume preview', '恢复草稿与预览'), t('Keep old assets', '保留旧资源')]
  controls.forEach((button, i) => {
    button.querySelector('span').textContent = names[i]
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  })
  get('detail').textContent = {
    reload: t('If the old module is gone, reload the page once.', '旧模块失效时，刷新一次页面。'),
    save: t('Save the text in session storage before reloading the page.', '刷新之前，将草稿存入当前标签页的会话存储。'),
    resume: t('Restore the text and reopen the read-only preview after the reload.', '刷新后恢复草稿，并重新打开只读预览。'),
    retain: t('Serve the old preview module alongside the new build.', '部署 B 版时，同时保留 A 版的预览模块。')
  }[mode]
}

function summary(title, detail, tone = '') {
  get('summary').dataset.tone = tone
  get('symbol').textContent = tone === 'pass' ? '✓' : tone === 'warn' ? '!' : '→'
  get('outcome').textContent = title
  get('why').textContent = detail
}

async function command(path) {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: { 'X-OldTab': 'lab', 'X-Session': session?.id ?? '' }
  })
  if (!res.ok) throw new Error('Session unavailable')
  return res.json()
}

function showTrace(report) {
  get('active').textContent = t('Server ', '服务器 ') + report.activeBuild
  const rows = []
  for (const event of report.events) {
    const swap = event.type === 'swap'
    if (!swap && !event.document && !event.path.startsWith('/preview-')) continue
    const li = document.createElement('li')
    if (swap) li.className = 'swap'
    else if (event.status === 404) li.className = 'bad'
    const code = document.createElement('b')
    code.textContent = swap ? 'SWAP' : String(event.status ?? '…')
    const path = document.createElement('code')
    path.textContent = swap ? 'A → B' : event.path
    const note = document.createElement('span')
    note.textContent = swap ? t('deploy', '发布') : event.outcome === 'removed' ? t('removed', '已移除')
      : event.outcome === 'retained' ? t('kept A', '保留 A') : t('build ', '版本 ') + (event.source ?? '—')
    li.append(code, path, note)
    rows.push(li)
  }
  get('events').replaceChildren(...rows)
}

function showFailure() {
  stage = 'error'
  summary(t('Session unavailable', '当前会话不可用'),
    t('Restart the demo to open a new local tab.', '请重新测试以打开新的本地页面。'), 'warn')
}

async function start() {
  stage = 'starting'
  localize()
  history.replaceState(null, '', '?mode=' + mode + '&lang=' + (zh ? 'zh' : 'en'))
  get('events').replaceChildren()
  for (const id of ['hasDraft', 'hasPreview']) {
    get(id).textContent = '—'
    delete get(id).dataset.ok
  }
  summary(t('Starting a fresh tab…', '正在打开新页面…'), '')
  try {
    session = await command('start?mode=' + mode)
    get('host').textContent = new URL(session.url).host
    get('active').textContent = t('Server A', '服务器 A')
    editor.src = session.url + location.search + '#lab=' + location.port
  } catch { showFailure() }
}

function finish({ draft, preview }) {
  get('hasDraft').dataset.ok = String(draft)
  get('hasDraft').textContent = draft ? t('Kept', '已保留') : t('Lost', '已丢失')
  get('hasPreview').dataset.ok = String(preview)
  get('hasPreview').textContent = preview ? t('Opened', '已打开') : t('Missed', '未打开')
  if (preview && draft) {
    summary(t('The draft and the click survived.', '草稿和预览都保住了。'),
      mode === 'retain'
        ? t('The server still had A’s module. The page never needed to reload.', '服务器仍有 A 版的预览模块，页面无须刷新。')
        : t('B restored the saved text and resumed the read-only preview after the 404.', '旧模块返回 404 后，B 版恢复了草稿，并继续执行只读预览。'),
      'pass')
  } else if (draft) {
    summary(t('The text came back. The click did not.', '文字回来了，预览却没打开。'),
      t('B restored the text. Try Resume preview to finish the same action.', 'B 版只恢复了文字。试试「恢复草稿与预览」，让刚才的点击也生效。'), 'warn')
  } else {
    summary(t('The reload cleared the draft and dropped the click.', '刷新清空了草稿，也中断了预览。'),
      t('The preview file from A was missing. Try Save draft to keep the text after a reload.', 'A 版预览文件已被移除。试试「保留草稿」，让文字在刷新后还在。'), 'warn')
  }
}

async function handle(event) {
  if (!session || event.source !== editor.contentWindow || event.origin !== new URL(session.url).origin) return
  const message = event.data
  if (message?.type === 'resize' && Number.isFinite(message.height)) {
    editor.style.height = Math.max(170, Math.min(1200, Math.ceil(message.height))) + 'px'
    return
  }
  const current = session
  if (message?.type === 'ready' && stage === 'starting') {
    const report = await command('report')
    if (current !== session || stage !== 'starting') return
    stage = 'ready'
    showTrace(report)
    summary(t('The tab is running A.', '旧页面正在运行 A 版。'),
      t('Deploy B to replace the files on the server. The open tab will stay on A.',
        '发布 B 版会切换服务器上的文件，当前标签页仍运行 A 版。'))
  } else if (message?.type === 'deploy' && (stage === 'ready' || stage === 'starting')) {
    stage = 'swapping'
    const report = await command('swap')
    if (current !== session || stage !== 'swapping') return
    stage = 'swapped'
    showTrace(report)
    summary(t('Server B is live. The tab still runs A.', '服务器已切到 B，页面仍在运行 A。'),
      t('Preview the draft to request A’s lazy module from the new deployment.', '点击「预览草稿」，从新版本服务器请求 A 版的预览模块。'))
    editor.contentWindow.postMessage({ type: 'swapped' }, event.origin)
  } else if (message?.type === 'complete' && stage === 'swapped') {
    stage = 'done'
    const report = await command('report')
    if (current !== session || stage !== 'done') return
    showTrace(report)
    finish(message)
  } else if (message?.type === 'restart') {
    await start()
  }
}

let switching = false
async function switchTo(selected, language) {
  if (switching) return
  switching = true
  mode = selected
  zh = language
  try { await start() } finally { switching = false }
}
for (const button of controls) button.onclick = () => {
  if (button.dataset.mode !== mode) switchTo(button.dataset.mode, zh)
}
get('reset').onclick = () => switchTo(mode, zh)
get('language').onclick = () => switchTo(mode, !zh)
window.addEventListener('message', event => handle(event).catch(showFailure))
await switchTo(mode, zh)
