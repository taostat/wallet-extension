import { ArrowRight } from "@untitledui/icons/ArrowRight"
import { InfoCircle } from "@untitledui/icons/InfoCircle"
import { useCallback, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button, Checkbox, Tooltip, TooltipContent, TooltipTrigger } from "taostats-ui"

import { Mnemonic } from "@ui/domains/Mnemonic/Mnemonic"
import { MnemonicWordCountSwitch } from "@ui/domains/Mnemonic/MnemonicWordCountSwitch"

import { Stages, useMnemonicCreateModal } from "./context"
import { MnemonicCreateModalDialog } from "./Dialog"

const MnemonicFormInner = () => {
  const { t } = useTranslation()
  const {
    mnemonic,
    setConfirmed,
    wordsCount,
    isWordsCountFixed,
    setWordsCount,
    setStage,
    complete,
  } = useMnemonicCreateModal()
  const [canConfirm, setCanConfirm] = useState(false)

  const handleContinueClick = useCallback(() => {
    if (!mnemonic) return
    setStage(Stages.Verify)
  }, [mnemonic, setStage])

  const handleMnemonicRevealed = useCallback(() => {
    setCanConfirm(true)
  }, [])

  return (
    <div className="flex grow flex-col gap-8">
      <div className="flex flex-col gap-2">
        {!isWordsCountFixed && (
          <div className="flex items-center justify-end gap-2 py-2 text-sm">
            <MnemonicWordCountSwitch value={wordsCount} onChange={setWordsCount} />{" "}
            <Tooltip placement="bottom-end">
              <TooltipTrigger className="hover:text-fg-primary">
                <InfoCircle className="text-fg-secondary inline" />
              </TooltipTrigger>
              <TooltipContent>
                {t(
                  "The 12-word phrase is easier to remember, while the 24-word phrase offers higher entropy and is more resistant to brute force attacks.",
                )}
              </TooltipContent>
            </Tooltip>
          </div>
        )}
        <Mnemonic mnemonic={mnemonic} onReveal={handleMnemonicRevealed} />
      </div>

      <div className="flex flex-col gap-4">
        <Checkbox
          disabled={!canConfirm}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="text-fg-secondary hover:text-fg-primary [&>span]:leading-paragraph !gap-4 text-sm"
        >
          {t("I have backed up my recovery phrase, don’t remind me anymore")}
        </Checkbox>
        <div className="flex flex-col gap-3">
          <Button
            primary
            fullWidth
            disabled={!canConfirm}
            onClick={handleContinueClick}
            icon={ArrowRight}
          >
            {t("Verify recovery phrase")}
          </Button>
          <button
            className="text-fg-tertiary hover:text-fg-primary flex h-[22px] cursor-pointer gap-2.5 self-center text-sm font-bold"
            onClick={complete}
            type="button"
            data-testid="mnemonic-skip-verification-button"
          >
            {t("Skip Verification")}
          </button>
        </div>
      </div>
    </div>
  )
}

export const MnemonicCreateForm = () => {
  const { t } = useTranslation()
  return (
    <MnemonicCreateModalDialog title={t("New recovery phrase")}>
      <div className={"flex w-full min-w-[580px] flex-col"}>
        <div className="text-fg-secondary text-sm">
          {t(
            "Your recovery phrase gives you access to your wallet and funds. Write it down and store it in a secure location.",
          )}
        </div>
        <MnemonicFormInner />
      </div>
    </MnemonicCreateModalDialog>
  )
}
