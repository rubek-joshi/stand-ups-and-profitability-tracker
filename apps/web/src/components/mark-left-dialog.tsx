import * as React from "react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { DateInput } from "@/components/datetime-picker"
import { toDateKey } from "@/lib/dates"

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10)
}

export function MarkLeftDialog({
  open,
  onOpenChange,
  personName,
  initialDate,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  personName?: string
  /** Existing left date (YYYY-MM-DD or ISO). When set, the dialog edits it. */
  initialDate?: string | null
  onConfirm: (dateLeft: string) => void | Promise<void>
}) {
  const isEdit = Boolean(initialDate)
  const [dateLeft, setDateLeft] = React.useState(todayIsoDate)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (open) setDateLeft(initialDate ? toDateKey(initialDate) : todayIsoDate())
  }, [open, initialDate])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit left date" : "Mark as left"}</DialogTitle>
          <DialogDescription>
            {personName
              ? `${isEdit ? "Update" : "Set"} the last working day for ${personName}.`
              : `${isEdit ? "Update" : "Set"} the last working day.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!dateLeft) return
            setSaving(true)
            try {
              await onConfirm(dateLeft)
              onOpenChange(false)
            } finally {
              setSaving(false)
            }
          }}
        >
          <Label htmlFor="mark-left-date">Date left</Label>
          <DateInput
            id="mark-left-date"
            value={dateLeft}
            onChange={(next) => setDateLeft(next ?? "")}
          />
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !dateLeft}>
              {saving ? "Saving…" : isEdit ? "Save" : "Mark left"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
