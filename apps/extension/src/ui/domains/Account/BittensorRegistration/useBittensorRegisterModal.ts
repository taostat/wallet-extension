import { bind } from "@react-rxjs/core"
import { useCallback } from "react"
import { BehaviorSubject } from "rxjs"

import { useGlobalOpenClose } from "@taostats/hooks/useGlobalOpenClose"

export type BittensorRegisterOpenOptions = {
  /** the rotating account to register */
  address: string
  networkId?: string
}

const args$ = new BehaviorSubject<{ args: BittensorRegisterOpenOptions; openKey: number } | null>(
  null,
)
const [useArgs] = bind(args$)

export const useBittensorRegisterModal = () => {
  const { isOpen, open: innerOpen, close } = useGlobalOpenClose("BittensorRegisterModal")
  const state = useArgs()

  const open = useCallback(
    (args: BittensorRegisterOpenOptions) => {
      // a new key resets the wizard of a previous opening
      args$.next({ args, openKey: (args$.value?.openKey ?? 0) + 1 })
      innerOpen()
    },
    [innerOpen],
  )

  return { isOpen, open, close, args: state?.args ?? null, openKey: state?.openKey ?? 0 }
}
