'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { useSpotPanel } from '@/contexts/SpotPanelContext'
import {
  useSpotHistorySync,
  useSpotNavigation,
} from '@/hooks/useSpotNavigation'
import { useBreakpoint } from '@/hooks/useBreakpoint'
import { useMobileSpotSheet } from '@/hooks/useMobileSpotSheet'
import {
  getMobileBottomInset,
  type SpotSheetSnap,
} from '@/lib/spotFocusPadding'
import { SPOT_PANEL } from '@/constants/spotPanel'

interface UseSpotPanelControllerOptions {
  sheetDragEnabled?: boolean
}

export function useSpotPanelController({
  sheetDragEnabled = true,
}: UseSpotPanelControllerOptions = {}): {
  panelRef: RefObject<HTMLDivElement | null>
  isDesktop: boolean
  isSpotOpen: boolean
  closeSpot: () => void
  rendered: boolean
  entered: boolean
  viewportWidth: number
  snap: ReturnType<typeof useMobileSpotSheet>['snap']
  onHeaderPointerDown: ReturnType<
    typeof useMobileSpotSheet
  >['onHeaderPointerDown']
  onPeekPanelPointerDown: ReturnType<
    typeof useMobileSpotSheet
  >['onPeekPanelPointerDown']
  sheetStyle: ReturnType<typeof useMobileSpotSheet>['sheetStyle']
} {
  const { mobileSheetSnap, setMobileSheetSnap, setMobileBottomInset } =
    useSpotPanel()
  useSpotHistorySync()
  const { isSpotOpen, closeSpot } = useSpotNavigation()
  const { isSpotPanelDesktop: isDesktop, width: viewportWidth } =
    useBreakpoint()
  const panelRef = useRef<HTMLDivElement>(null)

  const [rendered, setRendered] = useState(isSpotOpen)
  const [entered, setEntered] = useState(false)

  useLayoutEffect(() => {
    if (isSpotOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRendered(true)
      const id = requestAnimationFrame(() => setEntered(true))
      return (): void => cancelAnimationFrame(id)
    }
    setEntered(false)
    const t = setTimeout(() => setRendered(false), SPOT_PANEL.transitionMs)
    return (): void => clearTimeout(t)
  }, [isSpotOpen])

  const isMobile = !isDesktop && rendered

  const handleSnapChange = useCallback(
    (snap: SpotSheetSnap): void => {
      setMobileSheetSnap(snap)
      setMobileBottomInset(
        snap === 'closed' ? null : getMobileBottomInset(snap, viewportWidth)
      )
    },
    [setMobileBottomInset, setMobileSheetSnap, viewportWidth]
  )

  const { snap, onHeaderPointerDown, onPeekPanelPointerDown, sheetStyle } =
    useMobileSpotSheet({
      enabled: isMobile,
      isPresented: isSpotOpen && entered,
      dragEnabled: sheetDragEnabled,
      onRequestClose: closeSpot,
      onSnapChange: isMobile ? handleSnapChange : undefined,
      panelRef,
    })

  useEffect(() => {
    if (!isMobile || sheetDragEnabled) return
    handleSnapChange('peek')
  }, [isMobile, sheetDragEnabled, handleSnapChange])

  useEffect(() => {
    if (!isSpotOpen || isDesktop) {
      setMobileBottomInset(null)
      return
    }

    const syncInset = (): void => {
      handleSnapChange(mobileSheetSnap)
    }

    syncInset()
    window.addEventListener('resize', syncInset)
    return (): void => window.removeEventListener('resize', syncInset)
  }, [
    isSpotOpen,
    isDesktop,
    handleSnapChange,
    mobileSheetSnap,
    setMobileBottomInset,
  ])

  useEffect(() => {
    if (!isSpotOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeSpot()
    }
    window.addEventListener('keydown', onKey)
    return (): void => window.removeEventListener('keydown', onKey)
  }, [isSpotOpen, closeSpot])

  return {
    panelRef,
    isDesktop,
    isSpotOpen,
    closeSpot,
    rendered,
    entered,
    viewportWidth,
    snap,
    onHeaderPointerDown,
    onPeekPanelPointerDown,
    sheetStyle,
  }
}
