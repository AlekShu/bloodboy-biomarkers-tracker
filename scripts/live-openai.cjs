const { createRequire } = require('node:module')
const { readFile } = require('node:fs/promises')
const { resolve } = require('node:path')
const { chromium, expect } = createRequire(resolve('package.json'))('@playwright/test')

function syntheticPdf() {
    const lines = 'BT /F1 18 Tf 70 700 Td (Synthetic test: Glucose 90 mg/dL) Tj ET'
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Length ${lines.length} >>\nstream\n${lines}\nendstream`,
    ]
    let pdf = '%PDF-1.4\n'
    const offsets = [0]
    for (const [index, object] of objects.entries()) {
        offsets.push(pdf.length)
        pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    }
    const xref = pdf.length
    pdf += 'xref\n0 6\n0000000000 65535 f \n'
    for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
    return Buffer.from(pdf + `trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${xref}\n%%EOF\n`)
}

async function main() {
    const key = (await readFile(process.argv[2], 'utf8')).trim()
    const output = process.argv[3]
    const baseURL = 'http://127.0.0.1:4500'
    const browser = await chromium.launch()
    let stage = 'browser start'
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
        page.setDefaultTimeout(90000)
        await page.route('**/*', route => {
            const url = new URL(route.request().url())
            const pdfWorker = url.origin === 'https://unpkg.com' && url.pathname.startsWith('/pdfjs-dist@')
            return url.origin === baseURL || url.origin === 'https://api.openai.com' || pdfWorker ? route.continue() : route.abort()
        })
        await page.goto(baseURL + '/data', { waitUntil: 'domcontentloaded' })
        await page.waitForFunction(() => !!window.__bloodboyE2E)
        await page.evaluate(() => window.__bloodboyE2E.seedNoApiKeyScenario())
        await page.reload({ waitUntil: 'domcontentloaded' })
        stage = 'live OpenAI validation'
        await page.getByLabel('OpenAI API key', { exact: true }).fill(key)
        await page.getByRole('button', { name: 'Save', exact: true }).click()
        await expect(page.locator('input[name="file"]')).toBeAttached({ timeout: 60000 })
        console.log('PASS: dedicated key verified through the OpenAI API and upload became available.')
        stage = 'rejected OpenAI key rotation'
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        await page.getByRole('menuitem', { name: 'AI provider' }).click()
        const dialog = page.getByRole('dialog', { name: 'AI provider' })
        await dialog.getByLabel('OpenAI API key').fill('sk-deliberately-invalid-qa-placeholder')
        await dialog.getByRole('button', { name: 'Save', exact: true }).click()
        await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 60000 })
        await dialog.getByRole('button', { name: 'Close' }).click()
        await expect(page.locator('input[name="file"]')).toBeAttached()
        console.log('PASS: rejected replacement leaves the previous verified key usable.')
        stage = 'live extraction and UI result'
        const responsePromise = page.waitForResponse(response =>
            response.url() === 'https://api.openai.com/v1/chat/completions' &&
            response.request().method() === 'POST',
        { timeout: 90000 })
        await page.locator('input[name="file"]').setInputFiles({
            name: 'synthetic-glucose.pdf',
            mimeType: 'application/pdf',
            buffer: syntheticPdf(),
        })
        const response = await responsePromise
        console.log('Live OpenAI extraction HTTP ' + response.status())
        if (!response.ok()) throw new Error('Provider rejected live extraction')
        const approve = page.getByRole('button', { name: 'Approve Page 1' })
        await expect(approve).toBeEnabled({ timeout: 90000 })
        await expect(page.getByRole('gridcell', { name: '90', exact: true }).first()).toBeVisible({ timeout: 60000 })
        await page.screenshot({ path: resolve(output, 'manual-live-openai-synthetic-result.png'), animations: 'disabled' })
        await approve.click()
        await page.getByRole('button', { name: 'Continue', exact: true }).click()
        await page.getByRole('tab', { name: 'Files' }).click()
        await expect(page.getByRole('gridcell', { name: 'synthetic-glucose.pdf' })).toHaveCount(1)
        console.log('PASS: live API extracted the synthetic value 90, and the confirmed PDF was saved in Files.')
    } catch (error) {
        console.error('Incomplete live smoke stage: ' + stage + ' (' + error.name + ').')
        process.exitCode = 1
    } finally {
        await browser.close()
    }
}
main().catch(error => { console.error('Live smoke could not start (' + error.name + ').'); process.exitCode = 1 })
