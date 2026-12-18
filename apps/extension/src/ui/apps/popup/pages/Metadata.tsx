import { KnownRequestIdOnly } from "extension-core"
import { FC, useCallback, useEffect, useMemo } from "react"
import { Trans, useTranslation } from "react-i18next"
import { Navigate, useParams } from "react-router-dom"
import { Button } from "taostats-ui"

import { notify } from "@taostats/components/Notifications"
import { shortenAddress } from "@taostats/util/shortenAddress"
import { api } from "@ui/api"
import { useAnalytics } from "@ui/hooks/useAnalytics"
import { useRequest } from "@ui/state"
import { closeWalletSurfaceAfterApproval } from "@ui/util/closeWalletSurface"
import { useCloseIfRequestMissing } from "@ui/util/useCloseIfRequestMissing"

import { PopupContent, PopupFooter, PopupHeader, PopupLayout } from "../Layout/PopupLayout"

export const Metadata: FC<{ className?: string }> = ({ className }) => {
  const { t } = useTranslation()
  const { id } = useParams<"id">() as KnownRequestIdOnly<"metadata">
  const metadataRequest = useRequest(id)
  const { popupOpenEvent } = useAnalytics()
  useEffect(() => {
    popupOpenEvent("metadata")
  }, [popupOpenEvent])

  useCloseIfRequestMissing(id)

  const approve = useCallback(async () => {
    if (!metadataRequest) return
    try {
      await api.approveMetaRequest(metadataRequest.id)
      void closeWalletSurfaceAfterApproval()
    } catch (err) {
      notify({ type: "error", title: "Failed to update", subtitle: (err as Error).message })
    }
  }, [metadataRequest])

  const reject = useCallback(() => {
    if (!metadataRequest) return
    void closeWalletSurfaceAfterApproval()
    api.rejectMetaRequest(metadataRequest.id)
  }, [metadataRequest])

  const displayUrl = useMemo(
    () =>
      metadataRequest?.url
        ? new URL(metadataRequest?.url || "").origin // use origin to keep the prefixed protocol
        : (metadataRequest?.url ?? ""),
    [metadataRequest?.url],
  )

  if (!metadataRequest) return <Navigate to="/portfolio" replace />

  const { request } = metadataRequest

  return (
    <PopupLayout className={className}>
      <PopupHeader>{t("Add Network Information")}</PopupHeader>
      <PopupContent>
        <div>
          <div className="px-2 text-center">
            <h1 className="my-4 text-lg">{t("Unknown network")}</h1>
            <p className="text-fg-secondary mt-8">
              <Trans
                t={t}
                defaults="<Highlight>{{site}}</Highlight> wants to add information about a network Taostats doesn't know."
                components={{ Highlight: <span className="text-fg-primary break-all" /> }}
                // only the origin goes through the translation string: the names the site chose
                // are rendered as plain text below, so they can't add markup to this sentence
                values={{ site: displayUrl || t("A site") }}
              />
            </p>
            <p className="text-fg-secondary mt-4">
              {t(
                "Taostats will use it to build your transactions on this network. Only approve if you trust this site.",
              )}
            </p>
          </div>
          <hr className="text-fg-disabled my-10" />
          <div className="text-left">
            <div className="ml-8 inline-grid grid-cols-2 gap-x-4 gap-y-1">
              <div className="text-fg-secondary">{t("Name:")}</div>
              <div className="break-all">{request.chain}</div>
              <div className="text-fg-secondary">{t("Genesis hash:")}</div>
              <div className="font-mono" title={request.genesisHash}>
                {shortenAddress(request.genesisHash, 10, 8)}
              </div>
              <div className="text-fg-secondary">{t("Symbol:")}</div>
              <div>{request.tokenSymbol}</div>
              <div className="text-fg-secondary">{t("Decimals:")}</div>
              <div>{request.tokenDecimals}</div>
            </div>
          </div>
        </div>
      </PopupContent>
      <PopupFooter>
        <div className="grid grid-cols-2 gap-6">
          <Button onClick={reject}>{t("Cancel")}</Button>
          <Button primary onClick={approve}>
            {t("Approve")}
          </Button>
        </div>
      </PopupFooter>
    </PopupLayout>
  )
}
