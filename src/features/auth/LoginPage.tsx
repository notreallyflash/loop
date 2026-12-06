import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { supabase } from '@/lib/supabase'

const schema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
})
type Values = z.infer<typeof schema>

const DEMO_EMAIL = import.meta.env.VITE_DEMO_EMAIL as string | undefined
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD as string | undefined

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    const { error } = await supabase.auth.signInWithPassword(values)
    if (error) {
      setFormError(
        error.message === 'Invalid login credentials'
          ? 'That email and password don’t match an account.'
          : error.message,
      )
      return
    }
    navigate(from, { replace: true })
  })

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-h1 font-bold text-charcoal">Welcome back</h1>
        <p className="text-sm text-muted">Sign in to see what needs your attention.</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          required
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          error={errors.password?.message}
          {...register('password')}
        />
        {formError && (
          <p
            role="alert"
            className="rounded-(--radius-field) bg-rose px-4 py-3 text-sm text-rose-ink"
          >
            {formError}
          </p>
        )}
        <Button type="submit" block loading={isSubmitting}>
          Sign in
        </Button>
        {DEMO_EMAIL && DEMO_PASSWORD && (
          <Button
            variant="secondary"
            block
            onClick={() => {
              setValue('email', DEMO_EMAIL)
              setValue('password', DEMO_PASSWORD)
              void onSubmit()
            }}
          >
            Explore the demo household
          </Button>
        )}
      </form>

      <p className="text-sm text-charcoal">
        New to LOOP?{' '}
        <Link to="/signup" className="font-bold text-forest underline-offset-2 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  )
}
