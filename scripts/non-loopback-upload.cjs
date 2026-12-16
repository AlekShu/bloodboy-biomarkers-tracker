const { createRequire } = require('node:module')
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
    const baseURL = 'http://100.80.107.19:4500'
    const browser = await chromium.launch()
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
        page.setDefaultTimeout(90000)
        let modelCalls = 0
        await page.route('https://api.openai.com/**', async route => {
            const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }
            if (route.request().method() === 'OPTIONS') {
                await route.fulfill({ status: 204, headers })
                return
            }
            if (route.request().method() === 'POST') modelCalls++
            await route.fulfill({ headers, json: { choices: [{ message: { content: JSON.stringify({
                biomarkers: [{ name: 'Glucose', originalName: 'Glucose', value: 90, unit: 'mg/dL', ucumCode: 'mg/dL', order: 0 }],
                labName: 'Synthetic QA Lab',
                testDate: '2026-04-26',
            }) } }] } })
        })
        await page.goto(baseURL + '/data', { waitUntil: 'domcontentloaded' })
        await page.waitForFunction(() => !!window.__bloodboyE2E)
        await page.evaluate(() => window.__bloodboyE2E.reset())
        await page.reload({ waitUntil: 'domcontentloaded' })
        const capabilities = await page.evaluate(() => ({ secure: isSecureContext, subtle: !!crypto.subtle }))
        expect(capabilities).toEqual({ secure: false, subtle: false })
        const upload = () => page.locator('input[name="file"]').setInputFiles({
            name: 'non-loopback-synthetic.pdf',
            mimeType: 'application/pdf',
            buffer: syntheticPdf(),
        })
        await upload()
        await expect(page.getByText('Glucose', { exact: true }).first()).toBeVisible({ timeout: 60000 })
        await page.getByRole('button', { name: 'Approve Page 1' }).click()
        await page.getByRole('button', { name: 'Continue', exact: true }).click()
        expect(modelCalls).toBe(1)
        console.log('PASS: fresh PDF parsed and confirmed without SubtleCrypto.')
        await upload()
        await expect(page.getByText('File excluded as duplicate')).toBeVisible()
        expect(modelCalls).toBe(1)
        await page.getByRole('tab', { name: 'Files' }).click()
        await expect(page.getByRole('gridcell', { name: 'non-loopback-synthetic.pdf' })).toHaveCount(1)
        console.log('PASS: identical re-upload is excluded without a second model request or extra document.')
        await page.screenshot({ path: resolve(process.argv[2], 'manual-non-loopback-duplicate.png'), animations: 'disabled' })
    } finally {
        await browser.close()
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
