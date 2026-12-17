'use client'

import { Fragment } from 'react'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  HEIGHT_OPTIONS,
  TEMPERATURE_OPTIONS,
  WIND_SPEED_OPTIONS,
  type UserUnits,
} from '@/constants/units'
import { useUnitSettings } from '@/hooks/useUnitSettings'
import { SETTINGS_TAB_FOCUS } from './tabFocus'

const UNIT_SETTINGS = [
  { key: 'wind_speed', label: 'Wind speed', options: WIND_SPEED_OPTIONS },
  { key: 'surf_height', label: 'Surf height', options: HEIGHT_OPTIONS },
  { key: 'swell_height', label: 'Swell height', options: HEIGHT_OPTIONS },
  { key: 'tide_height', label: 'Tide height', options: HEIGHT_OPTIONS },
  { key: 'temperature', label: 'Temperature', options: TEMPERATURE_OPTIONS },
] as const satisfies readonly {
  key: keyof UserUnits
  label: string
  options: readonly { value: string; label: string }[]
}[]

export function UnitSettings(): React.JSX.Element {
  const { units, changeUnit } = useUnitSettings()

  return (
    <FieldGroup>
      {UNIT_SETTINGS.map(({ key, label, options }, index) => (
        <Fragment key={key}>
          {index > 0 ? <FieldSeparator /> : null}
          <Field orientation="horizontal">
            <FieldLabel>{label}</FieldLabel>
            <Tabs
              value={units[key]}
              onValueChange={(value) => changeUnit(key, value)}
            >
              <TabsList>
                {options.map((option) => (
                  <TabsTrigger
                    key={option.value}
                    value={option.value}
                    className={SETTINGS_TAB_FOCUS}
                  >
                    {option.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </Field>
        </Fragment>
      ))}
    </FieldGroup>
  )
}
