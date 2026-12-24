import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import { READER_MESSAGES } from "@/lib/reader/messages"
import type { ReaderSettings } from "@/lib/reader/types"

const THEME_LABELS: Record<ReaderSettings["theme"], string> = {
  light: "Light",
  sepia: "Sepia",
  dark: "Dark",
}

const FONT_LABELS: Record<ReaderSettings["fontFamily"], string> = {
  georgia: "Georgia",
  serif: "Times New Roman",
  sans: "Sans",
}

const FLOW_LABELS: Record<ReaderSettings["flow"], string> = {
  paginated: "Paginated",
  scrolled: "Scrolled",
}

const ZOOM_LABELS: Record<ReaderSettings["zoomMode"], string> = {
  fitWidth: "Fit width",
  fitPage: "Fit page",
}

export function ReaderSettingsPanel({
  open,
  onOpenChange,
  settings,
  onChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: ReaderSettings
  onChange: (settings: ReaderSettings) => void
}) {
  const update = (patch: Partial<ReaderSettings>) => {
    onChange({ ...settings, ...patch })
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{READER_MESSAGES.settings}</SheetTitle>
          <SheetDescription>Display preferences for the reader.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 px-4 pb-6">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-theme">Theme</Label>
            <Select
              value={settings.theme}
              onValueChange={(value) => {
                if (value) {
                  update({ theme: value as ReaderSettings["theme"] })
                }
              }}
            >
              <SelectTrigger className="w-full" id="reader-theme">
                <SelectValue>
                  {(value) =>
                    THEME_LABELS[String(value) as ReaderSettings["theme"]]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="sepia">Sepia</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-font-family">Font</Label>
            <Select
              value={settings.fontFamily}
              onValueChange={(value) => {
                if (value) {
                  update({
                    fontFamily: value as ReaderSettings["fontFamily"],
                  })
                }
              }}
            >
              <SelectTrigger className="w-full" id="reader-font-family">
                <SelectValue>
                  {(value) =>
                    FONT_LABELS[String(value) as ReaderSettings["fontFamily"]]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="georgia">Georgia</SelectItem>
                <SelectItem value="serif">Times New Roman</SelectItem>
                <SelectItem value="sans">Sans</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-font-size">
              Font size: {settings.fontSize}px
            </Label>
            <Slider
              max={28}
              min={14}
              step={1}
              thumbLabel="Font size"
              value={settings.fontSize}
              onValueChange={(value) => update({ fontSize: value })}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-line-height">
              Line height: {settings.lineHeight.toFixed(1)}
            </Label>
            <Slider
              max={2.2}
              min={1.2}
              step={0.1}
              thumbLabel="Line height"
              value={settings.lineHeight}
              onValueChange={(value) => update({ lineHeight: value })}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-max-width">
              Column width: {settings.maxWidth}px
            </Label>
            <Slider
              max={1000}
              min={480}
              step={20}
              thumbLabel="Column width"
              value={settings.maxWidth}
              onValueChange={(value) => update({ maxWidth: value })}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-flow">EPUB layout</Label>
            <Select
              value={settings.flow}
              onValueChange={(value) => {
                if (value) {
                  update({ flow: value as ReaderSettings["flow"] })
                }
              }}
            >
              <SelectTrigger className="w-full" id="reader-flow">
                <SelectValue>
                  {(value) =>
                    FLOW_LABELS[String(value) as ReaderSettings["flow"]]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="paginated">Paginated</SelectItem>
                <SelectItem value="scrolled">Scrolled</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reader-zoom">PDF zoom</Label>
            <Select
              value={settings.zoomMode}
              onValueChange={(value) => {
                if (value) {
                  update({
                    zoomMode: value as ReaderSettings["zoomMode"],
                  })
                }
              }}
            >
              <SelectTrigger className="w-full" id="reader-zoom">
                <SelectValue>
                  {(value) =>
                    ZOOM_LABELS[String(value) as ReaderSettings["zoomMode"]]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fitWidth">Fit width</SelectItem>
                <SelectItem value="fitPage">Fit page</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
