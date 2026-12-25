#!/usr/bin/env node
/** Writes `assets/pdf/pdf-page.html`; see `scripts/lib/pdf-page.mjs`. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { buildPdfPage, PDF_PAGE } from './lib/pdf-page.mjs'

const html = await buildPdfPage()
mkdirSync(dirname(PDF_PAGE), { recursive: true })
writeFileSync(PDF_PAGE, html)
const kb = (n) => `${Math.round(n / 1024)} KB`
console.log(`assets/pdf/pdf-page.html: ${kb(Buffer.byteLength(html))}, ${kb(gzipSync(html).length)} gzipped`)
