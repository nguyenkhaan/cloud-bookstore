import axios from 'axios'
import type { AxiosError, AxiosResponse } from 'axios'
import type { components } from '@/contract/api-contract'
import {
  clearCsrfToken,
  isCsrfRejection,
  setCsrfRecovery,
  getCsrfToken,
  privateClient,
  publicClient,
  setCsrfToken,
  setSessionRecovery,
} from '@/api/client'
import type {
  BrowserSessionResponse,
  ChangePasswordRequest,
  EmployeeProfileResponse,
  EmployeeSessionResponse,
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResendVerificationRequest,
  ResetPasswordRequest,
  RevokeOtherSessionsResponse,
  UpdateProfileRequest,
  VerifyRequest,
} from './auth.type'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const AUTH_ENDPOINTS = {
  login: '/auth/login',
  register: '/auth/register',
  refresh: '/auth/refresh',
  verify: '/auth/verify',
  verificationResends: '/auth/verification-resends',
  passwordResetRequests: '/auth/password-reset-requests',
  passwordResets: '/auth/password-resets',
  logout: '/auth/logout',
  session: '/auth/session',
  profile: '/auth/profile',
  avatar: '/auth/profile/avatar',
  changePassword: '/auth/change-password',
  sessions: '/auth/sessions',
} as const

let sessionRequestInFlight: Promise<BrowserSessionResponse> | null = null
let refreshRequestInFlight: Promise<BrowserSessionResponse> | null = null
let logoutRequestInFlight: Promise<LogoutOutcome> | null = null

const CSRF_HEADER = 'X-CSRF-Token'
const csrfRotationChannel = typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function'
  ? new window.BroadcastChannel('cloud-bookstore.csrf-rotation')
  : null

csrfRotationChannel?.addEventListener('message', (event: MessageEvent<unknown>) => {
  const rotation = event.data
  if (typeof rotation === 'object' && rotation !== null &&
    'previousToken' in rotation && typeof rotation.previousToken === 'string' && rotation.previousToken === getCsrfToken() &&
    'token' in rotation && typeof rotation.token === 'string' && rotation.token.length > 0) {
    setCsrfToken(rotation.token)
  }
})

function withBrowserSessionLock<Result>(operation: () => Promise<Result>): Promise<Result> {
  const locks = globalThis.navigator?.locks
  return locks ? locks.request('cloud-bookstore.browser-session', operation) : operation()
}

function getErrorMessage(error: AxiosError<unknown>): string {
  const data = error.response?.data
  if (typeof data === 'object' && data !== null) {
    if ('message' in data && typeof data.message === 'string') return data.message
    if ('detail' in data && typeof data.detail === 'string') return data.detail
    if ('errors' in data && typeof data.errors === 'object' && data.errors !== null) {
      const message = Object.values(data.errors).flat().find((value): value is string => typeof value === 'string')
      if (message) return message
    }
  }
  return error.message
}

export function localizeAuthError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  const message = error.message.toLowerCase()
  if (message.includes('current password is incorrect')) return 'Mật khẩu hiện tại không chính xác.'
  if (message.includes('different from current password')) return 'Mật khẩu mới phải khác mật khẩu hiện tại.'
  if (message.includes('email domain')) return 'Tên miền email này không được phép đăng ký.'
  if (message.includes('email') && (message.includes('invalid') || message.includes('not valid'))) return 'Địa chỉ email không hợp lệ.'
  if (message.includes('12 to 128') || message.includes('newpassword')) {
    return 'Mật khẩu phải có 12 đến 128 ký tự, bao gồm chữ hoa, chữ số và ký tự đặc biệt.'
  }
  return fallback
}

export function isValidAuthEmail(email: string): boolean {
  return email.length <= 200 && /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(email)
}

async function requestResponse<T>(request: () => Promise<AxiosResponse<T>>): Promise<AxiosResponse<T>> {
  try {
    return await request()
  } catch (error) {
    if (!axios.isAxiosError(error)) throw error
    throw new ApiError(error.response?.status ?? 0, getErrorMessage(error))
  }
}

async function requestData<T>(request: () => Promise<AxiosResponse<T>>): Promise<T> {
  return (await requestResponse(request)).data
}

function isBrowserSessionResponse(value: unknown): value is BrowserSessionResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'csrfToken' in value &&
    typeof value.csrfToken === 'string' &&
    value.csrfToken.length > 0
  )
}

function storeCsrfToken(response: unknown): BrowserSessionResponse {
  if (!isBrowserSessionResponse(response)) {
    throw new ApiError(502, 'Unexpected authentication response')
  }

  const session: BrowserSessionResponse = { csrfToken: response.csrfToken }
  if (response.user) {
    session.user = response.user
  }
  setCsrfToken(session.csrfToken)
  return session
}

export async function login(request: LoginRequest): Promise<BrowserSessionResponse> {
  return storeCsrfToken(
    await requestData(() => publicClient.post<unknown>(AUTH_ENDPOINTS.login, request)),
  )
}

export function refreshSession(): Promise<BrowserSessionResponse> {
  refreshRequestInFlight ??= withBrowserSessionLock(async () => {
    const response = await requestResponse(() => publicClient.post<unknown>(AUTH_ENDPOINTS.refresh))
    const previousToken = response.config.headers.get(CSRF_HEADER)
    const session = storeCsrfToken(response.data)
    if (typeof previousToken === 'string' && previousToken !== session.csrfToken) {
      csrfRotationChannel?.postMessage({ previousToken, token: session.csrfToken })
    }
    return session
  })
    .finally(() => { refreshRequestInFlight = null })
  return refreshRequestInFlight
}

setSessionRecovery(async () => {
  if (logoutRequestInFlight) {
    await logoutRequestInFlight.catch(() => undefined)
    return
  }
  await refreshSession()
})

setCsrfRecovery(async () => {
  await getSession()
})

export async function register(request: RegisterRequest): Promise<void> {
  await requestData(() => publicClient.post<void>(AUTH_ENDPOINTS.register, request))
}

export async function verify(request: VerifyRequest): Promise<void> {
  await requestData(() => publicClient.post<void>(AUTH_ENDPOINTS.verify, request))
}

export async function resendVerification(request: ResendVerificationRequest): Promise<void> {
  await requestData(() => publicClient.post<void>(AUTH_ENDPOINTS.verificationResends, request))
}

export async function requestPasswordReset(request: ForgotPasswordRequest): Promise<void> {
  await requestData(() => publicClient.post<void>(AUTH_ENDPOINTS.passwordResetRequests, request))
}

export async function resetPassword(request: ResetPasswordRequest): Promise<void> {
  await requestData(() => publicClient.post<void>(AUTH_ENDPOINTS.passwordResets, request))
}

type LogoutIncompleteResponse = components['schemas']['LogoutIncompleteResponse']

export interface LogoutOutcome {
  cookiesCleared: boolean
  revocationCompleted: boolean
}

function postLogout(csrfToken: string | null) {
  return publicClient.post<void>(AUTH_ENDPOINTS.logout, undefined, {
    headers: csrfToken ? { [CSRF_HEADER]: csrfToken } : undefined,
  }).catch((error: unknown) => {
    if (axios.isAxiosError<LogoutIncompleteResponse>(error) &&
      error.response?.status === 503 &&
      error.response.data?.code === 'LOGOUT_REVOCATION_INCOMPLETE' &&
      error.response.data.cookiesCleared === true) {
      return error.response
    }
    throw error
  })
}

export function logout(csrfToken?: string | null): Promise<LogoutOutcome> {
  const pendingRefresh = refreshRequestInFlight
  logoutRequestInFlight ??= withBrowserSessionLock(() =>
    completeLogout(csrfToken === undefined ? getCsrfToken() : csrfToken, pendingRefresh),
  )
    .finally(() => { logoutRequestInFlight = null })
  return logoutRequestInFlight
}

async function completeLogout(
  csrfToken: string | null,
  pendingRefresh: Promise<BrowserSessionResponse> | null,
): Promise<LogoutOutcome> {
  try {
    if (pendingRefresh) {
      // Refresh rotates both cookies and the CSRF token before logout can revoke the new session.
      const refreshed = await pendingRefresh.catch(() => null)
      csrfToken = refreshed?.csrfToken ?? csrfToken
    }
    const incomplete = await requestData<void | LogoutIncompleteResponse>(async () => {
      try {
        return await postLogout(csrfToken)
      } catch (error) {
        if (!axios.isAxiosError(error) || !isCsrfRejection(error)) throw error
        const currentToken = getCsrfToken()
        if (currentToken && currentToken !== error.config?.headers.get(CSRF_HEADER)) {
          return await postLogout(currentToken)
        }
        // Read the rotated CSRF token without triggering recovery that would wait on this logout.
        const session = storeCsrfToken(await requestData(() => publicClient.get<unknown>(AUTH_ENDPOINTS.session)))
        return await postLogout(session.csrfToken)
      }
    })
    return { cookiesCleared: true, revocationCompleted: !incomplete }
  } finally {
    clearCsrfToken()
  }
}

export function getSession(): Promise<BrowserSessionResponse> {
  sessionRequestInFlight ??= requestData(() => privateClient.get<unknown>(AUTH_ENDPOINTS.session))
    .then(storeCsrfToken)
    .finally(() => {
      sessionRequestInFlight = null
    })

  return sessionRequestInFlight
}

export function getProfile(): Promise<EmployeeProfileResponse> {
  return requestData(() => privateClient.get<EmployeeProfileResponse>(AUTH_ENDPOINTS.profile))
}

export function updateProfile(request: UpdateProfileRequest): Promise<EmployeeProfileResponse> {
  return requestData(() => privateClient.put<EmployeeProfileResponse>(AUTH_ENDPOINTS.profile, request))
}

export function updateProfileAvatar(request: components['schemas']['CloudinaryUploadResultRequest']): Promise<EmployeeProfileResponse> {
  return requestData(() => privateClient.put<EmployeeProfileResponse>(AUTH_ENDPOINTS.avatar, request))
}

export async function changePassword(request: ChangePasswordRequest): Promise<void> {
  await requestData(() => privateClient.post<void>(AUTH_ENDPOINTS.changePassword, request))
}

export function getSessions(): Promise<EmployeeSessionResponse[]> {
  return requestData(() => privateClient.get<EmployeeSessionResponse[]>(AUTH_ENDPOINTS.sessions))
}

export async function revokeSession(sessionId: string): Promise<void> {
  await requestData(() => privateClient.delete<void>(`${AUTH_ENDPOINTS.sessions}/${encodeURIComponent(sessionId)}`))
}

export function revokeOtherSessions(): Promise<RevokeOtherSessionsResponse> {
  return requestData(() => privateClient.post<RevokeOtherSessionsResponse>(`${AUTH_ENDPOINTS.sessions}/revoke-others`))
}

export async function checkServerReady(signal?: AbortSignal): Promise<boolean> {
  try {
    await publicClient.get('/health/readiness', { signal })
    return true
  } catch {
    return false
  }
}
