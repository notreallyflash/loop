import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { z } from 'zod'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { supabase } from '@/lib/supabase'
import { authErrorMessage } from './errors'

const schema = z.object({
  displayName: z.string().trim().min(1, 'Tell us what to call you').max(80),
  email: z.email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters'),
})
type Values = z.infer<typeof schema>

export function SignupPage() {
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const [checkEmail, setCheckEmail] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) })

  const onSubmit = handleSubmit(async ({ displayName, email, password }) => {
    setFormError(null)
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName } },
      })
      if (error) {
        setFormError(authErrorMessage(error))
        return
      }
      // Hosted projects may require email confirmation; local dev does not.
      if (!data.session) {
        setCheckEmail(true)
        return
      }
      navigate('/', { replace: true })
    } catch (thrown) {
      setFormError(authErrorMessage(thrown))
    }
  })

  if (checkEmail) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="font-display text-h1 font-bold text-charcoal">Check your inbox</h1>
        <p className="text-sm text-charcoal">
          We’ve sent a confirmation link. Open it, then come back to sign in.
        </p>
        <Link to="/login" className="text-sm font-bold text-forest hover:underline">
          Back to sign in
        </Link>
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-h1 font-bold text-charcoal">Create your account</h1>
        <p className="text-sm text-muted">Start keeping track of what’s in your home.</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Your name"
          autoComplete="given-name"
          required
          error={errors.displayName?.message}
          {...register('displayName')}
        />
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
          autoComplete="new-password"
          required
          hint="At least 8 characters"
          error={errors.password?.message}
          {...register('password')}
        />
        {formError && (
          <p
            role="alert"
            className="rounded-(--radius-field) bg-danger px-4 py-3 text-sm text-danger-ink"
          >
            {formError}
          </p>
        )}
        <Button type="submit" block loading={isSubmitting}>
          Create account
        </Button>
      </form>

      <p className="text-sm text-charcoal">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-forest underline-offset-2 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  )
}
