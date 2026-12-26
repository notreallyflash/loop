import { createBrowserRouter } from 'react-router'
import { AccountPage } from '@/features/auth/AccountPage'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { LoginPage } from '@/features/auth/LoginPage'
import { RedirectIfAuthed, RequireAuth } from '@/features/auth/RequireAuth'
import { SignupPage } from '@/features/auth/SignupPage'
import { InsightsPage } from '@/features/insights/InsightsPage'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { AddItemPage } from '@/features/items/AddItemPage'
import { EditItemPage } from '@/features/items/EditItemPage'
import { ItemDetailsPage } from '@/features/items/ItemDetailsPage'
import { NotFoundPage } from '@/features/not-found/NotFoundPage'
import { RemindersPage } from '@/features/reminders/RemindersPage'
import { ShoppingListPage } from '@/features/shopping/ShoppingListPage'
import { TodayPage } from '@/features/today/TodayPage'
import { AppShell } from './layouts/AppShell'
import { RootLayout } from './layouts/RootLayout'
import { RouteError } from './layouts/RouteError'

export const router = createBrowserRouter([
  {
    // Each screen's `handle.title` names the browser tab.
    element: <RootLayout />,
    // Last resort: a failure outside the app shell (sign-in pages, or the shell itself).
    errorElement: <RouteError fullPage />,
    children: [
      {
        element: <RedirectIfAuthed />,
        children: [
          {
            element: <AuthLayout />,
            children: [
              { path: '/login', element: <LoginPage />, handle: { title: 'Sign in' } },
              { path: '/signup', element: <SignupPage />, handle: { title: 'Create account' } },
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
              {
                // A screen that fails is replaced inside the shell, so the navigation still works.
                errorElement: <RouteError />,
                children: [
                  { path: '/', element: <TodayPage />, handle: { title: 'Today' } },
                  {
                    path: '/inventory',
                    element: <InventoryPage />,
                    handle: { title: 'Inventory' },
                  },
                  {
                    path: '/items/:id',
                    element: <ItemDetailsPage />,
                    handle: { title: 'Item details' },
                  },
                  {
                    path: '/items/:id/edit',
                    element: <EditItemPage />,
                    handle: { title: 'Edit item' },
                  },
                  { path: '/add', element: <AddItemPage />, handle: { title: 'Add item' } },
                  {
                    path: '/shopping',
                    element: <ShoppingListPage />,
                    handle: { title: 'Shopping list' },
                  },
                  { path: '/insights', element: <InsightsPage />, handle: { title: 'Insights' } },
                  {
                    path: '/reminders',
                    element: <RemindersPage />,
                    handle: { title: 'Reminders' },
                  },
                  { path: '/account', element: <AccountPage />, handle: { title: 'Account' } },
                  { path: '*', element: <NotFoundPage />, handle: { title: 'Page not found' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])
