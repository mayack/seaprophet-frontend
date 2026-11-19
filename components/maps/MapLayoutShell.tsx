import React from 'react'
import { SpotPanelProvider } from '@/contexts/SpotPanelContext'
import { HomeSpotProvider } from '@/contexts/HomeSpotContext'
import { NowConditionsProvider } from '@/contexts/NowConditionsContext'
import { TopBarProvider } from '@/contexts/TopBarContext'
import { MapNavigator } from '@/components/maps/MapNavigator'
import { MapShellFrame } from '@/components/maps/MapShellFrame'
import { SpotBox } from '@/components/spot/SpotBox'
import { SpotDocumentTitle } from '@/components/spot/SpotDocumentTitle'

export function MapLayoutShell({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <HomeSpotProvider>
      <NowConditionsProvider>
        <TopBarProvider>
          <SpotPanelProvider>
            <SpotDocumentTitle />
            <MapShellFrame>
              <MapNavigator height="100%" />
              {children}
              <SpotBox />
            </MapShellFrame>
          </SpotPanelProvider>
        </TopBarProvider>
      </NowConditionsProvider>
    </HomeSpotProvider>
  )
}
