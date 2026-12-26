'use strict'
const { test: base, expect } = require('@playwright/test')
const { createDeployment } = require('./index.cjs')

function failureSummary(report) {
  const notes = [
    report.scenario,
    report.swapped ? 'swap completed' : 'swap not reached',
    'reloads: ' + report.browser.reloads
  ]
  for (const key of ['removed', 'retained', 'missing']) {
    const paths = report[key]
    if (!paths.length) continue
    const more = paths.length > 3 ? ' (+' + (paths.length - 3) + ' more)' : ''
    notes.push(key + ': ' + paths.slice(0, 3).join(', ') + more)
  }
  return notes.join(' · ')
}

// No route interception or application code injection. A full reload is read from the
// browser's navigation timing at DOMContentLoaded. Cross-origin navigations are ignored.
function observeNavigations(page, origin) {
  const events = []
  const pending = new Set()
  const record = () => {
    if (!page.url().startsWith(origin + '/')) return
    const entry = { type: 'unknown' }
    events.push(entry)
    const capture = page.evaluate(() => performance.getEntriesByType('navigation')[0]?.type)
      .then(type => { if (type) entry.type = type })
      .catch(() => {}) // The page can be closed or replaced during navigation.
      .finally(() => pending.delete(capture))
    pending.add(capture)
  }
  page.on('domcontentloaded', record)
  return async () => {
    page.off('domcontentloaded', record)
    await Promise.allSettled(pending)
    return { navigations: events, reloads: events.filter(e => e.type === 'reload').length }
  }
}

const oldtabFixtures = {
  oldtab: [undefined, { option: true }],
  deploy: async ({ oldtab, page }, use, testInfo) => {
    if (!oldtab) {
      throw new Error("Set test.use({ oldtab: { from: 'dist-a', to: 'dist-b' } }) before using deploy.")
    }
    const deployment = await createDeployment(oldtab)
    const finish = observeNavigations(page, deployment.origin)
    try {
      await use(deployment)
    } finally {
      try {
        const browser = await finish()
        const report = { ...deployment.report(), browser }
        if (testInfo.status !== testInfo.expectedStatus) {
          const description = failureSummary(report)
          testInfo.annotations.push({ type: 'OldTab', description })
          console.warn('[OldTab] ' + description)
        }
        await testInfo.attach('oldtab.json', {
          contentType: 'application/json',
          body: Buffer.from(JSON.stringify(report, null, 2))
        })
      } finally {
        await deployment.close()
      }
    }
  }
}

exports.expect = expect
exports.oldtabFixtures = oldtabFixtures
exports.test = base.extend(oldtabFixtures)
