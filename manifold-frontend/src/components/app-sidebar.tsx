import * as React from "react"
import { Link } from "react-router-dom"
import {
  RiAddLine,
  RiBookOpenLine,
  RiCommandLine,
  RiPriceTag3Line,
  RiStarLine,
} from "@remixicon/react"

import { NavSection } from "@/components/nav-section"
import { NavUser } from "@/components/nav-user"
import { useAuth } from "@/components/auth-provider"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"

/**
 * Only the sections backed by existing API endpoints are shown; reading goals,
 * lists and standalone bookmarks have no endpoints yet (MVP-CONTRACT.md §1.2).
 */
const NAV_ITEMS = [
  {
    title: "My Library",
    url: "/",
    icon: <RiBookOpenLine />,
  },
  {
    title: "Reviews",
    url: "/reviews",
    icon: <RiStarLine />,
  },
  {
    title: "Upload Book",
    url: "/books/new",
    icon: <RiAddLine />,
  },
  {
    title: "Tags",
    url: "/tags",
    icon: <RiPriceTag3Line />,
  },
]

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { user } = useAuth()

  return (
    <Sidebar
      className="top-(--header-height) h-[calc(100svh-var(--header-height))]!"
      {...props}
    >
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to="/" />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <RiCommandLine className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">Manifold</span>
                <span className="truncate text-xs">
                  Personal Digital Library
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <NavSection items={NAV_ITEMS} title="Library" />
      </SidebarContent>

      <SidebarFooter>
        <NavUser
          user={{
            name: user?.userName ?? "Guest",
            email: user?.email ?? "",
          }}
        />
      </SidebarFooter>
    </Sidebar>
  )
}
