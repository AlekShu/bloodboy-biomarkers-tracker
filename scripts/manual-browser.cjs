const { createRequire } = require('node:module')
const { readFile } = require('node:fs/promises')
const { resolve, extname, sep } = require('node:path')
const { chromium, expect } = createRequire(resolve('package.json'))('@playwright/test')

const [baseDist, output, headURL] = process.argv.slice(2)
const baseURL = 'http://bloodboy-base.test'
const viewports = { desktop: { width: 1280, height: 820 }, mobile: { width: 390, height: 844 } }
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }

async function screenshot(page, name) {
    await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', timeout: 30000 })
    console.log('Captured ' + name)
}

async function openMenuItem(page, name) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('menuitem', { name }).click()
}

async function chooseProvider(page, name) {
    await page.getByRole('combobox', { name: 'AI provider' }).click({ force: true })
    await page.locator('.ant-select-item-option[title="' + name + '"]').click()
}

async function compare(browser) {
    for (const [viewportName, viewport] of Object.entries(viewports)) {
        for (const side of ['before', 'after']) {
            const before = side === 'before'
            const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
            try {
                const page = await context.newPage()
                page.setDefaultTimeout(60000)
                await page.route('**/*', async route => {
                    const url = new URL(route.request().url())
                    if (url.hostname === 'api.openai.com') {
                        await route.fulfill({
                            json: { choices: [{ message: { content: 'OK' } }] },
                            headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' },
                        })
                        return
                    }
                    if (!before && url.origin === headURL) return route.continue()
                    if (before && url.origin === baseURL) {
                        const root = resolve(baseDist)
                        const file = resolve(root, '.' + (extname(url.pathname) ? url.pathname : '/index.html'))
                        if (!file.startsWith(root + sep)) return route.abort()
                        return route.fulfill({ status: 200, path: file, contentType: mime[extname(file)] })
                    }
                    return route.abort()
                })
                await page.goto((before ? baseURL : headURL) + '/data', { waitUntil: 'domcontentloaded', timeout: 60000 })
                await expect(page.getByLabel('OpenAI API key', { exact: true })).toBeVisible({ timeout: 60000 })
                await screenshot(page, side + '-onboarding-' + viewportName)
                await page.getByLabel('OpenAI API key', { exact: true }).fill('qa-placeholder-key')
                await page.getByRole('button', { name: 'Save', exact: true }).click()
                await expect(page.locator('input[name="file"]')).toBeAttached({ timeout: 60000 })
                await openMenuItem(page, before ? 'Update OpenAI API Key' : 'AI provider')
                const dialog = page.getByRole('dialog')
                await expect(dialog).toBeVisible()
                if (!before) {
                    await chooseProvider(page, 'OpenRouter')
                    await expect(dialog.getByLabel('OpenRouter API key')).toBeVisible()
                    await expect(dialog.getByRole('combobox', { name: 'Model for parsing' })).toHaveValue('openai/gpt-6.2-sol')
                }
                await screenshot(page, side + '-key-settings-' + viewportName)
            } finally {
                await context.close()
            }
        }
    }
}

async function backupCheck(browser) {
    const context = await browser.newContext({ viewport: viewports.desktop, reducedMotion: 'reduce' })
    try {
        const page = await context.newPage()
        page.setDefaultTimeout(60000)
        await page.route('**/*', route => new URL(route.request().url()).origin === headURL ? route.continue() : route.abort())
        await page.goto(headURL + '/data', { waitUntil: 'domcontentloaded', timeout: 60000 })
        await page.waitForFunction(() => !!window.__bloodboyE2E)
        await page.evaluate(() => window.__bloodboyE2E.seedExactFileDuplicateScenario('qa-synthetic-file'))
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.getByRole('tab', { name: 'Files' }).click()
        const file = page.getByRole('gridcell', { name: 'exact-duplicate.pdf' })
        await expect(file).toHaveCount(1)
        await screenshot(page, 'manual-document-before-import')
        const downloadPromise = page.waitForEvent('download', { predicate: item => item.suggestedFilename().endsWith('.json') })
        await openMenuItem(page, 'Export DB')
        const download = await downloadPromise
        const backup = await readFile(await download.path(), 'utf8')
        expect(backup).not.toContain('e2e-test-key')
        expect(backup).toContain('exact-duplicate.pdf')
        await page.locator('input[accept=".json"]').setInputFiles({
            name: 'truncated-backup.json',
            mimeType: 'application/json',
            buffer: Buffer.from(backup.slice(0, -10)),
        })
        await page.getByRole('button', { name: 'Yes, Import' }).click()
        await expect(page.getByText('Failed to import data. Existing data was preserved.')).toBeVisible()
        await expect(file).toHaveCount(1)
        await screenshot(page, 'manual-document-after-invalid-import')
        await openMenuItem(page, 'Clear DB')
        await screenshot(page, 'manual-clear-confirmation')
        await page.getByRole('dialog', { name: 'Clear All Data' }).getByRole('button', { name: 'Cancel' }).click()
        await expect(file).toHaveCount(1)
        console.log('PASS: JSON download excludes API key; truncated import and reset cancellation preserve the seeded PDF.')
    } finally {
        await context.close()
    }
}

async function main() {
    const browser = await chromium.launch({ args: ['--no-proxy-server'] })
    try {
        console.log('Chromium ' + browser.version())
        await compare(browser)
        await backupCheck(browser)
    } finally {
        await browser.close()
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
