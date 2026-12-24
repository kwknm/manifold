import * as React from "react"
import {
  RiArrowLeftLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiBookmarkFill,
  RiBookmarkLine,
  RiListUnordered,
  RiSettings3Line,
  RiStickyNoteLine,
} from "@remixicon/react"

import { ReaderSettingsPanel } from "@/components/reader/reader-settings"
import { ReaderToc } from "@/components/reader/reader-toc"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { READER_PALETTES } from "@/lib/reader/reader-theme"
import type { ProgressSyncState } from "@/lib/reader/progress-sync"
import type {
  ReaderEngine,
  ReaderSettings,
  ReaderSnapshot,
  ReaderTarget,
} from "@/lib/reader/types"

export type ReaderShellProps = {
  title: string
  snapshot: ReaderSnapshot
  syncState: ProgressSyncState
  settings: ReaderSettings
  engine: ReaderEngine | null
  tocOpen: boolean
  onTocOpenChange: (open: boolean) => void
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  resetConfirmOpen: boolean
  onResetConfirmOpenChange: (open: boolean) => void
  onBack: () => void
  onPrev: () => void
  onNext: () => void
  onMarkFinished: () => void
  onMarkReading: () => void
  onResetProgress: () => void
  onSettingsChange: (settings: ReaderSettings) => void
  isCurrentPositionBookmarked: boolean
  isBookmarkPending: boolean
  onToggleBookmark: () => void
  onOpenAnnotations: () => void
  overlay?: React.ReactNode
  children?: React.ReactNode
}

export function ReaderShell({
  title,
  snapshot,
  syncState,
  settings,
  engine,
  tocOpen,
  onTocOpenChange,
  settingsOpen,
  onSettingsOpenChange,
  resetConfirmOpen,
  onResetConfirmOpenChange,
  onBack,
  onPrev,
  onNext,
  onMarkFinished,
  onMarkReading,
  onResetProgress,
  onSettingsChange,
  isCurrentPositionBookmarked,
  isBookmarkPending,
  onToggleBookmark,
  onOpenAnnotations,
  overlay,
  children,
}: ReaderShellProps) {
  const palette = READER_PALETTES[settings.theme]
  const percent = snapshot.percent
  const canGoTo = (target: ReaderTarget) => {
    if (!engine) {
      return
    }
    void engine.goTo(target)
  }

  const syncLabel =
    syncState.status === "saved"
      ? READER_MESSAGES.saved
      : syncState.status === "saving"
        ? READER_MESSAGES.saving
        : syncState.status === "error"
          ? READER_MESSAGES.savedOffline
          : null

  const progressAria =
    percent === null
      ? {}
      : { "aria-valuenow": Math.round(percent) }

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden"
      style={{
        backgroundColor: palette.background,
        color: palette.text,
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <header
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-2 py-2"
        style={{ borderColor: `${palette.muted}44` }}
      >
        <Button
          aria-label={READER_MESSAGES.backToBook}
          onClick={onBack}
          size="icon-sm"
          variant="ghost"
        >
          <RiArrowLeftLine />
        </Button>

        <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-medium">
          {title}
        </h1>

        <div
          aria-label="Reading progress"
          aria-valuemax={100}
          aria-valuemin={0}
          className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full sm:block"
          style={{ backgroundColor: `${palette.muted}33` }}
          role="progressbar"
          {...progressAria}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: percent === null ? "30%" : `${Math.max(0, Math.min(100, percent))}%`,
              backgroundColor: palette.accent,
              opacity: percent === null ? 0.5 : 1,
            }}
          />
        </div>

        <span
          className="min-w-9 shrink-0 text-right text-xs tabular-nums"
          style={{ color: palette.muted }}
        >
          {percent === null ? "—" : `${Math.round(percent)}%`}
        </span>

        <Button
          aria-label={
            isCurrentPositionBookmarked
              ? READER_MESSAGES.removeBookmark
              : READER_MESSAGES.addBookmark
          }
          aria-pressed={isCurrentPositionBookmarked}
          disabled={
            snapshot.phase !== "ready" ||
            snapshot.location === null ||
            isBookmarkPending
          }
          onClick={onToggleBookmark}
          size="icon-sm"
          variant="ghost"
        >
          {isCurrentPositionBookmarked ? (
            <RiBookmarkFill />
          ) : (
            <RiBookmarkLine />
          )}
        </Button>

        <Button
          aria-label={READER_MESSAGES.annotations}
          onClick={onOpenAnnotations}
          size="icon-sm"
          variant="ghost"
        >
          <RiStickyNoteLine />
        </Button>

        <Button
          aria-label={READER_MESSAGES.contents}
          disabled={snapshot.toc.length === 0}
          onClick={() => onTocOpenChange(true)}
          size="icon-sm"
          variant="ghost"
        >
          <RiListUnordered />
        </Button>

        <Button
          aria-label={READER_MESSAGES.settings}
          onClick={() => onSettingsOpenChange(true)}
          size="icon-sm"
          variant="ghost"
        >
          <RiSettings3Line />
        </Button>

        <Button onClick={onMarkFinished} size="sm" variant="ghost">
          {READER_MESSAGES.markFinished}
        </Button>
        <Button onClick={onMarkReading} size="sm" variant="ghost">
          {READER_MESSAGES.markReading}
        </Button>
        <Button
          onClick={() => onResetConfirmOpenChange(true)}
          size="sm"
          variant="ghost"
        >
          {READER_MESSAGES.resetProgress}
        </Button>

        {syncLabel ? (
          <span
            aria-live="polite"
            className="hidden shrink-0 pl-1 text-xs whitespace-nowrap md:inline"
            style={{ color: palette.muted }}
          >
            {syncLabel}
          </span>
        ) : null}
      </header>

      <div className="relative min-h-0 flex-1">
        <div className="h-full w-full">{children}</div>

        <Button
          aria-label={READER_MESSAGES.prevPage}
          className="absolute top-1/2 left-2 z-10 -translate-y-1/2 opacity-70 shadow-sm hover:opacity-100"
          onClick={onPrev}
          size="icon-lg"
          style={{
            backgroundColor: palette.background,
            color: palette.text,
            borderColor: `${palette.muted}55`,
          }}
          variant="outline"
        >
          <RiArrowLeftSLine />
        </Button>
        <Button
          aria-label={READER_MESSAGES.nextPage}
          className="absolute top-1/2 right-2 z-10 -translate-y-1/2 opacity-70 shadow-sm hover:opacity-100"
          onClick={onNext}
          size="icon-lg"
          style={{
            backgroundColor: palette.background,
            color: palette.text,
            borderColor: `${palette.muted}55`,
          }}
          variant="outline"
        >
          <RiArrowRightSLine />
        </Button>

        {overlay ? (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center"
            style={{ backgroundColor: palette.background }}
          >
            {overlay}
          </div>
        ) : null}
      </div>

      <ReaderToc
        onOpenChange={onTocOpenChange}
        onSelect={canGoTo}
        open={tocOpen}
        toc={snapshot.toc}
      />

      <ReaderSettingsPanel
        onChange={onSettingsChange}
        onOpenChange={onSettingsOpenChange}
        open={settingsOpen}
        settings={settings}
      />

      <Dialog
        open={resetConfirmOpen}
        onOpenChange={onResetConfirmOpenChange}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{READER_MESSAGES.resetProgressConfirmTitle}</DialogTitle>
            <DialogDescription>
              {READER_MESSAGES.resetProgressConfirmBody}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              onClick={() => onResetConfirmOpenChange(false)}
              variant="outline"
            >
              {READER_MESSAGES.cancel}
            </Button>
            <Button
              onClick={() => {
                onResetConfirmOpenChange(false)
                onResetProgress()
              }}
              variant="destructive"
            >
              {READER_MESSAGES.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
