import { useNavigate } from "react-router-dom"
import { RiLogoutBoxLine } from "@remixicon/react"

import { useAuth } from "@/components/auth-provider"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

type ThemeChoice = "light" | "dark" | "system"

export function SettingsPage() {
  const { user, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate("/login", { replace: true })
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="font-heading text-3xl tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Account and appearance.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
          <CardDescription>
            Signed in through the Manifold auth service.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Username</dt>
            <dd>{user?.userName ?? "—"}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="truncate">{user?.email ?? "—"}</dd>
          </dl>
          <div>
            <Button variant="outline" onClick={() => void handleLogout()}>
              <RiLogoutBoxLine />
              Sign out
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Press D anywhere to flip between light and dark.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Field>
            <FieldLabel htmlFor="theme-select">Theme</FieldLabel>
            <Select
              value={theme}
              onValueChange={(value) => {
                if (value) {
                  setTheme(value as ThemeChoice)
                }
              }}
            >
              <SelectTrigger className="w-44" id="theme-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">System</SelectItem>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
              </SelectContent>
            </Select>
            <FieldDescription>
              “System” follows the operating system setting.
            </FieldDescription>
          </Field>
        </CardContent>
      </Card>
    </div>
  )
}
