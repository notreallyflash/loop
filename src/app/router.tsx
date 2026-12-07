import { createBrowserRouter } from 'react-router'
import { AccountPage } from '@/features/auth/AccountPage'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { LoginPage } from '@/features/auth/LoginPage'
import { RedirectIfAuthed, RequireAuth } from '@/features/auth/RequireAuth'
import { SignupPage } from '@/features/auth/SignupPage'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { AddItemPage } from '@/features/items/AddItemPage'
import { EditItemPage } from '@/features/items/EditItemPage'
import { ItemDetailsPage } from '@/features/items/ItemDetailsPage'
import { TodayPage } from '@/features/today/TodayPage'
import { AppShell } from './layouts/AppShell'
import { PlaceholderPage } from './PlaceholderPage'

export const router = createBrowserRouter([
  {
    element: <RedirectIfAuthed />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
        ],
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <TodayPage /> },
          { path: '/inventory', element: <InventoryPage /> },
          { path: '/items/:id', element: <ItemDetailsPage /> },
          { path: '/items/:id/edit', element: <EditItemPage /> },
          { path: '/add', element: <AddItemPage /> },
          {
            path: '/insights',
            element: (
              <PlaceholderPage
                title="Your impact"
                description="Small habits. Meaningful progress."
                icon="insights"
              />
            ),
          },
          {
            path: '/reminders',
            element: (
              <PlaceholderPage
                title="Reminders"
                description="Stay ahead of what needs attention."
                icon="bell"
              />
            ),
          },
          { path: '/account', element: <AccountPage /> },
          {
            path: '*',
            element: <PlaceholderPage title="Page not found" description="" icon="leaf" />,
          },
        ],
      },
    ],
  },
])
