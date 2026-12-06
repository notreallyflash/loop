import { createBrowserRouter } from 'react-router'
import { AccountPage } from '@/features/auth/AccountPage'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { LoginPage } from '@/features/auth/LoginPage'
import { RedirectIfAuthed, RequireAuth } from '@/features/auth/RequireAuth'
import { SignupPage } from '@/features/auth/SignupPage'
import { InventoryPage } from '@/features/inventory/InventoryPage'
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
          {
            path: '/items/:id',
            element: (
              <PlaceholderPage
                title="Item details"
                description="Quantity, storage and labelled date for this item."
                icon="package"
                day="Day 5"
              />
            ),
          },
          {
            path: '/add',
            element: (
              <PlaceholderPage
                title="Add an item"
                description="Add something to your household inventory."
                icon="add"
                day="Day 5"
              />
            ),
          },
          {
            path: '/insights',
            element: (
              <PlaceholderPage
                title="Your impact"
                description="Small habits. Meaningful progress."
                icon="insights"
                day="Day 6"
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
                day="Days 8–14"
              />
            ),
          },
          { path: '/account', element: <AccountPage /> },
          {
            path: '*',
            element: (
              <PlaceholderPage title="Page not found" description="" icon="leaf" day="never" />
            ),
          },
        ],
      },
    ],
  },
])
