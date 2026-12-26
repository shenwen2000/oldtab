const params = new URLSearchParams(location.search)
const zh = params.get('lang') === 'zh'
const mode = params.get('mode') || 'reload'
const release = document.documentElement.dataset.release
// Reloading an iframe can change document.referrer to the frame's own URL.
// Keep the loopback controller's port in the fragment across the reload.
const port = new URLSearchParams(location.hash.slice(1)).get('lab')
const embedded = window.parent !== window && /^[0-9]{1,5}$/.test(port)
const owner = embedded ? 'http://127.0.0.1:' + port : null
const get = id => document.getElementById(id)
const draft = get('draft')
const action = get('action')
const hint = get('hint')
const preview = get('preview')
const lang = (en, cn) => zh ? cn : en
document.documentElement.lang = zh ? 'zh-CN' : 'en'
get('label').textContent = lang('Your draft', '草稿')
get('release').textContent = lang('Page ', '页面版本 ') + release
get('caption').textContent = lang('Preview', '预览')
draft.placeholder = lang('Write a note…', '写点什么…')

function send(event) {
  if (owner) parent.postMessage({ ...event, release }, owner)
}

if (embedded) {
  const main = document.querySelector('main')
  new ResizeObserver(() => send({ type: 'resize', height: main.getBoundingClientRect().height })).observe(main)
}

function complete() {
  action.textContent = lang('Run again', '重新测试')
  action.disabled = !embedded
  action.onclick = () => send({ type: 'restart' })
  draft.readOnly = true
  hint.textContent = preview.value ? lang('Preview opened', '预览已打开') : lang('Preview was lost', '预览未打开')
  send({ type: 'complete', draft: draft.value.length > 0, preview: !!preview.value })
}

async function showPreview() {
  action.disabled = true
  draft.readOnly = true
  hint.textContent = lang('Loading preview…', '加载预览…')
  let loaded
  try {
    loaded = await import('./preview-' + release + '.js')
  } catch {
    if (release === 'B' || sessionStorage.getItem('retried')) {
      complete()
      return
    }
    sessionStorage.setItem('retried', '1')
    if (mode === 'save' || mode === 'resume') sessionStorage.setItem('draft', draft.value)
    if (mode === 'resume') sessionStorage.setItem('intent', 'preview')
    location.reload()
    return
  }
  preview.value = draft.value
  preview.dataset.version = loaded.version
  get('result').hidden = false
  complete()
}

function allowPreview() {
  action.disabled = false
  action.textContent = lang('Preview draft', '预览草稿')
  hint.textContent = embedded
    ? lang('Load the preview module for the first time.', '首次请求预览模块。')
    : lang('The preview loads on demand.', '预览按需加载。')
  action.onclick = showPreview
}

if (release === 'B' && sessionStorage.getItem('retried')) {
  draft.value = sessionStorage.getItem('draft') || ''
  const resume = sessionStorage.getItem('intent') === 'preview'
  for (const key of ['draft', 'intent', 'retried']) sessionStorage.removeItem(key)
  if (resume) await showPreview()
  else complete()
} else {
  draft.value = lang('Team note: let’s ship the new editor on Friday.', '团队备忘录：周五上线新版编辑器。')
  if (embedded) {
    action.textContent = lang('Deploy B →', '发布 B →')
    action.disabled = false
    hint.textContent = lang('Edit the text or keep this sample.', '编辑文字，或直接使用示例。')
    draft.oninput = () => { action.disabled = !draft.value.trim() }
    action.onclick = () => {
      action.disabled = true
      draft.readOnly = true
      draft.oninput = null
      send({ type: 'deploy' })
    }
    addEventListener('message', event => {
      if (event.origin === owner && event.source === parent && event.data?.type === 'swapped') allowPreview()
    })
    send({ type: 'ready' })
  } else allowPreview()
}
