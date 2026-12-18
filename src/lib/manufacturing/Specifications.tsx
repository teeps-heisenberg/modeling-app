import type { ChangeEvent } from 'react'
import type { FactoryOptions } from '@src/lib/manufacturing/api'

export function Specifications({
  catalog,
  input,
  optional = false,
}: {
  catalog: FactoryOptions
  input: (
    name: string,
    fallback?: string
  ) => {
    name: string
    value: string
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void
  }
  optional?: boolean
}) {
  return (
    <>
      <label>
        Material
        <select required={!optional} {...input('material')}>
          <option disabled={!optional} value="">
            {optional ? 'Choose…' : 'Select material'}
          </option>
          {catalog.materials.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Finish
        <select required={!optional} {...input('finish')}>
          <option disabled={!optional} value="">
            {optional ? 'Choose…' : 'Select finish'}
          </option>
          {catalog.finishes.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Quantity
        <input
          required
          type="number"
          min={1}
          step={1}
          {...input('quantity', '1')}
        />
      </label>
    </>
  )
}
