/**
 * PdfView — a PDF on the screen, the same on iOS, Android and the web: the page counter and the two zoom buttons over a
 * column of pages (planning#1577). The pages are drawn by a page bundled with the app (`embed/pdf/`), which opens only here.
 *
 * The file is untrusted. It is read into memory by the app and handed to a page that has no storage, may make no request and
 * runs no script of the file. A content policy cannot stop a page from leaving its own address, which would take a flaw in
 * the PDF code: the phone refuses that navigation, and a page that is found elsewhere is closed. What the page says back is
 * checked (`parsePageMessage`), and a web link in the file opens only when the caller allows links and the person confirms it.
 * Nothing is written to the device; closing the view drops everything.
 */
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { PDF_LIMITS } from '../../../shared/pdf/pdf-limits.js'
import { linkForPerson, openableLink } from '../../../shared/pdf/pdf-links.js'
import { parsePageMessage, type PdfPageColors, type PdfPageTexts } from '../../../shared/pdf/pdf-messages.js'
import { ZoomIn, ZoomOut } from '../../lib/icons.js'
import { foregroundTimeout } from '../../lib/foreground-timeout.js'
import { log } from '../../lib/logger.js'
import { useAuthHeaders, useHubUrl } from '../../plugins/kit-hub-url.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TABULAR, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import { SheetIconButton } from '../ui/SheetHeader.js'
import { useConfirm } from '../ui/confirm.js'
import { PdfFailureView, type PdfAction } from './PdfFailureView.js'
import { PdfPage } from './PdfPage.js'
import { handOver, type PdfHandover, type PdfPagePort } from './pdf-handover.js'
import { pdfByteLimit, readPdf, type PdfReadResult, type PdfSource } from './pdf-source.js'
import { nextPdfState, PDF_LOADING, type PdfFailure } from './pdf-view-model.js'

const PAGE_SHADOW_ALPHA = 0.25

export interface PdfViewProps {
  /** An address (absolute, or a path on the connected hub; the hub's credential is added by the kit), or the bytes. */
  readonly source: PdfSource
  /** Files above it are not opened. Default and most: 25 MB. */
  readonly maxBytes?: number
  /** Let a web link in the file be tapped; the address is shown and confirmed before it opens outside. Default off. */
  readonly webLinks?: boolean
  /** Called for "Retry" instead of reading the same address again: for a one-time address, give a new `source`. */
  readonly onRetry?: () => void
  /** What else the person can do when the file cannot be shown (Download, Share): two are drawn, one beside "Retry". */
  readonly failureActions?: readonly PdfAction[]
  /** The caller's own words for a failure, such as a refusal of its server; `undefined` keeps the kit's. */
  readonly failureText?: (failure: PdfFailure) => string | undefined
  readonly testID?: string
}

function toFailure(result: Exclude<PdfReadResult, { kind: 'bytes' }>, limit: number): PdfFailure {
  return result.kind === 'tooLarge'
    ? { why: 'tooLarge', size: result.size, limit }
    : { why: 'unreachable', status: result.status, reason: result.reason }
}

export function PdfView({ source, maxBytes, webLinks = false, onRetry, failureActions, failureText, testID }: PdfViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const hubUrl = useHubUrl()
  const authHeaders = useAuthHeaders()
  const [state, dispatch] = useReducer(nextPdfState, PDF_LOADING)
  const [attempt, setAttempt] = useState(0)

  const port = useRef<PdfPagePort | null>(null)
  const file = useRef<Uint8Array | null>(null)
  const pageReady = useRef(false)
  const handover = useRef<PdfHandover | null>(null)
  /** The page's next word is due before this ends: its first one, then those while it opens the file. */
  const silence = useRef<(() => void) | null>(null)
  const reading = useRef<AbortController | null>(null)
  const asking = useRef(false)

  const url = 'url' in source ? source.url : null
  const given = 'bytes' in source ? source.bytes : null
  const limit = pdfByteLimit(maxBytes)
  // Another file, or another try, gets a page of its own: one page opens one file.
  const [session, setSession] = useState({ id: 0, url, given, limit, webLinks, attempt })
  if (session.url !== url || session.given !== given || session.limit !== limit || session.webLinks !== webLinks || session.attempt !== attempt) {
    setSession({ id: session.id + 1, url, given, limit, webLinks, attempt })
  }
  const access = useRef({ hubUrl, authHeaders })
  access.current = { hubUrl, authHeaders }

  const pageColors = useMemo<PdfPageColors>(
    () => ({ surround: colors.surfaceHover, paper: colors.onPicture, shadow: withAlpha(colors.mediaBlack, PAGE_SHADOW_ALPHA), note: colors.neutralFill }),
    [colors],
  )
  const texts = useMemo<PdfPageTexts>(
    () => ({ page: t('v2.kit.pdf.page', { page: '{{page}}', pages: '{{pages}}' }), pageFailed: t('v2.kit.pdf.pageFailed'), document: t('v2.kit.pdf.document') }),
    [t],
  )
  const look = useRef({ colors: pageColors, texts })
  look.current = { colors: pageColors, texts }

  const hush = useCallback(() => {
    silence.current?.()
    silence.current = null
  }, [])

  /** Ends the read and lets go of the file. */
  const release = useCallback(() => {
    hush()
    reading.current?.abort()
    reading.current = null
    file.current = null
    handover.current = null
  }, [hush])

  const fail = useCallback(
    (failure: PdfFailure) => {
      release()
      // The hub's word helps to find out why; the address is a credential and stays out.
      const answer = failure.why === 'unreachable' ? { status: failure.status, reason: failure.reason } : {}
      log.info('pdf', 'not shown', { why: failure.why, ...answer })
      dispatch({ t: 'fail', failure })
    },
    [release],
  )

  /** The page has this long to say the next thing, not counting the time the app is away. */
  const expectWord = useCallback(
    (ms: number) => {
      hush()
      silence.current = foregroundTimeout(() => fail({ why: 'failed' }), ms)
    },
    [hush, fail],
  )

  /** Once both are there, in whichever order they came. */
  const start = useCallback(() => {
    const bytes = file.current
    if (bytes === null || !pageReady.current || port.current === null) return
    file.current = null
    expectWord(PDF_LIMITS.silenceMs)
    port.current.send({ t: 'init', ...look.current, links: webLinks })
    handover.current = handOver(port.current, bytes)
  }, [expectWord, webLinks])

  useEffect(() => {
    const stop = new AbortController()
    reading.current = stop
    dispatch({ t: 'start' })
    const take = (result: PdfReadResult): void => {
      if (stop.signal.aborted) return
      if (result.kind !== 'bytes') {
        fail(toFailure(result, limit))
        return
      }
      file.current = result.bytes
      start()
    }
    if (given !== null) take(given.length > limit ? { kind: 'tooLarge', size: given.length } : { kind: 'bytes', bytes: given })
    else if (url !== null) {
      const address = access.current.hubUrl(url)
      readPdf({ url: address, headers: access.current.authHeaders(address), maxBytes: limit, signal: stop.signal }).then(take, () => undefined)
    }
    return () => {
      release()
      pageReady.current = false
    }
  }, [session.id, url, given, limit, start, fail, release])

  useEffect(() => {
    // Before it said hello the page hears nothing; `init` then carries the look of that moment.
    if (pageReady.current) port.current?.send({ t: 'look', colors: pageColors, texts })
  }, [pageColors, texts])

  const askLink = useCallback(
    async (address: string): Promise<void> => {
      if (asking.current) return
      asking.current = true
      try {
        const yes = await confirm({ title: t('v2.kit.pdf.linkTitle'), message: linkForPerson(address), confirmLabel: t('v2.kit.pdf.linkOpen') })
        if (yes) await Linking.openURL(address)
      } catch (error) {
        log.warn('pdf', 'link not opened', { error: error instanceof Error ? error.message : String(error) })
      } finally {
        asking.current = false
      }
    },
    [confirm, t],
  )

  const onMessage = useCallback(
    (raw: unknown) => {
      const message = parsePageMessage(raw)
      if (message === null) return
      if (message.t === 'hello') {
        // Only the first hello ends the wait: a page cannot use it to stop the clock while it opens the file.
        if (!pageReady.current) hush()
        pageReady.current = true
        start()
      } else if (message.t === 'got') {
        expectWord(PDF_LIMITS.silenceMs)
        handover.current?.taken(message.bytes)
      } else if (message.t === 'link') {
        const address = webLinks ? openableLink(message.url) : null
        if (address !== null) void askLink(address)
      } else {
        if (message.t === 'opened') hush()
        if (message.t === 'failed') release()
        dispatch(message)
      }
    },
    [start, expectWord, hush, release, webLinks, askLink],
  )

  const onPort = useCallback(
    (next: PdfPagePort | null) => {
      port.current = next
      // A page that cannot load (a missing file, a refused address) says nothing, and is told from a slow one only by time.
      if (next !== null && !pageReady.current) expectWord(PDF_LIMITS.helloMs)
    },
    [expectWord],
  )
  const onBroken = useCallback(
    (detail: string) => {
      log.warn('pdf', 'page broken', { detail })
      fail({ why: 'failed' })
    },
    [fail],
  )
  const zoom = (step: 1 | -1) => (): void => port.current?.send({ t: 'zoom', step })

  if (state.kind === 'failed') {
    return (
      <PdfFailureView
        failure={state.failure}
        onRetry={onRetry ?? (() => setAttempt((n) => n + 1))}
        actions={failureActions}
        text={failureText?.(state.failure)}
        testID={testID}
      />
    )
  }
  const open = state.kind === 'open' ? state : null
  const counter = open === null ? t('v2.kit.pdf.opening') : t('v2.kit.pdf.page', { page: open.page, pages: open.pages })
  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.bar}>
        <Text style={[styles.counter, TABULAR, { color: colors.foregroundMuted }]} numberOfLines={1} accessibilityLiveRegion="polite">
          {counter}
        </Text>
        <SheetIconButton icon={ZoomOut} label={t('v2.kit.pdf.zoomOut')} onPress={zoom(-1)} disabled={open?.canZoomOut !== true} />
        <SheetIconButton icon={ZoomIn} label={t('v2.kit.pdf.zoomIn')} onPress={zoom(1)} disabled={open?.canZoomIn !== true} />
      </View>
      <View style={[styles.pages, { backgroundColor: colors.surfaceHover }]}>
        <PdfPage key={session.id} onPort={onPort} onMessage={onMessage} onBroken={onBroken} background={colors.surfaceHover} />
        {open === null ? (
          <View style={[styles.wait, { backgroundColor: colors.surfaceHover }]} accessibilityRole="progressbar" accessibilityLabel={counter}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  counter: { flex: 1, fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  pages: { flex: 1, minHeight: 0 },
  wait: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
})
