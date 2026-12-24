import { createBrowserRouter, RouterProvider } from "react-router-dom"

import { RequireAuth } from "@/components/require-auth"
import { ReaderRouteErrorPage } from "@/components/reader/reader-route-error"
import { AppLayout } from "@/layouts/app-layout"
import { AuthLayout } from "@/layouts/auth-layout"
import { BookDetailPage } from "@/pages/book-detail"
import { BookUploadPage } from "@/pages/book-upload"
import { LandingPage } from "@/pages/landing"
import { LibraryPage } from "@/pages/library"
import { LoginPage } from "@/pages/login"
import { NotFoundPage } from "@/pages/not-found"
import { RegisterPage } from "@/pages/register"
import { ReviewsPage } from "@/pages/reviews"
import { SettingsPage } from "@/pages/settings"
import { TagsPage } from "@/pages/tags"

const router = createBrowserRouter([
  {
    // The root is public: guests get the landing page, readers the library.
    path: "/",
    element: <RequireAuth fallback={<LandingPage />} />,
    children: [
      {
        element: <AppLayout />,
        children: [{ index: true, element: <LibraryPage /> }],
      },
    ],
  },
  {
    // Deep links into the app send a guest to the login page and back again.
    element: <RequireAuth />,
    children: [
      {
        path: "books/:bookId/read",
        errorElement: <ReaderRouteErrorPage />,
        lazy: async () => {
          const mod = await import("@/pages/reader")
          return { Component: mod.ReaderPage }
        },
      },
      {
        element: <AppLayout />,
        children: [
          { path: "books/new", element: <BookUploadPage /> },
          {
            path: "books/:bookId/plan",
            lazy: async () => {
              const mod = await import("@/pages/reading-plan")
              return { Component: mod.ReadingPlanPage }
            },
          },
          { path: "books/:bookId", element: <BookDetailPage /> },
          { path: "tags", element: <TagsPage /> },
          { path: "reviews", element: <ReviewsPage /> },
          { path: "settings", element: <SettingsPage /> },
        ],
      },
    ],
  },
  {
    element: <AuthLayout />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/register", element: <RegisterPage /> },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
])

export function AppRouter() {
  return <RouterProvider router={router} />
}
