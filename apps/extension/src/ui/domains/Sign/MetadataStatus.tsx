import { HexString } from "@polkadot/util/types"
import { LinkExternal01 } from "@untitledui/icons/LinkExternal01"
import { ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"

import { useMetadataUpdates } from "@ui/hooks/useMetadataUpdates"

import { SignAlertMessage } from "./SignAlertMessage"

type Props = {
  genesisHash?: HexString
  specVersion?: number
}

export const MetadataStatus = ({ genesisHash, specVersion }: Props) => {
  const { t } = useTranslation()
  const { isKnownChain, isMetadataUpdating, hasMetadataUpdateFailed, requiresUpdate } =
    useMetadataUpdates(genesisHash, specVersion)

  if (!genesisHash) return null

  if (isMetadataUpdating)
    return <LoadingAlert>{t("Updating network metadata, please wait.")}</LoadingAlert>

  // the wallet fetches the metadata of networks it knows itself: it can't be updated manually
  if (hasMetadataUpdateFailed && isKnownChain)
    return (
      <ErrorAlert>
        {t(
          "Failed to update network metadata. Please try again later or your transaction may fail.",
        )}
      </ErrorAlert>
    )

  if (hasMetadataUpdateFailed)
    return (
      <ErrorAlert>
        {t(
          "Failed to update metadata. Please update metadata manually or your transaction may fail.",
        )}
      </ErrorAlert>
    )

  if (requiresUpdate && !isKnownChain)
    return (
      <ErrorAlert>
        <Trans t={t}>
          Network metadata missing.
          <br />
          Please{" "}
          <a
            href={`${window.location.origin}/dashboard.html#/settings/networks-tokens/networks/add`}
            target="_blank"
            rel="noreferrer noopener"
            className="text-fg-tertiary hover:text-fg-primary"
          >
            add this chain to Taostats&nbsp;
            <LinkExternal01 className="inline" />
          </a>{" "}
          in order to update the metadata or your transaction may fail.
        </Trans>
      </ErrorAlert>
    )

  if (requiresUpdate)
    return (
      <ErrorAlert>{t("Network metadata is out of date. Your transaction may fail.")}</ErrorAlert>
    )

  return null
}

const LoadingAlert = ({ children }: { children: ReactNode }) => (
  <SignAlertMessage className="!my-3" type="warning" iconSize="base" processing>
    {children}
  </SignAlertMessage>
)

const ErrorAlert = ({ children }: { children: ReactNode }) => (
  <SignAlertMessage className="!my-3" type="error" iconSize="base">
    {children}
  </SignAlertMessage>
)
